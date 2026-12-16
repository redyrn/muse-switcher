import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GROUP_ONLINE_SETTINGS,
  applyMemberMessage,
  applyPresenceSnapshot,
  buildCommandPostUrl,
  buildGroupOnlineWsUrl,
  freshMembers,
  generateGroupOnlineRoomId,
  groupOnlineDotState,
  isGroupOnlineConfigured,
  isMemberFresh,
  isValidGroupOnlineRoomId,
  isWarmingTimeoutError,
  memberIdForSender,
  normalizeGroupOnlineRelayUrl,
  normalizeGroupOnlineSettings,
  parseGroupOnlineMessage,
  planOutboxCommands,
  type GroupOnlineMemberState,
  type OutboxGroupChatLike,
} from "../shared/group-online";

const ROOM = "a".repeat(48);

test("Group Online defaults to off with no pairing code", () => {
  assert.equal(DEFAULT_GROUP_ONLINE_SETTINGS.enabled, false);
  assert.equal(DEFAULT_GROUP_ONLINE_SETTINGS.roomId, "");
  assert.deepEqual(normalizeGroupOnlineSettings(null), {
    enabled: false,
    relayUrl: "",
    roomId: "",
    groupName: "",
  });
  assert.deepEqual(normalizeGroupOnlineSettings(undefined), {
    enabled: false,
    relayUrl: "",
    roomId: "",
    groupName: "",
  });
});

test("relay URL normalization mirrors the existing relay conventions", () => {
  assert.equal(
    normalizeGroupOnlineRelayUrl("https://grup.redy.web.id"),
    "wss://grup.redy.web.id"
  );
  assert.equal(
    normalizeGroupOnlineRelayUrl("http://localhost:8787/"),
    "ws://localhost:8787"
  );
  assert.equal(
    normalizeGroupOnlineRelayUrl("wss://relay.example.workers.dev/ws"),
    "wss://relay.example.workers.dev"
  );
  assert.equal(
    normalizeGroupOnlineRelayUrl("  grup.redy.web.id  "),
    "wss://grup.redy.web.id"
  );
  assert.equal(normalizeGroupOnlineRelayUrl(""), "");
  assert.equal(normalizeGroupOnlineRelayUrl("not a url !!"), "");
  assert.equal(normalizeGroupOnlineRelayUrl(42), "");
  assert.equal(normalizeGroupOnlineRelayUrl(null), "");
});

test("pairing code generation is unguessable-length and valid", () => {
  const code = generateGroupOnlineRoomId((n) => new Uint8Array(n).fill(0xab));
  assert.equal(code, "ab".repeat(24));
  assert.equal(code.length, 48);
  assert.ok(isValidGroupOnlineRoomId(code));
  const random = generateGroupOnlineRoomId();
  assert.ok(isValidGroupOnlineRoomId(random));
  assert.notEqual(generateGroupOnlineRoomId(), generateGroupOnlineRoomId());
  assert.equal(isValidGroupOnlineRoomId("short"), false);
  assert.equal(isValidGroupOnlineRoomId("x".repeat(31)), false);
  assert.equal(isValidGroupOnlineRoomId("has space ".repeat(5)), false);
  assert.equal(isValidGroupOnlineRoomId(""), false);
  assert.equal(isValidGroupOnlineRoomId(null), false);
});

test("settings normalization drops invalid room codes and clamps text", () => {
  const s = normalizeGroupOnlineSettings({
    enabled: true,
    relayUrl: "https://grup.redy.web.id/",
    roomId: "too-short",
    groupName: `  ${"Tim ".repeat(40)}`,
  });
  assert.equal(s.enabled, true);
  assert.equal(s.relayUrl, "wss://grup.redy.web.id");
  assert.equal(s.roomId, "");
  assert.ok(s.groupName.length <= 80);
  assert.equal(isGroupOnlineConfigured(s), false);
  assert.equal(
    isGroupOnlineConfigured({ ...s, roomId: ROOM }),
    true
  );
});

test("websocket URL carries room, role, and member identity", () => {
  const settings = { relayUrl: "https://grup.redy.web.id", roomId: ROOM };
  assert.equal(
    buildGroupOnlineWsUrl(settings, "host"),
    `wss://grup.redy.web.id/ws?room=${ROOM}&role=host`
  );
  assert.equal(
    buildGroupOnlineWsUrl(settings, "member", {
      memberId: "juno-vm",
      memberName: "Juno VM",
    }),
    `wss://grup.redy.web.id/ws?room=${ROOM}&role=member&memberId=juno-vm&memberName=Juno%20VM`
  );
  assert.equal(buildGroupOnlineWsUrl({ relayUrl: "", roomId: ROOM }, "host"), "");
  assert.equal(
    buildGroupOnlineWsUrl({ relayUrl: "wss://x.example", roomId: "bad" }, "host"),
    ""
  );
});

