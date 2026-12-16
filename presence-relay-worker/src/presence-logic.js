/**
 * Pure presence logic for the Group Online relay.
 *
 * Kept dependency-free and separate from the Durable Object so it can be
 * unit tested with plain `node --test`. Mirrors the protocol in
 * src/shared/group-online.ts of the desktop app.
 */

export const HOST_EXPIRY_MS = 45_000;
export const MEMBER_EXPIRY_MS = 45_000;
export const MAX_FRAME_BYTES = 16 * 1024;

const ROOM_RE = /^[A-Za-z0-9_-]{32,64}$/;

export function isValidRoom(room) {
  return typeof room === "string" && ROOM_RE.test(room);
}

export function isValidRole(role) {
  return role === "host" || role === "member";
}

function cleanText(value, maxLen) {
  return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}

function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Validate one client frame for the sender's role. Hosts may only send
 * GROUP_ONLINE / GROUP_OFFLINE; members only READY_ACK /
 * MEMBER_HEARTBEAT. Returns a sanitized message or null.
 */
export function parseClientMessage(role, raw) {
  if (typeof raw !== "string" || raw.length > MAX_FRAME_BYTES) return null;
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  if (role === "host") {
    if (m.type === "GROUP_ONLINE") {
      const sessionId = cleanText(m.sessionId, 64);
      if (!sessionId) return null;
      return {
        type: "GROUP_ONLINE",
        groupName: cleanText(m.groupName, 80),
        sessionId,
        seq: num(m.seq),
        ts: num(m.ts),
      };
    }
    if (m.type === "GROUP_OFFLINE") {
      return { type: "GROUP_OFFLINE", sessionId: cleanText(m.sessionId, 64), ts: num(m.ts) };
    }
    return null;
  }
  if (role === "member") {
    if (m.type === "READY_ACK" || m.type === "MEMBER_HEARTBEAT") {
      const memberId = cleanText(m.memberId, 64);
      if (!memberId) return null;
      return {
        type: m.type,
        memberId,
        memberName: cleanText(m.memberName, 80) || memberId,
        sessionId: cleanText(m.sessionId, 64),
        ts: num(m.ts),
      };
    }
    return null;
  }
  return null;
}

const HTTP_MEMBER_KINDS = new Set(["ready", "heartbeat", "offline"]);

/**
 * Validate one HTTPS member-presence body (POST /presence/member).
 * Member VMs behind proxies that stall WebSocket upgrades poll this
 * endpoint instead of holding a socket. Returns a sanitized presence
 * or null. The room is validated exactly like the /ws room parameter.
 */
export function parseHttpMemberPresence(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const room = typeof body.room === "string" ? body.room.trim() : "";
  if (!isValidRoom(room)) return null;
  const memberId = cleanText(body.memberId, 64);
  if (!memberId) return null;
  if (!HTTP_MEMBER_KINDS.has(body.kind)) return null;
  return {
    room,
    memberId,
    memberName: cleanText(body.memberName, 80) || memberId,
    kind: body.kind,
    sessionId: cleanText(body.sessionId, 64),
  };
}

/**
 * Translate an HTTPS member presence into the same wire message shape
 * a WebSocket member would have sent, so the host app parses both
 * transports identically. `sessionId` is the host session the member
 * is acknowledging (the caller prefers the live host session).
 */
export function httpMemberMessage(presence, sessionId, nowMs) {
  if (presence.kind === "offline") {
    return {
      type: "MEMBER_OFFLINE",
      memberId: presence.memberId,
      memberName: presence.memberName,
      ts: nowMs,
    };
  }
  return {
    type: presence.kind === "ready" ? "READY_ACK" : "MEMBER_HEARTBEAT",
    memberId: presence.memberId,
    memberName: presence.memberName,
    sessionId: cleanText(sessionId, 64) || presence.sessionId || "",
    ts: nowMs,
  };
}

