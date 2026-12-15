package id.redy.museswitcher.nativeapp

import org.junit.Assert.*
import org.junit.Test

class UpdateLogicTest {
    @Test fun versionCompare() {
        assertTrue(UpdateLogic.isNewer("0.1.7", "0.1.6"))
        assertTrue(UpdateLogic.isNewer("0.2.0", "0.1.9"))
        assertTrue(UpdateLogic.isNewer("1.0.0", "0.9.9"))
        assertFalse(UpdateLogic.isNewer("0.1.6", "0.1.6"))
        assertFalse(UpdateLogic.isNewer("0.1.5", "0.1.6"))
        assertEquals(0, UpdateLogic.compareVersions("android-v0.1.7", "0.1.7"))
        assertNull(UpdateLogic.compareVersions("bukan-versi", "0.1.6"))
        assertFalse(UpdateLogic.isNewer("bukan-versi", "0.1.6"))
    }

    @Test fun picksHighestAndroidApkAsset() {
        val json = """
        [
          {"tag_name":"v1.7.16","draft":false,"assets":[
            {"name":"Muse-Switcher-1.7.16-Windows-x64-setup.exe","browser_download_url":"https://example.com/win.exe","size":10}]},
          {"tag_name":"android-v0.1.6","draft":false,"assets":[
            {"name":"Muse-Switcher-Android-Native-0.1.6-release.apk","browser_download_url":"https://example.com/a16.apk","size":100},
            {"name":"Muse-Switcher-Android-Native-0.1.6-release.apk.sha256","browser_download_url":"https://example.com/a16.sha","size":1}]},
          {"tag_name":"android-v0.1.7","draft":false,"assets":[
            {"name":"Muse-Switcher-Android-Native-0.1.7-release.apk","browser_download_url":"https://example.com/a17.apk","size":200}]},
          {"tag_name":"android-v0.1.8","draft":true,"assets":[
            {"name":"Muse-Switcher-Android-Native-0.1.8-release.apk","browser_download_url":"https://example.com/a18.apk","size":300}]}
        ]""".trimIndent()
        val info = UpdateLogic.latestUpdate(json)
        assertNotNull(info)
        assertEquals("0.1.7", info!!.version)
        assertEquals("https://example.com/a17.apk", info.downloadUrl)
        assertEquals(200L, info.sizeBytes)
    }

    @Test fun noAndroidAssetReturnsNull() {
        assertNull(UpdateLogic.latestUpdate("[]"))
        assertNull(UpdateLogic.latestUpdate(
            """[{"draft":false,"assets":[{"name":"lain.apk","browser_download_url":"https://example.com/x.apk","size":1}]}]"""))
    }

    @Test fun formatSize() {
        assertEquals("ukuran tidak diketahui", UpdateLogic.formatSize(0))
        assertEquals("512 KB", UpdateLogic.formatSize(512 * 1024))
        assertEquals("1.1 MB", UpdateLogic.formatSize(1153433))
    }
}
