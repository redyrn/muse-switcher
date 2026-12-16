#!/usr/bin/env bash
# Tes selfheal.sh + pemasangan pemulihan di install.sh.
# Semua di folder temp: HOME palsu, systemctl/crontab/loginctl
# stub lewat PATH, config + kode pasangan palsu. Tidak menyentuh
# config/proxy/state asli di folder ini.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/selfheal-test-XXXXXX")"
PIDS_TO_KILL=()

cleanup() {
  local pid
  for pid in "${PIDS_TO_KILL[@]:-}"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  done
  rm -rf "$TMP"
}
trap cleanup EXIT

fail() { echo "FAIL $*" >&2; exit 1; }
pass() { echo "PASS $*"; }

# --- Stub systemctl / crontab / loginctl ---
STUB_BIN="$TMP/bin"
mkdir -p "$STUB_BIN"
export SYSTEMCTL_LOG="$TMP/systemctl.log"
export CRON_STUB_FILE="$TMP/crontab.txt"

cat > "$STUB_BIN/systemctl" <<'EOF'
#!/usr/bin/env bash
echo "systemctl $*" >> "$SYSTEMCTL_LOG"
if [ "${SYSTEMCTL_STUB_FAIL:-0}" = "1" ]; then exit 1; fi
exit 0
EOF
cat > "$STUB_BIN/loginctl" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat > "$STUB_BIN/crontab" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  -l) [ -f "$CRON_STUB_FILE" ] && cat "$CRON_STUB_FILE" || exit 1 ;;
  -)  cat > "$CRON_STUB_FILE" ;;
  *)  exit 1 ;;
esac
EOF
chmod +x "$STUB_BIN/systemctl" "$STUB_BIN/loginctl" "$STUB_BIN/crontab"

# Environment bersih: tanpa proxy warisan shell ini.
run_clean() {
  env -u https_proxy -u HTTPS_PROXY -u http_proxy -u HTTP_PROXY \
      -u all_proxy -u ALL_PROXY -u no_proxy -u NO_PROXY \
      -u SSL_CERT_FILE "$@"
}

# --- Folder penjaga palsu (salinan skrip + watcher dummy) ---
make_fake_watcher() {
  local dir="$1"
  mkdir -p "$dir/data"
  cp "$HERE/selfheal.sh" "$HERE/install.sh" "$dir/"
  chmod +x "$dir/selfheal.sh" "$dir/install.sh"
  cat > "$dir/watcher_ws.py" <<'EOF'
import json, os, sys, time
state_dir = os.environ.get("WATCHER_STATE_DIR") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "data")
os.makedirs(state_dir, exist_ok=True)
with open(os.path.join(state_dir, "state.json"), "w") as f:
    json.dump({"status": "mati", "updated_at": time.time()}, f)
while True:
    time.sleep(60)
EOF
  cat > "$dir/watcher_ws.json" <<'EOF'
{"relay_url": "wss://grup.example.invalid",
 "room_id": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
 "member_id": "tes-vm", "member_name": "TesAnggota",
 "group_name": "Tim Koding Muse", "heartbeat_secs": 15,
 "expiry_secs": 45, "transport": "https"}
EOF
}

write_state() {
  # $1 = folder data, $2 = umur updated_at dalam detik
  python3 - "$1/state.json" "$2" <<'EOF'
import json, sys, time
with open(sys.argv[1], "w") as f:
    json.dump({"status": "mati",
               "updated_at": time.time() - float(sys.argv[2])}, f)
EOF
}

WATCHER_DIR="$TMP/watcher"
make_fake_watcher "$WATCHER_DIR"
FAKE_HOME="$TMP/home"
mkdir -p "$FAKE_HOME"
BASE_ENV=(
  "PATH=$STUB_BIN:$PATH"
  "HOME=$FAKE_HOME"
  "WATCHER_STATE_DIR=$WATCHER_DIR/data"
  "WATCHER_SYSTEM_UNIT_DIR=$TMP/tidak-ada-system-unit"
)

# --- 1) State segar -> sehat, tidak menyentuh systemctl ---
write_state "$WATCHER_DIR/data" 5
: > "$SYSTEMCTL_LOG"
run_clean env "${BASE_ENV[@]}" bash "$WATCHER_DIR/selfheal.sh" \
  > "$TMP/out1.txt" 2>&1 || fail "selfheal state segar exit nonzero"
grep -q "sehat" "$TMP/out1.txt" || fail "log sehat tidak ada"
[ ! -s "$SYSTEMCTL_LOG" ] \
  || fail "state segar tapi systemctl dipanggil: $(cat "$SYSTEMCTL_LOG")"
[ ! -f "$WATCHER_DIR/watcher.pid" ] \
  || fail "state segar tapi pid file dibuat"
grep -q "sehat" "$WATCHER_DIR/data/selfheal.log" \
  || fail "selfheal.log tidak mencatat sehat"
pass "state segar -> sehat, no-op"

# --- 2) State basi -> hidup lagi via systemd user (stub) ---
# Sekalian: env proxy hadir -> proxy.env diperbarui.
write_state "$WATCHER_DIR/data" 1000
: > "$SYSTEMCTL_LOG"
run_clean env "${BASE_ENV[@]}" \
  "https_proxy=http://proxy.example.invalid:3128" \
  bash "$WATCHER_DIR/selfheal.sh" > "$TMP/out2.txt" 2>&1 \
  || fail "selfheal state basi (systemd user) exit nonzero"
