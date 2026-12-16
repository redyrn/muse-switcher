"""Penjaga anggota (member watcher) Grup Online.

Connects to the presence relay as role=member using a JSON config file
(no hardcoded secret), tracks whether the host (Muse Switcher on
Redy's PC) has the group online, answers READY_ACK + heartbeats, and
writes data/state.json + data/signal.json, which mcp_server.py in
this folder reads for the Muse in this VM. On the HTTPS transport
it also polls the relay command outbox (GET /commands) after every
presence POST, appends new commands to data/inbox.jsonl (deduped
by id, ACKed via POST /commands/ack), and exposes inbox_count in
state.json; mcp_server.py serves them via list_commands.

Python stdlib only, including a minimal WebSocket client, so it can
run in any member VM without installing packages.

Config file (default: watcher_ws.json next to this script):
{
  "relay_url": "wss://grup.redy.web.id",
  "room_id": "<pairing code from the Grup Online panel>",
  "member_id": "nama-anggota-vm",
  "member_name": "NamaAnggota",
  "group_name": "Tim Koding Muse",
  "heartbeat_secs": 15,
  "expiry_secs": 45,
  "transport": "https"
}

Transport "https" (bawaan) memakai polling HTTPS, karena proxy
keluar di VM anggota terbukti memacetkan upgrade WebSocket.
Transport "auto" mencoba WebSocket dulu; kalau gagal
tersambung atau putus berulang (mis. proxy VM memacetkan upgrade
WebSocket), penjaga beralih ke polling HTTPS ke relay yang sama:
POST /presence/member tiap detak, jawaban hostOnline/sessionId
menggerakkan state yang sama. "ws" / "https" memaksa satu jalur.
"""
import argparse
import base64
import hashlib
import json
import os
import signal as signal_module
import socket
import ssl
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

stop = False


def _handle(signum, frame):
    global stop
    stop = True


def now() -> float:
    return time.time()


def write_json(path: Path, obj: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, indent=2), encoding="utf-8")
    tmp.replace(path)


