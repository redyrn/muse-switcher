package id.redy.museswitcher.nativeapp

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.graphics.Color
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Per-account session isolation: each account slot runs in its OWN process
 * (:account1..:account8 in the manifest) and calls
 * WebView.setDataDirectorySuffix() before any WebView is created in that
 * process, so cookies/localStorage are fully separated per account.
 * Honest limits: max 8 slots; first login per account is manual on the
 * phone (backup cookies are not injected in v1); killing the app may
 * require re-login if muse.ai expires the session.
 */
abstract class AccountWebViewActivity(private val slot: Int) : Activity() {
    private var webView: WebView? = null
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val accountId = intent.getStringExtra("accountId") ?: "slot$slot"
        // Must precede any WebView creation in this process, and may only
        // be called ONCE per process: a second call throws
        // IllegalStateException (field crash 2026-12-15: open account,
        // back to list, tap same account again in the still-alive
        // :accountN process). Guard with a process-static flag.
        if (DataDirectoryGuard.shouldSetSuffix(suffixApplied)) {
            try {
                WebView.setDataDirectorySuffix(
                    DataDirectoryGuard.suffix(slot, accountId))
            } catch (e: IllegalStateException) {
                // Already set in this process (e.g. by a previous
                // activity instance); reuse the existing directory.
            }
            suffixApplied = true
        }
        val wv = WebView(this)
        wv.settings.javaScriptEnabled = true
        wv.settings.domStorageEnabled = true
        wv.settings.databaseEnabled = true
        wv.settings.userAgentString = wv.settings.userAgentString.replace("; wv", "")
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)
        wv.webViewClient = WebViewClient()
        wv.webChromeClient = WebChromeClient()
        webView = wv
        // Slim native top bar so the Muse page is never fullscreen with
        // no way back (field report 2026-12-15). Plain Views on purpose:
        // slot activities stay lightweight, isolation unchanged.
        val label = AccountBarLogic.label(
            intent.getStringExtra("accountLabel"), slot)
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.rgb(28, 28, 30))
            setPadding(8, 8, 8, 8)
        }
        bar.addView(Button(this).apply {
            text = "\u2190 Akun"
            contentDescription = "Kembali ke daftar akun"
            setOnClickListener { finish() }
        })
        bar.addView(TextView(this).apply {
            text = label
            setTextColor(Color.WHITE)
            textSize = 14f
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            setPadding(16, 0, 16, 0)
        })
        bar.addView(Button(this).apply {
            text = "\u21bb"
            contentDescription = "Muat ulang halaman"
            setOnClickListener { wv.reload() }
        })
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(bar, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT))
        root.addView(wv, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        if (savedInstanceState == null) wv.loadUrl("https://muse.ai")
    }
    override fun onPause() {
        webView?.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }
    override fun onResume() { super.onResume(); webView?.onResume() }
    override fun onDestroy() {
        webView?.let { wv ->
            (wv.parent as? android.view.ViewGroup)?.removeView(wv)
            wv.stopLoading()
            wv.webChromeClient = null
            wv.destroy()
        }
        webView = null
        super.onDestroy()
    }
    companion object {
        // Process-static: survives activity recreation within the
        // :accountN process, resets only when the process dies.
        @Volatile private var suffixApplied = false
    }
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val wv = webView
        when (AccountBarLogic.backAction(wv?.canGoBack() == true)) {
            AccountBarLogic.BackAction.WEB_HISTORY -> wv?.goBack()
            AccountBarLogic.BackAction.RETURN_TO_LIST -> super.onBackPressed()
        }
    }
}
class Account1Activity : AccountWebViewActivity(1)
class Account2Activity : AccountWebViewActivity(2)
class Account3Activity : AccountWebViewActivity(3)
class Account4Activity : AccountWebViewActivity(4)
class Account5Activity : AccountWebViewActivity(5)
class Account6Activity : AccountWebViewActivity(6)
class Account7Activity : AccountWebViewActivity(7)
class Account8Activity : AccountWebViewActivity(8)

val ACCOUNT_ACTIVITIES = listOf(
    Account1Activity::class.java, Account2Activity::class.java, Account3Activity::class.java,
    Account4Activity::class.java, Account5Activity::class.java, Account6Activity::class.java,
    Account7Activity::class.java, Account8Activity::class.java)

/** Pure, unit-testable decisions for the account top bar. */
object AccountBarLogic {
    enum class BackAction { WEB_HISTORY, RETURN_TO_LIST }
    fun backAction(canGoBack: Boolean): BackAction =
        if (canGoBack) BackAction.WEB_HISTORY else BackAction.RETURN_TO_LIST
    fun label(accountLabel: String?, slot: Int): String =
        accountLabel?.trim()?.takeIf { it.isNotEmpty() } ?: "Akun $slot"
}

/** Pure, unit-testable guard for WebView.setDataDirectorySuffix. */
object DataDirectoryGuard {
    fun shouldSetSuffix(alreadyApplied: Boolean): Boolean = !alreadyApplied
    fun suffix(slot: Int, accountId: String): String =
        "account-$slot-" + accountId.hashCode().toString(16)
}
