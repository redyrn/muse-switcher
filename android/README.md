# Muse Switcher Android (prototipe v0)

Versi Android (Tauri 2, "Cara 1") dari muse-switcher: data akun/grup yang
sama dengan aplikasi Windows, tampilan khusus Android (bukan salinan UI
Windows), Bahasa Indonesia.

## Yang sudah bisa di v0

- Daftar akun sebagai kartu (avatar inisial, email, chip status), tab
  **Akun / Grup / Pengaturan** dengan navigasi bawah, tombol tambah akun.
- **Impor data dari Windows**: file `.musebackup` (backup terenkripsi atau
  payload sinkronisasi WebDAV, format `muse-switcher-backup-v1`:
  PBKDF2-HMAC-SHA256 150 ribu iterasi + AES-256-GCM, dibuka dengan kata
  sandi backup yang sama) atau JSON akun polos. Akun dan grup terbaca;
  keberadaan cookie per akun ditandai, tapi nilai cookie tidak dipakai.
- Tambah akun manual (nama + email), tersimpan lokal di HP.
- Ketuk akun → muse.ai terbuka di dalam aplikasi (WebView anak di bawah
  bar akun 64px, tombol **Kembali** untuk balik). Login sekali, sesi
  tersimpan di perangkat.

## Keterbatasan jujur v0

- **Satu sesi bersama.** Tauri 2 di Android tidak mendukung folder data
  per-WebView (`dataDirectory` tidak didukung di Android) maupun profile
  identifier, dan Android WebView berbagi satu CookieManager per proses
  aplikasi. Jadi pindah akun di daftar belum memindah sesi login Muse-nya;
  semua akun membuka sesi yang sama. Jalan menuju isolasi sungguhan:
  plugin Kotlin khusus yang menjalankan tiap akun di proses sendiri dengan
  `WebView.setDataDirectorySuffix()`, atau dukungan profile upstream
  Tauri/wry di Android.
- Cookie dari backup Windows belum disuntikkan ke WebView, jadi login
  pertama di HP tetap manual.
- Grup hanya ditampilkan; Auto Connected dan chat grup belum ada di Android.
- APK debug (tanda tangan debug) untuk sideload pribadi, bukan Play Store.

## Build

APK dibangun di GitHub Actions (`.github/workflows/build-android.yml`,
runner Ubuntu, Java 17, Android SDK/NDK 26.1.10909125, target Rust
`aarch64-linux-android`):

1. Actions → **Build Android Client** → Run workflow (opsional isi
   `release_tag` kalau Release-nya sudah ada).
2. Unduh artifact `muse-switcher-android-apk`, install
   `Muse-Switcher-Android-<versi>-<release|debug>.apk` di HP (izinkan install dari
   sumber ini).

`src-tauri/gen/android` dibuat di CI (`tauri android init --ci`), tidak
di-commit. Build Windows tidak disentuh sama sekali.

### APK kecil + tanda tangan stabil (release)

Profil Rust release dioptimalkan ukuran (`strip`, `lto`, `opt-level="s"`,
`panic="abort"` di `src-tauri/Cargo.toml`) dan fitur desktop-only
`unstable` tidak ikut di build mobile, jadi APK jauh lebih kecil dari
build debug awal (119 MB di HP).

Supaya CI menghasilkan APK **release** bertanda tangan stabil (bisa
install menimpa versi sebelumnya), set 4 secret di GitHub repo
(Settings → Secrets and variables → Actions). Keystore dan kata sandi
JANGAN pernah di-commit ke repo publik ini:

- `ANDROID_KEYSTORE_BASE64` — base64 file keystore `.jks`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Buat keystore sekali (simpan file + kata sandinya baik-baik; hilang =
tidak bisa update menimpa lagi):

```sh
keytool -genkeypair -v -keystore muse-switcher-release.jks -alias muse-switcher \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 muse-switcher-release.jks   # hasilnya jadi ANDROID_KEYSTORE_BASE64
```

Tanpa secret itu CI tetap jalan dan menghasilkan APK debug (tetap kecil
berkat profil di atas, tapi tanda tangannya berubah tiap build sehingga
harus uninstall dulu sebelum install versi berikutnya). Pindah dari
debug ke release juga butuh uninstall sekali terakhir.

## Testing (gerbang sebelum Deploy)

Sesuai blueprint workflow, APK tidak boleh dirilis sebelum lolos Testing:

1. **Unit test logika backup** (`android/backup-core`, crate murni tanpa Tauri):
   `cargo test --manifest-path android/backup-core/Cargo.toml`
   Mencakup round-trip dekripsi envelope Windows, kata sandi salah/kosong,
   impor JSON polos, format tidak valid. Data uji sintetis saja.
2. **Tes regresi frontend** (`android/tests/frontend.test.mjs`):
   `node --test android/tests/frontend.test.mjs`
   Menjaga file picker (`accept="*/*"`), baca file segera saat dipilih,
   timeout impor, dekripsi di luar main thread, tanpa `innerHTML`.
3. **Smoke test emulator** di CI: APK debug x86_64 diinstall di emulator
   Android API 34, aplikasi diluncurkan, proses harus tetap hidup tanpa
   crash di logcat; screenshot diupload sebagai artifact.
4. **Tes alur impor di emulator** di CI: backup **sintetis** (format sama
   persis, PBKDF2 150 ribu iterasi, dibuat generator
   `android/backup-core/examples/make_synthetic_backup.rs`, data dan kata
   sandi contoh saja) di-push ke folder eksternal aplikasi, lalu build
   debug mengimpornya lewat jalur impor asli (`runImport` → `import_backup`
   → merge/render/simpan) melalui hook `take_test_import` yang **hanya
   aktif di build debug** (release selalu mengembalikan `null`). CI
   memeriksa alias akun sintetis muncul di dump hierarki UI dan mengupload
   screenshot sebelum/sesudah impor sebagai bukti; tidak muncul = build
   gagal. Yang tidak dicakup tes ini: file picker native per merek HP
   (mengemudikannya via adb rapuh), itu tetap konfirmasi manual di HP.
5. **Gerbang ukuran APK**: build gagal bila APK rilis > 20 MB
   (APK debug 119 MB tidak boleh terulang).

Job `test` di `.github/workflows/build-android.yml` wajib hijau sebelum
job `build-android` jalan. Yang tetap hanya bisa dibuktikan di HP fisik:
file picker per merek HP, kecepatan install, login Muse asli.
