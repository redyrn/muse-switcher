/**
 * Muse Switcher Group Online presence relay
 * (Cloudflare Worker + Durable Objects).
 *
 * Separate from relay-worker/ (the mobile E2EE relay). This worker only
 * carries presence: the desktop host announces GROUP_ONLINE with a
 * heartbeat, member VM watchers answer READY_ACK / MEMBER_HEARTBEAT,
 * and both sides learn whether the other is on. The room id in the URL
 * is the unguessable pairing code and acts as the shared secret; no
 * cookies or account data ever pass through here. The one exception
 * is the command queue below: when a group message times out on a
 * warming-up member, the host queues that message text here (same
 * room secret, 24h TTL) for the member watcher to deliver.
 *
 * A crashed host (no GROUP_OFFLINE, heartbeat stops) is expired
 * server-side by a Durable Object alarm after HOST_EXPIRY_MS, so the
 * group never sticks in a fake "online" state.
 *
 * Member VMs behind proxies that stall WebSocket upgrades use the
 * HTTPS fallback instead: POST /presence/member to report presence
 * (answered with the host state) and GET /presence/host to poll it.
 * HTTPS members merge into the same presence snapshots and expire
 * after the same 45s freshness window.
 */

import {
  HOST_EXPIRY_MS,
  MAX_COMMAND_BODY_BYTES,
  MAX_FRAME_BYTES,
  ackCommands,
  buildHostPresence,
  buildPresence,
  enqueueCommand,
  hostExpiryAction,
  httpMemberMessage,
  isHostOnline,
  isValidRole,
  isValidRoom,
  mergeMemberInfos,
  parseClientMessage,
  parseCommandAck,
  parseCommandPost,
  parseHttpMemberPresence,
  pendingFor,
  pruneCommandQueue,
  pruneHttpMembers,
} from "./presence-logic.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

/** Read a JSON body with a byte cap; returns { body } or { error } (a Response). */
async function readJsonBody(request, maxBytes) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > maxBytes) {
    return { error: jsonResponse({ ok: false, error: "body too large" }, 413) };
  }
  try {
    return { body: JSON.parse(raw) };
  } catch {
    return { error: jsonResponse({ ok: false, error: "invalid json" }, 400) };
  }
}