class WebSocketClient:
    """Minimal RFC 6455 client: text frames, ping/pong, close."""

    def __init__(self, url: str, timeout: float = 10.0):
        parsed = urllib.parse.urlparse(url)
        self.use_tls = parsed.scheme == "wss"
        if parsed.scheme not in ("ws", "wss") or not parsed.hostname:
            raise ValueError(f"invalid relay url: {url!r}")
        self.host = parsed.hostname
        self.port = parsed.port or (443 if self.use_tls else 80)
        path = parsed.path or "/"
        if parsed.query:
            path += "?" + parsed.query
        self.path = path
        self.timeout = timeout
        self.sock = None
        self.buf = b""
        self.fragments = []

    def _open_tcp(self):
        """Open TCP to the relay, via HTTP CONNECT when a proxy is set.

        Member VMs may only have proxied egress (https_proxy env); a raw
        socket then hits an interceptor and TLS fails. Honor the proxy
        env like curl does. Proxy credentials are read from the env and
        never logged.
        """
        proxy = (os.environ.get("https_proxy")
                 or os.environ.get("HTTPS_PROXY")
                 or os.environ.get("all_proxy")
                 or os.environ.get("ALL_PROXY") or "")
        no_proxy = (os.environ.get("no_proxy")
                    or os.environ.get("NO_PROXY") or "")
        bypass = self.host in [h.strip() for h in no_proxy.split(",")]
        if not proxy or bypass:
            return socket.create_connection(
                (self.host, self.port), timeout=self.timeout)
        p = urllib.parse.urlparse(proxy)
        if not p.hostname:
            return socket.create_connection(
                (self.host, self.port), timeout=self.timeout)
        sock = socket.create_connection(
            (p.hostname, p.port or 3128), timeout=self.timeout)
        lines = [
            f"CONNECT {self.host}:{self.port} HTTP/1.1",
            f"Host: {self.host}:{self.port}",
            "Proxy-Connection: Keep-Alive",
        ]
        if p.username:
            cred = f"{urllib.parse.unquote(p.username)}:" \
                   f"{urllib.parse.unquote(p.password or '')}"
            lines.append("Proxy-Authorization: Basic "
                         + base64.b64encode(cred.encode()).decode())
        sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode())
        response = b""
        while b"\r\n\r\n" not in response:
            chunk = sock.recv(4096)
            if not chunk:
                raise ConnectionError("proxy closed during CONNECT")
            response += chunk
            if len(response) > 65536:
                raise ConnectionError("proxy CONNECT response too large")
        head, _, rest = response.partition(b"\r\n\r\n")
        status_line = head.split(b"\r\n", 1)[0].decode("latin1")
        if " 200 " not in status_line:
            raise ConnectionError(f"proxy CONNECT failed: {status_line}")
        self.buf = rest
        return sock

    def connect(self) -> None:
        raw = self._open_tcp()
        if self.use_tls:
            cafile = os.environ.get("SSL_CERT_FILE") or None
            ctx = ssl.create_default_context(cafile=cafile)
            # WebSocket upgrade is HTTP/1.1; without ALPN some egress
            # proxies stall the TLS handshake.
            ctx.set_alpn_protocols(["http/1.1"])
            raw = ctx.wrap_socket(raw, server_hostname=self.host)
        self.sock = raw
        key = base64.b64encode(os.urandom(16)).decode()
        host_header = self.host
        if (self.use_tls and self.port != 443) or (
            not self.use_tls and self.port != 80
        ):
            host_header = f"{self.host}:{self.port}"
        request = (
            f"GET {self.path} HTTP/1.1\r\n"
            f"Host: {host_header}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "User-Agent: Mozilla/5.0 (GrupOnline watcher)\r\n"
            f"Origin: https://{self.host}\r\n"
            "\r\n"
        )
        self.sock.sendall(request.encode())
        response = b""
        while b"\r\n\r\n" not in response:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("relay closed during handshake")
            response += chunk
            if len(response) > 65536:
                raise ConnectionError("handshake response too large")
        head, _, rest = response.partition(b"\r\n\r\n")
        status_line = head.split(b"\r\n", 1)[0].decode("latin1")
        if " 101 " not in status_line:
            raise ConnectionError(f"relay handshake failed: {status_line}")
        expected = base64.b64encode(
            hashlib.sha1((key + WS_GUID).encode()).digest()
        ).decode()
        if expected.encode() not in head:
            raise ConnectionError("relay handshake accept key mismatch")
        self.buf = rest
        self.sock.settimeout(0.5)

    def _send_frame(self, opcode: int, payload: bytes) -> None:
        mask = os.urandom(4)
        length = len(payload)
        if length < 126:
            header = struct.pack("!BB", 0x80 | opcode, 0x80 | length)
        elif length < 65536:
            header = struct.pack("!BBH", 0x80 | opcode, 0x80 | 126, length)
        else:
            header = struct.pack("!BBQ", 0x80 | opcode, 0x80 | 127, length)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(header + mask + masked)

    def send_text(self, text: str) -> None:
        self._send_frame(0x1, text.encode())

    def close(self) -> None:
        if self.sock is not None:
            try:
                self._send_frame(0x8, b"")
            except OSError:
                pass
            try:
                self.sock.close()
            except OSError:
                pass
            self.sock = None

    def _read_exact(self, n: int):
        """Return n bytes, or None on timeout; raise on close."""
        while len(self.buf) < n:
            try:
                chunk = self.sock.recv(65536)
            except socket.timeout:
                return None
            if not chunk:
                raise ConnectionError("relay closed the connection")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv_text(self):
        """Return one text message, None on timeout; raise on close."""
        while True:
            header = self._read_exact(2)
            if header is None:
                return None
            fin = bool(header[0] & 0x80)
            opcode = header[0] & 0x0F
            masked = bool(header[1] & 0x80)
            length = header[1] & 0x7F
            if length == 126:
                ext = self._read_exact(2)
                if ext is None:
                    raise ConnectionError("truncated frame")
                length = struct.unpack("!H", ext)[0]
            elif length == 127:
                ext = self._read_exact(8)
                if ext is None:
                    raise ConnectionError("truncated frame")
                length = struct.unpack("!Q", ext)[0]
            mask = self._read_exact(4) if masked else None
            if masked and mask is None:
                raise ConnectionError("truncated frame")
            payload = self._read_exact(length) if length else b""
            if payload is None:
                raise ConnectionError("truncated frame")
            if mask:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == 0x9:  # ping -> pong
                self._send_frame(0xA, payload)
                continue
            if opcode == 0xA:  # pong
                continue
            if opcode == 0x8:  # close
                raise ConnectionError("relay sent close frame")
            if opcode in (0x1, 0x2, 0x0):
                self.fragments.append(payload)
                if not fin:
                    continue
                data = b"".join(self.fragments)
                self.fragments = []
                return data.decode("utf-8", errors="replace")
            # Unknown opcode: ignore.


