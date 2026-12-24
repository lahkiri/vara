package io.github.lahkiri.vara.mobile.web

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.LocalSocket
import android.net.LocalSocketAddress
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** Starts the browser's process and opens doors to its tabs. Never on the main thread: every call waits. */
class BrowserEngine(private val context: Context) {
    private val thread = HandlerThread("vara-browser").apply { start() }
    private val answers = ConcurrentHashMap<Int, CompletableFuture<Bundle>>()
    private val calls = AtomicInteger(1)
    private val inbox = Messenger(Handler(thread.looper) { m -> answers.remove(m.arg1)?.complete(m.data); true })
    private var bound: ServiceConnection? = null
    private var service: Messenger? = null
    @Volatile var pid = 0
        private set

    @Synchronized
    fun start() {
        if (service != null) return
        val ready = CompletableFuture<Messenger>()
        val c = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName, binder: IBinder) { ready.complete(Messenger(binder)) }
            override fun onServiceDisconnected(name: ComponentName) = gone()
        }
        if (!context.bindService(Intent(context, BrowserService::class.java), c, Context.BIND_AUTO_CREATE or Context.BIND_IMPORTANT)) throw IOException("Android did not start the browser")
        bound = c
        service = ready.get(20, TimeUnit.SECONDS)
    }

    private fun gone() {
        service = null
        pid = 0
        for (a in answers.values) a.completeExceptionally(IOException("the browser closed"))
        answers.clear()
    }

    fun ask(what: Int, vararg args: Pair<String, Int>) {
        val s = service ?: throw IOException("the browser is not running")
        val id = calls.getAndIncrement()
        val f = CompletableFuture<Bundle>()
        answers[id] = f
        s.send(Message.obtain(null, what, id, 0).apply { data = Bundle().apply { for ((k, v) in args) putInt(k, v) }; replyTo = inbox })
        val b = try { f.get(20, TimeUnit.SECONDS) } finally { answers.remove(id) }
        b.getString("error")?.let { throw IOException(it) }
        pid = b.getInt("pid")
    }

    private fun link(): Link {
        val s = LocalSocket()
        s.connect(LocalSocketAddress("webview_devtools_remote_$pid", LocalSocketAddress.Namespace.ABSTRACT))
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

    /** The door to a tab opened as `about:blank#vara-<tab>`. */
    fun door(tab: Int): Cdp {
        var why: Exception? = null
        repeat(50) {
            try {
                val l = Cdp.pages(link())
                for (i in 0 until l.length()) {
                    val p = l.getJSONObject(i)
                    if (p.optString("url").endsWith("#vara-$tab")) return Cdp.open(link(), "/devtools/page/" + p.getString("id"))
                }
            } catch (e: IOException) {
                why = e
            }
            Thread.sleep(200)
        }
        throw IOException("the browser's page did not open" + (why?.message?.let { ": $it" } ?: ""))
    }

    @Synchronized
    fun stop() {
        bound?.let { runCatching { context.unbindService(it) } }
        bound = null
        gone()
    }
}
