# Relay Kehadiran Grup Online (Presence Relay)

Worker Cloudflare kecil untuk fitur **Grup Online** di Muse Switcher.
Terpisah dari `relay-worker/` (relay E2EE untuk HP) — yang ini hanya
membawa sinyal kehadiran:

- Aplikasi Muse Switcher di PC (peran `host`) mengumumkan grup online
  dengan detak tiap 15 detik selama aplikasi terbuka dan fitur menyala.
- Penjaga (watcher) di VM tiap anggota (peran `member`) membalas
  `READY_ACK` dan detak berkala, jadi kedua sisi sama-sama tahu apakah
  sisi lain menyala.
- Kalau Switcher crash / PC mati tanpa pamit, detak berhenti dan relay
  menandai grup offline sendiri setelah ±45 detik. Tidak ada status
  online palsu yang nyangkut.
- Kode pasangan (room id) di URL adalah rahasia bersama: hanya penjaga
  yang dikonfigurasi dengan kode yang sama yang bisa masuk ruangan.
  Tidak ada cookie atau data akun yang lewat sini. Satu pengecualian:
  antrean perintah di bawah ini menyimpan teks pesan grup yang gagal
  terkirim karena anggota masih memanas, maksimal 24 jam.

## Cara deploy (sekali saja)

Butuh akun Cloudflare gratis dan Node.js di komputer.

```bash
cd presence-relay-worker
npx wrangler login
npx wrangler deploy
```

Setelah deploy, Wrangler menampilkan alamat seperti
`https://muse-switcher-presence.<nama-kamu>.workers.dev`.
Cek sehatnya:

```bash
curl https://muse-switcher-presence.<nama-kamu>.workers.dev/health
# {"ok":true,"service":"muse-switcher-presence","version":2}
```

### Pakai domain sendiri (opsional, disarankan)

Di dashboard Cloudflare: Workers & Pages → `muse-switcher-presence` →
Settings → Domains & Routes → Add Custom Domain, misalnya
`grup.redy.web.id`. Aplikasi Muse Switcher secara bawaan sudah
mengarah ke `wss://grup.redy.web.id`, jadi kalau domain ini dipakai,
tidak perlu mengubah apa pun di aplikasi.

Kalau memakai alamat workers.dev, isi kolom **URL relay kehadiran** di
panel Grup Online dengan `wss://muse-switcher-presence.<nama-kamu>.workers.dev`
(boleh juga ditempel dalam bentuk `https://...`, aplikasi mengubahnya
sendiri).

## Cara menyambungkan anggota

1. Di Muse Switcher, klik ikon Grup Online di samping ikon
   Auto Connected, salin **kode pasangan** dari panelnya.
2. Di VM anggota, isi konfigurasi penjaga (`watcher_ws.json`) dengan
   URL relay yang sama, kode pasangan itu, dan nama anggota.
3. Nyalakan toggle Grup Online di aplikasi. Anggota yang penjaganya
   berjalan akan muncul di panel sebagai **Siap**.

Mengganti kode pasangan (tombol **Ganti kode**) membuat kode lama tidak
berlaku: semua penjaga anggota harus diperbarui dengan kode baru.

## Cadangan HTTPS untuk VM di balik proxy

Sebagian VM anggota hanya punya akses keluar lewat proxy yang membuat
koneksi WebSocket macet. Untuk itu relay juga menyediakan endpoint
HTTPS biasa (kode pasangan yang sama, bentuk pesan yang sama ke host):

- `POST /presence/member` dengan JSON
  `{"room": "<kode pasangan>", "memberId": "juno-vm", "memberName": "Juno", "kind": "ready" | "heartbeat" | "offline"}`.
  Jawabannya `{"hostOnline": true|false, "sessionId": "...", "groupName": "..."}`,
  jadi penjaga tahu grup sedang online atau tidak dari jawaban ini.
- `GET /presence/host?room=<kode pasangan>` menjawab keadaan host
  plus daftar anggota yang masih segar.

Anggota HTTPS muncul di panel sama seperti anggota WebSocket dan
kedaluwarsa setelah ±45 detik tanpa laporan. Penjaga (`watcher_ws.py`)
memakainya otomatis kalau WebSocket gagal tersambung
(`"transport": "auto"`, bawaan; bisa dipaksa `"https"` atau `"ws"`).

## Antrean perintah (pesan yang gagal karena anggota memanas)

Kalau pesan grup gagal terkirim karena akun anggota masih memanas
(warming up) sampai batas waktu habis, aplikasi mengantrekan teks
aslinya di relay untuk anggota itu, bukan membuangnya. Penjaga di VM
anggota mengambil antreannya, menyampaikan perintahnya, lalu
mengonfirmasi (ack). Kode pasangan yang sama, badan permintaan
maksimal 32 KB:

- `POST /commands` dengan JSON
  `{"room": "<kode pasangan>", "memberId": "juno-vm" | "all", "text": "...", "id": "<id pesan>"}`.
  `text` 1–8000 karakter; `id` opsional tapi disarankan — kirim ulang
  dengan `id` yang sama tidak menggandakan antrean (dedupe).
- `GET /commands?room=<kode pasangan>&memberId=juno-vm` menjawab
  `{"ok": true, "commands": [{"id", "memberId", "text", "createdAtMs"}]}`
  berisi perintah untuk anggota itu (termasuk yang ditujukan ke
  `"all"`) yang belum di-ack olehnya.
- `POST /commands/ack` dengan JSON
  `{"room": "...", "memberId": "juno-vm", "ids": ["<id>", ...]}`.
  Perintah khusus anggota itu langsung dihapus; perintah `"all"`
  disembunyikan dari yang sudah ack dan baru hilang saat kedaluwarsa.

Antrean dibatasi 50 perintah per anggota (yang tertua dibuang dulu)
dan semua perintah kedaluwarsa 24 jam setelah diantrekan.

## Tes lokal

```bash
node --check src/worker.js
node --test test/presence.test.mjs
```
