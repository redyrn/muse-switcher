import test from "node:test";
import assert from "node:assert/strict";
import {
  buildHostPresence,
  buildPresence,
  hostExpiryAction,
  httpMemberMessage,
  isHttpMemberFresh,
  isHostOnline,
  isValidRole,
  isValidRoom,
  mergeMemberInfos,
  parseClientMessage,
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
