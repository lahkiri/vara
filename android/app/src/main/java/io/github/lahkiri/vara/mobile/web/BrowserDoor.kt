package io.github.lahkiri.vara.mobile.web

import io.github.lahkiri.vara.mobile.engine.AgentSelf
import io.github.lahkiri.vara.mobile.engine.SelfTools
import io.github.lahkiri.vara.mobile.engine.ToolError
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** Tabs for the door: the phone's engine, or a scripted one in the tests. */
interface DoorTabs {
    fun open(size: PageSize): Int
    /** The engine's own name for the page of a tab. */
    fun page(tab: Int): String
    fun size(tab: Int, size: PageSize)
    fun close(tab: Int)
    fun wipe()
    /** A fresh way to the engine, that speaks HTTP. */
    fun raw(): Link
}

/**
 * The phone's web engine, for the VARA inside the app's Linux (env VARA_BROWSER_DOOR): it opens tabs here and speaks the
 * DevTools protocol to each. It listens on 127.0.0.1 only, where any app of the phone could knock: without the secret in
 * the address nothing is answered but 403, and a request with an `Origin` comes from a web page and is never answered.
 */
class BrowserDoor(private val tabs: DoorTabs, private val secret: String, port: Int, private val self: AgentSelf? = null, private val clock: () -> Long = System::currentTimeMillis) : Closeable {
    private class Target(val tab: Int, @Volatile var lines: Int = 0, @Volatile var used: Long)