def normalize_relay_url(value: str) -> str:
    url = (value or "").strip()
    if url.lower().startswith("https://"):
        url = "wss://" + url[len("https://"):]
    elif url.lower().startswith("http://"):
        url = "ws://" + url[len("http://"):]
    elif url and not url.lower().startswith(("ws://", "wss://")):
        url = "wss://" + url
    url = url.rstrip("/")
    if url.lower().endswith("/ws"):
        url = url[:-3].rstrip("/")
    return url


def build_ws_url(config: dict) -> str:
    base = normalize_relay_url(config.get("relay_url", ""))
    room = str(config.get("room_id") or config.get("pairing_code") or "").strip()
    member_id = str(config.get("member_id") or "member").strip()[:64]
    member_name = str(config.get("member_name") or member_id).strip()[:80]
    query = urllib.parse.urlencode(
        {
            "room": room,
            "role": "member",
            "memberId": member_id,
            "memberName": member_name,
        }
    )
    return f"{base}/ws?{query}"


def https_base_url(config: dict) -> str:
    """Relay base URL for HTTPS polling, derived from relay_url."""
    url = normalize_relay_url(config.get("relay_url", ""))
    if url.lower().startswith("wss://"):
        url = "https://" + url[len("wss://"):]
    elif url.lower().startswith("ws://"):
        url = "http://" + url[len("ws://"):]
    return url


class HttpsPresenceClient:
    """HTTPS polling transport for VMs whose proxy stalls WS upgrades.

    Plain HTTPS through the egress proxy works where the WebSocket
    upgrade hangs. Proxy comes from the environment (like curl), TLS
    honors SSL_CERT_FILE and offers ALPN http/1.1, and requests carry
    a browser-like User-Agent because Cloudflare 403s bare clients.
    """

    USER_AGENT = (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0 Safari/537.36"
    )

    def __init__(self, config: dict, timeout: float = 10.0):
        self.base = https_base_url(config)
        if not self.base:
            raise ValueError("config relay_url kosong")
        self.room = str(
            config.get("room_id") or config.get("pairing_code") or ""
        ).strip()
        self.member_id = str(config.get("member_id") or "member").strip()[:64]
        self.member_name = str(
            config.get("member_name") or self.member_id
        ).strip()[:80]
        self.timeout = timeout
        host = urllib.parse.urlparse(self.base).hostname or ""
        no_proxy = (os.environ.get("no_proxy")
                    or os.environ.get("NO_PROXY") or "")
        bypass = host in ("localhost", "127.0.0.1", "::1") or host in [
            h.strip() for h in no_proxy.split(",")
        ]
        if bypass:
            proxy_handler = urllib.request.ProxyHandler({})
        else:
            proxies = {
                k: v for k, v in urllib.request.getproxies().items()
                if k in ("http", "https")
            }
            proxy_handler = urllib.request.ProxyHandler(proxies)
        cafile = os.environ.get("SSL_CERT_FILE") or None
        ctx = ssl.create_default_context(cafile=cafile)
        ctx.set_alpn_protocols(["http/1.1"])
        self.opener = urllib.request.build_opener(
            proxy_handler,
            urllib.request.HTTPSHandler(context=ctx),
        )

    def _request_json(self, request) -> dict:
        with self.opener.open(request, timeout=self.timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("relay HTTPS response bukan objek JSON")
        return data

    def post_member(self, kind: str, session_id: str = "") -> dict:
        """POST presence; returns {hostOnline, sessionId, groupName}."""
        body = json.dumps(
            {
                "room": self.room,
                "memberId": self.member_id,
                "memberName": self.member_name,
                "kind": kind,
                "sessionId": session_id or "",
            }
        ).encode()
        request = urllib.request.Request(
            f"{self.base}/presence/member",
            data=body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "User-Agent": self.USER_AGENT,
                "Origin": self.base,
            },
        )
        return self._request_json(request)

    def get_host(self) -> dict:
        query = urllib.parse.urlencode({"room": self.room})
        request = urllib.request.Request(
            f"{self.base}/presence/host?{query}",
            headers={"User-Agent": self.USER_AGENT, "Origin": self.base},
        )
        return self._request_json(request)

    def get_commands(self) -> list:
        """GET pending group commands for this member from the relay
        outbox. Returns a list of {id, text, createdAtMs} dicts."""
        query = urllib.parse.urlencode(
            {"room": self.room, "memberId": self.member_id}
        )
        request = urllib.request.Request(
            f"{self.base}/commands?{query}",
            headers={"User-Agent": self.USER_AGENT, "Origin": self.base},
        )
        resp = self._request_json(request)
        commands = resp.get("commands")
        if commands is None:
            commands = resp.get("items")
        if not isinstance(commands, list):
            return []
        return [c for c in commands if isinstance(c, dict)]

    def ack_commands(self, ids) -> dict:
        """POST acknowledgement so the relay can drop delivered
        commands from this member's outbox."""
        ids = list(ids or [])
        if not ids:
            return {"ok": True, "acked": 0}
        body = json.dumps(
            {"room": self.room, "memberId": self.member_id, "ids": ids}
        ).encode()
        request = urllib.request.Request(
            f"{self.base}/commands/ack",
            data=body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "User-Agent": self.USER_AGENT,
                "Origin": self.base,
            },
        )
        return self._request_json(request)