function sanitizeMemberInfo(m) {
  const memberId = cleanText(m?.memberId, 64);
  if (!memberId) return null;
  return {
    memberId,
    memberName: cleanText(m.memberName, 80) || memberId,
    sessionId: cleanText(m.sessionId, 64),
    lastSeenMs: num(m.lastSeenMs),
  };
}

/** HTTPS members count as present only while their last POST is fresh. */
export function isHttpMemberFresh(member, nowMs, expiryMs = MEMBER_EXPIRY_MS) {
  return Boolean(
    member && member.lastSeenMs > 0 && nowMs - member.lastSeenMs <= expiryMs
  );
}

/**
 * Drop expired entries from the stored HTTPS member map
 * ({ memberId: info }). Returns a new object; input is not mutated.
 */
export function pruneHttpMembers(httpMembers, nowMs, expiryMs = MEMBER_EXPIRY_MS) {
  const out = {};
  for (const info of Object.values(httpMembers || {})) {
    const clean = sanitizeMemberInfo(info);
    if (clean && isHttpMemberFresh(clean, nowMs, expiryMs)) {
      out[clean.memberId] = clean;
    }
  }
  return out;
}

/**
 * Merge WebSocket members with HTTPS members into one member list,
 * deduplicated by memberId (freshest sighting wins). HTTPS entries
 * expire after MEMBER_EXPIRY_MS without a POST; WebSocket entries are
 * kept while their socket is connected, as before.
 */
export function mergeMemberInfos(wsMembers, httpMembers, nowMs, expiryMs = MEMBER_EXPIRY_MS) {
  const byId = new Map();
  const httpList = Array.isArray(httpMembers)
    ? httpMembers
    : Object.values(httpMembers || {});
  for (const info of httpList) {
    const clean = sanitizeMemberInfo(info);
    if (clean && isHttpMemberFresh(clean, nowMs, expiryMs)) {
      byId.set(clean.memberId, clean);
    }
  }
  for (const info of wsMembers || []) {
    const clean = sanitizeMemberInfo(info);
    if (!clean) continue;
    const existing = byId.get(clean.memberId);
    if (!existing || clean.lastSeenMs >= existing.lastSeenMs) {
      byId.set(clean.memberId, clean);
    }
  }
  return [...byId.values()].slice(0, 64);
}

/** Host counts as online only while its heartbeat is fresh. */
export function isHostOnline(hostState, nowMs, expiryMs = HOST_EXPIRY_MS) {
  return Boolean(
    hostState &&
      hostState.online &&
      hostState.lastHeartbeatMs > 0 &&
      nowMs - hostState.lastHeartbeatMs <= expiryMs
  );
}

/**
 * Decide what the expiry alarm should do. Returns "expire" when the host
 * was online but its heartbeat went stale (Switcher crash / PC off),
 * otherwise "none".
 */
export function hostExpiryAction(hostState, nowMs, expiryMs = HOST_EXPIRY_MS) {
  if (hostState && hostState.online && !isHostOnline(hostState, nowMs, expiryMs)) {
    return "expire";
  }
  return "none";
}

/** Build the PRESENCE snapshot sent on join and on presence changes. */
export function buildPresence(hostState, members, nowMs) {
  const online = isHostOnline(hostState, nowMs);
  return {
    type: "PRESENCE",
    hostOnline: online,
    groupName: online ? hostState.groupName || "" : "",
    sessionId: online ? hostState.sessionId || "" : "",
    members: (members || []).slice(0, 64).map((m) => ({
      memberId: cleanText(m.memberId, 64),
      memberName: cleanText(m.memberName, 80) || cleanText(m.memberId, 64),
      sessionId: cleanText(m.sessionId, 64),
      lastSeenMs: num(m.lastSeenMs),
    })),
    ts: nowMs,
  };
}

/**
 * HTTPS response view of the room for polling members:
 * { hostOnline, sessionId, groupName, members }. Group identity is
 * hidden while the host is offline, same as the PRESENCE snapshot.
 */
