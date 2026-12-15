/**
 * Group Online ("Grup Online") — pure logic.
 *
 * Separate feature from Auto Connected: opening Muse Switcher with this
 * feature on announces "the group is online" through a presence relay;
 * the watcher/MCP in each member VM answers READY_ACK and heartbeats, so
 * both sides know whether the other is on. Feature off (the default)
 * means no connection is made at all and members stay unaware.
 *
 * This module is intentionally dependency-free so it can be unit tested
 * and mirrored by the presence relay worker and the VM watcher.
 */

export interface GroupOnlineSettings {
  enabled: boolean;
  /** Presence relay base URL, normalized to ws:// or wss:// ("" = unset). */
  relayUrl: string;
  /**
   * Unguessable room / pairing code. This is the shared secret: only
   * watchers configured with the same code can join the room.
   */
  roomId: string;
  groupName: string;
}

export const DEFAULT_GROUP_ONLINE_SETTINGS: GroupOnlineSettings = {
  enabled: false,
  relayUrl: "wss://grup.redy.web.id",
  roomId: "",
  groupName: "",
};

/** Host announces GROUP_ONLINE this often while the app is open. */
export const GROUP_ONLINE_HEARTBEAT_MS = 15_000;
/** A heartbeat older than this means that side is gone (crash / PC off). */
export const GROUP_ONLINE_EXPIRY_MS = 45_000;

const ROOM_ID_RE = /^[A-Za-z0-9_-]{32,64}$/;

export function isValidGroupOnlineRoomId(value: unknown): value is string {
  return typeof value === "string" && ROOM_ID_RE.test(value);
}

/**
 * Generate an unguessable pairing code (48 hex chars from 24 random
 * bytes). `randomBytes` is injectable for tests; the default uses
 * WebCrypto, available in the renderer and modern Node.
 */
