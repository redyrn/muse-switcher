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
  Muse di VM ini bisa membaca status grup (`group_status`) dan
  mencatat pengakuan siap (`ack_ready`).
- `install.sh` — pemasang idempotent (aman dijalankan ulang).
- `watcher_ws.example.json` — contoh config.
- `test_watcher_ws.py` — tes otomatis melawan relay mock lokal.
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
   pid-nya disimpan di `watcher.pid` — catatan: cara ini tidak
   otomatis hidup lagi setelah VM restart, jalankan
   `./install.sh` lagi.
4. Menunggu beberapa detik lalu mencetak `data/state.json`.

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
- Tes lokal tanpa relay asli: `python3 test_watcher_ws.py`
  harus mencetak `ALL PASS`.

## Keamanan

- **Kode pasangan adalah rahasia bersama grup.** Siapa pun yang
  memegangnya bisa masuk ke ruang presence grup. Jangan commit
  `watcher_ws.json` atau `proxy.env` (sudah masuk `.gitignore`
  folder ini), jangan tempel kodenya di chat/log/screenshot.
- Relay hanya membawa presence (online/siap/detak). Tidak ada
  isi chat, cookie, token sesi, atau data akun yang lewat sini.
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

# fallback nohup
kill "$(cat watcher.pid)"
```

Lalu hapus folder `member-watcher` bila sudah tidak dipakai.