class Watcher:
    def __init__(self, config: dict, state_dir: Path):
        self.config = config
        self.state_dir = state_dir
        self.member_id = str(config.get("member_id") or "member").strip()[:64]
        self.member_name = str(
            config.get("member_name") or self.member_id
        ).strip()[:80]
        self.group_name = str(config.get("group_name") or "").strip()[:80]
        self.heartbeat_secs = float(config.get("heartbeat_secs") or 15)
        self.expiry_secs = float(config.get("expiry_secs") or 45)
        self.transport = str(config.get("transport") or "https").strip().lower()
        self.host_online = False
        self.session_id = None
        self.ack_at = None
        self.last_host_msg_at = None
        self.relay_connected = False
        self._last_state_write = 0.0
        self._inbox_seen, self.inbox_count = self._load_inbox_index()

    def _load_inbox_index(self):
        """Seen command ids + inbox size, recovered from disk so a
        watcher restart never re-delivers a command. The inbox file
        itself is authoritative; inbox-seen.json is a cache that also
        covers ids whose inbox line was later trimmed by hand."""
        seen = set()
        count = 0
        try:
            lines = (self.state_dir / "inbox.jsonl").read_text(
                encoding="utf-8"
            ).splitlines()
        except OSError:
            lines = []
        for line in lines:
            line = line.strip()
            if not line:
                continue
            count += 1
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(rec, dict) and rec.get("id") is not None:
                seen.add(str(rec["id"]))
        try:
            cached = json.loads(
                (self.state_dir / "inbox-seen.json").read_text(
                    encoding="utf-8"
                )
            )
            for cid in cached.get("ids", []):
                seen.add(str(cid))
        except (OSError, json.JSONDecodeError, AttributeError):
            pass
        return seen, count

    def poll_commands(self, client) -> int:
        """Fetch pending commands, append new ones to data/inbox.jsonl
        (deduped by id), then ACK every id the relay sent — including
        duplicates, so a lost ACK does not wedge the outbox. Returns
        how many commands were newly stored. Never raises: failures
        are logged and the heartbeat loop carries on."""
        try:
            commands = client.get_commands()
        except Exception as exc:
            self.log(
                "commands_poll_error",
                member=self.member_id,
                error=str(exc),
            )
            return 0
        ack_ids = []
        new = 0
        for cmd in commands or []:
            if not isinstance(cmd, dict):
                continue
            cid = cmd.get("id")
            if cid is None or str(cid) == "":
                continue
            key = str(cid)
            if key in self._inbox_seen:
                ack_ids.append(cid)
                continue
            record = {
                "id": cid,
                "text": str(cmd.get("text") or ""),
                "createdAtMs": cmd.get("createdAtMs"),
                "received_at": now(),
            }
            try:
                self.state_dir.mkdir(parents=True, exist_ok=True)
                with (self.state_dir / "inbox.jsonl").open(
                    "a", encoding="utf-8"
                ) as f:
                    f.write(json.dumps(record) + "\n")
            except OSError as exc:
                # Not stored -> do not ACK; relay keeps it for retry.
                self.log(
                    "commands_inbox_error",
                    member=self.member_id,
                    error=str(exc),
                )
                break
            self._inbox_seen.add(key)
            self.inbox_count += 1
            new += 1
            ack_ids.append(cid)
            self.log(
                "command_received",
                member=self.member_id,
                command_id=key,
            )
        if new:
            try:
                write_json(
                    self.state_dir / "inbox-seen.json",
                    {"ids": sorted(self._inbox_seen)},
                )
            except OSError as exc:
                self.log(
                    "commands_seen_error",
                    member=self.member_id,
                    error=str(exc),
                )
        if ack_ids:
            try:
                client.ack_commands(ack_ids)
            except Exception as exc:
                self.log(
                    "commands_ack_error",
                    member=self.member_id,
                    error=str(exc),
                )
        return new

    def log(self, kind: str, **fields) -> None:
        self.state_dir.mkdir(parents=True, exist_ok=True)
        rec = {"t": now(), "kind": kind, **fields}
        with (self.state_dir / "events.log").open("a", encoding="utf-8") as f:
            f.write(json.dumps(rec) + "\n")

    def write_state(self, force: bool = False) -> None:
        t = now()
        if not force and t - self._last_state_write < 2.0:
            return
        self._last_state_write = t
        age = (
            round(t - self.last_host_msg_at, 1)
            if self.last_host_msg_at is not None
            else None
        )
        write_json(
            self.state_dir / "state.json",
            {
                "member_id": self.member_id,
                "member_name": self.member_name,
                "status": "siap" if self.host_online else "mati",
                "group_id": self.group_name or "grup-online",
                "session_id": self.session_id if self.host_online else None,
                "ack_at": self.ack_at if self.host_online else None,
                "heartbeat_age_s": age,
                "host_online": self.host_online,
                "relay_connected": self.relay_connected,
                "inbox_count": self.inbox_count,
                "updated_at": t,
            },
        )
        write_json(
            self.state_dir / "signal.json",
            {
                "group_id": self.group_name or "grup-online",
                "session_id": self.session_id,
                "online": self.host_online,
                "heartbeat_at": self.last_host_msg_at or t,
            },
        )

    def ack_payload(self, session_id) -> dict:
        return {
            "type": "READY_ACK",
            "memberId": self.member_id,
            "memberName": self.member_name,
            "sessionId": session_id or "",
            "ts": int(now() * 1000),
        }

    def set_host_online(self, session_id, group_name, send_ack=None) -> None:
        """Enter standby; ACK once per host session via send_ack().

        send_ack runs before state mutates, so a failed ACK (either
        transport) leaves the watcher offline and it retries on the
        next signal instead of believing it already acknowledged.
        """
        need_ack = not self.host_online or session_id != self.session_id
        if need_ack and send_ack is not None:
            send_ack()
        self.host_online = True
        self.session_id = session_id
        if group_name:
            self.group_name = group_name
        self.last_host_msg_at = now()
        if need_ack:
            self.ack_at = now()
            self.log(
                "ready_ack",
                member=self.member_id,
                session=self.session_id,
                via="relay",
            )
        self.write_state(force=True)

    def set_host_offline(self, reason: str) -> None:
        if self.host_online:
            self.log(
                "standby_off",
                member=self.member_id,
                session=self.session_id,
                reason=reason,
                via="relay",
            )
        self.host_online = False
        self.session_id = None
        self.ack_at = None
        self.write_state(force=True)

    def handle_message(self, raw: str, ws) -> None:
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError:
            return
        if not isinstance(msg, dict):
            return
        kind = msg.get("type")
        if kind == "GROUP_ONLINE":
            session_id = msg.get("sessionId") or ""
            self.set_host_online(
                session_id,
                msg.get("groupName") or "",
                send_ack=lambda: ws.send_text(
                    json.dumps(self.ack_payload(session_id))
                ),
            )
        elif kind == "GROUP_OFFLINE":
            self.set_host_offline("offline_announced")
        elif kind == "PRESENCE":
            if msg.get("hostOnline"):
                session_id = msg.get("sessionId") or ""
                self.set_host_online(
                    session_id,
                    msg.get("groupName") or "",
                    send_ack=lambda: ws.send_text(
                        json.dumps(self.ack_payload(session_id))
                    ),
                )
            elif self.host_online:
                self.set_host_offline("presence_offline")

    def run_once_connected(self, ws) -> float:
        """Serve one relay connection until it drops; return its lifetime."""
        connected_at = now()
        self.relay_connected = True
        self.log("relay_connected", member=self.member_id)
        self.write_state(force=True)
        last_heartbeat_sent = 0.0
        try:
            while not stop:
                raw = ws.recv_text()
                if raw is not None:
                    self.handle_message(raw, ws)
                t = now()
                if (
                    self.host_online
                    and self.last_host_msg_at is not None
                    and t - self.last_host_msg_at > self.expiry_secs
                ):
                    # Host heartbeat stale: Switcher crash / PC off.
                    self.set_host_offline("heartbeat_expired")
                if self.host_online and t - last_heartbeat_sent >= self.heartbeat_secs:
                    ws.send_text(
                        json.dumps(
                            {
                                "type": "MEMBER_HEARTBEAT",
                                "memberId": self.member_id,
                                "memberName": self.member_name,
                                "sessionId": self.session_id or "",
                                "ts": int(t * 1000),
                            }
                        )
                    )
                    last_heartbeat_sent = t
                self.write_state()
        finally:
            self.relay_connected = False
            if self.host_online:
                self.set_host_offline("relay_disconnected")
            self.write_state(force=True)
        return now() - connected_at

    @staticmethod
    def _sleep_interruptible(seconds: float) -> None:
        slept = 0.0
        while slept < seconds and not stop:
            time.sleep(0.1)
            slept += 0.1

    def run_ws(self, url: str, fallback_after: int = 0) -> str:
        """WebSocket loop. Returns "fallback" when the connection cannot
        be established or keeps dropping and fallback_after is set,
        otherwise "stopped"."""
        backoff = 1.0
        failures = 0
        while not stop:
            ws = WebSocketClient(url)
            try:
                ws.connect()
                backoff = 1.0
                lifetime = self.run_once_connected(ws)
                # A connection that lived a while then dropped is a
                # normal reconnect; only rapid drops count as failure.
                failures = failures + 1 if lifetime < 30 else 0
            except (OSError, ConnectionError, ValueError) as exc:
                failures += 1
                self.log("relay_error", member=self.member_id, error=str(exc))
            finally:
                ws.close()
            if stop:
                break
            if fallback_after and failures >= fallback_after:
                self.log(
                    "transport_fallback",
                    member=self.member_id,
                    failures=failures,
                    to="https",
                )
                return "fallback"
            self._sleep_interruptible(backoff)
            backoff = min(backoff * 2, 30.0)
        return "stopped"

    def run_https(self) -> int:
        """HTTPS polling loop: POST presence every heartbeat interval.

        The POST response carries hostOnline/sessionId, which drives
        the same state writing and once-per-session READY_ACK as the
        WebSocket path (ACK is a second POST with kind="ready").
        """
        client = HttpsPresenceClient(self.config)
        self.log("watcher_https_start", member=self.member_id)
        self.write_state(force=True)
        backoff = 1.0
        ever_connected = False
        try:
            while not stop:
                try:
                    resp = client.post_member(
                        "heartbeat", self.session_id or ""
                    )
                    self.relay_connected = True
                    ever_connected = True
                    backoff = 1.0
                    if resp.get("hostOnline"):
                        session_id = str(resp.get("sessionId") or "")
                        self.set_host_online(
                            session_id,
                            str(resp.get("groupName") or ""),
                            send_ack=lambda: client.post_member(
                                "ready", session_id
                            ),
                        )
                    elif self.host_online:
                        self.set_host_offline("presence_offline")
                    # Command outbox: poll after every presence POST.
                    # poll_commands never raises; force a state write
                    # when new commands landed so inbox_count is fresh.
                    new_commands = self.poll_commands(client)
                    self.write_state(force=new_commands > 0)
                    self._sleep_interruptible(self.heartbeat_secs)
                except (
                    OSError,
                    ConnectionError,
                    ValueError,
                    urllib.error.URLError,
                ) as exc:
                    self.relay_connected = False
                    self.log(
                        "relay_https_error",
                        member=self.member_id,
                        error=str(exc),
                    )
                    if (
                        self.host_online
                        and self.last_host_msg_at is not None
                        and now() - self.last_host_msg_at > self.expiry_secs
                    ):
                        self.set_host_offline("https_unreachable")
                    self.write_state(force=True)
                    self._sleep_interruptible(
                        min(backoff, self.heartbeat_secs)
                        if self.heartbeat_secs > 0
                        else backoff
                    )
                    backoff = min(backoff * 2, 30.0)
        finally:
            self.relay_connected = False
            if ever_connected:
                # Best effort: tell the relay we are gone so the panel
                # does not wait for the 45s expiry.
                try:
                    client.post_member("offline", self.session_id or "")
                except Exception:
                    pass
            if self.host_online:
                self.set_host_offline("watcher_stopped")
            self.write_state(force=True)
        return 0

    def run(self) -> int:
        if not normalize_relay_url(self.config.get("relay_url", "")):
            print("config relay_url kosong", file=sys.stderr)
            return 2
        room = str(
            self.config.get("room_id") or self.config.get("pairing_code") or ""
        ).strip()
        if len(room) < 32:
            print(
                "config room_id/pairing_code belum diisi (salin dari panel "
                "Grup Online di Muse Switcher)",
                file=sys.stderr,
            )
            return 2
        if self.transport not in ("auto", "ws", "https"):
            print(
                f'config transport tidak dikenal: {self.transport!r} '
                '(pakai "auto", "ws", atau "https")',
                file=sys.stderr,
            )
            return 2
        self.log(
            "watcher_ws_start", member=self.member_id, transport=self.transport
        )
        self.write_state(force=True)
        if self.transport == "https":
            result = self.run_https()
        elif self.transport == "ws":
            self.run_ws(build_ws_url(self.config))
            result = 0
        else:
            outcome = self.run_ws(build_ws_url(self.config), fallback_after=2)
            result = self.run_https() if outcome == "fallback" else 0
        self.log("watcher_ws_stop", member=self.member_id)
        return result

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--config",
        default=str(HERE / "watcher_ws.json"),
        help="path ke file konfigurasi JSON",
    )
    ap.add_argument(
        "--state-dir",
        default=(os.environ.get("WATCHER_STATE_DIR")
                 or os.environ.get("SPIKE_DIR")
                 or str(HERE / "data")),
        help="folder state.json/signal.json "
             "(bawaan: data/ atau $WATCHER_STATE_DIR)",
    )
    args = ap.parse_args()
    signal_module.signal(signal_module.SIGTERM, _handle)
    signal_module.signal(signal_module.SIGINT, _handle)
    try:
        config = json.loads(Path(args.config).read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(
            f"file konfigurasi tidak ditemukan: {args.config}\n"
            "Salin watcher_ws.example.json menjadi watcher_ws.json lalu isi "
            "relay_url dan kode pasangan dari panel Grup Online.",
            file=sys.stderr,
        )
        return 2
    except json.JSONDecodeError as exc:
        print(f"konfigurasi JSON tidak valid: {exc}", file=sys.stderr)
        return 2
    return Watcher(config, Path(args.state_dir)).run()


if __name__ == "__main__":
    sys.exit(main())
