import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPresence,
  hostExpiryAction,
  isHostOnline,
  isValidRole,
  isValidRoom,
  parseClientMessage,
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