[ -f "$FAKE_HOME/.config/systemd/user/grup-online-watcher.service" ] \
  || fail "unit systemd user tidak ditulis di HOME"
grep -q "watcher_ws.py" \
  "$FAKE_HOME/.config/systemd/user/grup-online-watcher.service" \
  || fail "unit user tidak menunjuk watcher_ws.py"
grep -q "systemctl --user restart grup-online-watcher.service" \
  "$SYSTEMCTL_LOG" || fail "systemctl --user restart tidak dipanggil"
grep -q "^https_proxy=" "$WATCHER_DIR/proxy.env" \
  || fail "proxy.env tidak diperbarui dari env"
pass "state basi -> unit systemd user ditulis + restart (stub), proxy.env diperbarui"

# --- 3) State basi + systemctl gagal -> nohup, proxy.env dipertahankan ---
write_state "$WATCHER_DIR/data" 1000
run_clean env "${BASE_ENV[@]}" "SYSTEMCTL_STUB_FAIL=1" \
  bash "$WATCHER_DIR/selfheal.sh" > "$TMP/out3.txt" 2>&1 \
  || fail "selfheal state basi (nohup) exit nonzero"
[ -f "$WATCHER_DIR/watcher.pid" ] || fail "pid file nohup tidak ada"
NEWPID="$(cat "$WATCHER_DIR/watcher.pid")"
PIDS_TO_KILL+=("$NEWPID")
kill -0 "$NEWPID" 2>/dev/null || fail "proses nohup tidak hidup"
grep -q "nohup" "$TMP/out3.txt" || fail "log nohup tidak ada"
# Tanpa env proxy, proxy.env lama tidak boleh ditimpa kosong.
grep -q "^https_proxy=" "$WATCHER_DIR/proxy.env" \
  || fail "proxy.env ditimpa kosong saat env tanpa proxy"
pass "state basi + systemctl gagal -> nohup hidup, proxy.env dipertahankan"
kill "$NEWPID" 2>/dev/null || true
sleep 1

# --- 4) install.sh: timer self-heal + cron dedupe (jalan 2x) ---
INSTALL_DIR="$TMP/install-watcher"
make_fake_watcher "$INSTALL_DIR"
rm -f "$INSTALL_DIR/watcher_ws.json"
HOME2="$TMP/home2"
mkdir -p "$HOME2"
: > "$SYSTEMCTL_LOG"
rm -f "$CRON_STUB_FILE"
# Baris cron milik pengguna yang harus dipertahankan.
printf '0 3 * * * /bin/true # tugas-lain\n' > "$CRON_STUB_FILE"
FAKE_CODE="yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"
for run in 1 2; do
  run_clean env \
    "PATH=$STUB_BIN:$PATH" \
    "HOME=$HOME2" \
    "WATCHER_SYSTEM_UNIT_DIR=$TMP/tidak-ada-system-unit" \
    "INSTALL_VERIFY_SLEEP_SECS=0" \
    bash "$INSTALL_DIR/install.sh" "$FAKE_CODE" "TesAnggota" \
    > "$TMP/install-$run.txt" 2>&1 \
    || fail "install.sh run $run gagal: $(tail -5 "$TMP/install-$run.txt")"
  if [ -f "$INSTALL_DIR/watcher.pid" ]; then
    PIDS_TO_KILL+=("$(cat "$INSTALL_DIR/watcher.pid")")
  fi
done
TIMER="$HOME2/.config/systemd/user/grup-online-selfheal.timer"
SERVICE="$HOME2/.config/systemd/user/grup-online-selfheal.service"
[ -f "$TIMER" ] || fail "timer self-heal tidak ditulis"
[ -f "$SERVICE" ] || fail "service self-heal tidak ditulis"
grep -q "^OnBootSec=1min" "$TIMER" || fail "timer tanpa OnBootSec=1min"
grep -q "^OnUnitActiveSec=5min" "$TIMER" \
  || fail "timer tanpa OnUnitActiveSec=5min"
grep -q "selfheal.sh" "$SERVICE" || fail "service tidak menjalankan selfheal.sh"
grep -q "enable --now grup-online-selfheal.timer" "$SYSTEMCTL_LOG" \
  || fail "timer tidak di-enable via systemctl --user"
CRON_MARKERS="$(grep -c "# grup-online-selfheal" "$CRON_STUB_FILE" || true)"
[ "$CRON_MARKERS" = "2" ] \
  || fail "baris cron self-heal harus tepat 2 setelah 2x install, dapat $CRON_MARKERS"
grep -q "^@reboot .*selfheal.sh" "$CRON_STUB_FILE" \
  || fail "baris cron @reboot tidak ada"
grep -q "^\*/5 \* \* \* \* .*selfheal.sh" "$CRON_STUB_FILE" \
  || fail "baris cron */5 tidak ada"
grep -q "tugas-lain" "$CRON_STUB_FILE" \
  || fail "baris cron pengguna lain ikut terhapus"
pass "install.sh 2x -> timer self-heal terpasang, cron tepat 2 baris (dedupe)"

echo "ALL PASS"
