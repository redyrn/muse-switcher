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

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hmac::Hmac;
use pbkdf2::pbkdf2;
use serde::Serialize;
use serde_json::Value;
use sha2::Sha256;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
#[cfg(desktop)]
use tauri::{LogicalPosition, LogicalSize, Position, Size};

const BACKUP_FORMAT: &str = "muse-switcher-backup-v1";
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedAccount {
  id: String,
  alias: String,
  email: Option<String>,
  display_name: Option<String>,
  auth_state: String,
  has_cookies: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedGroup {
  id: String,
  name: String,
  member_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportResult {
  accounts: Vec<ImportedAccount>,
  groups: Vec<ImportedGroup>,
  cookie_account_count: usize,
  source: String,
}

fn decrypt_backup_envelope(env: &Value, passphrase: &str) -> Result<Value, String> {
  if passphrase.is_empty() {
    return Err("Masukkan kata sandi backup dari aplikasi Windows".into());
  }
  let get_str = |key: &str| {
    env
      .get(key)
      .and_then(|v| v.as_str())
      .ok_or_else(|| format!("File backup tidak lengkap ({key})"))
  };
  let salt = B64.decode(get_str("salt")?).map_err(|_| "Salt backup rusak")?;
  let iv = B64.decode(get_str("iv")?).map_err(|_| "IV backup rusak")?;
  let tag = B64.decode(get_str("tag")?).map_err(|_| "Tag backup rusak")?;
  let ct = B64
    .decode(get_str("ciphertext")?)
    .map_err(|_| "Isi backup rusak")?;
  if iv.len() != 12 || tag.len() != 16 {
    return Err("Header enkripsi backup tidak valid".into());
  }
  let iterations = env
    .get("iterations")
    .and_then(|v| v.as_u64())
    .unwrap_or(150_000)
    .max(10_000) as u32;
  let mut key = [0u8; 32];
  let _ = pbkdf2::<Hmac<Sha256>>(passphrase.as_bytes(), &salt, iterations, &mut key);
  let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "Gagal menyiapkan dekripsi")?;
  let mut combined = Vec::with_capacity(ct.len() + tag.len());
  combined.extend_from_slice(&ct);
  combined.extend_from_slice(&tag);
  let plain = cipher
    .decrypt(Nonce::from_slice(&iv), combined.as_ref())
    .map_err(|_| "Kata sandi salah atau file backup rusak")?;
  serde_json::from_slice::<Value>(&plain).map_err(|_| "Isi backup tidak bisa dibaca".to_string())
}

fn parse_payload(payload: &Value, source: &str) -> Result<ImportResult, String> {
  let accounts_raw = payload
    .get("accounts")
    .and_then(|v| v.as_array())
    .cloned()
    .unwrap_or_default();
  let cookies_map = payload.get("accountCookies").and_then(|v| v.as_object());
  let mut cookie_account_count = 0usize;
  let mut accounts = Vec::new();
  for (i, item) in accounts_raw.iter().enumerate() {
    let id = item
      .get("id")
      .and_then(|v| v.as_str())
      .map(|s| s.to_string())
      .unwrap_or_else(|| format!("imported-{}", i + 1));
    let alias = item
      .get("alias")
      .or_else(|| item.get("name"))
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty())
      .unwrap_or_else(|| format!("Akun {}", i + 1));
    let email = item
      .get("email")
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    let display_name = item
      .get("displayName")
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    let auth_state = item
      .get("authState")
      .and_then(|v| v.as_str())
      .unwrap_or("unknown")
      .to_string();
    let has_cookies = cookies_map
      .and_then(|m| m.get(&id))
      .and_then(|v| v.as_array())
      .map(|a| !a.is_empty())
      .unwrap_or(false);
    if has_cookies {
      cookie_account_count += 1;
    }
    accounts.push(ImportedAccount {
      id,
      alias,
      email,
      display_name,
      auth_state,
      has_cookies,
    });
  }
  let groups = payload
    .get("groupChats")
    .and_then(|v| v.as_array())
    .map(|arr| {
      arr
        .iter()
        .enumerate()
        .map(|(i, g)| ImportedGroup {
          id: g
            .get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("group-{}", i + 1)),
          name: g
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Grup")
            .to_string(),
          member_count: g
            .get("members")
            .and_then(|v| v.as_array())
            .map(|m| m.len())
            .unwrap_or(0),
        })
        .collect()
    })
    .unwrap_or_default();
  if accounts.is_empty() {
    return Err("Tidak ada akun ditemukan di file itu".into());
  }
  Ok(ImportResult {
    accounts,
    groups,
    cookie_account_count,
    source: source.to_string(),
  })
}

/// Import the Windows app's encrypted `.musebackup` / WebDAV sync payload
/// (same envelope), or a plain exported accounts JSON as fallback.
#[tauri::command]
async fn import_backup(content: String, passphrase: String) -> Result<ImportResult, String> {
  // Dekripsi (PBKDF2) jangan di main thread: UI Android bisa dianggap
  // stuck/ANR. Jalankan di blocking thread pool.
  tauri::async_runtime::spawn_blocking(move || import_backup_blocking(content, passphrase))
    .await
    .map_err(|_| "Impor gagal dijalankan".to_string())?
}

fn import_backup_blocking(content: String, passphrase: String) -> Result<ImportResult, String> {
  let value: Value =
    serde_json::from_str(&content).map_err(|_| "File tidak bisa dibaca (bukan JSON valid)")?;
  if value.get("format").and_then(|v| v.as_str()) == Some(BACKUP_FORMAT) {
    let payload = decrypt_backup_envelope(&value, &passphrase)?;
    return parse_payload(&payload, "backup-windows");
  }
  if value.is_array() {
    let wrapped = serde_json::json!({ "accounts": value });
    return parse_payload(&wrapped, "json-akun");
  }
  if value.get("accounts").is_some() {
    return parse_payload(&value, "json-akun");
  }
  Err("Format file tidak dikenal. Pakai file .musebackup dari aplikasi Windows".into())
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
      open_muse,
      close_muse
    ])
    .run(tauri::generate_context!())
    .expect("error while running Muse Switcher Android");
}