export function generateGroupOnlineRoomId(
  randomBytes: (n: number) => Uint8Array = (n) => {
    const buf = new Uint8Array(n);
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
): string {
  return Array.from(randomBytes(24), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Normalize a user-pasted relay address the same way the existing mobile
 * relay does: https:// -> wss://, http:// -> ws://, a bare host gets
 * wss://, trailing slashes and a trailing /ws path are stripped (the
 * client appends /ws itself). Returns "" for anything unusable.
 */
export function normalizeGroupOnlineRelayUrl(input: unknown): string {
  if (typeof input !== "string") return "";
  let url = input.trim();
  if (!url) return "";
  if (/^https:\/\//i.test(url)) url = `wss://${url.slice("https://".length)}`;
  else if (/^http:\/\//i.test(url)) url = `ws://${url.slice("http://".length)}`;
  else if (!/^wss?:\/\//i.test(url)) url = `wss://${url}`;
  url = url.replace(/\/+$/, "").replace(/\/ws$/i, "").replace(/\/+$/, "");
  const m = url.match(/^(wss?):\/\/([A-Za-z0-9._-]+(?::\d{1,5})?)(\/[A-Za-z0-9._~/-]*)?$/);
  if (!m) return "";
  return `${m[1].toLowerCase()}://${m[2]}${m[3] || ""}`;
}

function cleanText(value: unknown, maxLen: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}

/** Normalize persisted / user-supplied Group Online settings. */
export function normalizeGroupOnlineSettings(
  input: Partial<GroupOnlineSettings> | null | undefined
): GroupOnlineSettings {
  return {
    enabled: Boolean(input?.enabled),
    relayUrl: normalizeGroupOnlineRelayUrl(input?.relayUrl),
    roomId: isValidGroupOnlineRoomId(input?.roomId) ? input.roomId : "",
    groupName: cleanText(input?.groupName, 80),
  };
}

/** True when the feature can actually connect (relay + pairing code set). */
export function isGroupOnlineConfigured(settings: GroupOnlineSettings): boolean {
  return Boolean(settings.relayUrl) && isValidGroupOnlineRoomId(settings.roomId);
}

export type GroupOnlineRole = "host" | "member";

export function buildGroupOnlineWsUrl(
  settings: Pick<GroupOnlineSettings, "relayUrl" | "roomId">,
  role: GroupOnlineRole,
  member?: { memberId: string; memberName: string }
): string {
  const base = normalizeGroupOnlineRelayUrl(settings.relayUrl);
  if (!base || !isValidGroupOnlineRoomId(settings.roomId)) return "";
  let url = `${base}/ws?room=${encodeURIComponent(settings.roomId)}&role=${role}`;
  if (role === "member" && member) {
    url += `&memberId=${encodeURIComponent(member.memberId.slice(0, 64))}`;
    url += `&memberName=${encodeURIComponent(member.memberName.slice(0, 80))}`;
  }
  return url;
}

// ------------------------------------------------------------------ protocol

/** Host -> members, sent on connect and every heartbeat interval. */
export interface GroupOnlineMessage {
  type: "GROUP_ONLINE";
  groupName: string;
  sessionId: string;
  seq: number;
  ts: number;
}

/** Host -> members, sent on toggle-off / clean app close. */
export interface GroupOfflineMessage {
  type: "GROUP_OFFLINE";
  sessionId: string;
  ts: number;
}

/** Member -> host: this VM saw the group come online and is standing by. */
export interface ReadyAckMessage {
  type: "READY_ACK";
  memberId: string;
  memberName: string;
  sessionId: string;
  ts: number;
}

/** Member -> host: periodic proof the watcher is still alive and ready. */
export interface MemberHeartbeatMessage {
  type: "MEMBER_HEARTBEAT";
  memberId: string;
  memberName: string;
  sessionId: string;
  ts: number;
}

/** Relay -> host: a member socket closed or expired. */
export interface MemberOfflineMessage {
  type: "MEMBER_OFFLINE";
  memberId: string;
  memberName: string;
  ts: number;
}

export interface PresenceMemberInfo {
  memberId: string;
  memberName: string;
  sessionId: string;
  lastSeenMs: number;
}

/** Relay -> either side: room snapshot on join and on presence changes. */
export interface PresenceMessage {
  type: "PRESENCE";
  hostOnline: boolean;
  groupName: string;
  sessionId: string;
  members: PresenceMemberInfo[];
  ts: number;
}

export type GroupOnlineProtocolMessage =
  | GroupOnlineMessage
  | GroupOfflineMessage
  | ReadyAckMessage
  | MemberHeartbeatMessage
  | MemberOfflineMessage
  | PresenceMessage;

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Parse and validate one wire frame; returns null for anything malformed. */
export function parseGroupOnlineMessage(raw: unknown): GroupOnlineProtocolMessage | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const m = obj as Record<string, unknown>;
  switch (m.type) {
    case "GROUP_ONLINE":
      if (!cleanText(m.sessionId, 64)) return null;
      return {
        type: "GROUP_ONLINE",
        groupName: cleanText(m.groupName, 80),
        sessionId: cleanText(m.sessionId, 64),
        seq: num(m.seq),
        ts: num(m.ts),
      };
    case "GROUP_OFFLINE":
      return { type: "GROUP_OFFLINE", sessionId: cleanText(m.sessionId, 64), ts: num(m.ts) };
    case "READY_ACK":
    case "MEMBER_HEARTBEAT": {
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
    case "MEMBER_OFFLINE": {
      const memberId = cleanText(m.memberId, 64);
      if (!memberId) return null;
      return {
        type: "MEMBER_OFFLINE",
        memberId,
        memberName: cleanText(m.memberName, 80) || memberId,
        ts: num(m.ts),
      };
    }
    case "PRESENCE": {
      const members: PresenceMemberInfo[] = [];
      if (Array.isArray(m.members)) {
        for (const entry of m.members.slice(0, 64)) {
          if (!entry || typeof entry !== "object") continue;
          const e = entry as Record<string, unknown>;
          const memberId = cleanText(e.memberId, 64);
          if (!memberId) continue;
          members.push({
            memberId,
            memberName: cleanText(e.memberName, 80) || memberId,
            sessionId: cleanText(e.sessionId, 64),
            lastSeenMs: num(e.lastSeenMs),
          });
        }
      }
      return {
        type: "PRESENCE",
        hostOnline: Boolean(m.hostOnline),
        groupName: cleanText(m.groupName, 80),
        sessionId: cleanText(m.sessionId, 64),
        members,
        ts: num(m.ts),
      };
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------------ presence

export interface GroupOnlineMemberState extends PresenceMemberInfo {
  /** When this member last ACKed readiness (ms epoch, local clock). */
  ackAtMs: number | null;
}

export function isMemberFresh(
  member: Pick<PresenceMemberInfo, "lastSeenMs">,
  nowMs: number,
  expiryMs: number = GROUP_ONLINE_EXPIRY_MS
): boolean {
  return member.lastSeenMs > 0 && nowMs - member.lastSeenMs <= expiryMs;
}

export function freshMembers(
  members: GroupOnlineMemberState[],
  nowMs: number,
  expiryMs: number = GROUP_ONLINE_EXPIRY_MS
): GroupOnlineMemberState[] {
  return members.filter((m) => isMemberFresh(m, nowMs, expiryMs));
}

/**
 * Fold one member-side message into the host's member list. Pure: returns
 * a new array. `nowMs` is the host's local receive time, so freshness
 * never depends on a member VM's clock.
 */
export function applyMemberMessage(
  members: GroupOnlineMemberState[],
  msg: ReadyAckMessage | MemberHeartbeatMessage | MemberOfflineMessage,
  nowMs: number
): GroupOnlineMemberState[] {
  const idx = members.findIndex((m) => m.memberId === msg.memberId);
  if (msg.type === "MEMBER_OFFLINE") {
    if (idx < 0) return members;
    const next = members.slice();
    next[idx] = { ...next[idx], lastSeenMs: 0 };
    return next;
  }
  const entry: GroupOnlineMemberState = {
    memberId: msg.memberId,
    memberName: msg.memberName,
    sessionId: msg.sessionId,
    lastSeenMs: nowMs,
    ackAtMs: msg.type === "READY_ACK" ? nowMs : idx >= 0 ? members[idx].ackAtMs : null,
  };
  if (idx < 0) return [...members, entry].slice(-64);
  const next = members.slice();
  next[idx] = entry;
  return next;
}

/** Merge a relay PRESENCE snapshot into the member list (host side). */
export function applyPresenceSnapshot(
  members: GroupOnlineMemberState[],
  presence: PresenceMessage,
  nowMs: number
): GroupOnlineMemberState[] {
  let next = members;
  for (const info of presence.members) {
    const idx = next.findIndex((m) => m.memberId === info.memberId);
    const entry: GroupOnlineMemberState = {
      ...info,
      // Relay timestamps are server time; trust them only as "seen
      // recently" by clamping to the local receive moment.
      lastSeenMs: info.lastSeenMs > 0 ? Math.min(info.lastSeenMs, nowMs) : nowMs,
      ackAtMs: idx >= 0 ? next[idx].ackAtMs : null,
    };
    if (idx < 0) next = [...next, entry].slice(-64);
    else {
      const copy = next.slice();
      copy[idx] = entry;
      next = copy;
    }
  }
  return next;
}

export type GroupOnlineDotState = "off" | "waiting" | "partial" | "all-ready";

/**
 * Top-bar dot: off = feature disabled; waiting = enabled but not
 * connected to the relay yet or no member has reported; partial = some
 * known members are fresh and some have gone stale; all-ready = at
 * least one member reported and every known member is fresh.
 */
export function groupOnlineDotState(
  settings: Pick<GroupOnlineSettings, "enabled">,
  connected: boolean,
  members: GroupOnlineMemberState[],
  nowMs: number,
  expiryMs: number = GROUP_ONLINE_EXPIRY_MS
): GroupOnlineDotState {
  if (!settings.enabled) return "off";
  if (!connected || members.length === 0) return "waiting";
  const fresh = freshMembers(members, nowMs, expiryMs).length;
  if (fresh === 0) return "waiting";
  return fresh === members.length ? "all-ready" : "partial";
}