export function buildHostPresence(hostState, members, nowMs) {
  const presence = buildPresence(hostState, members, nowMs);
  return {
    hostOnline: presence.hostOnline,
    sessionId: presence.sessionId,
    groupName: presence.groupName,
    members: presence.members,
  };
}

// ------------------------------------------------------------------ commands
//
// Command queue (Grup Online phase 2): when a group message times out
// because a member account was still warming up, the host app queues
// the original text here for that member instead of losing it. The
// member watcher polls GET /commands, delivers, and acks. Commands
// are stored in the room's Durable Object (key "commandQueue") and
// pruned lazily on every access; nothing here is kept past the TTL.

/** Queued commands expire 24h after enqueue, acked or not. */
export const COMMAND_TTL_MS = 24 * 60 * 60 * 1000;
/** At most this many queued commands per target member ("all" is its own bucket). */
export const MAX_COMMANDS_PER_MEMBER = 50;
/** Command text limit, in characters. */
export const MAX_COMMAND_TEXT_CHARS = 8_000;
/** HTTP body limit for the /commands endpoints, in bytes. */
export const MAX_COMMAND_BODY_BYTES = 32 * 1024;
/** memberId value meaning "every member". */
export const COMMAND_ALL_MEMBER_ID = "all";

function cleanCommandMemberId(value) {
  return cleanText(value, 64);
}

function cleanCommandText(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Validate one POST /commands body { room, memberId, text, id? }.
 * memberId is a cleaned id (<=64 chars) or "all"; text must be
 * 1..8000 chars after trimming; id is optional (cleaned to <=64
 * chars, "" when absent — the queue generates one on enqueue).
 * Returns a sanitized command or null.
 */
export function parseCommandPost(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const room = typeof body.room === "string" ? body.room.trim() : "";
  if (!isValidRoom(room)) return null;
  const memberId = cleanCommandMemberId(body.memberId);
  if (!memberId) return null;
  const text = cleanCommandText(body.text);
  if (!text || text.length > MAX_COMMAND_TEXT_CHARS) return null;
  let id = "";
  if (body.id !== undefined && body.id !== null) {
    id = cleanText(body.id, 64);
    if (!id) return null;
  }
  return { room, memberId, text, id };
}

/**
 * Validate one POST /commands/ack body { room, memberId, ids }.
 * ids is a non-empty list of command ids (cleaned, deduped, capped).
 * Returns { room, memberId, ids } or null.
 */
export function parseCommandAck(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const room = typeof body.room === "string" ? body.room.trim() : "";
  if (!isValidRoom(room)) return null;
  const memberId = cleanCommandMemberId(body.memberId);
  if (!memberId || memberId === COMMAND_ALL_MEMBER_ID) return null;
  if (!Array.isArray(body.ids)) return null;
  const ids = [...new Set(body.ids.map((v) => cleanText(v, 64)).filter(Boolean))].slice(0, 100);
  if (ids.length === 0) return null;
  return { room, memberId, ids };
}

function sanitizeQueueEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const id = cleanText(entry.id, 64);
  const memberId = cleanCommandMemberId(entry.memberId);
  const text = cleanCommandText(entry.text);
  const createdAtMs = num(entry.createdAtMs);
  if (!id || !memberId || !text || text.length > MAX_COMMAND_TEXT_CHARS) return null;
  if (!(createdAtMs > 0)) return null;
  const ackedBy = Array.isArray(entry.ackedBy)
    ? [...new Set(entry.ackedBy.map((v) => cleanText(v, 64)).filter(Boolean))].slice(0, 64)
    : [];
  return { id, memberId, text, createdAtMs, ackedBy };
}

/**
 * Drop expired / malformed entries from a stored queue. Returns a new
 * array; the input is not mutated. A command expires once it is older
 * than COMMAND_TTL_MS.
 */
export function pruneCommandQueue(queue, nowMs, ttlMs = COMMAND_TTL_MS) {
  const out = [];
  for (const entry of Array.isArray(queue) ? queue : []) {
    const clean = sanitizeQueueEntry(entry);
    if (clean && nowMs - clean.createdAtMs <= ttlMs) out.push(clean);
  }
  return out;
}

