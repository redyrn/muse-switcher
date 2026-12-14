package id.redy.museswitcher.backuppicker

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import java.io.File
import java.io.FileInputStream
import org.json.JSONArray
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
 * 2. Fallback chain (v0.1.5, after Realme 8 Pro field evidence that
 *    ACTION_OPEN_DOCUMENT has no handler there: "No Activity found to
 *    handle Intent OPEN_DOCUMENT"): ACTION_OPEN_DOCUMENT ->
 *    ACTION_GET_CONTENT with chooser -> built-in list of
 *    .musebackup/.json files in Download/Documents (MediaStore +
 *    direct File API) returned to the frontend for the user to tap,
 *    then readBackupFile reads the chosen one.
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
    // Any file type: .musebackup has no registered MIME type, and
    // filtering previously hid the system file manager entirely.
    val openDoc = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    try {
      startActivityForResult(invoke, openDoc, "pickerResult")
      return
    } catch (ex: ActivityNotFoundException) {
      Logger.error("OPEN_DOCUMENT has no handler, trying GET_CONTENT: ${ex.message}")
    }
    val getContent = Intent(Intent.ACTION_GET_CONTENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    try {
      startActivityForResult(
        invoke,
        Intent.createChooser(getContent, "Pilih file backup"),
        "pickerResult"
      )
      return
    } catch (ex: ActivityNotFoundException) {
      Logger.error("GET_CONTENT has no handler, built-in list: ${ex.message}")
    }
    // Both system pickers missing (Realme UI): built-in fallback list.
    resolveFallbackList(invoke)
  }

  /** Scan Download/Documents for backup files; resolve list to frontend. */
  private fun resolveFallbackList(invoke: Invoke) {
    val files = JSONArray()
    val seen = HashSet<String>()
    var scanError: String? = null
    try {
      scanMediaStore(files, seen)
    } catch (ex: Exception) {
      Logger.error("MediaStore scan failed: ${ex.message}")
      scanError = ex.message
    }
    try {
      scanPublicDirs(files, seen)
    } catch (ex: Exception) {
      Logger.error("Public dirs scan failed: ${ex.message}")
      if (scanError == null) scanError = ex.message
    }
    val ret = JSObject()
    ret.put("name", null)
    ret.put("content", null)
    ret.put("permission", pendingPermission)
    ret.put("cancelled", false)
    ret.put("fallbackFiles", files)
    ret.put("fallbackError", if (files.length() == 0) scanError else null)
    invoke.resolve(ret)
  }

  private fun isBackupName(name: String): Boolean {
    val lower = name.lowercase()
    return lower.endsWith(".musebackup") || lower.endsWith(".json")
  }

  private fun addFallback(
    files: JSONArray, seen: HashSet<String>,
    name: String, uri: String, location: String, size: Long
  ) {
    if (!isBackupName(name) || files.length() >= 50) return
    val key = name.lowercase() + "|" + size
    if (!seen.add(key)) return
    val item = JSObject()
    item.put("name", name)
    item.put("uri", uri)
    item.put("location", location)
    item.put("size", size)
    files.put(item)
  }

  private fun scanMediaStore(files: JSONArray, seen: HashSet<String>) {
    // Android 10+: Downloads collection. Without storage permission this
    // may only return files this app owns — handled gracefully (empty),
    // direct File scan below is the other leg.
    if (Build.VERSION.SDK_INT >= 29) {
      val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
      val projection = arrayOf(
        MediaStore.Downloads._ID,
        MediaStore.Downloads.DISPLAY_NAME,
        MediaStore.Downloads.SIZE,
        MediaStore.Downloads.RELATIVE_PATH
      )
      activity.contentResolver.query(collection, projection, null, null,
        MediaStore.Downloads.DATE_MODIFIED + " DESC")?.use { cursor ->
        val idIdx = cursor.getColumnIndexOrThrow(MediaStore.Downloads._ID)
        val nameIdx = cursor.getColumnIndexOrThrow(MediaStore.Downloads.DISPLAY_NAME)
        val sizeIdx = cursor.getColumnIndex(MediaStore.Downloads.SIZE)
        val pathIdx = cursor.getColumnIndex(MediaStore.Downloads.RELATIVE_PATH)
        while (cursor.moveToNext()) {
          val name = cursor.getString(nameIdx) ?: continue
          val uri = ContentUris.withAppendedId(collection, cursor.getLong(idIdx))
          val loc = if (pathIdx >= 0) cursor.getString(pathIdx) ?: "Download" else "Download"
          addFallback(files, seen, name, uri.toString(), loc,
            if (sizeIdx >= 0) cursor.getLong(sizeIdx) else 0L)
        }
      }
    }
    // Files collection covers Documents on older Android / granted perm.
    val filesUri = MediaStore.Files.getContentUri("external")
    val projection = arrayOf(
      MediaStore.Files.FileColumns._ID,
      MediaStore.Files.FileColumns.DISPLAY_NAME,
      MediaStore.Files.FileColumns.SIZE
    )
    val selection = MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE ? OR " +
      MediaStore.Files.FileColumns.DISPLAY_NAME + " LIKE ?"
    activity.contentResolver.query(filesUri, projection, selection,
      arrayOf("%.musebackup", "%.json"),
      MediaStore.Files.FileColumns.DATE_MODIFIED + " DESC")?.use { cursor ->
      val idIdx = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns._ID)
      val nameIdx = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DISPLAY_NAME)
      val sizeIdx = cursor.getColumnIndex(MediaStore.Files.FileColumns.SIZE)
      while (cursor.moveToNext()) {
        val name = cursor.getString(nameIdx) ?: continue
        val uri = ContentUris.withAppendedId(filesUri, cursor.getLong(idIdx))
        addFallback(files, seen, name, uri.toString(), "Penyimpanan",
          if (sizeIdx >= 0) cursor.getLong(sizeIdx) else 0L)
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun scanPublicDirs(files: JSONArray, seen: HashSet<String>) {
    val dirs = listOf(
      Environment.DIRECTORY_DOWNLOADS to "Download",
      Environment.DIRECTORY_DOCUMENTS to "Documents"
    )
    for ((type, label) in dirs) {
      val dir = Environment.getExternalStoragePublicDirectory(type) ?: continue
      val children = try { dir.listFiles() } catch (ex: Exception) { null } ?: continue
      for (child in children) {
        if (child.isFile && child.canRead()) {
          addFallback(files, seen, child.name, Uri.fromFile(child).toString(),
            label, child.length())
        }
      }
    }
  }

  /** Read a file chosen from the built-in fallback list. */
  @Command
  fun readBackupFile(invoke: Invoke) {
    try {
      val uriString = invoke.getArgs().getString("uri")
      if (uriString.isNullOrBlank()) throw IllegalStateException("File tidak dipilih")
      val uri = Uri.parse(uriString)
      val name = displayName(uri)
      if (!isBackupName(name) && !isBackupName(uriString)) {
        throw IllegalStateException("Hanya file .musebackup / .json yang bisa dibaca")
      }
      val content = if (uri.scheme == "file") {
        val file = File(uri.path ?: throw IllegalStateException("Path file kosong"))
        // Only Download/Documents, never arbitrary paths from frontend.
        val allowed = listOf(
          Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
          Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
        ).filterNotNull().map { it.canonicalPath }
        val canonical = file.canonicalPath
        if (allowed.none { canonical.startsWith(it + File.separator) }) {
          throw IllegalStateException("File di luar folder Download/Documents")
        }
        FileInputStream(file).use { input ->
          val bytes = input.readBytes()
          if (bytes.size > 50 * 1024 * 1024) {
            throw IllegalStateException("File backup terlalu besar (maksimal 50 MB)")
          }
          String(bytes, Charsets.UTF_8)
        }
      } else {
        readUriText(uri)
      }
      val ret = JSObject()
      ret.put("name", name)
      ret.put("content", content)
      ret.put("permission", pendingPermission)
      ret.put("cancelled", false)
      invoke.resolve(ret)
    } catch (ex: Exception) {
      Logger.error("readBackupFile failed: ${ex.message}")
      invoke.reject("File tidak bisa dibaca: ${ex.message ?: ex.javaClass.simpleName}")
    }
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
