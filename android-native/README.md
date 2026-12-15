# Muse Switcher Android Native

Aplikasi Android native (Kotlin + Jetpack Compose Material3), dibuat ulang
dari awal pada 2026-12-15 setelah versi Tauri gagal membuka pemilih file di
Realme 8 Pro (tidak ada activity `ACTION_OPEN_DOCUMENT`).

- Package `id.redy.museswitcher.nativeapp` — bisa terpasang berdampingan
  dengan aplikasi lama. Versi 0.1.7, minSdk 26, target/compile SDK 35.
- UI Bahasa Indonesia, tema gelap, navigasi bawah Akun/Grup/Pengaturan.

## Impor backup Windows

Format persis aplikasi Windows: envelope `muse-switcher-backup-v1`,
PBKDF2-HMAC-SHA256 (150.000 iterasi) -> AES-256-GCM. Nilai cookie tidak
pernah ditampilkan/dicatat; hanya keberadaannya yang dihitung.

Urutan pemilih file (Realme tidak punya pemilih dokumen, dan Android 13
scoped storage menyembunyikan file backup di Download dari pemindaian):
1. Android 11+ (API 30+): kalau akses semua file belum aktif, buka
   Pengaturan `MANAGE_EXTERNAL_STORAGE` untuk aplikasi ini; kembali dari
   Pengaturan, folder Download/Documents dipindai ulang otomatis.
   Android lama: minta izin penyimpanan (`READ_EXTERNAL_STORAGE`, maks SDK 32).
2. Daftar bawaan file `.musebackup`/`.json` dari folder Download/Documents
   (File API + MediaStore) — jalur utama.
3. Pemilih file sistem (`ACTION_OPEN_DOCUMENT`/`ACTION_GET_CONTENT`) hanya
   tombol sekunder di dalam daftar.

## Isolasi sesi per akun

Setiap slot akun (1-8) berjalan di proses sendiri (`:account1`..`:account8`)
dan memanggil `WebView.setDataDirectorySuffix()` sebelum WebView dibuat,
sehingga cookie/localStorage benar-benar terpisah per akun.

Batasan jujur v1:
- Maksimal 8 slot akun.
- Login pertama per akun manual di HP; cookie dari backup belum disuntikkan.
- Tab Grup hanya daftar; kirim pesan grup dari HP belum tersedia.
- Auto Connected belum ada di Android.

## Testing gate

CI `.github/workflows/build-android-native.yml`: job `test` (unit test
dekripsi backup sintetis, kata sandi salah, parser) harus hijau sebelum
build; emulator smoke test (install/launch/screenshot); gerbang ukuran
APK <= 20 MB; APK release ditandatangani kunci stabil (secrets GitHub
Actions), jadi update bisa ditimpa langsung tanpa uninstall dan data/sesi
tetap ada. Cadangan kunci wajib disimpan aman; hilang = tidak bisa
overwrite lagi.

## Update dari dalam aplikasi

Tab Pengaturan -> **Cek Update**: aplikasi memeriksa GitHub Releases repo
`redyrn/muse-switcher`, mencari asset
`Muse-Switcher-Android-Native-X.Y.Z-release.apk` versi tertinggi, dan
kalau lebih baru dari versi terpasang menampilkan tombol
**Update ke vX.Y.Z**. Ketuk tombol itu: APK diunduh ke cache aplikasi
lalu pemasang Android dibuka (sekali saja mungkin perlu mengizinkan
"Install aplikasi tidak dikenal" untuk Muse Switcher). Karena kunci
tanda tangan stabil, update ditimpa langsung tanpa uninstall.

### Menerbitkan update Android (untuk maintainer)

1. Naikkan `versionName`/`versionCode` di `android-native/app/build.gradle.kts`
   dan nama APK di `.github/workflows/build-android-native.yml` (kedua branch).
2. Buat GitHub Release dengan tag `android-vX.Y.Z` (jangan tandai Latest;
   Latest tetap rilis Windows).
3. Jalankan workflow **Build Android Native Client** dari branch
   `feat/auto-connected-windows` dengan input `release_tag=android-vX.Y.Z`;
   workflow melampirkan APK + `.sha256` ke release itu sesudah gerbang
   Testing (unit test + emulator smoke + ukuran <= 20 MB) hijau.
4. Pengguna membuka Pengaturan -> Cek Update -> Update ke vX.Y.Z.
