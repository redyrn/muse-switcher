"""Automated test: watcher_ws.py against local mock presence relays.

Part 1 (WebSocket) and part 2 (HTTPS polling fallback for VMs whose
proxy stalls WS upgrades; transport="https" against a mock HTTP relay,
including the command outbox: GET /commands -> data/inbox.jsonl ->
POST /commands/ack, deduped on re-poll, served by MCP list_commands).

Mock relay (stdlib socket WebSocket server) plays the relay + host:
1. Member connects with role=member and the pairing code in the URL.
2. Relay sends PRESENCE hostOnline=false -> watcher stays mati.
3. Relay sends GROUP_ONLINE -> watcher must READY_ACK and state=siap.
4. Relay goes silent -> watcher expires standby on its own (short
   expiry in test config), no fake online.
5. Relay sends GROUP_ONLINE again, then GROUP_OFFLINE -> mati.
6. MEMBER_HEARTBEAT frames arrive while online.
"""
import base64
import hashlib
import http.server
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).parent
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
ROOM = "c" * 48


class MockRelay:
    def __init__(self):
        self.server = socket.socket()
        self.server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server.bind(("127.0.0.1", 0))
        self.port = self.server.getsockname()[1]
        self.server.listen(1)
        self.conn = None
        self.request_line = ""
        self.received = []
        self.buf = b""
        self.lock = threading.Lock()

    def accept(self):
        self.conn, _ = self.server.accept()
        self.conn.settimeout(10)
        data = b""
        while b"\r\n\r\n" not in data:
            chunk = self.conn.recv(4096)
            if not chunk:
                raise ConnectionError("handshake EOF")
            data += chunk
        head, _, rest = data.partition(b"\r\n\r\n")
        self.buf = rest
        lines = head.decode("latin1").split("\r\n")
        self.request_line = lines[0]
        key = next(
            l.split(":", 1)[1].strip()
            for l in lines
            if l.lower().startswith("sec-websocket-key:")
        )
        accept = base64.b64encode(
            hashlib.sha1((key + WS_GUID).encode()).digest()
        ).decode()
        self.conn.sendall(
            (
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Accept: {accept}\r\n"
                "\r\n"
            ).encode()
        )
        self.conn.settimeout(0.5)

    def send_json(self, obj):
        payload = json.dumps(obj).encode()
        if len(payload) < 126:
            header = struct.pack("!BB", 0x81, len(payload))
        else:
            header = struct.pack("!BBH", 0x81, 126, len(payload))
        with self.lock:
            self.conn.sendall(header + payload)

    def _read_exact(self, n):
        while len(self.buf) < n:
            try:
                chunk = self.conn.recv(65536)
            except socket.timeout:
                return None
            if not chunk:
                raise ConnectionError("member closed")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def pump(self, seconds):
        """Collect member frames for `seconds`."""
        end = time.time() + seconds
        while time.time() < end:
            try:
                header = self._read_exact(2)
            except ConnectionError:
                return
            if header is None:
                continue
            opcode = header[0] & 0x0F
            masked = bool(header[1] & 0x80)
            length = header[1] & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            mask = self._read_exact(4) if masked else None
            payload = self._read_exact(length) if length else b""
            if mask:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == 0x1:
                self.received.append(json.loads(payload.decode()))
            elif opcode == 0x8:
                return

    def types(self):
        return [m.get("type") for m in self.received]

    def close(self):
        for s in (self.conn, self.server):
            try:
                if s:
                    s.close()
            except OSError:
                pass


def wait_state(state_path, pred, timeout, label):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            st = json.loads(state_path.read_text())
        except Exception:
            st = {}
        if pred(st):
            print(f"PASS {label} ({time.time()-t0:.1f}s) state={st.get('status')}")
            return st
        time.sleep(0.2)
    raise AssertionError(f"FAIL {label}; last state={st}")


