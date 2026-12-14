package id.redy.museswitcher.nativeapp

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class BackupTest {
    private fun payload() = JSONObject()
        .put("accounts", JSONArray()
            .put(JSONObject().put("id", "a1").put("alias", "Akun Uji").put("email", "uji@example.invalid").put("authState", "ready"))
            .put(JSONObject().put("id", "a2").put("alias", "Akun Dua")))
        .put("accountCookies", JSONObject().put("a1", JSONArray().put(JSONObject().put("name", "x"))))
        .put("groupChats", JSONArray().put(JSONObject().put("id", "g1").put("name", "Grup Uji")
            .put("members", JSONArray().put("a1").put("a2"))))

    @Test fun syntheticRoundTrip() {
        val env = Backup.encryptForTest(payload(), "kata-sandi-uji")
        val result = Backup.import(env.toString(), "kata-sandi-uji")
        assertEquals(2, result.accounts.size)
        assertEquals("Akun Uji", result.accounts[0].alias)
        assertTrue(result.accounts[0].hasCookies)
        assertEquals(1, result.cookieAccountCount)
        assertEquals(1, result.groups.size)
        assertEquals(2, result.groups[0].memberCount)
    }
    @Test fun wrongPasswordRejected() {
        val env = Backup.encryptForTest(payload(), "benar")
        try { Backup.import(env.toString(), "salah"); fail("harus gagal") }
        catch (e: Exception) { assertTrue(e.message!!.contains("Kata sandi salah")) }
    }
    @Test fun emptyPasswordRejected() {
        val env = Backup.encryptForTest(payload(), "benar")
        try { Backup.import(env.toString(), ""); fail("harus gagal") }
        catch (e: Exception) { assertTrue(e.message!!.contains("kata sandi")) }
    }
    @Test fun plainJsonParses() {
        val result = Backup.import(payload().toString(), "")
        assertEquals(2, result.accounts.size)
    }
    @Test fun noAccountsRejected() {
        try { Backup.import(JSONObject().put("accounts", JSONArray()).toString(), ""); fail("harus gagal") }
        catch (e: Exception) { assertTrue(e.message!!.contains("Tidak ada akun")) }
    }
}
