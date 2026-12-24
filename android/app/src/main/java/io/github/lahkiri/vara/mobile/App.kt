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
import io.github.lahkiri.vara.mobile.term.TermSession
import io.github.lahkiri.vara.mobile.web.BrowserDoor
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
    /** The providers and models of this phone's own sessions. */
    lateinit var models: PhoneModels
        private set
    lateinit var mirror: Mirror
        private set
    lateinit var linux: LinuxEnv
        private set
    /** Requests to the Linux VARA: 127.0.0.1 only, with its owner token. */
    lateinit var linuxLink: LinuxLink
        private set
    /** The open terminal, kept while the app lives so leaving the screen does not end a running command. */
    var terminal: TermSession? = null
    /** Copies of the Linux sessions, so they are there to read while Linux starts. */
    lateinit var linuxMirror: Mirror
        private set

    override fun onCreate() {
        super.onCreate()
        // The agent's browser runs pages from the internet in a process of its own: none of what follows belongs there.
        if (inBrowserProcess()) return
        // First: whatever fails after this line leaves a file that says why (Settings → Last crash).
        Crash.install(File(filesDir, "crashes"), "VARA ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) · Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}) · ${Build.MANUFACTURER} ${Build.MODEL}")
        prefs = Prefs(this)
        AppUpdate.settle(this, prefs)
        ClientIdentity.configure(BuildConfig.VERSION_NAME) { prefs.language.ifEmpty { Locale.getDefault().language } }
        client = HostClient(prefs)
        outbox = Outbox(prefs.textStore)
        mirror = Mirror(filesDir)
        linuxMirror = Mirror(File(filesDir, "linux-copies"))
        models = PhoneModels(prefs.textStore, { SecretBox.seal(it) }, { SecretBox.open(it) })
        // Up to 0.8.2 the phone kept one provider: it becomes the first of the list, with its key.
        models.adopt(prefs.provider, prefs.model, prefs.baseUrl, prefs.sealedKey, prefs.keyHint, prefs.keyFor)
        prefs.dropOldProvider()
        local = LocalRuntime(this, prefs, models)
        linux = LinuxEnv(File(applicationInfo.nativeLibraryDir), File(filesDir, "linux"), Build.SUPPORTED_ABIS.toList(), object : LinuxEnv.TokenStore {
            override fun get(): String? = try { prefs.linuxToken?.let { SecretBox.open(it, SecretBox.LINUX) } } catch (_: Exception) { null }
            override fun put(token: String) { prefs.linuxToken = SecretBox.seal(token, SecretBox.LINUX) }
        }) { pid, gently -> runCatching { android.system.Os.kill(pid, if (gently) android.system.OsConstants.SIGTERM else android.system.OsConstants.SIGKILL) } }
        linux.lends = { browserDoor()?.let { mapOf("VARA_BROWSER_DOOR" to it.address) } ?: emptyMap() }
        linuxLink = LinuxLink(LinuxEnv.PORT, { linux.token() }) { m, url, body, bearer -> client.raw(m, url, body, bearer, patience(m, url.substringAfter("127.0.0.1").let { "/" + it.substringAfter('/') }, 15_000)) }
        var wasRunning = false
        linux.listen { st ->
            val now = st.phase == LinuxEnv.Phase.RUNNING
            if (now && !wasRunning) App.io.execute {
                // One that outlived the app knows the door by its address: it is there again.
                if (prefs.browserDoor != null) browserDoor()
                if (prefs.linuxModelDue) passModelToLinux() else if (shareModelWithLinux()) main.post { onModels?.invoke() }
            }
            wasRunning = now
        }
        App.io.execute { linux.find() }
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

    private var door: BrowserDoor? = null

    /** The app's web engine for the VARA in Linux, or null when this phone's cannot be used. Never on the main thread. */
    @Synchronized
    fun browserDoor(): BrowserDoor? {
        door?.let { return it }
        if (local.browser.lacks() != null) return null
        val (port, secret) = try { prefs.browserDoor?.let { SecretBox.open(it, SecretBox.LINUX) }?.split(' ')?.let { it[0].toInt() to it[1] } } catch (_: Exception) { null } ?: (0 to BrowserDoor.newSecret())
        // Another app may have taken the port meanwhile: then a VARA that still knows the old one has no browser until it starts again.
        val d = try { BrowserDoor(local.browser, secret, port, self) } catch (_: java.io.IOException) { runCatching { BrowserDoor(local.browser, BrowserDoor.newSecret(), 0, self) }.getOrNull() ?: return null }
        prefs.browserDoor = SecretBox.seal("${d.port} ${d.address.substringAfterLast('/')}", SecretBox.LINUX)
        local.tick { d.sweep() }
        door = d
        return d
    }

    private fun inBrowserProcess(): Boolean {
        val name = if (Build.VERSION.SDK_INT >= 28) getProcessName() else runCatching { File("/proc/self/cmdline").readText().trimEnd('\u0000') }.getOrDefault("")
        return name.endsWith(":web")
    }

    /** Told when the phone's Linux was given a model, so lists of models read before that are read again. */
    @Volatile var onModels: (() -> Unit)? = null

    /** The app as its agent sees it, and the settings it may change on a card. */
    val self by lazy { AppSelf(this) }
    /** Told on the main thread when the agent changed a setting: the open screen follows. */
    @Volatile var onSetting: ((String) -> Unit)? = null

    /** The session the person is looking at now, or null. */
    @Volatile var watching: String? = null

    /** Start the phone's Linux when it is installed, wanted and not running. Never throws: Android may refuse a start from the background, and the next look tries again. */
    fun keepLinux() {
        if (!prefs.linuxOn || linux.running || linux.installed() == null) return
        if (linux.status.phase == LinuxEnv.Phase.INSTALLING || linux.status.phase == LinuxEnv.Phase.STARTING) return
        try { LinuxService.start(this) } catch (_: IllegalStateException) { } catch (_: SecurityException) { }
    }

    /**
     * The phone's Linux, running: a session on this phone was opened or written to, so it is started when it is not.
     * Blocking, for worker threads. Throws when it cannot run.
     */
    fun needLinux() {
        if (linux.running) return
        if (linux.installed() == null) throw java.io.IOException(getString(R.string.lx_none))
        if (linux.status.phase == LinuxEnv.Phase.FAILED) linux.refresh() // an old failure says nothing about this try
        main.post { prefs.linuxOn = true; keepLinux() }
        val end = System.currentTimeMillis() + 100_000
        var idle = 0
        while (System.currentTimeMillis() < end) {
            if (linux.running && linux.status.phase == LinuxEnv.Phase.RUNNING) return
            if (linux.status.phase == LinuxEnv.Phase.FAILED) break
            Thread.sleep(250)
            // It was being updated a moment ago, or Android refused the first try.
            if (linux.status.phase == LinuxEnv.Phase.READY && ++idle % 12 == 0) main.post { keepLinux() }
        }
        throw java.io.IOException(linux.status.error ?: getString(R.string.lx_failed))
    }

    /**
     * When the Linux VARA starts with no usable model and this phone has one, give it the same provider, model and
     * key (127.0.0.1 only), so the first message works. Returns true when it did. Background thread.
     */
    fun shareModelWithLinux(): Boolean = try {
        val c = models.active()
        val key = c?.let { models.key(it.provider) }
        if (c == null || key == null && !models.keyless(c.provider) || linuxLink.hasModel()) false
        else { linuxLink.useThisPhonesModel(c, key); true }
    } catch (e: Exception) {
        android.util.Log.w("vara", "sharing the model with Linux failed: ${e.javaClass.simpleName}")
        false
    }

    /**
     * The model chosen in this phone's settings, given to the full agent here as well: they are one list to the person.
     * While Linux is off it is kept as due and passed when it starts. Background thread.
     */
    fun passModelToLinux() {
        if (linux.installed() == null) return
        val c = models.active() ?: return
        val key = models.key(c.provider)
        if (key == null && !models.keyless(c.provider)) return
        prefs.linuxModelDue = true
        if (!linux.running) return
        try {
            linuxLink.useThisPhonesModel(c, key)
            prefs.linuxModelDue = false
            main.post { onModels?.invoke() }
        } catch (e: Exception) {
            android.util.Log.w("vara", "passing the model to Linux failed: ${e.javaClass.simpleName}")
        }
    }

    /**
     * A session of the light agent goes on in the full one on this phone: its words, and its files in a folder of their
     * own under /root/work. Nothing changes here until the full agent has taken it. Blocking. Returns its new id.
     */
    fun toFullAgent(id: String): String {
        needLinux()
        if (!linuxLink.hasModel() && !shareModelWithLinux()) throw java.io.IOException(getString(R.string.lx_need_model))
        val bundle = local.engine.exportBundle(id)
        val from = local.store.workspace(id).root
        val distro = linux.installed()?.first
        if (distro != null && from.walkTopDown().any { it.isFile }) {
            val name = Regex("[^\\p{L}\\p{N}]+").replace(local.store.meta(id)?.title.orEmpty(), "-").trim('-').take(32).ifEmpty { "phone" } + "-" + id.take(4)
            from.copyRecursively(File(linux.rootfs(distro), "root/work/$name"), overwrite = true)
            bundle.put("folder", "/root/work/$name")
        }
        val there = org.json.JSONObject(linuxLink.call("POST", "/api/sessions/import", bundle)).getString("id")
        local.engine.markMoved(id, "linux", there)
        local.closeBrowser(id)
        return there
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

/** Run off the main thread, deliver on it. A failure arrives in the person's words ([Problems]). */
fun <T> Activity.work(job: () -> T, done: (T) -> Unit, failed: (Said) -> Unit = { toast(it.line) }) {
    App.io.execute {
        val r = runCatching(job)
        App.main.post {
            if (isFinishing || isDestroyed) return@post
            r.fold(done) { e -> failed(Problems.of(this, e)) }
        }
    }
}

/** A failure in one line, for a message that leaves by itself. */
fun friendly(c: Context, e: Throwable): String = Problems.of(c, e).line

fun Context.toast(s: String) = android.widget.Toast.makeText(this, s, android.widget.Toast.LENGTH_LONG).show()

/** Every screen follows the app's language choice (Arabic, English, or the phone's), right-to-left included. */
fun withLanguage(base: Context): Context {
    val lang = Prefs(base).language.ifEmpty { base.resources.configuration.locales[0].language.takeIf { it == "ar" } ?: return base }
    // Arabic with the digits VARA uses everywhere (1, 2, 3): versions, costs and code stay one system.
    val locale = if (lang == "ar") Locale.forLanguageTag("ar-u-nu-latn") else Locale(lang)
    Locale.setDefault(locale)
    val cfg = Configuration(base.resources.configuration)
    cfg.setLocale(locale)
    cfg.setLayoutDirection(locale)
    return base.createConfigurationContext(cfg)
}
