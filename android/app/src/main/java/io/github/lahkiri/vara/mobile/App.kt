package io.github.lahkiri.vara.mobile

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.github.lahkiri.vara.mobile.linux.LinuxEnv
import io.github.lahkiri.vara.mobile.linux.LinuxLink
import io.github.lahkiri.vara.mobile.linux.Shell
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors

/** One client, one local engine and one worker pool for the whole app. */
class App : Application() {
    lateinit var prefs: Prefs
        private set
    lateinit var client: HostClient
        private set
    lateinit var outbox: Outbox
        private set
    lateinit var local: LocalRuntime
        private set
    lateinit var mirror: Mirror
        private set
    lateinit var linux: LinuxEnv
        private set
    /** Requests to the Linux VARA: 127.0.0.1 only, with its owner token. */
    lateinit var linuxLink: LinuxLink
        private set
    /** The terminal's shell, kept while the app lives so leaving the screen does not end a running command. */
    var shell: Shell? = null

    override fun onCreate() {
        super.onCreate()
        // First: whatever fails after this line leaves a file that says why (Settings → Last crash).
        Crash.install(File(filesDir, "crashes"), "VARA ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) · Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}) · ${Build.MANUFACTURER} ${Build.MODEL}")
        prefs = Prefs(this)
        ClientIdentity.configure(BuildConfig.VERSION_NAME) { prefs.language.ifEmpty { Locale.getDefault().language } }
        client = HostClient(prefs)
        outbox = Outbox(prefs.textStore)
        mirror = Mirror(filesDir)
        local = LocalRuntime(this, prefs)
        linux = LinuxEnv(File(applicationInfo.nativeLibraryDir), File(filesDir, "linux"), Build.SUPPORTED_ABIS.toList(), object : LinuxEnv.TokenStore {
            override fun get(): String? = try { prefs.linuxToken?.let { SecretBox.open(it, SecretBox.LINUX) } } catch (_: Exception) { null }
            override fun put(token: String) { prefs.linuxToken = SecretBox.seal(token, SecretBox.LINUX) }
        })
        linuxLink = LinuxLink(LinuxEnv.PORT, { linux.token() }) { m, url, body, bearer -> client.raw(m, url, body, bearer, 15_000) }
        var wasRunning = false
        linux.listen { st ->
            val now = st.phase == LinuxEnv.Phase.RUNNING
            if (now && !wasRunning) App.io.execute { shareModelWithLinux() }
            wasRunning = now
        }
        App.io.execute { linux.refresh() }
        // A turn cut short by a killed process is reported as interrupted, and its open approvals as expired.
        if (local.runningCount() == 0) App.io.execute { local.engine.recover() }
        Notify.channels(this)
        // Arming a JobScheduler job is allowed from the background (unlike a foreground service): this keeps the
        // update watcher at the person's interval even when the process was restarted by the system.
        UpdateWatcher.schedule(this)
        // The notification service is started from the screens (and after a reboot), never from here: this runs
        // in the background too, when the system restarts the process, and Android refuses a foreground service
        // started from the background, which would crash the app.
    }

    /**
     * When the Linux VARA starts with no usable model and this phone has one, give it the same provider, model and
     * key (127.0.0.1 only), so the first message works. Returns true when it did. Background thread.
     */
    fun shareModelWithLinux(): Boolean = try {
        val sealed = prefs.sealedKey
        if (sealed == null || linuxLink.hasModel()) false
        else { linuxLink.useThisPhonesModel(prefs.provider, prefs.model, prefs.baseUrl, SecretBox.open(sealed)); true }
    } catch (e: Exception) {
        android.util.Log.w("vara", "sharing the model with Linux failed: ${e.javaClass.simpleName}")
        false
    }

    /** Send what was written offline, in order (background thread). Returns the host's refusals to show. */
    fun flushOutbox(sessionId: String? = null): List<String> =
        outbox.flush({ item ->
            client.call("POST", "/api/sessions/${item.sessionId}/messages", org.json.JSONObject().put("text", item.text).put("clientMsgId", item.clientMsgId))
        }, sessionId).second.map { (item, why) -> "\"${item.text.take(40)}\": $why" }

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
