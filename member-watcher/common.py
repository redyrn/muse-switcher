"""Shared helpers for the Grup Online member watcher.

watcher_ws.py writes data/signal.json (group presence from the
relay) and data/state.json (this member's readiness); mcp_server.py
reads both. Paths can be moved with $WATCHER_STATE_DIR.
"""
import json
import os
import time
from pathlib import Path

BASE = Path(os.environ.get("WATCHER_STATE_DIR")
            or os.environ.get("SPIKE_DIR")
            or Path(__file__).parent / "data")
SIGNAL = BASE / "signal.json"   # written by watcher (relay presence)
STATE = BASE / "state.json"     # written by watcher (this VM member)
EVENTS = BASE / "events.log"    # append-only jsonl audit trail
INBOX = BASE / "inbox.jsonl"    # group commands delivered to this member


def now() -> float:
    return time.time()


def write_json(path: Path, obj: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, indent=2), encoding="utf-8")
    tmp.replace(path)


def read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def log_event(kind: str, **fields) -> None:
    EVENTS.parent.mkdir(parents=True, exist_ok=True)
    rec = {"t": now(), "kind": kind, **fields}
    with EVENTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps(rec) + "\n")
