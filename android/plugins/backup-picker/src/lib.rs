//! Native Android backup picker (custom Tauri plugin).
//!
//! Why custom instead of tauri-plugin-dialog (dead on Redy's Realme 8 Pro
//! through v0.1.3): dialog uses ACTION_GET_CONTENT and its Rust path maps
//! every native error to None (silent). This plugin:
//! 1. Requests the storage runtime permission first (SDK <= 32, where
//!    READ_EXTERNAL_STORAGE exists; Redy explicitly asked for the visible
//!    permission request). On SDK 33+ documents have no storage permission;
//!    SAF per-file grant is the permission, reported as "not-required".
//! 2. Launches ACTION_OPEN_DOCUMENT (Storage Access Framework) contextually
//!    from the Activity hosting the tapped webview
//!    (run_mobile_plugin_with_webview_async), so the result returns to the
//!    right activity even with the muse.ai activity present.
//! 3. Reads the picked content:// URI immediately in Kotlin via
//!    ContentResolver and returns {name, content, permission, cancelled}.
//!    Every failure rejects with a message the frontend toasts — never
//!    silent.

use serde::{Deserialize, Serialize};
use tauri::{
  plugin::{Builder, TauriPlugin},
  Manager, Runtime,
};
#[cfg(mobile)]
use tauri::{State, Webview};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FallbackBackupFile {
  pub name: String,
  pub uri: String,
  pub location: String,
  pub size: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedBackupFile {
  pub name: Option<String>,
  pub content: Option<String>,
  /// "granted" | "denied" | "not-required"
  pub permission: String,
  pub cancelled: bool,
  /// Built-in Download/Documents list when both system pickers are
  /// missing (Realme UI: OPEN_DOCUMENT has no handler).
  #[serde(default)]
  pub fallback_files: Option<Vec<FallbackBackupFile>>,
  #[serde(default)]
  pub fallback_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReadBackupFileArgs {
  pub uri: String,
}

pub struct BackupPicker<R: Runtime> {
  #[cfg(target_os = "android")]
  handle: tauri::plugin::PluginHandle<R>,
  #[cfg(not(target_os = "android"))]
  _marker: std::marker::PhantomData<R>,
}

#[cfg(mobile)]
#[tauri::command]
async fn pick_backup_file<R: Runtime>(
  webview: Webview<R>,
  picker: State<'_, BackupPicker<R>>,
) -> Result<PickedBackupFile, String> {
  #[cfg(target_os = "android")]
  {
    picker
      .handle
      .run_mobile_plugin_with_webview_async::<PickedBackupFile>(&webview, "pickBackupFile", ())
      .await
      .map_err(|e| format!("Pemilih file gagal dibuka: {e}"))
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = (&webview, &picker);
    Err("Pemilih file native hanya tersedia di Android.".to_string())
  }
}

#[cfg(desktop)]
#[tauri::command]
async fn pick_backup_file<R: Runtime>() -> Result<PickedBackupFile, String> {
  Err("Pemilih file native hanya tersedia di Android.".to_string())
}

#[cfg(mobile)]
#[tauri::command]
async fn read_backup_file<R: Runtime>(
  webview: Webview<R>,
  picker: State<'_, BackupPicker<R>>,
  uri: String,
) -> Result<PickedBackupFile, String> {
  #[cfg(target_os = "android")]
  {
    picker
      .handle
      .run_mobile_plugin_with_webview_async::<PickedBackupFile>(
        &webview,
        "readBackupFile",
        ReadBackupFileArgs { uri },
      )
      .await
      .map_err(|e| format!("File tidak bisa dibaca: {e}"))
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = (&webview, &picker, &uri);
    Err("Pemilih file native hanya tersedia di Android.".to_string())
  }
}

#[cfg(desktop)]
#[tauri::command]
async fn read_backup_file<R: Runtime>(uri: String) -> Result<PickedBackupFile, String> {
  let _ = &uri;
  Err("Pemilih file native hanya tersedia di Android.".to_string())
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
  Builder::new("backup-picker")
    .invoke_handler(tauri::generate_handler![pick_backup_file, read_backup_file])
    .setup(|app, api| {
      #[cfg(target_os = "android")]
      let picker = BackupPicker {
        handle: api.register_android_plugin(
          "id.redy.museswitcher.backuppicker",
          "BackupPickerPlugin",
        )?,
      };
      #[cfg(not(target_os = "android"))]
      let picker = BackupPicker {
        _marker: std::marker::PhantomData,
      };
      let _ = &api;
      app.manage(picker);
      Ok(())
    })
    .build()
}
