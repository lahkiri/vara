package io.github.lahkiri.vara.mobile.web

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.LocalSocket
import android.net.LocalSocketAddress
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.webkit.WebView
import java.io.File
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger

/** The size of a page in points, and how many of the screen's pixels one point is. */
data class PageSize(val width: Int, val height: Int, val dpr: Double = 1.0, val mobile: Boolean = true) {
    /** The display behind it: Android wants whole pixels and whole dots an inch. */
    val dpi: Int get() = (160 * dpr).toInt().coerceIn(120, 640)
    val pixelsWide: Int get() = (width * dpi / 160.0).toInt().coerceIn(200, 4000)
    val pixelsHigh: Int get() = (height * dpi / 160.0).toInt().coerceIn(200, 4000)
}

/** Where tabs come from: the phone's web engine on the phone, a scripted one in the tests. Every call may wait. */
interface WebEngine {
    /** Why there is none that can be used, or null: [NONE], [OLD]. */
    fun lacks(): String?
    /** It takes a finger's events ([WebTab]). */
    val fingers: Boolean
    fun open(size: PageSize): Int
    fun door(tab: Int): Cdp
    fun size(tab: Int, size: PageSize)
    fun close(tab: Int)

    companion object {
        const val NONE = "none"
        const val OLD = "old"
    }
}

/**
 * Starts the browser's process and opens doors to its tabs. The process is there while a tab is. Never on the main
 * thread: every call waits.
 */
class BrowserEngine(private val context: Context) : WebEngine, DoorTabs {
    private val thread = HandlerThread("vara-browser").apply { start() }
    private val answers = ConcurrentHashMap<Int, CompletableFuture<Bundle>>()
    private val calls = AtomicInteger(1)
    private val next = AtomicInteger(1)
    private val inbox = Messenger(Handler(thread.looper) { m -> answers.remove(m.arg1)?.complete(m.data); true })
    private val tabs = ConcurrentHashMap.newKeySet<Int>()
    private var bound: ServiceConnection? = null
    @Volatile private var service: Messenger? = null
    @Volatile var pid = 0
        private set

    /** Below this the engine lacks what the gate or the page reader needs; the store updates it apart from Android. */
    override fun lacks(): String? = if (engine() == null) WebEngine.NONE else if (version() < OLDEST) WebEngine.OLD else null
    override val fingers: Boolean get() = version() >= TOUCH

    private fun engine() = try { WebView.getCurrentWebViewPackage() } catch (_: Exception) { null }
    private fun version(): Int = engine()?.versionName?.substringBefore('.')?.toIntOrNull() ?: Int.MAX_VALUE
    /** The engine's own name on this phone, to update it in the store. */
    fun enginePackage(): String? = engine()?.packageName