/** Forward a validated command-queue call to the room's Durable Object. */
function forwardToRoom(env, room, url, payload) {
  const id = env.PRESENCE_ROOM.idFromName(room);
  const stub = env.PRESENCE_ROOM.get(id);
  if (payload === undefined) return stub.fetch(new Request(url, { method: "GET" }));
  return stub.fetch(
    new Request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (url.pathname === "/health" || url.pathname === "/") {
      return new Response(
        JSON.stringify({ ok: true, service: "muse-switcher-presence", version: 2 }),
        { status: 200, headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
      );
    }
    // HTTPS presence fallback for member VMs whose egress proxy stalls
    // WebSocket upgrades: they POST presence and poll host state over
    // plain HTTPS instead of holding a socket. Same room secret, same
    // message shapes toward the host.
    if (url.pathname === "/presence/member" && request.method === "POST") {
      const raw = await request.text();
      if (raw.length > MAX_FRAME_BYTES) {
        return jsonResponse({ ok: false, error: "body too large" }, 413);
      }
      let body = null;
      try {
        body = JSON.parse(raw);
      } catch {
        return jsonResponse({ ok: false, error: "invalid json" }, 400);
      }
      const presence = parseHttpMemberPresence(body);
      if (!presence) {
        return jsonResponse({ ok: false, error: "invalid presence" }, 400);
      }
      const id = env.PRESENCE_ROOM.idFromName(presence.room);
      const stub = env.PRESENCE_ROOM.get(id);
      return stub.fetch(
        new Request(request.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(presence),
        })
      );
    }
    if (url.pathname === "/presence/host" && request.method === "GET") {
      const room = (url.searchParams.get("room") || "").trim();
      if (!isValidRoom(room)) {
        return jsonResponse({ ok: false, error: "invalid room id" }, 400);
      }
      const id = env.PRESENCE_ROOM.idFromName(room);
      const stub = env.PRESENCE_ROOM.get(id);
      return stub.fetch(request);
    }
    // Command queue (Grup Online phase 2): the host app queues a group
    // message that timed out on a warming-up member; the member
    // watcher polls for its commands and acks delivery. Same room
    // secret as presence; bodies capped at MAX_COMMAND_BODY_BYTES.
    if (url.pathname === "/commands" && request.method === "POST") {
      const { body, error } = await readJsonBody(request, MAX_COMMAND_BODY_BYTES);
      if (error) return error;
      const cmd = parseCommandPost(body);
      if (!cmd) return jsonResponse({ ok: false, error: "invalid command" }, 400);
      return forwardToRoom(env, cmd.room, request.url, cmd);
    }
    if (url.pathname === "/commands" && request.method === "GET") {
      const room = (url.searchParams.get("room") || "").trim();
      const memberId = (url.searchParams.get("memberId") || "").trim().slice(0, 64);
      if (!isValidRoom(room) || !memberId) {
        return jsonResponse({ ok: false, error: "invalid room or member id" }, 400);
      }
      return forwardToRoom(env, room, request.url);
    }
    if (url.pathname === "/commands/ack" && request.method === "POST") {
      const { body, error } = await readJsonBody(request, MAX_COMMAND_BODY_BYTES);
      if (error) return error;
      const ack = parseCommandAck(body);
      if (!ack) return jsonResponse({ ok: false, error: "invalid ack" }, 400);
      return forwardToRoom(env, ack.room, request.url, ack);
    }
    if (url.pathname === "/ws") {
      const room = (url.searchParams.get("room") || "").trim();
      const role = (url.searchParams.get("role") || "").trim();
      if (!isValidRoom(room)) {
        return new Response("Invalid room id", { status: 400, headers: CORS_HEADERS });
      }
      if (!isValidRole(role)) {
        return new Response("Invalid role", { status: 400, headers: CORS_HEADERS });
      }
      if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", {
          status: 426,
          headers: CORS_HEADERS,
        });
      }
      const id = env.PRESENCE_ROOM.idFromName(room);
      const stub = env.PRESENCE_ROOM.get(id);
      return stub.fetch(request);
    }
    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  },
};

export class PresenceRoom {
  constructor(state) {
    this.state = state;
  }

  async hostState() {
    return (await this.state.storage.get("host")) || null;
  }

  async setHostState(host) {
    if (host) await this.state.storage.put("host", host);
    else await this.state.storage.delete("host");
  }

  wsMemberInfos() {
    const infos = [];
    for (const ws of this.state.getWebSockets("member")) {
      const att = ws.deserializeAttachment() || {};
      if (att.memberId) {
        infos.push({
          memberId: att.memberId,
          memberName: att.memberName || att.memberId,
          sessionId: att.sessionId || "",
          lastSeenMs: att.lastSeenMs || 0,
        });
      }
    }
    return infos;
  }

  async httpMembers() {
    return (await this.state.storage.get("httpMembers")) || {};
  }

  /** WS + HTTPS members merged, deduplicated, HTTPS entries expired. */
  async memberInfos(nowMs = Date.now()) {
    return mergeMemberInfos(
      this.wsMemberInfos(),
      await this.httpMembers(),
      nowMs
    );
  }

  async presencePayload() {
    const now = Date.now();
    return buildPresence(await this.hostState(), await this.memberInfos(now), now);
  }

  async hostPresence() {
    const now = Date.now();
    return buildHostPresence(
      await this.hostState(),
      await this.memberInfos(now),
      now
    );
  }

  /**
   * HTTPS member presence (POST /presence/member, already validated
   * and sanitized by the outer worker). Stored with lastSeen so the
   * member shows in presence snapshots, forwarded to host sockets in
   * the same shape a WebSocket member would send, and answered with
   * the current host state so the polling watcher learns whether the
   * group is online.
   */
  async handleHttpMember(request) {
    let presence = null;
    try {
      presence = parseHttpMemberPresence(await request.json());
    } catch {
      presence = null;
    }
    if (!presence) return jsonResponse({ ok: false, error: "invalid presence" }, 400);
    const now = Date.now();
    const host = await this.hostState();
    const online = isHostOnline(host, now);
    const sessionId = online ? host.sessionId || "" : presence.sessionId || "";

    const members = pruneHttpMembers(await this.httpMembers(), now);
    if (presence.kind === "offline") {
      delete members[presence.memberId];
    } else {
      members[presence.memberId] = {
        memberId: presence.memberId,
        memberName: presence.memberName,
        sessionId,
        lastSeenMs: now,
      };
    }
    await this.state.storage.put("httpMembers", members);

    const msg = httpMemberMessage(presence, sessionId, now);
    for (const hostWs of this.state.getWebSockets("host")) {
      this.safeSend(hostWs, msg);
    }
    const view = await this.hostPresence();
    return jsonResponse({
      ok: true,
      hostOnline: view.hostOnline,
      sessionId: view.sessionId,
      groupName: view.groupName,
    });
  }

