#!/usr/bin/env bash
# Pemulihan mandiri penjaga anggota Grup Online. Idempotent: aman
# dijalankan berulang dari timer systemd user / cron (@reboot +
# tiap 5 menit, dipasang install.sh).
#
# Cara kerja:
# - Sehat bila data/state.json segar (updated_at <= 120 detik) dan
#   proses nohup (bila ada pid file) masih hidup. Sehat -> keluar 0
#   tanpa menyentuh apa pun.
# - Tidak sehat -> hidupkan lagi penjaga dari watcher_ws.json yang
#   sudah ada (tanpa argumen kode pasangan): systemd system bila
#   folder unit bisa ditulis, kalau tidak systemd --user (unit di
#   $HOME/.config/systemd/user, ikut persisten bersama home saat VM
#   diganti), terakhir nohup + pid file.
# - proxy.env hanya diperbarui bila environment saat ini memang
#   membawa variabel proxy; dari cron/timer yang environment-nya
#   kosong, proxy.env lama dipertahankan (jangan ditimpa kosong,
#   proxy VM bisa sudah berputar kredensialnya dan file inilah
#   salinan terakhir yang diketahui penjaga).
# - Semua kejadian dicatat bertimestamp ke data/selfheal.log.
#   Nilai proxy dan kode pasangan tidak pernah dicetak.
#
# Override untuk tes/kebutuhan khusus: HOME, WATCHER_STATE_DIR,
# WATCHER_CONFIG, WATCHER_SYSTEM_UNIT_DIR, SELFHEAL_STALE_SECS,
# PYTHON_BIN. systemctl/crontab/loginctl dicari lewat PATH.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_DIR="${WATCHER_STATE_DIR:-${SPIKE_DIR:-$HERE/data}}"
CONFIG="${WATCHER_CONFIG:-$HERE/watcher_ws.json}"
PROXY_ENV="$HERE/proxy.env"
PID_FILE="$HERE/watcher.pid"
LOG_FILE="$STATE_DIR/selfheal.log"
UNIT_NAME="grup-online-watcher.service"
SYSTEM_UNIT_DIR="${WATCHER_SYSTEM_UNIT_DIR:-/etc/systemd/system}"
STALE_SECS="${SELFHEAL_STALE_SECS:-120}"
case "$STALE_SECS" in ''|*[!0-9]*) STALE_SECS=120 ;; esac
PYTHON_BIN="${PYTHON_BIN:-$(command -v python3 || true)}"

mkdir -p "$STATE_DIR" 2>/dev/null || true

log() {
  local line
  line="$(date '+%Y-%m-%dT%H:%M:%S%z' 2>/dev/null || date) $*"
  printf '%s\n' "$line"
  printf '%s\n' "$line" >> "$LOG_FILE" 2>/dev/null || true
}

# --- Cek kesehatan: umur updated_at state.json (detik) ---
state_age() {
  [ -n "$PYTHON_BIN" ] || return 1
  "$PYTHON_BIN" - "$STATE_DIR/state.json" <<'PY' 2>/dev/null
import json, sys, time
try:
    with open(sys.argv[1], encoding="utf-8") as f:
        updated = float(json.load(f)["updated_at"])
except Exception:
    sys.exit(1)
print(int(time.time() - updated))
PY
}

systemd_unit_active() {
  command -v systemctl >/dev/null 2>&1 || return 1
  systemctl is-active --quiet "$UNIT_NAME" 2>/dev/null && return 0
  systemctl --user is-active --quiet "$UNIT_NAME" 2>/dev/null && return 0
  return 1
}

AGE="$(state_age || true)"
healthy=0
reason=""
if [ -n "$AGE" ] && [ "$AGE" -le "$STALE_SECS" ]; then
  healthy=1
  reason="state.json segar (umur ${AGE}s)"
  # Pid file ada tapi prosesnya mati = penjaga nohup tumbang,
  # kecuali systemd yang menjalankannya (pid file sisa lama).
  if [ -f "$PID_FILE" ]; then
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    case "$pid" in ''|*[!0-9]*) pid="" ;; esac
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
      if systemd_unit_active; then
        rm -f "$PID_FILE"
      else
        healthy=0
        reason="proses penjaga (pid $pid) mati, state.json umur ${AGE}s"
      fi
    fi
  fi
elif [ -n "$AGE" ]; then
  reason="state.json basi (umur ${AGE}s > ${STALE_SECS}s)"
else
  reason="state.json tidak ada / tidak terbaca"
fi

if [ "$healthy" = "1" ]; then
  log "sehat: $reason; tidak ada tindakan"
  exit 0
fi

log "tidak sehat: $reason; mencoba menghidupkan lagi penjaga"

if [ ! -f "$CONFIG" ]; then
  log "gagal: $CONFIG tidak ada; jalankan ./install.sh dulu dengan kode pasangan"
  exit 1
fi
if [ -z "$PYTHON_BIN" ]; then
  log "gagal: python3 tidak ditemukan"
  exit 1
fi

