package id.redy.museswitcher.nativeapp

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient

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
        // Must precede any WebView creation in this process.
        WebView.setDataDirectorySuffix("account-$slot-" + accountId.hashCode().toString(16))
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
        setContentView(wv)
        if (savedInstanceState == null) wv.loadUrl("https://muse.ai")
    }
    override fun onPause() { super.onPause(); CookieManager.getInstance().flush() }
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val wv = webView
        if (wv != null && wv.canGoBack()) wv.goBack() else super.onBackPressed()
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