  async commandQueue() {
    return (await this.state.storage.get("commandQueue")) || [];
  }

  /** POST /commands (already validated by the outer worker). */
  async handleCommandPost(request) {
    let cmd = null;
    try {
      cmd = parseCommandPost(await request.json());
    } catch {
      cmd = null;
    }
    if (!cmd) return jsonResponse({ ok: false, error: "invalid command" }, 400);
    const result = enqueueCommand(await this.commandQueue(), cmd, Date.now());
    await this.state.storage.put("commandQueue", result.queue);
    return jsonResponse({
      ok: true,
      id: result.command?.id || "",
      deduped: result.deduped,
      queued: result.queue.length,
    });
  }

  /** GET /commands?room&memberId — commands still owed to that member. */
  async handleCommandList(url) {
    const memberId = (url.searchParams.get("memberId") || "").trim().slice(0, 64);
    if (!memberId) {
      return jsonResponse({ ok: false, error: "invalid member id" }, 400);
    }
    const now = Date.now();
    const stored = await this.commandQueue();
    const pruned = pruneCommandQueue(stored, now);
    if (pruned.length !== stored.length) {
      await this.state.storage.put("commandQueue", pruned);
    }
    return jsonResponse({ ok: true, commands: pendingFor(pruned, memberId, now) });
  }

  /** POST /commands/ack (already validated by the outer worker). */
  async handleCommandAck(request) {
    let ack = null;
    try {
      ack = parseCommandAck(await request.json());
    } catch {
      ack = null;
    }
    if (!ack) return jsonResponse({ ok: false, error: "invalid ack" }, 400);
    const result = ackCommands(
      await this.commandQueue(),
      ack.memberId,
      ack.ids,
      Date.now()
    );
    await this.state.storage.put("commandQueue", result.queue);
    return jsonResponse({ ok: true, acked: result.ackedIds.length });
  }

  async broadcastPresence(except) {
    const payload = await this.presencePayload();
    for (const ws of this.state.getWebSockets()) {
      if (ws !== except) this.safeSend(ws, payload);
    }
    return payload;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/presence/member" && request.method === "POST") {
      return this.handleHttpMember(request);
    }
    if (url.pathname === "/presence/host" && request.method === "GET") {
      return jsonResponse({ ok: true, ...(await this.hostPresence()) });
    }
    if (url.pathname === "/commands" && request.method === "POST") {
      return this.handleCommandPost(request);
    }
    if (url.pathname === "/commands" && request.method === "GET") {
      return this.handleCommandList(url);
    }
    if (url.pathname === "/commands/ack" && request.method === "POST") {
      return this.handleCommandAck(request);
    }
    const role = url.searchParams.get("role") === "host" ? "host" : "member";
    const memberId = (url.searchParams.get("memberId") || "").trim().slice(0, 64);
    const memberName =
      (url.searchParams.get("memberName") || "").trim().slice(0, 80) || memberId;

    const pair = new WebSocketPair();
    const [clientSide, serverSide] = Object.values(pair);

    if (role === "host") {
      // A freshly opened Switcher replaces any stale host socket.
      for (const oldHost of this.state.getWebSockets("host")) {
        try {
          oldHost.close(1000, "replaced_by_new_host");
        } catch (_) {}
      }
    } else if (memberId) {
      // One socket per member: a reconnecting watcher replaces its old one.
      for (const ws of this.state.getWebSockets("member")) {
        const att = ws.deserializeAttachment() || {};
        if (att.memberId === memberId) {
          try {
            ws.close(1000, "replaced_by_new_member_socket");
          } catch (_) {}
        }
      }
    }

