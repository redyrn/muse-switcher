/**
 * Pure presence logic for the Group Online relay.
 *
 * Kept dependency-free and separate from the Durable Object so it can be
 * unit tested with plain `node --test`. Mirrors the protocol in
 * src/shared/group-online.ts of the desktop app.
 */

export const HOST_EXPIRY_MS = 45_000;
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
