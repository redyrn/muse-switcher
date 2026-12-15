#!/usr/bin/env bash
# Pasang penjaga anggota Grup Online di VM ini. Idempotent: aman
# dijalankan ulang (config + unit ditulis ulang, service di-restart).
#
# Cara pakai:
#   ./install.sh <kode-pasangan> <nama-anggota> [member-id]
# atau lewat environment:
#   PAIRING_CODE=... MEMBER_NAME=... ./install.sh
#
# Opsional: MEMBER_ID, RELAY_URL (bawaan wss://grup.redy.web.id),
# GROUP_NAME (bawaan "Tim Koding Muse"), TRANSPORT (bawaan https;
# auto/ws juga bisa). Kode pasangan tidak pernah dicetak ke layar.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PAIRING_CODE="${1:-${PAIRING_CODE:-}}"
MEMBER_NAME="${2:-${MEMBER_NAME:-}}"
MEMBER_ID="${3:-${MEMBER_ID:-}}"
RELAY_URL="${RELAY_URL:-wss://grup.redy.web.id}"
GROUP_NAME="${GROUP_NAME:-Tim Koding Muse}"
TRANSPORT="${TRANSPORT:-https}"
PYTHON_BIN="$(command -v python3 || true)"

if [ -z "$PYTHON_BIN" ]; then
  echo "python3 tidak ditemukan; penjaga butuh Python 3 (stdlib saja)." >&2
  exit 1
fi
if [ -z "$PAIRING_CODE" ] || [ -z "$MEMBER_NAME" ]; then
  echo "Cara pakai: ./install.sh <kode-pasangan> <nama-anggota> [member-id]" >&2
  echo "Kode pasangan ada di panel Grup Online Muse Switcher." >&2
  exit 2
fi
if [ "${#PAIRING_CODE}" -lt 32 ]; then
  echo "Kode pasangan terlalu pendek (minimal 32 karakter)." >&2
  echo "Salin persis dari panel Grup Online, tanpa spasi." >&2
  exit 2
fi
if [ -z "$MEMBER_ID" ]; then
  MEMBER_ID="$(printf '%s' "$MEMBER_NAME" | tr '[:upper:]' '[:lower:]' \
    | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//')-vm"
fi

# --- Config (chmod 600: berisi kode pasangan = rahasia bersama) ---
PAIRING_CODE="$PAIRING_CODE" MEMBER_NAME="$MEMBER_NAME" \
MEMBER_ID="$MEMBER_ID" RELAY_URL="$RELAY_URL" \
GROUP_NAME="$GROUP_NAME" TRANSPORT="$TRANSPORT" \
"$PYTHON_BIN" - "$HERE/watcher_ws.json" <<'PY'
import json, os, sys
config = {
    "relay_url": os.environ["RELAY_URL"],
    "room_id": os.environ["PAIRING_CODE"],
    "member_id": os.environ["MEMBER_ID"],
    "member_name": os.environ["MEMBER_NAME"],
    "group_name": os.environ["GROUP_NAME"],
    "heartbeat_secs": 15,
    "expiry_secs": 45,
    "transport": os.environ["TRANSPORT"],
}
path = sys.argv[1]
with open(path, "w", encoding="utf-8") as f:
    json.dump(config, f, indent=2)
    f.write("\n")
os.chmod(path, 0o600)
PY
echo "Config ditulis: $HERE/watcher_ws.json (chmod 600)"
echo "Anggota: $MEMBER_NAME ($MEMBER_ID), grup: $GROUP_NAME, transport: $TRANSPORT"

# --- Proxy env: VM anggota keluar lewat proxy; service systemd tidak
# mewarisi environment shell, jadi tangkap sekarang ke file chmod 600.
PROXY_ENV="$HERE/proxy.env"
: > "$PROXY_ENV"
chmod 600 "$PROXY_ENV"
for var in https_proxy HTTPS_PROXY http_proxy HTTP_PROXY \
           all_proxy ALL_PROXY no_proxy NO_PROXY SSL_CERT_FILE; do
  value="${!var:-}"
  if [ -n "$value" ]; then
    printf '%s=%s\n' "$var" "$value" >> "$PROXY_ENV"
  fi