    this.state.acceptWebSocket(serverSide, [role]);
    serverSide.serializeAttachment({
      role,
      memberId: role === "member" ? memberId : "",
      memberName: role === "member" ? memberName : "",
      sessionId: "",
      lastSeenMs: Date.now(),
    });

    // The joiner learns the current room state immediately; everyone
    // else learns that presence changed.
    this.safeSend(serverSide, await this.presencePayload());
    await this.broadcastPresence(serverSide);

    return new Response(null, { status: 101, webSocket: clientSide });
  }

  async webSocketMessage(ws, message) {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    const att = ws.deserializeAttachment() || {};
    const role = att.role === "host" ? "host" : "member";
    const msg = parseClientMessage(role, raw);
    if (!msg) return;
    const now = Date.now();

    if (role === "host") {
      if (msg.type === "GROUP_ONLINE") {
        await this.setHostState({
          online: true,
          groupName: msg.groupName,
          sessionId: msg.sessionId,
          lastHeartbeatMs: now,
        });
        // Server-side expiry: if heartbeats stop (crash / PC off),
        // the alarm marks the group offline on its own.
        await this.state.storage.setAlarm(now + HOST_EXPIRY_MS + 1000);
        for (const member of this.state.getWebSockets("member")) {
          this.safeSend(member, msg);
        }
      } else if (msg.type === "GROUP_OFFLINE") {
        await this.setHostState(null);
        await this.state.storage.deleteAlarm();
        for (const member of this.state.getWebSockets("member")) {
          this.safeSend(member, msg);
        }
        await this.broadcastPresence(null);
      }
      return;
    }

    // Member READY_ACK / MEMBER_HEARTBEAT: record and forward to host.
    ws.serializeAttachment({
      ...att,
      memberId: msg.memberId,
      memberName: msg.memberName,
      sessionId: msg.sessionId,
      lastSeenMs: now,
    });
    for (const host of this.state.getWebSockets("host")) {
      this.safeSend(host, msg);
    }
  }

  async webSocketClose(ws) {
    await this.handleLeave(ws);
  }

  async webSocketError(ws) {
    await this.handleLeave(ws);
  }

  async handleLeave(ws) {
    const att = ws.deserializeAttachment() || {};
    if (att.role === "host") {
      const host = await this.hostState();
      // Host socket gone without GROUP_OFFLINE: keep the heartbeat
      // expiry as the source of truth, but if no host socket remains
      // and the heartbeat is already stale, expire right away.
      if (host && this.state.getWebSockets("host").filter((s) => s !== ws).length === 0) {
        if (!isHostOnline(host, Date.now())) {
          await this.expireHost(host);
          return;
        }
        await this.state.storage.setAlarm(host.lastHeartbeatMs + HOST_EXPIRY_MS + 1000);
      }
    } else if (att.memberId) {
      const stillPresent = this.state
        .getWebSockets("member")
        .some((s) => s !== ws && (s.deserializeAttachment() || {}).memberId === att.memberId);
      if (!stillPresent) {
        const offline = {
          type: "MEMBER_OFFLINE",
          memberId: att.memberId,
          memberName: att.memberName || att.memberId,
          ts: Date.now(),
        };
        for (const host of this.state.getWebSockets("host")) {
          this.safeSend(host, offline);
        }
      }
    }
    await this.broadcastPresence(ws);
  }

  async expireHost(host) {
    await this.setHostState(null);
    await this.state.storage.deleteAlarm();
    const offline = {
      type: "GROUP_OFFLINE",
      sessionId: host?.sessionId || "",
      ts: Date.now(),
    };
    for (const member of this.state.getWebSockets("member")) {
      this.safeSend(member, offline);
    }
    await this.broadcastPresence(null);
  }

  async alarm() {
    const host = await this.hostState();
    if (hostExpiryAction(host, Date.now()) === "expire") {
      await this.expireHost(host);
    } else if (host && host.online) {
      // Heartbeat arrived after the alarm was set; re-arm.
      await this.state.storage.setAlarm(host.lastHeartbeatMs + HOST_EXPIRY_MS + 1000);
    }
  }

  safeSend(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch (_) {}
  }
}
