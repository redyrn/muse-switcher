package id.redy.museswitcher.nativeapp

import java.util.Base64
import org.json.JSONObject
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

data class Account(val id: String, val alias: String, val email: String?, val displayName: String?, val authState: String, val hasCookies: Boolean)
data class Group(val id: String, val name: String, val memberCount: Int)
data class ImportResult(val accounts: List<Account>, val groups: List<Group>, val cookieAccountCount: Int)

/** Windows backup format muse-switcher-backup-v1: PBKDF2-HMAC-SHA256 -> AES-256-GCM.
 *  Cookie values are never read into UI state; only presence is counted. */
object Backup {
    fun import(content: String, passphrase: String): ImportResult {
        val root = JSONObject(content)
        val payload = if (root.optString("format") == "muse-switcher-backup-v1") decrypt(root, passphrase) else root
        return parse(payload)
    }

    fun decrypt(env: JSONObject, passphrase: String): JSONObject {
        require(passphrase.isNotEmpty()) { "Masukkan kata sandi backup dari aplikasi Windows" }
        fun b64(key: String): ByteArray = try {
            Base64.getDecoder().decode(env.getString(key))
        } catch (e: Exception) { throw IllegalArgumentException("File backup tidak lengkap ($key)") }
        val salt = b64("salt"); val iv = b64("iv"); val tag = b64("tag"); val ct = b64("ciphertext")
        require(iv.size == 12 && tag.size == 16) { "Header enkripsi backup tidak valid" }
        val iterations = env.optInt("iterations", 150000).coerceAtLeast(10000)
        val key = deriveKey(passphrase, salt, iterations)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
        val plain = try { cipher.doFinal(ct + tag) } catch (e: Exception) {
            throw IllegalArgumentException("Kata sandi salah atau file backup rusak")
        }
        return JSONObject(String(plain, Charsets.UTF_8))
    }

    fun deriveKey(passphrase: String, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(passphrase.toCharArray(), salt, iterations, 256)
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    fun parse(payload: JSONObject): ImportResult {
        val cookies = payload.optJSONObject("accountCookies")
        var cookieCount = 0
        val accounts = mutableListOf<Account>()
        val arr = payload.optJSONArray("accounts")
        if (arr != null) for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            val id = item.optString("id").ifBlank { "imported-${i + 1}" }
            val alias = item.optString("alias").ifBlank { item.optString("name") }.trim().ifBlank { "Akun ${i + 1}" }
            val hasCookies = (cookies?.optJSONArray(id)?.length() ?: 0) > 0
            if (hasCookies) cookieCount++
            accounts += Account(id, alias,
                item.optString("email").trim().ifBlank { null },
                item.optString("displayName").trim().ifBlank { null },
                item.optString("authState").ifBlank { "unknown" }, hasCookies)
        }
        require(accounts.isNotEmpty()) { "Tidak ada akun ditemukan di file itu" }
        val groups = mutableListOf<Group>()
        val garr = payload.optJSONArray("groupChats")
        if (garr != null) for (i in 0 until garr.length()) {
            val g = garr.optJSONObject(i) ?: continue
            groups += Group(g.optString("id").ifBlank { "group-${i + 1}" },
                g.optString("name").ifBlank { "Grup" },
                g.optJSONArray("members")?.length() ?: 0)
        }
        return ImportResult(accounts, groups, cookieCount)
    }

    /** Synthetic envelope for unit tests only (fixed salt/iv, never for real data). */
    fun encryptForTest(payload: JSONObject, passphrase: String, iterations: Int = 10000): JSONObject {
        val salt = ByteArray(16) { 7 }; val iv = ByteArray(12) { 3 }
        val key = deriveKey(passphrase, salt, iterations)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
        val combined = cipher.doFinal(payload.toString().toByteArray(Charsets.UTF_8))
        val ct = combined.copyOfRange(0, combined.size - 16)
        val tag = combined.copyOfRange(combined.size - 16, combined.size)
        fun enc(b: ByteArray) = Base64.getEncoder().encodeToString(b)
        return JSONObject().put("format", "muse-switcher-backup-v1").put("version", 1)
            .put("kdf", "PBKDF2-HMAC-SHA256").put("iterations", iterations).put("cipher", "AES-256-GCM")
            .put("salt", enc(salt)).put("iv", enc(iv)).put("tag", enc(tag)).put("ciphertext", enc(ct))
    }
}
