/**
 * Muse Switcher Group Online presence relay
 * (Cloudflare Worker + Durable Objects).
 *
 * Separate from relay-worker/ (the mobile E2EE relay). This worker only
 * carries presence: the desktop host announces GROUP_ONLINE with a
 * heartbeat, member VM watchers answer READY_ACK / MEMBER_HEARTBEAT,
 * and both sides learn whether the other is on. The room id in the URL
 * is the unguessable pairing code and acts as the shared secret; no
 * chat content, cookies, or account data ever pass through here.
 *
 * A crashed host (no GROUP_OFFLINE, heartbeat stops) is expired
 * server-side by a Durable Object alarm after HOST_EXPIRY_MS, so the
 * group never sticks in a fake "online" state.
 */

import {
  HOST_EXPIRY_MS,
  buildPresence,
  hostExpiryAction,
  isHostOnline,
  isValidRole,
  isValidRoom,
  parseClientMessage,
} from "./presence-logic.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (url.pathname === "/health" || url.pathname === "/") {
      return new Response(
        JSON.stringify({ ok: true, service: "muse-switcher-presence", version: 1 }),
        { status: 200, headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
      );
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

  memberInfos() {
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

  async presencePayload() {
    return buildPresence(await this.hostState(), this.memberInfos(), Date.now());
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