# --- Perbarui proxy.env hanya bila env saat ini membawa proxy ---
refresh_proxy_env() {
  local var value found=0 tmp
  for var in https_proxy HTTPS_PROXY http_proxy HTTP_PROXY \
             all_proxy ALL_PROXY no_proxy NO_PROXY SSL_CERT_FILE; do
    if [ -n "${!var:-}" ]; then found=1; break; fi
  done
  if [ "$found" = "0" ]; then
    log "proxy.env dipertahankan (environment saat ini tanpa proxy)"
    return 0
  fi
  tmp="$PROXY_ENV.tmp.$$"
  : > "$tmp" || return 1
  chmod 600 "$tmp" 2>/dev/null || true
  for var in https_proxy HTTPS_PROXY http_proxy HTTP_PROXY \
             all_proxy ALL_PROXY no_proxy NO_PROXY SSL_CERT_FILE; do
    value="${!var:-}"
    if [ -n "$value" ]; then
      printf '%s=%s\n' "$var" "$value" >> "$tmp"
    fi
  done
  mv "$tmp" "$PROXY_ENV" && chmod 600 "$PROXY_ENV" 2>/dev/null
  log "proxy.env diperbarui dari environment saat ini"
}
refresh_proxy_env || log "peringatan: gagal memperbarui proxy.env"

# Nama anggota untuk deskripsi unit; hanya nama yang dibaca dari
# config, kode pasangan tidak pernah dicetak.
MEMBER_NAME="$("$PYTHON_BIN" - "$CONFIG" <<'PY' 2>/dev/null || true
import json, sys
try:
    with open(sys.argv[1], encoding="utf-8") as f:
        cfg = json.load(f)
    name = str(cfg.get("member_name") or cfg.get("member_id") or "anggota")
except Exception:
    name = "anggota"
print(" ".join(name.split())[:80] or "anggota")
PY
)"
[ -n "$MEMBER_NAME" ] || MEMBER_NAME="anggota"

write_unit() {
  # $1 = path file unit, $2 = target Install (WantedBy)
  cat > "$1" <<EOF
[Unit]
Description=Grup Online - penjaga anggota $MEMBER_NAME tersambung ke relay
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$HERE
Environment=WATCHER_STATE_DIR=$STATE_DIR
EnvironmentFile=-$PROXY_ENV
ExecStart=$PYTHON_BIN $HERE/watcher_ws.py --config $CONFIG
Restart=on-failure
RestartSec=3
TimeoutStopSec=5
KillMode=control-group

[Install]
WantedBy=$2
EOF
}

# --- 1) systemd system (bila folder unit ada dan bisa ditulis) ---
if command -v systemctl >/dev/null 2>&1 \
   && [ -d "$SYSTEM_UNIT_DIR" ] && [ -w "$SYSTEM_UNIT_DIR" ]; then
  if write_unit "$SYSTEM_UNIT_DIR/$UNIT_NAME" "multi-user.target" \
     && systemctl daemon-reload \
     && systemctl enable "$UNIT_NAME" >/dev/null \
     && systemctl restart "$UNIT_NAME"; then
    rm -f "$PID_FILE"
    log "hidup lagi via systemd system: $UNIT_NAME"
    exit 0
  fi
  log "systemd system gagal; coba systemd user"
fi

# --- 2) systemd user (unit persisten di home) ---
if [ -n "${HOME:-}" ] && mkdir -p "$HOME/.config/systemd/user" 2>/dev/null; then
  USER_UNIT="$HOME/.config/systemd/user/$UNIT_NAME"
  if write_unit "$USER_UNIT" "default.target"; then
    # Symlink enable manual supaya unit tetap aktif setelah VM
    # diganti walau `systemctl --user enable` belum pernah sukses.
    mkdir -p "$HOME/.config/systemd/user/default.target.wants" 2>/dev/null || true
    ln -sf "../$UNIT_NAME" \
      "$HOME/.config/systemd/user/default.target.wants/$UNIT_NAME" \
      2>/dev/null || true
    if command -v systemctl >/dev/null 2>&1; then
      if systemctl --user daemon-reload \
         && systemctl --user enable "$UNIT_NAME" >/dev/null \
         && systemctl --user restart "$UNIT_NAME"; then
        if command -v loginctl >/dev/null 2>&1; then
          loginctl enable-linger "$(id -un 2>/dev/null || echo "${USER:-}")" \
            >/dev/null 2>&1 || true
        fi
        rm -f "$PID_FILE"
        log "hidup lagi via systemd user: $UNIT_NAME"
        exit 0
      fi
      log "systemd user gagal; coba nohup"
    fi
  fi
fi

# --- 3) nohup + pid file ---
if [ -f "$PID_FILE" ]; then
  old_pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  case "$old_pid" in ''|*[!0-9]*) old_pid="" ;; esac
  if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
    # Proses hidup tapi state basi = macet; hentikan dulu.
    kill "$old_pid" 2>/dev/null || true
    for _ in 1 2 3; do
      kill -0 "$old_pid" 2>/dev/null || break
      sleep 1
    done
    kill -9 "$old_pid" 2>/dev/null || true
  fi
fi
export WATCHER_STATE_DIR="$STATE_DIR"
set -a
# shellcheck disable=SC1090
[ -s "$PROXY_ENV" ] && . "$PROXY_ENV" 2>/dev/null
set +a
nohup "$PYTHON_BIN" "$HERE/watcher_ws.py" --config "$CONFIG" \
  >> "$HERE/watcher.out" 2>&1 &
new_pid=$!
printf '%s\n' "$new_pid" > "$PID_FILE"
sleep 1
if kill -0 "$new_pid" 2>/dev/null; then
  log "hidup lagi via nohup (pid $new_pid)"
  exit 0
fi
log "gagal: penjaga nohup langsung mati; cek watcher.out / data/events.log"
exit 1
