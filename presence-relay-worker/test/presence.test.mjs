import test from "node:test";
import assert from "node:assert/strict";
import {
  COMMAND_TTL_MS,
  MAX_COMMANDS_PER_MEMBER,
  ackCommands,
  buildHostPresence,
  buildPresence,
  hostExpiryAction,
  httpMemberMessage,
  isHttpMemberFresh,
  isHostOnline,
  isValidRole,
  isValidRoom,
  enqueueCommand,
  mergeMemberInfos,
  parseClientMessage,
  parseCommandAck,
  parseCommandPost,
  pendingFor,
  parseHttpMemberPresence,
  pruneHttpMembers,
} from "../src/presence-logic.js";

const ROOM = "b".repeat(48);

test("room id must be an unguessable pairing code", () => {
  assert.equal(isValidRoom(ROOM), true);
  assert.equal(isValidRoom("short"), false);
  assert.equal(isValidRoom("has space ".repeat(5)), false);
  assert.equal(isValidRoom(""), false);
  assert.equal(isValidRoom(null), false);
  assert.equal(isValidRole("host"), true);
  assert.equal(isValidRole("member"), true);
  assert.equal(isValidRole("client"), false);
});

test("host frames are validated and sanitized", () => {
  assert.deepEqual(
    parseClientMessage(
      "host",
      JSON.stringify({
        type: "GROUP_ONLINE",
        groupName: "Tim Coding Muse",
        sessionId: "s1",
        seq: 2,
        ts: 10,
        extra: "dropped",
      })
    ),
    { type: "GROUP_ONLINE", groupName: "Tim Coding Muse", sessionId: "s1", seq: 2, ts: 10 }
  );
  assert.equal(parseClientMessage("host", JSON.stringify({ type: "GROUP_ONLINE" })), null);
  assert.deepEqual(
    parseClientMessage("host", JSON.stringify({ type: "GROUP_OFFLINE", sessionId: "s1", ts: 1 })),
    { type: "GROUP_OFFLINE", sessionId: "s1", ts: 1 }
  );
  // A host may not impersonate a member, and vice versa.
  assert.equal(
    parseClientMessage("host", JSON.stringify({ type: "READY_ACK", memberId: "juno" })),
    null
  );
  assert.equal(
    parseClientMessage("member", JSON.stringify({ type: "GROUP_ONLINE", sessionId: "s" })),
    null
  );
  assert.equal(parseClientMessage("host", "not json"), null);
  assert.equal(parseClientMessage("host", "x".repeat(20_000)), null);
});

test("member frames require a member id", () => {
  assert.deepEqual(
    parseClientMessage(
      "member",
      JSON.stringify({ type: "READY_ACK", memberId: "juno", sessionId: "s1", ts: 5 })
    ),
    { type: "READY_ACK", memberId: "juno", memberName: "juno", sessionId: "s1", ts: 5 }
  );
  assert.equal(
    parseClientMessage("member", JSON.stringify({ type: "MEMBER_HEARTBEAT" })),
    null
  );
});

test("host online only while heartbeat is fresh; stale host expires", () => {
  const now = 1_000_000;
  const fresh = { online: true, groupName: "Tim", sessionId: "s1", lastHeartbeatMs: now - 10_000 };
  const stale = { ...fresh, lastHeartbeatMs: now - 60_000 };
  assert.equal(isHostOnline(fresh, now), true);
  assert.equal(isHostOnline(stale, now), false);
  assert.equal(isHostOnline(null, now), false);
  assert.equal(hostExpiryAction(fresh, now), "none");
  assert.equal(hostExpiryAction(stale, now), "expire");
  assert.equal(hostExpiryAction(null, now), "none");
});

test("presence snapshot hides group identity while host is offline", () => {
  const now = 1_000_000;
  const members = [
    { memberId: "juno", memberName: "Juno", sessionId: "s1", lastSeenMs: now },
  ];
  const online = buildPresence(
    { online: true, groupName: "Tim", sessionId: "s1", lastHeartbeatMs: now },
    members,
    now
  );
  assert.equal(online.hostOnline, true);
  assert.equal(online.groupName, "Tim");
  assert.equal(online.members.length, 1);

  const offline = buildPresence(
    { online: true, groupName: "Tim", sessionId: "s1", lastHeartbeatMs: now - 90_000 },
    members,
    now
  );
  assert.equal(offline.hostOnline, false);
  assert.equal(offline.groupName, "");
  assert.equal(offline.sessionId, "");
});