test("protocol parser accepts valid frames and rejects malformed ones", () => {
  assert.deepEqual(
    parseGroupOnlineMessage(
      JSON.stringify({
        type: "GROUP_ONLINE",
        groupName: "Tim Coding Muse",
        sessionId: "sess1",
        seq: 3,
        ts: 123,
      })
    ),
    {
      type: "GROUP_ONLINE",
      groupName: "Tim Coding Muse",
      sessionId: "sess1",
      seq: 3,
      ts: 123,
    }
  );
  assert.deepEqual(
    parseGroupOnlineMessage({ type: "READY_ACK", memberId: "juno", sessionId: "s", ts: 5 }),
    {
      type: "READY_ACK",
      memberId: "juno",
      memberName: "juno",
      sessionId: "s",
      ts: 5,
    }
  );
  assert.equal(parseGroupOnlineMessage("not json"), null);
  assert.equal(parseGroupOnlineMessage({ type: "GROUP_ONLINE" }), null);
  assert.equal(parseGroupOnlineMessage({ type: "READY_ACK" }), null);
  assert.equal(parseGroupOnlineMessage({ type: "SOMETHING_ELSE" }), null);
  assert.equal(parseGroupOnlineMessage(null), null);
  const presence = parseGroupOnlineMessage({
    type: "PRESENCE",
    hostOnline: true,
    groupName: "Tim",
    sessionId: "s1",
    members: [
      { memberId: "juno", memberName: "Juno", sessionId: "s1", lastSeenMs: 99 },
      { memberName: "no id" },
      "junk",
    ],
    ts: 100,
  });
  assert.equal(presence?.type, "PRESENCE");
  if (presence?.type === "PRESENCE") {
    assert.equal(presence.members.length, 1);
    assert.equal(presence.members[0].memberId, "juno");
  }
});

function member(id: string, lastSeenMs: number): GroupOnlineMemberState {
  return {
    memberId: id,
    memberName: id,
    sessionId: "s1",
    lastSeenMs,
    ackAtMs: lastSeenMs || null,
  };
}

test("member freshness uses the 45s expiry window", () => {
  const now = 1_000_000;
  assert.equal(isMemberFresh(member("a", now - 44_000), now), true);
  assert.equal(isMemberFresh(member("a", now - 46_000), now), false);
  assert.equal(isMemberFresh(member("a", 0), now), false);
  assert.equal(
    freshMembers([member("a", now), member("b", now - 90_000)], now).length,
    1
  );
});

test("member messages fold into the host list with local receive time", () => {
  let members: GroupOnlineMemberState[] = [];
  members = applyMemberMessage(
    members,
    { type: "READY_ACK", memberId: "juno", memberName: "Juno", sessionId: "s1", ts: 1 },
    10_000
  );
  assert.equal(members.length, 1);
  assert.equal(members[0].lastSeenMs, 10_000);
  assert.equal(members[0].ackAtMs, 10_000);

  members = applyMemberMessage(
    members,
    {
      type: "MEMBER_HEARTBEAT",
      memberId: "juno",
      memberName: "Juno",
      sessionId: "s1",
      ts: 2,
    },
    25_000
  );
  assert.equal(members.length, 1);
  assert.equal(members[0].lastSeenMs, 25_000);
  assert.equal(members[0].ackAtMs, 10_000);

  members = applyMemberMessage(
    members,
    { type: "MEMBER_OFFLINE", memberId: "juno", memberName: "Juno", ts: 3 },
    30_000
  );
  assert.equal(members[0].lastSeenMs, 0);
  assert.equal(isMemberFresh(members[0], 30_000), false);
});

test("presence snapshot merges without trusting future timestamps", () => {
  const merged = applyPresenceSnapshot(
    [],
    {
      type: "PRESENCE",
      hostOnline: true,
      groupName: "Tim",
      sessionId: "s1",
      members: [
        { memberId: "juno", memberName: "Juno", sessionId: "s1", lastSeenMs: 999_999 },
      ],
      ts: 999_999,
    },
    50_000
  );
  assert.equal(merged[0].lastSeenMs, 50_000);
});

test("dot state: off / waiting / partial / all-ready", () => {
  const now = 1_000_000;
  assert.equal(groupOnlineDotState({ enabled: false }, true, [member("a", now)], now), "off");
  assert.equal(groupOnlineDotState({ enabled: true }, false, [], now), "waiting");
  assert.equal(groupOnlineDotState({ enabled: true }, true, [], now), "waiting");
  assert.equal(
    groupOnlineDotState({ enabled: true }, true, [member("a", now - 90_000)], now),
    "waiting"
  );
  assert.equal(
    groupOnlineDotState(
      { enabled: true },
      true,
      [member("a", now), member("b", now - 90_000)],
      now
    ),
    "partial"
  );
  assert.equal(
    groupOnlineDotState({ enabled: true }, true, [member("a", now), member("b", now)], now),
    "all-ready"
  );
});

test("command post URL is the https relay base plus /commands", () => {
  assert.equal(
    buildCommandPostUrl({ relayUrl: "wss://grup.redy.web.id" }),
    "https://grup.redy.web.id/commands"
  );
  assert.equal(
    buildCommandPostUrl({ relayUrl: "https://grup.redy.web.id/" }),
    "https://grup.redy.web.id/commands"
  );
  assert.equal(
    buildCommandPostUrl({ relayUrl: "ws://localhost:8787" }),
    "http://localhost:8787/commands"
  );
  assert.equal(buildCommandPostUrl({ relayUrl: "" }), "");
  assert.equal(buildCommandPostUrl({ relayUrl: "not a url !!" }), "");
});

