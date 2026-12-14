//! Muse Switcher Android prototype (v0).
//!
//! Data compatibility: reads the exact backup/sync format of the Windows app
//! (`muse-switcher-backup-v1`, see windows/src-tauri/src/crypto_backup.rs):
//! JSON envelope {format, version, kdf, iterations, cipher, salt, iv, tag,
//! ciphertext, createdAtMs, summary}, PBKDF2-HMAC-SHA256 (150k iterations)
//! deriving an AES-256-GCM key from the user's backup passphrase. The
//! decrypted payload carries accounts, per-account cookies, group chats,
//! skills and plugins. v0 imports accounts + groups; cookie values are
//! counted but never returned to the frontend or injected (see below).
//!
//! Session isolation limitation (honest): Tauri 2 on Android does not support
//! per-webview data directories (`dataDirectory` is unsupported on Android)
//! or profile identifiers (unsupported on Android), and Android WebView
//! shares one CookieManager per app process. So v0 has ONE shared muse.ai
//! session on the phone: log in once, it persists, but switching accounts in
//! the list does not switch the logged-in Muse session yet. Path to real
//! isolation: a custom Kotlin plugin running each account in its own
//! process with WebView.setDataDirectorySuffix(), or upstream Tauri/wry
//! profile support on Android.

use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
#[cfg(desktop)]
use tauri::{LogicalPosition, LogicalSize, Position, Size};

const MUSE_WEBVIEW_LABEL: &str = "muse";
/// Height of the frontend account bar shown above the muse.ai child webview.
#[cfg(desktop)]
const TOP_BAR_LOGICAL_PX: f64 = 64.0;

// ---------------------------------------------------------------- state file

fn state_path(app: &AppHandle) -> Result<PathBuf, String> {
  let dir = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Folder data aplikasi tidak tersedia: {e}"))?;
  fs::create_dir_all(&dir).map_err(|e| format!("Gagal membuat folder data: {e}"))?;
  Ok(dir.join("state.json"))
}

#[tauri::command]
fn load_state(app: AppHandle) -> Result<Option<String>, String> {
  let path = state_path(&app)?;
  match fs::read_to_string(&path) {
    Ok(text) => Ok(Some(text)),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(e) => Err(format!("Gagal membaca data lokal: {e}")),
  }
}

#[tauri::command]
fn save_state(app: AppHandle, state: String) -> Result<(), String> {
  // Validate JSON so a corrupt write can never brick the next launch.
  serde_json::from_str::<Value>(&state).map_err(|_| "Data tidak valid".to_string())?;
  let path = state_path(&app)?;
  let tmp = path.with_extension("json.tmp");
  fs::write(&tmp, state).map_err(|e| format!("Gagal menyimpan data: {e}"))?;
  fs::rename(&tmp, &path).map_err(|e| format!("Gagal menyimpan data: {e}"))
}

// ------------------------------------------------------------- backup import

/// Import the Windows app's encrypted `.musebackup` / WebDAV sync payload
/// (same envelope), or a plain exported accounts JSON as fallback.
/// Logic lives in `muse-backup-core` so it is unit-tested on host CI.
#[tauri::command]
async fn import_backup(
  content: String,
  passphrase: String,
) -> Result<muse_backup_core::ImportResult, String> {
  // Dekripsi (PBKDF2) jangan di main thread: UI Android bisa dianggap
  // stuck/ANR. Jalankan di blocking thread pool.
  tauri::async_runtime::spawn_blocking(move || {
    muse_backup_core::import_backup_blocking(content, passphrase)
  })
  .await
  .map_err(|_| "Impor gagal dijalankan".to_string())?
}

// ------------------------------------------------------- native file picker
//
// Android WebView (wry) does not implement onShowFileChooser, so tapping
// <input type=file> does nothing on-device (Realme 8 Pro, 2026-12-14).
// The dialog plugin opens the native SAF picker instead; on Android it
// returns a content:// URI, which std::fs cannot open — the fs plugin
// reads it through the ContentResolver. Content is returned immediately
// (same immediate-read contract as the web input path) so no URI
// permission can expire before the user presses Impor.

#[derive(serde::Serialize)]
struct PickedBackupFile {
  name: String,
  content: String,
}

/// Best-effort display name from a filesystem path or content:// URI
/// (last segment, percent-decoded; SAF document ids encode '/' as %2F).
fn picked_display_name(raw: &str) -> String {
  let mut decoded = String::with_capacity(raw.len());
  let bytes = raw.as_bytes();
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%'
      && i + 2 < bytes.len()
      && (bytes[i + 1] as char).is_ascii_hexdigit()
      && (bytes[i + 2] as char).is_ascii_hexdigit()
    {
      let hex = &raw[i + 1..i + 3];
      if let Ok(byte) = u8::from_str_radix(hex, 16) {
        decoded.push(byte as char);
        i += 3;
        continue;
      }
    }
    decoded.push(bytes[i] as char);
    i += 1;
  }
  let name = decoded
    .rsplit(['/', ':'])
    .next()
    .unwrap_or("")
    .trim()
    .to_string();
  if name.is_empty() {
    "file backup".to_string()
  } else {
    name
  }
}