test("https member presence is validated like the ws room", () => {
  assert.deepEqual(
    parseHttpMemberPresence({
      room: ROOM,
      memberId: "juno-vm",
      memberName: "Juno",
      kind: "ready",
      extra: "dropped",
    }),
    { room: ROOM, memberId: "juno-vm", memberName: "Juno", kind: "ready", sessionId: "" }
  );
  assert.equal(
    parseHttpMemberPresence({ room: "short", memberId: "juno", kind: "ready" }),
    null
  );
  assert.equal(
    parseHttpMemberPresence({ room: ROOM, kind: "ready" }),
    null
  );
  assert.equal(
    parseHttpMemberPresence({ room: ROOM, memberId: "juno", kind: "GROUP_ONLINE" }),
    null
  );
  assert.equal(parseHttpMemberPresence(null), null);
  assert.equal(parseHttpMemberPresence("ready"), null);
  // memberName falls back to memberId, sessionId is kept when given.
  assert.deepEqual(
    parseHttpMemberPresence({
      room: ROOM,
      memberId: "juno",
      kind: "heartbeat",
      sessionId: "s1",
    }),
    { room: ROOM, memberId: "juno", memberName: "juno", kind: "heartbeat", sessionId: "s1" }
  );
});

test("https presence becomes the same wire shapes the app parses", () => {
  const base = { room: ROOM, memberId: "juno-vm", memberName: "Juno", sessionId: "" };
  assert.deepEqual(httpMemberMessage({ ...base, kind: "ready" }, "sess-1", 42), {
    type: "READY_ACK",
    memberId: "juno-vm",
    memberName: "Juno",
    sessionId: "sess-1",
    ts: 42,
  });
  assert.deepEqual(httpMemberMessage({ ...base, kind: "heartbeat" }, "sess-1", 43), {
    type: "MEMBER_HEARTBEAT",
    memberId: "juno-vm",
    memberName: "Juno",
    sessionId: "sess-1",
    ts: 43,
  });
  assert.deepEqual(httpMemberMessage({ ...base, kind: "offline" }, "sess-1", 44), {
    type: "MEMBER_OFFLINE",
    memberId: "juno-vm",
    memberName: "Juno",
    ts: 44,
  });
});

test("https members merge with ws members, deduped and expiring at 45s", () => {
  const now = 1_000_000;
  const ws = [
    { memberId: "ailia", memberName: "AILIA", sessionId: "s1", lastSeenMs: now - 5_000 },
    { memberId: "juno-vm", memberName: "Juno (ws lama)", sessionId: "s0", lastSeenMs: now - 40_000 },
  ];
  const http = {
    "juno-vm": { memberId: "juno-vm", memberName: "Juno", sessionId: "s1", lastSeenMs: now - 1_000 },
    basi: { memberId: "basi", memberName: "Basi", sessionId: "s1", lastSeenMs: now - 46_000 },
  };
  const merged = mergeMemberInfos(ws, http, now);
  assert.equal(merged.length, 2);
  const juno = merged.find((m) => m.memberId === "juno-vm");
  // Freshest sighting wins: the HTTPS report replaces the stale socket.
  assert.equal(juno.memberName, "Juno");
  assert.equal(juno.sessionId, "s1");
  assert.equal(merged.some((m) => m.memberId === "basi"), false);
  assert.equal(isHttpMemberFresh(http["juno-vm"], now), true);
  assert.equal(isHttpMemberFresh(http.basi, now), false);
  assert.deepEqual(Object.keys(pruneHttpMembers(http, now)), ["juno-vm"]);
});

