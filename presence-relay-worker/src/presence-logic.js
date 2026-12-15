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