function generateCommandId(nowMs) {
  const rand = globalThis.crypto?.randomUUID?.().replace(/-/g, "").slice(0, 16);
  return rand ? `cmd-${nowMs}-${rand}` : `cmd-${nowMs}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Add one parsed command ({ memberId, text, id? }) to the queue.
 * Dedupes by id: re-posting an id that is already queued returns the
 * existing entry untouched (the host app retries safely). The queue
 * is capped at MAX_COMMANDS_PER_MEMBER per target member, dropping
 * that member's oldest commands first so the newest always lands.
 * Returns { queue, command, enqueued, deduped } with a new queue.
 */
export function enqueueCommand(queue, cmd, nowMs) {
  const pruned = pruneCommandQueue(queue, nowMs);
  const memberId = cleanCommandMemberId(cmd?.memberId);
  const text = cleanCommandText(cmd?.text);
  if (!memberId || !text || text.length > MAX_COMMAND_TEXT_CHARS) {
    return { queue: pruned, command: null, enqueued: false, deduped: false };
  }
  const id = cleanText(cmd?.id, 64) || generateCommandId(nowMs);
  const existing = pruned.find((c) => c.id === id);
  if (existing) {
    return { queue: pruned, command: existing, enqueued: false, deduped: true };
  }
  const command = { id, memberId, text, createdAtMs: nowMs, ackedBy: [] };
  let next = [...pruned, command];
  const forMember = next.filter((c) => c.memberId === memberId);
  if (forMember.length > MAX_COMMANDS_PER_MEMBER) {
    const drop = new Set(
      forMember.slice(0, forMember.length - MAX_COMMANDS_PER_MEMBER).map((c) => c.id)
    );
    next = next.filter((c) => !drop.has(c.id));
  }
  return { queue: next, command, enqueued: true, deduped: false };
}

/**
 * Commands still owed to one member: targeted at them or at "all",
 * not yet acked by them, not expired. Public shape only
 * ({ id, memberId, text, createdAtMs }) — ack bookkeeping stays here.
 */
export function pendingFor(queue, memberId, nowMs) {
  const who = cleanCommandMemberId(memberId);
  if (!who) return [];
  return pruneCommandQueue(queue, nowMs)
    .filter(
      (c) =>
        (c.memberId === who || c.memberId === COMMAND_ALL_MEMBER_ID) &&
        !c.ackedBy.includes(who)
    )
    .map(({ id, memberId: target, text, createdAtMs }) => ({
      id,
      memberId: target,
      text,
      createdAtMs,
    }));
}

/**
 * Mark commands acked by one member. A command targeted at that
 * member is pruned immediately; an "all" command is kept until its
 * TTL (other members may still owe a delivery) but hidden from
 * members who acked it. Ids not pending for this member are ignored.
 * Returns { queue, ackedIds } with a new queue.
 */
export function ackCommands(queue, memberId, ids, nowMs) {
  const who = cleanCommandMemberId(memberId);
  const wanted = new Set(
    (Array.isArray(ids) ? ids : []).map((v) => cleanText(v, 64)).filter(Boolean)
  );
  const ackedIds = [];
  const next = [];
  for (const c of pruneCommandQueue(queue, nowMs)) {
    const owedToWho =
      who &&
      (c.memberId === who || c.memberId === COMMAND_ALL_MEMBER_ID) &&
      !c.ackedBy.includes(who);
    if (!owedToWho || !wanted.has(c.id)) {
      next.push(c);
      continue;
    }
    ackedIds.push(c.id);
    if (c.memberId === COMMAND_ALL_MEMBER_ID) {
      next.push({ ...c, ackedBy: [...c.ackedBy, who].slice(0, 64) });
    }
    // Specific-member command: delivered, prune it right away.
  }
  return { queue: next, ackedIds };
}
