package io.github.lahkiri.vara.mobile

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.res.Configuration
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import java.util.Locale
import java.util.concurrent.Executors

/** One client and one worker pool for the whole app. */
class App : Application() {
    lateinit var prefs: Prefs
        private set
    lateinit var client: HostClient
        private set

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        client = HostClient(prefs)
        Notify.channels(this)
        if (prefs.paired && prefs.notifications) InboxService.start(this)
    }

    companion object {
        val io = Executors.newFixedThreadPool(3)
        val main = Handler(Looper.getMainLooper())
    }
}

val Context.app: App get() = applicationContext as App

/** Run off the main thread, deliver on it. Errors arrive as the host's own message when it gave one. */
fun <T> Activity.work(job: () -> T, done: (T) -> Unit, failed: (String) -> Unit = { toast(it) }) {
    App.io.execute {
        val r = runCatching(job)
        App.main.post {
            if (isFinishing || isDestroyed) return@post
            r.fold(done) { e -> failed(friendly(this, e)) }
        }
    }
}

fun friendly(c: Context, e: Throwable): String = when {
    e is HttpError && e.status == 410 -> c.getString(R.string.err_signed_out)
    e is HttpError -> e.message ?: c.getString(R.string.err_generic)
    e is java.net.SocketTimeoutException || e is java.net.ConnectException || e is java.net.UnknownHostException -> c.getString(R.string.err_unreachable)
    else -> e.message ?: c.getString(R.string.err_generic)
}

fun Context.toast(s: String) = android.widget.Toast.makeText(this, s, android.widget.Toast.LENGTH_LONG).show()

/** Every screen follows the app's language choice (Arabic, English, or the phone's), right-to-left included. */
abstract class BaseActivity : Activity() {
    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(withLanguage(base))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        actionBar?.setDisplayHomeAsUpEnabled(this !is MainActivity && this !is PairActivity)
    }

    override fun onNavigateUp(): Boolean {
        finish()
        return true
    }
}

fun withLanguage(base: Context): Context {
    val lang = Prefs(base).language
    if (lang.isEmpty()) return base
    val locale = Locale(lang)
    Locale.setDefault(locale)
    val cfg = Configuration(base.resources.configuration)
    cfg.setLocale(locale)
    cfg.setLayoutDirection(locale)
    return base.createConfigurationContext(cfg)
}
