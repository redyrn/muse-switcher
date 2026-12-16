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
#
# Setelah penjaga jalan, installer juga memasang pemulihan tahan
# lama: timer systemd user grup-online-selfheal (1 menit setelah
# boot, lalu tiap 5 menit) + baris cron fallback (@reboot, */5)
# yang menjalankan selfheal.sh, supaya penjaga hidup lagi sendiri
# setelah VM restart/diganti tanpa perlu kode pasangan lagi.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PAIRING_CODE="${1:-${PAIRING_CODE:-}}"
MEMBER_NAME="${2:-${MEMBER_NAME:-}}"
MEMBER_ID="${3:-${MEMBER_ID:-}}"
RELAY_URL="${RELAY_URL:-wss://grup.redy.web.id}"
GROUP_NAME="${GROUP_NAME:-Tim Koding Muse}"
TRANSPORT="${TRANSPORT:-https}"
PYTHON_BIN="$(command -v python3 || true)"
# Override untuk tes: folder unit systemd system + lama tunggu
# verifikasi. systemctl/crontab/loginctl dicari lewat PATH.
SYSTEM_UNIT_DIR="${WATCHER_SYSTEM_UNIT_DIR:-/etc/systemd/system}"
VERIFY_SLEEP_SECS="${INSTALL_VERIFY_SLEEP_SECS:-5}"
case "$VERIFY_SLEEP_SECS" in ''|*[!0-9]*) VERIFY_SLEEP_SECS=5 ;; esac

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
  if [ -d "$SYSTEM_UNIT_DIR" ] && [ -w "$SYSTEM_UNIT_DIR" ]; then
    write_unit "$SYSTEM_UNIT_DIR/$UNIT_NAME" "multi-user.target"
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
  started_via="nohup (pid $(cat "$HERE/watcher.pid")); pemulihan setelah VM restart ditangani timer/cron self-heal di bawah"
fi
echo "Penjaga dijalankan via $started_via"

# --- Pemulihan tahan lama: timer systemd user + cron fallback ---
# Keduanya menjalankan selfheal.sh (cek state.json, hidupkan lagi
# penjaga dari config yang ada). Unit user tinggal di home, jadi
# ikut persisten saat VM diganti; cron jadi cadangan bila timer
# user tidak jalan. Semua best-effort: gagal di sini tidak
# menggagalkan pemasangan penjaga yang sudah jalan.
chmod +x "$HERE/selfheal.sh" 2>/dev/null || true
if [ -n "${HOME:-}" ] && mkdir -p "$HOME/.config/systemd/user" 2>/dev/null; then
  cat > "$HOME/.config/systemd/user/grup-online-selfheal.service" <<EOF
[Unit]
Description=Grup Online - periksa dan hidupkan lagi penjaga anggota $MEMBER_NAME
After=network-online.target

[Service]
Type=oneshot
WorkingDirectory=$HERE
Environment=WATCHER_STATE_DIR=$HERE/data
EnvironmentFile=-$PROXY_ENV
ExecStart=/bin/bash $HERE/selfheal.sh
EOF
  cat > "$HOME/.config/systemd/user/grup-online-selfheal.timer" <<EOF
[Unit]
Description=Grup Online - jadwal self-heal penjaga anggota $MEMBER_NAME

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min
Unit=grup-online-selfheal.service
Persistent=true

[Install]
WantedBy=timers.target
EOF
  echo "Timer self-heal ditulis: $HOME/.config/systemd/user/grup-online-selfheal.timer"
  # Symlink enable manual supaya timer tetap aktif setelah VM
  # diganti walau systemctl --user belum bisa dihubungi sekarang.
  mkdir -p "$HOME/.config/systemd/user/timers.target.wants" 2>/dev/null || true
  ln -sf ../grup-online-selfheal.timer \
    "$HOME/.config/systemd/user/timers.target.wants/grup-online-selfheal.timer" \
    2>/dev/null || true
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user daemon-reload >/dev/null 2>&1 || true
    if systemctl --user enable --now grup-online-selfheal.timer \
         >/dev/null 2>&1; then
      echo "Timer self-heal aktif (boot+1mnt, lalu tiap 5mnt)."
    else
      echo "Timer self-heal belum bisa diaktifkan sekarang;"
      echo "unitnya sudah di home dan aktif saat user manager jalan."
    fi
  fi
  # Supaya timer tetap jalan setelah logout (best effort).
  if command -v loginctl >/dev/null 2>&1; then
    loginctl enable-linger "$(id -un 2>/dev/null || echo "${USER:-}")" \
      >/dev/null 2>&1 || true
  fi
else
  echo "HOME tidak bisa ditulis; lewati timer self-heal systemd user."
fi

if command -v crontab >/dev/null 2>&1; then
  CRON_MARKER="# grup-online-selfheal"
  current_cron="$(crontab -l 2>/dev/null || true)"
  # Buang baris self-heal lama (dedupe + path lama), pertahankan
  # baris cron lain milik pengguna.
  filtered_cron="$(printf '%s\n' "$current_cron" \
    | grep -vF "$CRON_MARKER" || true)"
  if {
    if [ -n "$filtered_cron" ]; then
      printf '%s\n' "$filtered_cron"
    fi
    printf '@reboot /bin/bash "%s" >> "%s" 2>&1 %s\n' \
      "$HERE/selfheal.sh" "$HERE/data/selfheal-cron.log" "$CRON_MARKER"
    printf '*/5 * * * * /bin/bash "%s" >> "%s" 2>&1 %s\n' \
      "$HERE/selfheal.sh" "$HERE/data/selfheal-cron.log" "$CRON_MARKER"
  } | crontab -; then
    echo "Cron fallback self-heal terpasang (@reboot + tiap 5mnt)."
  else
    echo "Cron fallback gagal dipasang (tidak fatal; timer tetap ada)."
  fi
else
  echo "crontab tidak tersedia; lewati cron fallback self-heal."
fi

# --- Verifikasi awal ---
sleep "$VERIFY_SLEEP_SECS"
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