test("host presence view answers polling members", () => {
  const now = 1_000_000;
  const members = [
    { memberId: "juno-vm", memberName: "Juno", sessionId: "s1", lastSeenMs: now },
  ];
  assert.deepEqual(
    buildHostPresence(
      { online: true, groupName: "Tim", sessionId: "s1", lastHeartbeatMs: now },
      members,
      now
    ),
    { hostOnline: true, sessionId: "s1", groupName: "Tim", members }
  );
  const offline = buildHostPresence(null, members, now);
  assert.equal(offline.hostOnline, false);
  assert.equal(offline.sessionId, "");
  assert.equal(offline.groupName, "");
});

test("command post is validated: room, member, text bounds, optional id", () => {
  assert.deepEqual(
    parseCommandPost({ room: ROOM, memberId: "juno-vm", text: "  halo tim  ", id: "msg-1" }),
    { room: ROOM, memberId: "juno-vm", text: "halo tim", id: "msg-1" }
  );
  // "all" is a valid target; id may be omitted.
  assert.deepEqual(parseCommandPost({ room: ROOM, memberId: "all", text: "gas" }), {
    room: ROOM,
    memberId: "all",
    text: "gas",
    id: "",
  });
  assert.equal(parseCommandPost({ room: "short", memberId: "juno-vm", text: "x" }), null);
  assert.equal(parseCommandPost({ room: ROOM, text: "x" }), null);
  assert.equal(parseCommandPost({ room: ROOM, memberId: "juno-vm", text: "   " }), null);
  assert.equal(
    parseCommandPost({ room: ROOM, memberId: "juno-vm", text: "x".repeat(8_001) }),
    null
  );
  assert.ok(parseCommandPost({ room: ROOM, memberId: "juno-vm", text: "x".repeat(8_000) }));
  assert.equal(parseCommandPost({ room: ROOM, memberId: "juno-vm", text: "x", id: " " }), null);
  assert.equal(parseCommandPost(null), null);
  // memberId / id are cleaned to 64 chars.
  const cleaned = parseCommandPost({
    room: ROOM,
    memberId: ` ${"m".repeat(80)} `,
    text: "x",
    id: "i".repeat(80),
  });
  assert.equal(cleaned.memberId.length, 64);
  assert.equal(cleaned.id.length, 64);
});

test("command ack is validated and ids deduped", () => {
  assert.deepEqual(
    parseCommandAck({ room: ROOM, memberId: "juno-vm", ids: ["a", "a", " b ", ""] }),
    { room: ROOM, memberId: "juno-vm", ids: ["a", "b"] }
  );
  assert.equal(parseCommandAck({ room: ROOM, memberId: "all", ids: ["a"] }), null);
  assert.equal(parseCommandAck({ room: ROOM, memberId: "juno-vm", ids: [] }), null);
  assert.equal(parseCommandAck({ room: ROOM, memberId: "juno-vm", ids: "a" }), null);
  assert.equal(parseCommandAck({ room: "short", memberId: "juno-vm", ids: ["a"] }), null);
});

test("enqueue dedupes by id and generates one when absent", () => {
  const now = 1_000_000;
  const first = enqueueCommand([], { memberId: "juno-vm", text: "satu", id: "msg-1" }, now);
  assert.equal(first.enqueued, true);
  assert.equal(first.queue.length, 1);
  assert.deepEqual(first.command, {
    id: "msg-1",
    memberId: "juno-vm",
    text: "satu",
    createdAtMs: now,
    ackedBy: [],
  });
  // Host retry with the same id: no duplicate, original kept.
  const retry = enqueueCommand(
    first.queue,
    { memberId: "juno-vm", text: "satu (retry)", id: "msg-1" },
    now + 5_000
  );
  assert.equal(retry.deduped, true);
  assert.equal(retry.enqueued, false);
  assert.equal(retry.queue.length, 1);
  assert.equal(retry.queue[0].text, "satu");
  // No id: one is generated and unique.
  const a = enqueueCommand(retry.queue, { memberId: "juno-vm", text: "dua" }, now);
  const b = enqueueCommand(a.queue, { memberId: "juno-vm", text: "tiga" }, now);
  assert.ok(a.command.id && b.command.id && a.command.id !== b.command.id);
  assert.equal(b.queue.length, 3);
  // Invalid command is refused without touching the queue contents.
  const bad = enqueueCommand(b.queue, { memberId: "", text: "x" }, now);
  assert.equal(bad.enqueued, false);
  assert.equal(bad.queue.length, 3);
});