    private val server = ServerSocket(port, 50, InetAddress.getByName("127.0.0.1"))
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "vara-door").apply { isDaemon = true } }
    private val open = ConcurrentHashMap<String, Target>()
    @Volatile private var size = PageSize(412, 800, 1.0)
    val port: Int get() = server.localPort
    val address: String get() = "http://127.0.0.1:$port/$secret"

    init {
        pool.execute {
            while (!server.isClosed) {
                val s = try { server.accept() } catch (_: IOException) { break }
                pool.execute { runCatching { s.use(::serve) } }
            }
        }
    }

    override fun close() {
        runCatching { server.close() }
        for (t in open.values) runCatching { tabs.close(t.tab) }
        open.clear()
        pool.shutdownNow()
    }

    /** Pages nobody is connected to any more: their VARA is gone, or it forgot them. */
    fun sweep() { for ((id, t) in open) if (t.lines == 0 && clock() - t.used > PhoneDesk.IDLE_MS) { open.remove(id); runCatching { tabs.close(t.tab) } } }

    private fun serve(s: Socket) {
        s.soTimeout = 30_000
        val input = BufferedInputStream(s.getInputStream())
        val first = line(input).split(' ')
        val headers = ArrayList<Pair<String, String>>()
        while (true) { val l = line(input); if (l.isEmpty()) break; if (headers.size > 60) return; headers += l.substringBefore(':').trim() to l.substringAfter(':', "").trim() }
        fun header(n: String) = headers.firstOrNull { it.first.equals(n, true) }?.second
        val target = first.getOrElse(1) { "" }
        val path = target.substringBefore('?').split('/').drop(1)
        val ours = path.firstOrNull()?.let { MessageDigest.isEqual(it.toByteArray(), secret.toByteArray()) } == true
        // `Host` too: a page whose own name leads to 127.0.0.1 would ask without an Origin.
        if (!ours || header("Origin") != null || header("Host")?.substringBefore(':') != "127.0.0.1") return answer(s, 403, "refused")
        val q = target.substringAfter('?', "").split('&').filter { '=' in it }.associate { it.substringBefore('=') to java.net.URLDecoder.decode(it.substringAfter('='), "UTF-8") }
        val what = path.getOrElse(1) { "" }
        try {
            if (first[0] == "GET" && what == "page") return page(s, input, path.getOrElse(2) { "" }, headers)
            if (first[0] != "POST") return answer(s, 405, "POST")
            when (what) {
                "size" -> {
                    val dpi = q["dpi"]?.toDoubleOrNull()?.takeIf { it in 80.0..640.0 } ?: return answer(s, 400, "dpi")
                    fun points(k: String) = q[k]?.toDoubleOrNull()?.takeIf { it in 200.0..4000.0 }?.let { Math.round(it * 160 / dpi).toInt() }
                    size = PageSize(points("w") ?: return answer(s, 400, "w"), points("h") ?: return answer(s, 400, "h"), dpi / 160)
                    for ((id, t) in open) if (q["target"] == null || q["target"] == id) tabs.size(t.tab, size)
                    answer(s, 200, null)
                }
                "open" -> {
                    if (open.size >= MAX) return answer(s, 409, "$MAX pages are open")
                    val tab = tabs.open(size)
                    val id = try { tabs.page(tab) } catch (e: IOException) { tabs.close(tab); throw e }
                    open[id] = Target(tab, used = clock())
                    json(s, 200, o("target" to id))
                }
                // Every page has a display of its own and is always shown: there is nothing to do but to know the page.
                "show" -> answer(s, if (open.containsKey(q["target"] ?: "")) 200 else 404, "no such page")
                "close" -> { open.remove(q["target"] ?: "")?.let { tabs.close(it.tab) }; answer(s, 200, null) }
                // The app's own state and its harmless settings, for the VARA in this phone's Linux. It asks the person on its own card.
                "app" -> {
                    val me = self ?: return answer(s, 404, "no such act")
                    json(s, 200, o("app" to me.app(), "settings" to JSONObject().apply { for (x in me.settings) if (x.shared) put(x.key, o("now" to x.read(), "means" to x.means)) }, "byHand" to JSONObject(me.byHand as Map<*, *>)))
                }
                "plan", "set" -> {
                    val me = self ?: return answer(s, 404, "no such act")
                    val (x, now, next) = try { SelfTools.plan(me, q["key"].orEmpty(), q["value"].orEmpty()) } catch (e: ToolError) { return answer(s, 400, e.message) }
                    if (!x.shared) return answer(s, 403, "${x.key} is changed in the app itself")
                    if (what == "set") { x.write(next); return json(s, 200, o("key" to x.key, "now" to x.read())) }
                    val (title, detail) = me.card(x, now, next)
                    json(s, 200, o("key" to x.key, "now" to now, "next" to next, "title" to title, "detail" to detail))
                }
                "wipe" -> { tabs.wipe(); answer(s, 200, null) }
                else -> answer(s, 404, "no such act")
            }
        } catch (e: IOException) {
            answer(s, 502, e.message ?: "the browser failed")
        }
    }

    /** From here on the two speak to each other; this only carries it. */
    private fun page(s: Socket, input: InputStream, id: String, headers: List<Pair<String, String>>) {
        val t = open[id] ?: return answer(s, 404, "no such page")
        if (headers.none { it.first.equals("Upgrade", true) && it.second.equals("websocket", true) }) return answer(s, 426, "a WebSocket")
        val link = tabs.raw()
        synchronized(t) { t.lines++ }
        try {
            // Nothing of the asker's own goes along but the handshake; and no packing, which would only cost both sides work.
            val keep = headers.filter { it.first.lowercase() in setOf("upgrade", "connection", "sec-websocket-key", "sec-websocket-version") }
            link.output.write(("GET /devtools/page/$id HTTP/1.1\r\nHost: localhost\r\n" + keep.joinToString("") { "${it.first}: ${it.second}\r\n" } + "\r\n").toByteArray())
            link.output.flush()
            s.soTimeout = 0
            s.tcpNoDelay = true
            val up = pool.submit { runCatching { pour(input, link.output) }; runCatching { link.close() } }
            runCatching { pour(link.input, s.getOutputStream()) }
            runCatching { s.close() }
            up.cancel(true)
        } finally {
            runCatching { link.close() }
            synchronized(t) { t.lines-- }
            t.used = clock()
        }
    }

    private fun pour(from: InputStream, to: java.io.OutputStream) {
        val buf = ByteArray(32 * 1024)
        while (true) { val n = from.read(buf); if (n < 0) return; to.write(buf, 0, n); to.flush() }
    }

    private fun answer(s: Socket, status: Int, error: String?) = json(s, status, if (status == 200) JSONObject().put("ok", true) else JSONObject().put("error", error))

    private fun json(s: Socket, status: Int, body: JSONObject) {
        val b = body.toString().toByteArray()
        s.getOutputStream().apply { write("HTTP/1.1 $status ${if (status == 200) "OK" else "Refused"}\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n".toByteArray()); write(b); flush() }
    }

    private fun line(input: InputStream): String {
        val sb = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0) throw IOException("it hung up")
            if (c == '\n'.code) return sb.toString().trimEnd('\r')
            if (sb.length > 4096) throw IOException("a header line that never ends")
            sb.append(c.toChar())
        }
    }

    companion object {
        private const val MAX = 12
        fun newSecret(): String = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32).also { java.security.SecureRandom().nextBytes(it) })
    }
}
