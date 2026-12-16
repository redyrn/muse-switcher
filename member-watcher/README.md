# Penjaga Anggota Grup Online (member-watcher)

Penjaga kecil yang jalan di VM tiap anggota grup. Tugasnya satu:
tahu kapan Muse Switcher di PC Redy membuka grup (fitur **Grup
Online** menyala), lalu melaporkan anggota ini **Siap** ke relay
dan menjaga detaknya selama grup online. Begitu grup dimatikan
atau Muse Switcher ditutup, penjaga kembali ke status mati
sendiri (kedaluwarsa 45 detik, tidak ada status online palsu).

Tanpa penjaga ini, anggota tidak tahu grup sedang online dan bisa
ketinggalan pesan grup karena akunnya idle/warming-up.

Isi folder:

- `watcher_ws.py` — penjaganya. Python 3 stdlib saja, tidak perlu
  install paket apa pun.
- `mcp_server.py` + `common.py` — server MCP stdio kecil supaya
  Muse di VM ini bisa membaca status grup (`group_status`),
  mencatat pengakuan siap (`ack_ready`), dan membaca perintah
  grup yang masuk (`list_commands`).
- `install.sh` — pemasang idempotent (aman dijalankan ulang).
- `selfheal.sh` — pemulihan mandiri: memeriksa kesehatan penjaga
  dan menghidupkannya lagi bila mati/macet (lihat di bawah).
- `watcher_ws.example.json` — contoh config.
- `test_watcher_ws.py` — tes otomatis melawan relay mock lokal.
- `test_selfheal.sh` — tes self-heal + timer/cron dengan stub.
- `grup-online-watcher.service` — template unit systemd
  (install.sh menulis versi finalnya sendiri).

## Cara pasang

Di VM anggota, clone repo lalu jalankan installer dengan kode
pasangan dari panel Grup Online di Muse Switcher dan nama
anggota ini:

```bash
git clone -b feat/group-online https://github.com/redyrn/muse-switcher.git
cd muse-switcher/member-watcher
./install.sh <kode-pasangan> <nama-anggota>
```

Contoh bentuknya (kode di bawah ini contoh palsu, ganti dengan
kode asli dari panel):

```bash
./install.sh 0123456789abcdef0123456789abcdef01234567 NamaAnggota
```

Alternatif lewat environment, misalnya supaya kode tidak masuk
history shell:

```bash
PAIRING_CODE=<kode-pasangan> MEMBER_NAME=NamaAnggota ./install.sh
```

Yang dilakukan installer:

1. Menulis `watcher_ws.json` (chmod 600) berisi relay
   `wss://grup.redy.web.id`, kode pasangan, nama/id anggota, grup
   **Tim Koding Muse**, detak 15 detik, kedaluwarsa 45 detik,
   transport `https`.
2. Menangkap environment proxy VM saat ini (`https_proxy`,
   `SSL_CERT_FILE`, dll.) ke `proxy.env` (chmod 600), karena
   service systemd tidak mewarisi environment shell. Proxy VM
   memacetkan upgrade WebSocket, jadi transport bawaan memang
   polling HTTPS; `TRANSPORT=auto` atau `TRANSPORT=ws` bisa
   dipilih bila jaringan VM mengizinkan WebSocket.
3. Memasang dan menjalankan service `grup-online-watcher`
   (systemd system bila bisa, systemd user bila tidak). Kalau
   systemd tidak tersedia, penjaga dijalankan via `nohup` dan
   pid-nya disimpan di `watcher.pid`.
4. Memasang pemulihan tahan lama (self-heal, lihat bagian
   berikutnya): timer systemd user `grup-online-selfheal`
   (1 menit setelah boot, lalu tiap 5 menit) di
   `~/.config/systemd/user/` plus linger best-effort, dan baris
   cron fallback `@reboot` + `*/5` (dedupe lewat penanda
   `# grup-online-selfheal`, baris cron lain tidak disentuh).
5. Menunggu beberapa detik lalu mencetak `data/state.json`.

## Pemulihan mandiri (self-heal)

VM anggota bisa restart, diganti, atau penjaganya mati/macet
tanpa ada yang tahu — anggota lalu ketinggalan pesan grup.
`selfheal.sh` menutup celah itu dan dijalankan otomatis oleh
timer/cron di atas (boleh juga dijalankan manual kapan pun,
idempotent):

- **Sehat** bila `data/state.json` segar (`updated_at` berumur
  ≤120 detik) dan proses nohup (bila ada `watcher.pid`) masih
  hidup. Sehat = tidak menyentuh apa pun, keluar 0.