test("enqueue caps at 50 per member, dropping that member's oldest", () => {
  const now = 1_000_000;
  let queue = [];
  for (let i = 0; i < MAX_COMMANDS_PER_MEMBER + 5; i += 1) {
    queue = enqueueCommand(queue, { memberId: "juno-vm", text: `m${i}`, id: `id-${i}` }, now + i).queue;
  }
  queue = enqueueCommand(queue, { memberId: "pax-vm", text: "lain", id: "id-pax" }, now).queue;
  const juno = queue.filter((c) => c.memberId === "juno-vm");
  assert.equal(juno.length, MAX_COMMANDS_PER_MEMBER);
  assert.equal(juno[0].id, "id-5"); // oldest five dropped
  assert.equal(juno[juno.length - 1].id, `id-${MAX_COMMANDS_PER_MEMBER + 4}`);
  assert.equal(queue.some((c) => c.id === "id-pax"), true);
});

test("pendingFor returns own + all commands, hides acked and expired", () => {
  const now = 10_000_000;
  let queue = [];
  queue = enqueueCommand(queue, { memberId: "juno-vm", text: "buat juno", id: "c1" }, now).queue;
  queue = enqueueCommand(queue, { memberId: "pax-vm", text: "buat pax", id: "c2" }, now).queue;
  queue = enqueueCommand(queue, { memberId: "all", text: "buat semua", id: "c3" }, now).queue;
  queue = enqueueCommand(
    queue,
    { memberId: "juno-vm", text: "basi", id: "c0" },
    now - COMMAND_TTL_MS - 1
  ).queue;

  assert.deepEqual(
    pendingFor(queue, "juno-vm", now).map((c) => c.id),
    ["c1", "c3"]
  );
  assert.deepEqual(
    pendingFor(queue, "pax-vm", now).map((c) => c.id),
    ["c2", "c3"]
  );
  // Public shape only: no ack bookkeeping leaks.
  assert.deepEqual(pendingFor(queue, "juno-vm", now)[0], {
    id: "c1",
    memberId: "juno-vm",
    text: "buat juno",
    createdAtMs: now,
  });
  assert.deepEqual(pendingFor(queue, "", now), []);
  // Exactly at the TTL boundary it is still pending; past it, gone.
  assert.equal(pendingFor(queue, "juno-vm", now + COMMAND_TTL_MS).length, 2);
  assert.equal(pendingFor(queue, "juno-vm", now + COMMAND_TTL_MS + 1).length, 0);
});

test("ack prunes specific-member commands, keeps all until TTL", () => {
  const now = 10_000_000;
  let queue = [];
  queue = enqueueCommand(queue, { memberId: "juno-vm", text: "buat juno", id: "c1" }, now).queue;
  queue = enqueueCommand(queue, { memberId: "all", text: "buat semua", id: "c3" }, now).queue;

  const acked = ackCommands(queue, "juno-vm", ["c1", "c3", "tidak-ada"], now);
  assert.deepEqual(acked.ackedIds, ["c1", "c3"]);
  // c1 pruned immediately; c3 kept for other members.
  assert.deepEqual(acked.queue.map((c) => c.id), ["c3"]);
  assert.deepEqual(pendingFor(acked.queue, "juno-vm", now), []);
  assert.deepEqual(
    pendingFor(acked.queue, "pax-vm", now).map((c) => c.id),
    ["c3"]
  );
  // Acking again (or acking someone else's command) is a no-op.
  const again = ackCommands(acked.queue, "juno-vm", ["c3"], now);
  assert.deepEqual(again.ackedIds, []);
  const notMine = ackCommands(queue, "pax-vm", ["c1"], now);
  assert.deepEqual(notMine.ackedIds, []);
  assert.equal(notMine.queue.length, 2);
  // The "all" command finally expires with the TTL.
  assert.deepEqual(pendingFor(acked.queue, "pax-vm", now + COMMAND_TTL_MS + 1), []);
});