/// Read a file the user just picked through the dialog plugin's JS
/// command (`plugin:dialog|open`, invoked from the frontend).
///
/// Why not the Rust-side dialog builder pick call (v0.1.2, dead on
/// Realme 8 Pro)? That path is non-contextual: tauri 2.13
/// `run_mobile_plugin` passes origin=None, so Android PluginManager
/// launches the picker from its first-registered activity via the legacy
/// launcher, and dialog-plugin mobile.rs maps ANY error to `f(None)` —
/// indistinguishable from cancel, so the tap looked dead with no toast.
/// The JS command path is contextual: the native plugin receives the
/// Activity hosting this webview (`invoke.isContextual`) and launches
/// from it, which is the upstream-tested route. Errors from `open`
/// reject the JS promise and surface as a toast.
///
/// The returned path is a content:// URI on Android; std::fs cannot
/// open it, the fs plugin reads through the ContentResolver. Read
/// immediately so no URI grant can expire before Impor is pressed.
#[tauri::command]
async fn read_backup_file(app: AppHandle, path: String) -> Result<PickedBackupFile, String> {
  use std::str::FromStr;
  use tauri_plugin_fs::{FilePath, FsExt};

  let file_path = FilePath::from_str(&path)
    .map_err(|e| format!("File tidak bisa dibaca: {e}"))?;
  let name = picked_display_name(&path);
  // ContentResolver read can block; keep it off the async workers.
  let content = tauri::async_runtime::spawn_blocking(move || app.fs().read_to_string(file_path))
    .await
    .map_err(|_| "File tidak bisa dibaca".to_string())?
    .map_err(|e| format!("File tidak bisa dibaca: {e}"))?;
  if content.len() > 50 * 1024 * 1024 {
    return Err("File backup terlalu besar (maksimal 50 MB)".to_string());
  }
  Ok(PickedBackupFile { name, content })
}

// ------------------------------------------------- emulator import-flow test
//
// Debug-only test hook (Testing gate): CI pushes a SYNTHETIC backup +
// passphrase file into the app-specific external files dir
// (/sdcard/Android/data/id.redy.museswitcher/files/test-import.musebackup
// and test-import.passphrase.txt), launches the debug build, and the
// frontend runs the REAL import path (runImport -> import_backup ->
// merge/render/save) with them. CI then asserts the synthetic account
// alias appears in the UI hierarchy dump + screenshot.
//
// Release builds: `take_test_import` always returns None
// (#[cfg(not(any(debug_assertions, feature = "test-import")))]), so the hook can never trigger in the
// shipped APK. Files are deleted after reading so a relaunch does not
// re-import.

#[derive(serde::Serialize)]
struct TestImportRequest {
  content: String,
  passphrase: String,
}

#[tauri::command]
fn take_test_import(app: AppHandle) -> Result<Option<TestImportRequest>, String> {
  #[cfg(not(any(debug_assertions, feature = "test-import")))]
  {
    let _ = &app;
    Ok(None)
  }
  #[cfg(any(debug_assertions, feature = "test-import"))]
  {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = app.path().app_data_dir() {
      dirs.push(dir);
    }
    // App-specific external files dir: writable via adb push in CI,
    // readable by the app without any storage permission.
    dirs.push(PathBuf::from(
      "/storage/emulated/0/Android/data/id.redy.museswitcher/files",
    ));
    dirs.push(PathBuf::from(
      "/sdcard/Android/data/id.redy.museswitcher/files",
    ));
    dirs.push(PathBuf::from("/data/local/tmp"));
    for dir in dirs {
      eprintln!("[test-import] checking {}", dir.display());
      let backup = dir.join("test-import.musebackup");
      if !backup.exists() {
        continue;
      }
      let pass_file = dir.join("test-import.passphrase.txt");
      let content = fs::read_to_string(&backup)
        .map_err(|e| format!("Test import: gagal membaca {}: {e}", backup.display()))?;
      let passphrase = fs::read_to_string(&pass_file)
        .map_err(|e| format!("Test import: gagal membaca {}: {e}", pass_file.display()))?;
      let _ = fs::remove_file(&backup);
      let _ = fs::remove_file(&pass_file);
      return Ok(Some(TestImportRequest {
        content,
        passphrase: passphrase.trim().to_string(),
      }));
    }
    Ok(None)
  }
}

// ------------------------------------------------------------ muse.ai view