done
if [ -s "$PROXY_ENV" ]; then
  echo "Environment proxy ditangkap ke proxy.env (chmod 600)."
else
  echo "Tidak ada environment proxy; proxy.env kosong."
fi

mkdir -p "$HERE/data"

# --- Jalankan: systemd bila tersedia, kalau tidak nohup ---
UNIT_NAME="grup-online-watcher.service"
started_via=""

write_unit() {
  # $1 = path file unit, $2 = target Install (WantedBy)
  cat > "$1" <<EOF
[Unit]
Description=Grup Online - penjaga anggota $MEMBER_NAME tersambung ke relay
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$HERE
EnvironmentFile=-$PROXY_ENV
ExecStart=$PYTHON_BIN $HERE/watcher_ws.py --config $HERE/watcher_ws.json
Restart=on-failure
RestartSec=3
TimeoutStopSec=5
KillMode=control-group

[Install]
WantedBy=$2
EOF
}

if command -v systemctl >/dev/null 2>&1 \
   && [ "$(ps -p 1 -o comm= 2>/dev/null | tr -d ' ')" = "systemd" ]; then
  if [ -w /etc/systemd/system ] || [ "$(id -u)" = "0" ]; then
    write_unit "/etc/systemd/system/$UNIT_NAME" "multi-user.target"
    systemctl daemon-reload
    systemctl enable "$UNIT_NAME" >/dev/null
    systemctl restart "$UNIT_NAME"
    started_via="systemd (system): $UNIT_NAME"
  elif systemctl --user show-environment >/dev/null 2>&1; then
    mkdir -p "$HOME/.config/systemd/user"
    write_unit "$HOME/.config/systemd/user/$UNIT_NAME" "default.target"
    systemctl --user daemon-reload
    systemctl --user enable "$UNIT_NAME" >/dev/null
    systemctl --user restart "$UNIT_NAME"
    # Supaya tetap jalan setelah logout (best effort).
    loginctl enable-linger "$(id -un)" >/dev/null 2>&1 || true
    started_via="systemd (user): $UNIT_NAME"
  fi
fi

if [ -z "$started_via" ]; then
  # Fallback tanpa systemd: hentikan proses lama dari pid file, lalu nohup.
  if [ -f "$HERE/watcher.pid" ]; then
    old_pid="$(cat "$HERE/watcher.pid" 2>/dev/null || true)"
    if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
      kill "$old_pid" 2>/dev/null || true
      sleep 1
    fi
  fi
  set -a
  # shellcheck disable=SC1090
  [ -s "$PROXY_ENV" ] && . "$PROXY_ENV"
  set +a
  nohup "$PYTHON_BIN" "$HERE/watcher_ws.py" \
    --config "$HERE/watcher_ws.json" >> "$HERE/watcher.out" 2>&1 &
  echo $! > "$HERE/watcher.pid"
  started_via="nohup (pid $(cat "$HERE/watcher.pid")); catatan: tidak otomatis hidup lagi setelah VM restart, jalankan ./install.sh lagi"
fi
echo "Penjaga dijalankan via $started_via"

# --- Verifikasi awal ---
sleep 5
echo "--- data/state.json ---"
if [ -f "$HERE/data/state.json" ]; then
  cat "$HERE/data/state.json"
  echo
  echo "Baca hasilnya:"
  echo "- status \"siap\" + host_online true  = grup online, anggota ini siap."
  echo "- status \"mati\" + relay_connected true = tersambung ke relay,"
  echo "  menunggu Muse Switcher dibuka + Grup Online dinyalakan."
  echo "- relay_connected false = belum tersambung; cek data/events.log."
else
  echo "state.json belum ada; cek log service / watcher.out."
fi
