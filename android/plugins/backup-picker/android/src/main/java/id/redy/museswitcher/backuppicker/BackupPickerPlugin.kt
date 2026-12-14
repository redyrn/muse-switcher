package id.redy.museswitcher.backuppicker

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import app.tauri.Logger
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/**
 * Native backup picker for Muse Switcher Android.
 *
 * Flow on every tap:
 * 1. Storage runtime permission (Android <= 12, where
 *    READ_EXTERNAL_STORAGE exists): requested visibly before the picker,
 *    as Redy explicitly asked. Denied does NOT block the picker — SAF
 *    grants per-file access — but the result reports "denied" so the UI
 *    can say so clearly. Android 13+: no storage permission exists for
 *    documents, reported as "not-required"; the SAF picker itself is
 *    the per-file permission grant.
 * 2. ACTION_OPEN_DOCUMENT (Storage Access Framework) launched
 *    contextually from the Activity hosting the tapped webview. This
 *    replaces tauri-plugin-dialog's ACTION_GET_CONTENT, which stayed
 *    silently dead on the Realme 8 Pro through v0.1.3.
 * 3. The picked content:// URI is read immediately via ContentResolver
 *    (50 MB cap) and returned as {name, content, permission, cancelled}.
 *    Cancel resolves with cancelled=true; every real failure rejects
 *    with a message — never silent.
 */
@TauriPlugin(
  permissions = [
    Permission(strings = [Manifest.permission.READ_EXTERNAL_STORAGE], alias = "storage")
  ]
)
class BackupPickerPlugin(private val activity: Activity) : Plugin(activity) {

  // Permission outcome of the in-flight pick; single pick at a time is
  // enforced by the frontend guard.
  private var pendingPermission: String = "not-required"

  @Command
  fun pickBackupFile(invoke: Invoke) {
    try {
      if (Build.VERSION.SDK_INT <= 32) {
        val granted = ContextCompat.checkSelfPermission(
          activity,
          Manifest.permission.READ_EXTERNAL_STORAGE
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
          pendingPermission = "granted"
          launchPicker(invoke)
        } else {
          // Visible runtime permission request first; the callback
          // launches the picker either way.
          requestPermissionForAliases(arrayOf("storage"), invoke, "storagePermissionResult")
        }
      } else {
        pendingPermission = "not-required"
        launchPicker(invoke)
      }
    } catch (ex: Exception) {
      Logger.error("pickBackupFile failed: ${ex.message}")
      invoke.reject("Pemilih file gagal dibuka: ${ex.message ?: ex.javaClass.simpleName}")
    }
  }

  @PermissionCallback
  fun storagePermissionResult(invoke: Invoke) {
    val granted = ContextCompat.checkSelfPermission(
      activity,
      Manifest.permission.READ_EXTERNAL_STORAGE
    ) == PackageManager.PERMISSION_GRANTED
    pendingPermission = if (granted) "granted" else "denied"
    try {
      launchPicker(invoke)
    } catch (ex: Exception) {
      Logger.error("launchPicker after permission failed: ${ex.message}")
      invoke.reject("Pemilih file gagal dibuka: ${ex.message ?: ex.javaClass.simpleName}")
    }
  }

  private fun launchPicker(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      // Any file type: .musebackup has no registered MIME type, and
      // filtering previously hid the system file manager entirely.
      type = "*/*"
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    startActivityForResult(invoke, intent, "pickerResult")
  }

  @ActivityCallback
  fun pickerResult(invoke: Invoke, result: ActivityResult) {
    try {
      if (result.resultCode != Activity.RESULT_OK) {
        val ret = JSObject()
        ret.put("name", null)
        ret.put("content", null)
        ret.put("permission", pendingPermission)
        ret.put("cancelled", true)
        invoke.resolve(ret)
        return
      }
      val uri: Uri = result.data?.data
        ?: throw IllegalStateException("Pemilih file tidak mengembalikan file")
      val content = readUriText(uri)
      val ret = JSObject()
      ret.put("name", displayName(uri))
      ret.put("content", content)
      ret.put("permission", pendingPermission)
      ret.put("cancelled", false)
      invoke.resolve(ret)
    } catch (ex: Exception) {
      Logger.error("pickerResult failed: ${ex.message}")
      invoke.reject("File tidak bisa dibaca: ${ex.message ?: ex.javaClass.simpleName}")
    }
  }

  private fun readUriText(uri: Uri): String {
    val stream = activity.contentResolver.openInputStream(uri)
      ?: throw IllegalStateException("File tidak bisa dibuka")
    stream.use { input ->
      val bytes = input.readBytes()
      if (bytes.size > 50 * 1024 * 1024) {
        throw IllegalStateException("File backup terlalu besar (maksimal 50 MB)")
      }
      return String(bytes, Charsets.UTF_8)
    }
  }

  private fun displayName(uri: Uri): String {
    try {
      activity.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
        val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        if (idx >= 0 && cursor.moveToFirst()) {
          val name = cursor.getString(idx)
          if (!name.isNullOrBlank()) return name
        }
      }
    } catch (ex: Exception) {
      Logger.error("displayName query failed: ${ex.message}")
    }
    return uri.lastPathSegment?.substringAfterLast('/') ?: "file backup"
  }
}
