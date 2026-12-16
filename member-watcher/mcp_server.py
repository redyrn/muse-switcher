"""Minimal stdio MCP server for the Grup Online member watcher.

Exposes three tools to the Muse in this VM:
- group_status: is the group online, am I in standby, since when?
- ack_ready:    record that this member acknowledges readiness.
- list_commands: last group commands delivered to data/inbox.jsonl.

JSON-RPC 2.0 over stdin/stdout, one message per line, stdlib only.
"""
import json
import sys

from common import INBOX, SIGNAL, STATE, log_event, now, read_json

TOOLS = [
    {
        "name": "group_status",
        "description": "Status grup: online atau tidak, status siaga "
                       "anggota ini, sesi grup, dan umur detak terakhir.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "ack_ready",
        "description": "Catat pengakuan siap anggota ini untuk sesi "
                       "grup yang sedang online.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "list_commands",
        "description": "Perintah grup terakhir yang masuk ke kotak "
                       "masuk anggota ini (data/inbox.jsonl), "
                       "bawaan 20 terakhir.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1,
                          "maximum": 100, "default": 20},
            },
        },
    },
]


def group_status() -> dict:
    sig = read_json(SIGNAL)
    st = read_json(STATE)
    t = now()
    return {
        "group_id": sig.get("group_id") if sig else None,
        # Host heartbeat is every 15s; expiry is 45s (blueprint), same
        # window the relay and watcher_ws use.
        "group_online": bool(sig and sig.get("online")
                             and t - sig.get("heartbeat_at", 0) <= 45),
        "session_id": sig.get("session_id") if sig else None,
        "member_status": st.get("status") if st else "unknown",
        "member_ack_at": st.get("ack_at") if st else None,
        "heartbeat_age_s": round(t - sig["heartbeat_at"], 1) if sig else None,
    }


def list_commands(limit: int = 20) -> dict:
    try:
        limit = int(limit)
    except (TypeError, ValueError):
        limit = 20
    limit = max(1, min(limit, 100))
    entries = []
    try:
        lines = INBOX.read_text(encoding="utf-8").splitlines()
    except OSError:
        lines = []
    for line in lines:
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(rec, dict):
            entries.append(rec)
    return {"commands": entries[-limit:], "count": len(entries)}


def handle(msg: dict):
    method = msg.get("method")
    mid = msg.get("id")
    if method == "initialize":
        return {"jsonrpc": "2.0", "id": mid, "result": {
            "protocolVersion": msg.get("params", {}).get(
                "protocolVersion", "2024-11-05"),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "grup-online-member",
                           "version": "1.0.0"},
        }}
    if method == "ping":
        return {"jsonrpc": "2.0", "id": mid, "result": {}}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": mid, "result": {"tools": TOOLS}}
    if method == "tools/call":
        name = msg.get("params", {}).get("name")
        if name == "group_status":
            payload = group_status()
        elif name == "ack_ready":
            payload = group_status()
            log_event("mcp_ack_ready", session=payload["session_id"],
                      group_online=payload["group_online"])
            payload = {"acknowledged": payload["group_online"], **payload}
        elif name == "list_commands":
            args = msg.get("params", {}).get("arguments") or {}
            payload = list_commands(args.get("limit", 20))
        else:
            return {"jsonrpc": "2.0", "id": mid, "error": {
                "code": -32602, "message": f"unknown tool {name}"}}
        return {"jsonrpc": "2.0", "id": mid, "result": {
            "content": [{"type": "text",
                         "text": json.dumps(payload, indent=2)}],
            "isError": False,
        }}
    if mid is None:
        return None  # notification, no reply
    return {"jsonrpc": "2.0", "id": mid, "error": {
        "code": -32601, "message": f"unknown method {method}"}}


def main() -> int:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            resp = handle(json.loads(line))
        except Exception as exc:  # keep server alive on bad input
            resp = {"jsonrpc": "2.0", "id": None, "error": {
                "code": -32700, "message": str(exc)}}
        if resp is not None:
            print(json.dumps(resp), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
