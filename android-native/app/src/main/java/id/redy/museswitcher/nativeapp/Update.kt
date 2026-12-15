package id.redy.museswitcher.nativeapp

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

data class UpdateInfo(val version: String, val assetName: String, val downloadUrl: String, val sizeBytes: Long)

/** Pure logic: version compare + GitHub release asset parsing (unit-tested). */
object UpdateLogic {
    const val REPO = "redyrn/muse-switcher"
    const val RELEASES_URL = "https://api.github.com/repos/$REPO/releases?per_page=30"
    private val ASSET = Regex("""^Muse-Switcher-Android-Native-(\d+\.\d+\.\d+)-release\.apk$""")

    fun parseVersion(v: String): List<Int>? {
        val clean = v.trim().removePrefix("android-v").removePrefix("v")
        if (!clean.matches(Regex("""\d+\.\d+\.\d+"""))) return null
        return clean.split(".").map { it.toInt() }
    }

    /** >0 if a newer than b, <0 if older, 0 equal; null if unparsable. */
    fun compareVersions(a: String, b: String): Int? {
        val pa = parseVersion(a) ?: return null
        val pb = parseVersion(b) ?: return null
        for (i in 0..2) if (pa[i] != pb[i]) return pa[i].compareTo(pb[i])
        return 0
    }

    fun isNewer(candidate: String, current: String): Boolean =
        (compareVersions(candidate, current) ?: -1) > 0

    /** Highest-version Android APK asset across releases; drafts skipped. */
    fun latestUpdate(releasesJson: String): UpdateInfo? {
        val releases = JSONArray(releasesJson)
        var best: UpdateInfo? = null
        for (i in 0 until releases.length()) {
            val rel = releases.optJSONObject(i) ?: continue
            if (rel.optBoolean("draft")) continue
            val assets = rel.optJSONArray("assets") ?: continue
            for (j in 0 until assets.length()) {
                val asset = assets.optJSONObject(j) ?: continue
                val name = asset.optString("name")
                val version = ASSET.matchEntire(name)?.groupValues?.get(1) ?: continue
                val url = asset.optString("browser_download_url")
                if (!url.startsWith("https://")) continue
                val info = UpdateInfo(version, name, url, asset.optLong("size", 0L))
                if (best == null || isNewer(version, best.version)) best = info
            }
        }
        return best
    }

    fun formatSize(bytes: Long): String = when {
        bytes <= 0 -> "ukuran tidak diketahui"
        bytes < 1024 * 1024 -> "${bytes / 1024} KB"
        else -> String.format("%.1f MB", bytes / 1048576.0)
    }
}

object Updater {
    fun currentVersion(ctx: Context): String = try {
        ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "0.0.0"
    } catch (e: Exception) { "0.0.0" }

    /** Blocking; call on IO dispatcher. Throws with Indonesian message. */
    fun checkLatest(): UpdateInfo? {
        val conn = (URL(UpdateLogic.RELEASES_URL).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000; readTimeout = 15000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("User-Agent", "muse-switcher-android")
        }
        try {
            if (conn.responseCode != 200)
                throw IllegalStateException("GitHub menjawab ${conn.responseCode}. Coba lagi nanti.")
            return UpdateLogic.latestUpdate(conn.inputStream.bufferedReader().readText())
        } catch (e: IllegalStateException) { throw e }
        catch (e: Exception) { throw IllegalStateException("Gagal memeriksa update: ${e.message ?: "jaringan tidak tersedia"}") }
        finally { conn.disconnect() }
    }

    /** Blocking download to app cache; onProgress 0..100 or -1 unknown. */
    fun download(ctx: Context, info: UpdateInfo, onProgress: (Int) -> Unit): File {
        val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
        val out = File(dir, info.assetName)
        var url = info.downloadUrl
        repeat(5) {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 20000; readTimeout = 60000; instanceFollowRedirects = false
                setRequestProperty("User-Agent", "muse-switcher-android")
            }
            try {
                when (conn.responseCode) {
                    in 300..399 -> {
                        url = conn.getHeaderField("Location")
                            ?: throw IllegalStateException("Unduhan dialihkan tanpa tujuan.")
                        return@repeat
                    }
                    200 -> {
                        val total = conn.contentLengthLong
                        conn.inputStream.use { input ->
                            out.outputStream().use { output ->
                                val buf = ByteArray(64 * 1024); var done = 0L
                                while (true) {
                                    val n = input.read(buf); if (n < 0) break
                                    output.write(buf, 0, n); done += n
                                    onProgress(if (total > 0) (done * 100 / total).toInt() else -1)
                                }
                            }
                        }
                        if (out.length() == 0L) throw IllegalStateException("File update kosong.")
                        return out
                    }
                    else -> throw IllegalStateException("Unduhan gagal (HTTP ${conn.responseCode}).")
                }
            } catch (e: IllegalStateException) { throw e }
            catch (e: Exception) { throw IllegalStateException("Unduhan gagal: ${e.message ?: "jaringan terputus"}") }
            finally { conn.disconnect() }
        }
        throw IllegalStateException("Terlalu banyak pengalihan unduhan.")
    }

    fun canInstall(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 26 || ctx.packageManager.canRequestPackageInstalls()

    fun unknownAppsSettingsIntent(ctx: Context): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName))

    fun installIntent(ctx: Context, apk: File): Intent {
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".fileprovider", apk)
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }
}