    @Synchronized
    private fun start() {
        if (service != null) return
        val ready = CompletableFuture<Messenger>()
        val c = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName, binder: IBinder) { ready.complete(Messenger(binder)) }
            // Android ended the process (memory), or it fell over. Bound, it would come back empty: it is started afresh when needed.
            override fun onServiceDisconnected(name: ComponentName) { Thread { synchronized(this@BrowserEngine) { if (bound === this) stop() } }.start() }
        }
        if (!context.bindService(Intent(context, BrowserService::class.java), c, Context.BIND_AUTO_CREATE or Context.BIND_IMPORTANT)) {
            runCatching { context.unbindService(c) }
            throw IOException("Android did not start the browser")
        }
        bound = c
        service = try { ready.get(30, TimeUnit.SECONDS) } catch (_: TimeoutException) { stop(); throw IOException("Android did not start the browser") }
    }

    private fun ask(what: Int, vararg args: Pair<String, Int>) {
        val s = service ?: throw IOException(CLOSED)
        val id = calls.getAndIncrement()
        val f = CompletableFuture<Bundle>()
        answers[id] = f
        val b = try {
            s.send(Message.obtain(null, what, id, 0).apply { data = Bundle().apply { for ((k, v) in args) putInt(k, v) }; replyTo = inbox })
            f.get(30, TimeUnit.SECONDS)
        } catch (_: android.os.DeadObjectException) {
            throw IOException(CLOSED)
        } catch (e: ExecutionException) {
            throw e.cause ?: e
        } catch (_: TimeoutException) {
            throw IOException("the browser did not answer")
        } finally {
            answers.remove(id)
        }
        b.getString("error")?.let { throw IOException(it) }
        pid = b.getInt("pid")
    }

    private fun link(): Link {
        val s = LocalSocket()
        try {
            s.connect(LocalSocketAddress("webview_devtools_remote_$pid", LocalSocketAddress.Namespace.ABSTRACT))
        } catch (e: IOException) {
            s.close()
            throw e
        }
        return object : Link {
            override val input = s.inputStream
            override val output = s.outputStream
            override fun close() {
                runCatching { s.shutdownInput() }
                runCatching { s.shutdownOutput() }
                s.close()
            }
        }
    }

    override fun open(size: PageSize): Int {
        val id = next.getAndIncrement()
        tabs += id
        try {
            start()
            ask(BrowserService.OPEN, "tab" to id, "w" to size.pixelsWide, "h" to size.pixelsHigh, "dpi" to size.dpi)
        } catch (e: Exception) {
            close(id)
            throw e
        }
        return id
    }

    /** The page behind a tab opened as `about:blank#vara-<tab>`, by the engine's own name for it. */
    override fun page(tab: Int): String {
        var why: Exception? = null
        repeat(50) {
            if (tab !in tabs) throw IOException(CLOSED)
            try {
                val l = Cdp.pages(link())
                for (i in 0 until l.length()) l.getJSONObject(i).let { if (it.optString("url").endsWith("#vara-$tab")) return it.getString("id") }
            } catch (e: IOException) {
                why = e
            }
            Thread.sleep(200)
        }
        throw IOException("the browser's page did not open" + (why?.message?.let { ": $it" } ?: ""))
    }

    override fun door(tab: Int): Cdp = Cdp.open(link(), "/devtools/page/" + page(tab))

    /** A raw way to the engine, for the program that speaks the protocol itself (BrowserDoor). */
    override fun raw(): Link = link()

    override fun size(tab: Int, size: PageSize) = ask(BrowserService.SIZE, "tab" to tab, "w" to size.pixelsWide, "h" to size.pixelsHigh, "dpi" to size.dpi)

    override fun close(tab: Int) {
        if (!tabs.remove(tab)) return
        runCatching { ask(BrowserService.CLOSE, "tab" to tab) }
        synchronized(this) { if (tabs.isEmpty()) stop() }
    }

    @Synchronized
    private fun stop() {
        val c = bound
        bound = null
        service = null
        pid = 0
        tabs.clear()
        c?.let { runCatching { context.unbindService(it) } }
        for (a in answers.values) a.completeExceptionally(IOException(CLOSED))
        answers.clear()
    }

    override fun wipe() { if (tabs.isEmpty()) forget() else ask(BrowserService.WIPE) }

    /** How much the browser keeps between two uses. */
    fun kept(): Long = data().sumOf { d -> d.walkBottomUp().filter { it.isFile }.sumOf { it.length() } }

    private fun data(): List<File> = if (Build.VERSION.SDK_INT < 28) emptyList() else listOf(File(context.dataDir, "app_webview_" + BrowserService.DATA), File(context.cacheDir, "webview_" + BrowserService.DATA), File(context.cacheDir, "WebView_" + BrowserService.DATA))

    /** Forget every sign-in: close all, and remove what the engine kept. */
    fun forget() {
        synchronized(this) { stop() }
        start()
        try { ask(BrowserService.WIPE) } finally { synchronized(this) { stop() } }
        Thread.sleep(500)
        for (d in data()) d.deleteRecursively()
    }

    companion object {
        const val CLOSED = "the browser closed"
        /** `Fetch` in a WebView, and `WeakRef` in the page reader. */
        const val OLDEST = 84
        /** The oldest engine seen to answer touch events; 91 does not. */
        const val TOUCH = 109
    }
}