test("memberIdForSender matches reporting members, else slugs to -vm", () => {
  const members = [
    { memberId: "juno-vm", memberName: "Juno" },
    { memberId: "pax-01", memberName: "Pax" },
  ];
  assert.equal(memberIdForSender("Juno", members), "juno-vm");
  assert.equal(memberIdForSender("  pax ", members), "pax-01");
  assert.equal(memberIdForSender("PAX-01", members), "pax-01");
  // No reporter yet: watcher-id convention slug + "-vm".
  assert.equal(memberIdForSender("Merlin", members), "merlin-vm");
  assert.equal(memberIdForSender("Baxter Smith", []), "baxter-smith-vm");
  assert.equal(memberIdForSender("  AILIA  ", []), "ailia-vm");
  assert.equal(memberIdForSender("", []), "member-vm");
  assert.ok(memberIdForSender("x".repeat(100), []).length <= 64);
});

test("warming timeout error matches EN, ID, and stored Chinese forms", () => {
  assert.equal(
    isWarmingTimeoutError(
      "Timed out waiting for the account to become ready (Warming up, 120s). Message not sent; click Retry."
    ),
    true
  );
  assert.equal(
    isWarmingTimeoutError(
      "Waktu tunggu akun siap habis (Memanas, 120 dtk). Pesan tidak terkirim; klik Coba Lagi."
    ),
    true
  );
  // The form the backend actually stores on the message.
  assert.equal(
    isWarmingTimeoutError("等待账号就绪超时（Warming up，120 秒），消息未发送，可点击重试"),
    true
  );
  assert.equal(isWarmingTimeoutError("Timed out waiting for a reply"), false);
  assert.equal(isWarmingTimeoutError("network error"), false);
  assert.equal(isWarmingTimeoutError(""), false);
  assert.equal(isWarmingTimeoutError(null), false);
  assert.equal(isWarmingTimeoutError(undefined), false);
});

const WARMING_ERROR =
  "Timed out waiting for the account to become ready (Warming up, 120s). Message not sent; click Retry.";

function outboxChats(): OutboxGroupChatLike[] {
  return [
    {
      id: "g1",
      messages: [
        { id: "u1", role: "user", senderName: "Redy", content: "halo tim, gas fitur B", status: "done", error: null },
        { id: "a1", role: "assistant", senderName: "Juno", content: "", status: "error", error: WARMING_ERROR },
        { id: "a2", role: "assistant", senderName: "Pax", content: "siap", status: "done", error: null },
        { id: "a3", role: "assistant", senderName: "Merlin", content: "", status: "error", error: "network error" },
        { id: "u2", role: "user", senderName: "Redy", content: "lanjutkan", status: "done", error: null },
        { id: "a4", role: "assistant", senderName: "Pepper", content: "", status: "error", error: WARMING_ERROR },
      ],
    },
    {
      id: "g2",
      messages: [
        // Warming failure with no preceding user text: nothing to queue.
        { id: "a5", role: "assistant", senderName: "Juno", content: "", status: "error", error: WARMING_ERROR },
      ],
    },
  ];
}

test("planOutboxCommands queues warming failures with preceding user text", () => {
  assert.deepEqual(planOutboxCommands(outboxChats(), new Set()), [
    { commandId: "a1", senderName: "Juno", text: "halo tim, gas fitur B", groupId: "g1" },
    { commandId: "a4", senderName: "Pepper", text: "lanjutkan", groupId: "g1" },
  ]);
  // Already-queued ids are skipped (Set or array form).
  assert.deepEqual(
    planOutboxCommands(outboxChats(), new Set(["a1"])).map((c) => c.commandId),
    ["a4"]
  );
  assert.deepEqual(planOutboxCommands(outboxChats(), ["a1", "a4"]), []);
  assert.deepEqual(planOutboxCommands([], new Set()), []);
});

test("planOutboxCommands caps text and skips duplicates / non-errors", () => {
  const long = "x".repeat(9_000);
  const chats: OutboxGroupChatLike[] = [
    {
      id: "g1",
      messages: [
        { id: "u1", role: "user", senderName: "Redy", content: long, status: "done", error: null },
        { id: "a1", role: "assistant", senderName: "Juno", content: "", status: "error", error: WARMING_ERROR },
        { id: "a1", role: "assistant", senderName: "Juno", content: "", status: "error", error: WARMING_ERROR },
        // Still warming (not failed yet): not queued.
        { id: "a2", role: "assistant", senderName: "Pax", content: "", status: "queued_warming", error: WARMING_ERROR },
        // No sender to address: skipped.
        { id: "a3", role: "assistant", senderName: " ", content: "", status: "error", error: WARMING_ERROR },
      ],
    },
  ];
  const planned = planOutboxCommands(chats, new Set());
  assert.equal(planned.length, 1);
  assert.equal(planned[0].commandId, "a1");
  assert.equal(planned[0].text.length, 8_000);
});