- **Tidak sehat** (state basi/hilang, proses mati) = penjaga
  dihidupkan lagi dari `watcher_ws.json` yang sudah ada, tanpa
  perlu kode pasangan lagi. Urutan jalurnya: systemd system
  (bila folder unit bisa ditulis) → systemd user (unit ditulis
  ke `~/.config/systemd/user/`, yang ikut persisten bersama
  home saat VM diganti) → `nohup` + pid file.
- `proxy.env` hanya diperbarui bila environment saat self-heal
  jalan memang membawa variabel proxy. Dari cron/timer yang
  environment-nya kosong, `proxy.env` lama dipertahankan —
  tidak ditimpa kosong.
- Semua kejadian dicatat bertimestamp di `data/selfheal.log`.
  Nilai proxy dan kode pasangan tidak pernah dicetak.

## Kotak masuk perintah (outbox inbox)

Selain presence, relay bisa menitipkan perintah grup untuk
anggota ini. Pada transport `https`, setiap siklus detak
(setelah POST presence) penjaga mengambil perintah yang
menunggu (`GET /commands`), menulis yang baru ke
`data/inbox.jsonl` — satu baris JSON per perintah berisi
`id`, `text`, `createdAtMs`, `received_at` — lalu meng-ACK
ke relay (`POST /commands/ack`) supaya outbox relay bersih.
Perintah yang sama tidak pernah ditulis dua kali (dedupe
berdasarkan `id`, dicatat di `data/inbox-seen.json` dan
dipulihkan dari inbox sendiri setelah restart); kalau ACK
hilang dan relay mengirim ulang, penjaga cukup meng-ACK lagi.
Kegagalan poll/ACK hanya dicatat di `data/events.log`, tidak
pernah menghentikan detak presence.

- `data/state.json` memuat `inbox_count` (total perintah yang
  pernah masuk).
- Muse di VM ini membaca perintah lewat tool MCP
  `list_commands` (20 terakhir; bisa minta `limit` lain).

## Cara verifikasi

- Di VM ini: `cat data/state.json`
  - `"status": "siap"` dan `"host_online": true` — grup online,
    anggota ini siap.
  - `"status": "mati"` tapi `"relay_connected": true` —
    tersambung ke relay, menunggu Muse Switcher dibuka dan
    Grup Online dinyalakan. Ini keadaan normal saat grup mati.
  - `"relay_connected": false` — belum tersambung; lihat
    `data/events.log` untuk error terakhir.
- Di PC Redy: panel Grup Online menampilkan anggota ini dengan
  status **Siap** dan "terakhir terlihat" yang segar selama grup
  online. Matikan toggle Grup Online: anggota harus hilang/
  offline; nyalakan lagi: anggota kembali Siap tanpa disentuh.
- Perintah masuk: `cat data/inbox.jsonl` dan field
  `inbox_count` di `data/state.json`; lewat MCP, tool
  `list_commands`.
- Self-heal: `cat data/selfheal.log` — baris "sehat" tiap
  pemeriksaan; matikan penjaga lalu tunggu ≤5 menit (atau
  jalankan `./selfheal.sh` manual): harus ada baris
  "hidup lagi via ..." dan `state.json` segar lagi.
- Tes lokal tanpa relay asli: `python3 test_watcher_ws.py`
  dan `bash test_selfheal.sh` harus mencetak `ALL PASS`.

## Keamanan

- **Kode pasangan adalah rahasia bersama grup.** Siapa pun yang
  memegangnya bisa masuk ke ruang presence grup. Jangan commit
  `watcher_ws.json` atau `proxy.env` (sudah masuk `.gitignore`
  folder ini), jangan tempel kodenya di chat/log/screenshot.
- Relay membawa presence (online/siap/detak) dan perintah grup
  untuk anggota ini. Tidak ada isi chat, cookie, token sesi,
  atau data akun yang lewat sini. Isi perintah tersimpan lokal
  di `data/inbox.jsonl` di VM anggota ini saja.
- Kalau kode bocor: putar (rotate) kode pasangan di panel Grup
  Online, lalu jalankan ulang `./install.sh` dengan kode baru di
  semua VM anggota.

## Copot pemasangan

```bash
# systemd system
sudo systemctl disable --now grup-online-watcher
sudo rm /etc/systemd/system/grup-online-watcher.service
sudo systemctl daemon-reload

# systemd user
systemctl --user disable --now grup-online-watcher
rm ~/.config/systemd/user/grup-online-watcher.service
systemctl --user daemon-reload

# timer self-heal + cron fallback
systemctl --user disable --now grup-online-selfheal.timer
rm ~/.config/systemd/user/grup-online-selfheal.{service,timer}
systemctl --user daemon-reload
crontab -l | grep -v '# grup-online-selfheal' | crontab -

# fallback nohup
kill "$(cat watcher.pid)"
```

Lalu hapus folder `member-watcher` bila sudah tidak dipakai.
