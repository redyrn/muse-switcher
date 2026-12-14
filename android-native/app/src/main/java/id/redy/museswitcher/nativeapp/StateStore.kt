package id.redy.museswitcher.nativeapp

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Local JSON state (accounts/groups metadata only, never cookie values). */
object StateStore {
    private fun file(ctx: Context) = File(ctx.filesDir, "state.json")
    fun load(ctx: Context): Pair<List<Account>, List<Group>> {
        val f = file(ctx); if (!f.exists()) return emptyList<Account>() to emptyList()
        return try {
            val r = Backup.parse(JSONObject(f.readText()).apply {
                if (!has("groupChats")) put("groupChats", optJSONArray("groups") ?: JSONArray())
            })
            r.accounts to r.groups
        } catch (e: Exception) { emptyList<Account>() to emptyList() }
    }
    fun save(ctx: Context, accounts: List<Account>, groups: List<Group>) {
        val root = JSONObject()
        root.put("accounts", JSONArray().apply { accounts.forEach { a ->
            put(JSONObject().put("id", a.id).put("alias", a.alias).put("email", a.email ?: "")
                .put("displayName", a.displayName ?: "").put("authState", a.authState))
        } })
        root.put("groupChats", JSONArray().apply { groups.forEach { g ->
            put(JSONObject().put("id", g.id).put("name", g.name)
                .put("members", JSONArray().apply { repeat(g.memberCount) { put(it) } }))
        } })
        val tmp = File(ctx.filesDir, "state.json.tmp")
        tmp.writeText(root.toString()); tmp.renameTo(file(ctx))
    }
    fun clear(ctx: Context) { file(ctx).delete() }
}