#[cfg(desktop)]
fn muse_bounds(app: &AppHandle) -> Result<(LogicalPosition<f64>, LogicalSize<f64>), String> {
  let window = app
    .get_webview_window("main")
    .ok_or_else(|| "Jendela utama tidak ditemukan".to_string())?;
  let scale = window.scale_factor().unwrap_or(1.0);
  let size = window
    .inner_size()
    .map_err(|e| format!("Gagal membaca ukuran layar: {e}"))?
    .to_logical::<f64>(scale);
  Ok((
    LogicalPosition::new(0.0, TOP_BAR_LOGICAL_PX),
    LogicalSize::new(size.width, (size.height - TOP_BAR_LOGICAL_PX).max(0.0)),
  ))
}

/// Open (or re-show) muse.ai. One shared session — see module docs.
///
/// Desktop: child webview below the 64px account bar (`Window::add_child`,
/// unstable multiwebview). Mobile (Android/iOS): `add_child` does not exist
/// (`#[cfg(all(desktop, feature = "unstable"))]` in tauri), so muse.ai opens
/// in its own `WebviewWindow` (separate activity on Android); hide/show keeps
/// the page and session alive exactly like the desktop child webview.
#[tauri::command]
fn open_muse(app: AppHandle) -> Result<(), String> {
  open_muse_impl(app)
}

#[cfg(desktop)]
fn open_muse_impl(app: AppHandle) -> Result<(), String> {
  let (pos, size) = muse_bounds(&app)?;
  if let Some(wv) = app.get_webview(MUSE_WEBVIEW_LABEL) {
    let _ = wv.set_position(Position::Logical(pos));
    let _ = wv.set_size(Size::Logical(size));
    wv.show().map_err(|e| format!("Gagal menampilkan Muse: {e}"))?;
    let _ = wv.set_focus();
    return Ok(());
  }
  let window = app
    .get_window("main")
    .ok_or_else(|| "Jendela utama tidak ditemukan".to_string())?;
  let url = url::Url::parse("https://muse.ai/").expect("static url");
  let builder = tauri::webview::WebviewBuilder::new(
    MUSE_WEBVIEW_LABEL,
    tauri::WebviewUrl::External(url),
  )
  .focus();
  window
    .add_child(builder, pos, size)
    .map_err(|e| format!("Gagal membuka Muse di dalam aplikasi: {e}"))?;
  Ok(())
}

#[cfg(mobile)]
fn open_muse_impl(app: AppHandle) -> Result<(), String> {
  if let Some(win) = app.get_webview_window(MUSE_WEBVIEW_LABEL) {
    win.show().map_err(|e| format!("Gagal menampilkan Muse: {e}"))?;
    let _ = win.set_focus();
    return Ok(());
  }
  let url = url::Url::parse("https://muse.ai/").expect("static url");
  tauri::WebviewWindowBuilder::new(&app, MUSE_WEBVIEW_LABEL, tauri::WebviewUrl::External(url))
    .title("Muse")
    .focus()
    .build()
    .map_err(|e| format!("Gagal membuka Muse di dalam aplikasi: {e}"))?;
  Ok(())
}

/// Hide muse.ai (page + session stay alive for the next open).
#[tauri::command]
fn close_muse(app: AppHandle) -> Result<(), String> {
  #[cfg(desktop)]
  if let Some(wv) = app.get_webview(MUSE_WEBVIEW_LABEL) {
    wv.hide()
      .map_err(|e| format!("Gagal menyembunyikan Muse: {e}"))?;
  }
  #[cfg(mobile)]
  if let Some(win) = app.get_webview_window(MUSE_WEBVIEW_LABEL) {
    win.hide()
      .map_err(|e| format!("Gagal menyembunyikan Muse: {e}"))?;
  }
  Ok(())
}

// --------------------------------------------------------------------- entry

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .setup(|app| {
      // Desktop only: keep the muse.ai child webview glued below the
      // account bar on resize. On mobile muse.ai is its own fullscreen
      // WebviewWindow/activity, so there are no bounds to maintain.
      #[cfg(mobile)]
      let _ = &app;
      #[cfg(desktop)]
      if let Some(window) = app.get_window("main") {
        let handle = app.handle().clone();
        window.on_window_event(move |event| {
          if matches!(event, tauri::WindowEvent::Resized(_)) {
            if let Some(wv) = handle.get_webview(MUSE_WEBVIEW_LABEL) {
              if let Ok((pos, size)) = muse_bounds(&handle) {
                let _ = wv.set_position(Position::Logical(pos));
                let _ = wv.set_size(Size::Logical(size));
              }
            }
          }
        });
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      load_state,
      save_state,
      import_backup,
      read_backup_file,
      take_test_import,
      open_muse,
      close_muse
    ])
    .run(tauri::generate_context!())
    .expect("error while running Muse Switcher Android");
}