def test_ws():
    relay = MockRelay()
    tmp = Path(tempfile.mkdtemp(prefix="watcher-ws-test-"))
    config = {
        "relay_url": f"ws://127.0.0.1:{relay.port}",
        "room_id": ROOM,
        "member_id": "anggota-vm",
        "member_name": "Anggota",
        "group_name": "Tim Koding Muse",
        "heartbeat_secs": 1,
        "expiry_secs": 3,
        # Bawaan penjaga sekarang https (proxy VM); tes ini jalur WS.
        "transport": "ws",
    }
    config_path = tmp / "watcher_ws.json"
    config_path.write_text(json.dumps(config))
    state_dir = tmp / "data"
    proc = subprocess.Popen(
        [
            sys.executable,
            str(HERE / "watcher_ws.py"),
            "--config",
            str(config_path),
            "--state-dir",
            str(state_dir),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        relay.accept()
        assert "role=member" in relay.request_line, relay.request_line
        assert f"room={ROOM}" in relay.request_line, relay.request_line
        print("PASS member tersambung dengan role=member + kode pasangan")

        relay.send_json(
            {
                "type": "PRESENCE",
                "hostOnline": False,
                "groupName": "",
                "sessionId": "",
                "members": [],
                "ts": int(time.time() * 1000),
            }
        )
        relay.pump(1.0)
        st = json.loads((state_dir / "state.json").read_text())
        assert st["status"] == "mati" and st["host_online"] is False, st
        assert "READY_ACK" not in relay.types(), relay.received
        print("PASS host offline -> penjaga tetap mati, tidak ACK")

        relay.send_json(
            {
                "type": "GROUP_ONLINE",
                "groupName": "Tim Coding Muse",
                "sessionId": "sess-1",
                "seq": 1,
                "ts": int(time.time() * 1000),
            }
        )
        relay.pump(2.5)
        assert "READY_ACK" in relay.types(), relay.received
        ack = next(m for m in relay.received if m["type"] == "READY_ACK")
        assert ack["memberId"] == "anggota-vm" and ack["sessionId"] == "sess-1", ack
        assert "MEMBER_HEARTBEAT" in relay.types(), relay.received
        st = wait_state(
            state_dir / "state.json",
            lambda s: s.get("status") == "siap" and s.get("session_id") == "sess-1",
            5,
            "GROUP_ONLINE -> READY_ACK + heartbeat + state siap",
        )
        sig = json.loads((state_dir / "signal.json").read_text())
        assert sig["online"] is True and sig["session_id"] == "sess-1", sig
        print("PASS signal.json online untuk MCP")

        # Host goes silent (crash): standby must expire on its own.
        relay.pump(0.2)
        wait_state(
            state_dir / "state.json",
            lambda s: s.get("status") == "mati",
            8,
            "detak host berhenti -> siaga kedaluwarsa sendiri",
        )

        relay.received.clear()
        relay.send_json(
            {
                "type": "GROUP_ONLINE",
                "groupName": "Tim Coding Muse",
                "sessionId": "sess-2",
                "seq": 1,
                "ts": int(time.time() * 1000),
            }
        )
        relay.pump(1.5)
        assert "READY_ACK" in relay.types(), relay.received
        wait_state(
            state_dir / "state.json",
            lambda s: s.get("status") == "siap" and s.get("session_id") == "sess-2",
            5,
            "GROUP_ONLINE sesi baru -> ACK lagi",
        )

        relay.send_json(
            {
                "type": "GROUP_OFFLINE",
                "sessionId": "sess-2",
                "ts": int(time.time() * 1000),
            }
        )
        relay.pump(0.5)
        wait_state(
            state_dir / "state.json",
            lambda s: s.get("status") == "mati" and s.get("host_online") is False,
            5,
            "GROUP_OFFLINE -> siaga mati",
        )
    finally:
        proc.terminate()
        try:
            out, _ = proc.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            out, _ = proc.communicate()
        relay.close()
        if proc.returncode not in (0, -15):
            print("watcher output:", out)
    print("WS PASS")


class MockHttpsRelay(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self):
        super().__init__(("127.0.0.1", 0), _HttpsHandler)
        self.host_online = False
        self.session_id = ""
        self.posts = []
        self.commands = []
        self.acks = []
        self.command_polls = 0
        self.lock = threading.Lock()

    def kinds(self):
        with self.lock:
            return [post.get("kind") for post in self.posts]

    def ack_ids(self):
        with self.lock:
            return [ack.get("ids") for ack in self.acks]


class _HttpsHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _json(self, obj):
        body = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length) or b"{}")
        assert body.get("room") == ROOM, body
        assert body.get("memberId") == "anggota-vm", body
        assert "Mozilla" in (self.headers.get("User-Agent") or "")
        if self.path == "/commands/ack":
            with self.server.lock:
                self.server.acks.append(body)
            self._json({"ok": True})
            return
        assert self.path == "/presence/member", self.path
        with self.server.lock:
            self.server.posts.append(body)
        self._json(
            {
                "ok": True,
                "hostOnline": self.server.host_online,
                "sessionId": self.server.session_id if self.server.host_online else "",
                "groupName": "Tim Coding Muse" if self.server.host_online else "",
            }
        )

    def do_GET(self):
        if self.path.startswith("/commands?"):
            query = self.path.split("?", 1)[1]
            assert f"room={ROOM}" in query, self.path
            assert "memberId=anggota-vm" in query, self.path
            with self.server.lock:
                self.server.command_polls += 1
                commands = list(self.server.commands)
            self._json({"ok": True, "commands": commands})
            return
        assert self.path.startswith("/presence/host?"), self.path
        self._json(
            {
                "ok": True,
                "hostOnline": self.server.host_online,
                "sessionId": self.server.session_id,
                "groupName": "Tim Coding Muse",
                "members": [],
            }
        )


def wait_until(pred, timeout, label):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if pred():
            print(f"PASS {label} ({time.time()-t0:.1f}s)")
            return
        time.sleep(0.2)
    raise AssertionError(f"FAIL {label}")


def test_https():
    relay = MockHttpsRelay()
    port = relay.server_address[1]
    thread = threading.Thread(target=relay.serve_forever, daemon=True)
    thread.start()
    tmp = Path(tempfile.mkdtemp(prefix="watcher-https-test-"))
    config = {
        "relay_url": f"http://127.0.0.1:{port}",
        "room_id": ROOM,
        "member_id": "anggota-vm",
        "member_name": "Anggota",
        "group_name": "Tim Koding Muse",
        "heartbeat_secs": 0.5,
        "expiry_secs": 3,
        "transport": "https",
    }
    config_path = tmp / "watcher_ws.json"
    config_path.write_text(json.dumps(config))
    state_dir = tmp / "data"
    env = {
        k: v
        for k, v in os.environ.items()
        if k.lower() not in ("http_proxy", "https_proxy", "all_proxy")
    }
    proc = subprocess.Popen(
        [
            sys.executable,
            str(HERE / "watcher_ws.py"),
            "--config",
            str(config_path),
            "--state-dir",
            str(state_dir),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        env=env,
    )
    try:
        wait_until(lambda: "heartbeat" in relay.kinds(), 10,
                   "HTTPS: penjaga polling POST /presence/member")
        st = json.loads((state_dir / "state.json").read_text())
        assert st["status"] == "mati" and st["host_online"] is False, st
        assert "ready" not in relay.kinds(), relay.posts
        print("PASS HTTPS host offline -> tetap mati, tidak ACK")

        relay.host_online = True
        relay.session_id = "sess-https-1"
        wait_state(
            state_dir / "state.json",
            lambda s: s.get("status") == "siap"
            and s.get("session_id") == "sess-https-1",
            10,
            "HTTPS host online -> state siap",
        )
        wait_until(lambda: relay.kinds().count("ready") == 1, 5,
                   "HTTPS READY_ACK terkirim sekali untuk sesi ini")
        sig = json.loads((state_dir / "signal.json").read_text())
        assert sig["online"] is True and sig["session_id"] == "sess-https-1", sig
        print("PASS HTTPS signal.json online untuk MCP")
        time.sleep(1.6)
        assert relay.kinds().count("ready") == 1, relay.posts
        assert relay.kinds().count("heartbeat") >= 3, relay.posts
        print("PASS HTTPS heartbeat berkala tanpa ACK berulang")

        # Command outbox: relay menitipkan satu perintah; penjaga
        # harus menulisnya sekali ke inbox.jsonl lalu meng-ACK.
        # Relay sengaja terus mengembalikan perintah yang sama
        # (simulasi ACK hilang) -> poll berikutnya tidak boleh
        # menduplikasi inbox, tapi harus ACK lagi.
        relay.commands = [
            {"id": "cmd-1", "text": "halo grup, cek status",
             "createdAtMs": 1234567890}
        ]
        inbox_path = state_dir / "inbox.jsonl"
        wait_until(
            lambda: inbox_path.exists()
            and len(inbox_path.read_text().strip().splitlines()) == 1,
            10,
            "HTTPS perintah masuk -> inbox.jsonl satu baris",
        )
        entry = json.loads(inbox_path.read_text().strip())
        assert entry["id"] == "cmd-1", entry
        assert entry["text"] == "halo grup, cek status", entry
        assert entry["createdAtMs"] == 1234567890, entry
        assert isinstance(entry["received_at"], float), entry
        wait_until(lambda: ["cmd-1"] in relay.ack_ids(), 5,
                   "HTTPS perintah di-ACK ke relay")
        wait_state(
            state_dir / "state.json",
            lambda s: s.get("inbox_count") == 1,
            5,
            "HTTPS state.json inbox_count=1",
        )
        polls_before = relay.command_polls
        time.sleep(1.8)  # beberapa siklus poll ulang perintah sama
        assert relay.command_polls > polls_before, relay.command_polls
        lines = inbox_path.read_text().strip().splitlines()
        assert len(lines) == 1, lines
        assert relay.ack_ids().count(["cmd-1"]) >= 2, relay.acks
        print("PASS HTTPS poll ulang perintah sama -> inbox tetap "
              "satu (dedupe), ACK dikirim lagi")
        relay.commands = []

        # MCP list_commands membaca inbox yang sama.
        mcp_env = dict(env, WATCHER_STATE_DIR=str(state_dir))
        mcp = subprocess.run(
            [sys.executable, str(HERE / "mcp_server.py")],
            input="\n".join([
                json.dumps({"jsonrpc": "2.0", "id": 1,
                            "method": "initialize", "params": {}}),
                json.dumps({"jsonrpc": "2.0", "id": 2,
                            "method": "tools/list"}),
                json.dumps({"jsonrpc": "2.0", "id": 3,
                            "method": "tools/call",
                            "params": {"name": "list_commands",
                                       "arguments": {}}}),
            ]) + "\n",
            capture_output=True, text=True, env=mcp_env, timeout=10,
            cwd=str(HERE),
        )
        replies = [json.loads(l) for l in mcp.stdout.splitlines() if l]
        tool_names = [t["name"] for t in replies[1]["result"]["tools"]]
        assert "list_commands" in tool_names, tool_names
        payload = json.loads(
            replies[2]["result"]["content"][0]["text"])
        assert payload["count"] == 1, payload
        assert payload["commands"][0]["id"] == "cmd-1", payload
        assert payload["commands"][0]["text"] == "halo grup, cek status"
        print("PASS MCP list_commands mengembalikan inbox")

        relay.host_online = False
        wait_state(
            state_dir / "state.json",
            lambda s: s.get("status") == "mati" and s.get("host_online") is False,
            10,
            "HTTPS host offline -> siaga mati",
        )

        relay.host_online = True
        relay.session_id = "sess-https-2"
        wait_state(
            state_dir / "state.json",
            lambda s: s.get("status") == "siap"
            and s.get("session_id") == "sess-https-2",
            10,
            "HTTPS sesi baru -> siap lagi",
        )
        wait_until(lambda: relay.kinds().count("ready") == 2, 5,
                   "HTTPS READY_ACK lagi untuk sesi baru")
    finally:
        proc.terminate()
        try:
            out, _ = proc.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            out, _ = proc.communicate()
        if proc.returncode not in (0, -15):
            print("watcher output:", out)
    assert "offline" in relay.kinds(), relay.posts
    print("PASS HTTPS berhenti -> POST offline terkirim")
    relay.shutdown()
    print("HTTPS PASS")


def main():
    test_ws()
    test_https()
    print("ALL PASS")


if __name__ == "__main__":
    main()
