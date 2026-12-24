package io.github.lahkiri.vara.mobile.web

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger

/** Two streams to the engine's own door. On the phone it is a local socket only this app's user may open. */
interface Link : Closeable {
    val input: InputStream
    val output: OutputStream
}

/**
 * The Chrome DevTools Protocol, spoken by hand: the same protocol VARA uses with Chrome on a computer, here with the
 * phone's own WebView engine. Pure JVM code, tested in CdpTest.
 */
class Cdp private constructor(private val link: Link, private val input: InputStream) : Closeable {
    private val next = AtomicInteger(1)
    private val pending = ConcurrentHashMap<Int, CompletableFuture<JSONObject>>()
    private val handlers = CopyOnWriteArrayList<(String, JSONObject, String) -> Unit>()
    private val random = SecureRandom()
    @Volatile var closed = false
        private set

    /** Events of the page and of what the engine runs apart from it ([session], empty for the page itself), in their order. */
    fun on(handler: (method: String, params: JSONObject, session: String) -> Unit): () -> Unit {
        handlers += handler
        return { handlers -= handler }
    }

    /** One call and its answer. Never from a handler: the answer arrives on the thread that runs them ([tell] does not wait). */
    fun send(method: String, params: JSONObject = JSONObject(), session: String = "", timeoutMs: Long = 30_000): JSONObject = post(method, params, session).join(timeoutMs)

    /** One call whose answer nobody needs. */
    fun tell(method: String, params: JSONObject = JSONObject(), session: String = "") { runCatching { post(method, params, session) } }

    /** An answer under way. */
    inner class Call internal constructor(private val id: Int, private val method: String, private val answer: CompletableFuture<JSONObject>) {
        fun join(timeoutMs: Long = 30_000): JSONObject = try {
            answer.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            pending.remove(id)
            throw IOException("$method timed out")
        } catch (e: ExecutionException) {
            throw e.cause ?: e
        }
    }

    fun post(method: String, params: JSONObject, session: String): Call {
        if (closed) throw IOException("the browser closed")
        val id = next.getAndIncrement()
        val f = CompletableFuture<JSONObject>()
        pending[id] = f
        val m = JSONObject().put("id", id).put("method", method).put("params", params)
        if (session.isNotEmpty()) m.put("sessionId", session)
        try {
            frame(TEXT, m.toString().toByteArray())
        } catch (e: IOException) {
            pending.remove(id)
            throw IOException("the browser closed", e)
        }
        // It closed while this was on its way: nobody is left to answer.
        if (closed) f.completeExceptionally(IOException("the browser closed"))
        return Call(id, method, f)
    }

    @Synchronized
    private fun frame(op: Int, data: ByteArray) {
        val head = ByteArrayOutputStream(14)
        head.write(0x80 or op)
        when {
            data.size < 126 -> head.write(0x80 or data.size)
            data.size < 65536 -> { head.write(0x80 or 126); head.write(data.size shr 8); head.write(data.size and 0xff) }
            else -> { head.write(0x80 or 127); for (i in 7 downTo 0) head.write((data.size.toLong() shr (8 * i)).toInt() and 0xff) }
        }
        val mask = ByteArray(4).also { random.nextBytes(it) }
        head.write(mask)
        val out = ByteArray(data.size) { (data[it].toInt() xor mask[it and 3].toInt()).toByte() }
        link.output.write(head.toByteArray())
        link.output.write(out)
        link.output.flush()
    }

    private fun read() {
        val whole = ByteArrayOutputStream()
        try {
            while (true) {
                val a = byte()
                val b = byte()
                var n = (b and 0x7f).toLong()
                if (n == 126L) n = ((byte() shl 8) or byte()).toLong()
                else if (n == 127L) { n = 0; repeat(8) { n = (n shl 8) or byte().toLong() } }
                if (n < 0 || n > MAX_FRAME) throw IOException("a message of $n bytes")
                val data = ByteArray(n.toInt())
                var at = 0
                while (at < data.size) { val r = input.read(data, at, data.size - at); if (r < 0) throw IOException("the browser closed"); at += r }
                when (a and 0x0f) {
                    CLOSE -> throw IOException("the browser closed")
                    PING -> frame(PONG, data)
                    PONG -> Unit
                    else -> {
                        whole.write(data)
                        if (a and 0x80 != 0) { val text = whole.toString("UTF-8"); whole.reset(); take(text) }
                    }
                }
            }
        } catch (e: Exception) {
            closed = true
            for (f in pending.values) f.completeExceptionally(IOException("the browser closed"))
            pending.clear()
            runCatching { link.close() }
            for (h in handlers) runCatching { h(GONE, JSONObject(), "") }
        }
    }

    private fun byte(): Int = input.read().also { if (it < 0) throw IOException("the browser closed") }

    private fun take(text: String) {
        val m = try { JSONObject(text) } catch (_: Exception) { return }
        if (m.has("id")) {
            val f = pending.remove(m.getInt("id")) ?: return
            val err = m.optJSONObject("error")
            if (err != null) f.completeExceptionally(IOException(err.optString("message", "the browser refused")))
            else f.complete(m.optJSONObject("result") ?: JSONObject())
        } else m.optString("method").takeIf { it.isNotEmpty() }?.let { name ->
            val p = m.optJSONObject("params") ?: JSONObject()
            val from = m.optString("sessionId")
            for (h in handlers) runCatching { h(name, p, from) }
        }
    }

    override fun close() {
        closed = true
        runCatching { link.close() }
    }

    companion object {
        /** Told to the handlers once, when the door has shut. */
        const val GONE = "vara.gone"
        private const val TEXT = 1
        private const val CLOSE = 8
        private const val PING = 9
        private const val PONG = 10
        private const val MAX_FRAME = 64L * 1024 * 1024

        /** The pages the engine has open. */
        fun pages(link: Link): JSONArray = link.use {
            it.output.write("GET /json/list HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n".toByteArray())
            it.output.flush()
            val input = BufferedInputStream(it.input)
            val (status, headers) = head(input)
            if (status != 200) throw IOException("the browser engine answered $status")
            val n = headers["content-length"]?.toIntOrNull() ?: throw IOException("the browser engine gave no length")
            val body = ByteArray(n)
            var at = 0
            while (at < n) { val r = input.read(body, at, n - at); if (r < 0) break; at += r }
            JSONArray(String(body, 0, at, Charsets.UTF_8))
        }

        fun open(link: Link, path: String): Cdp {
            val key = Base64.getEncoder().encodeToString(ByteArray(16).also { SecureRandom().nextBytes(it) })
            link.output.write("GET $path HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: $key\r\nSec-WebSocket-Version: 13\r\n\r\n".toByteArray())
            link.output.flush()
            val input = BufferedInputStream(link.input, 1 shl 16)
            val (status, _) = head(input)
            if (status != 101) { link.close(); throw IOException("the browser engine answered $status") }
            val c = Cdp(link, input)
            Thread({ c.read() }, "vara-cdp").apply { isDaemon = true }.start()
            return c
        }

        private fun head(input: InputStream): Pair<Int, Map<String, String>> {
            val status = line(input).split(' ').getOrNull(1)?.toIntOrNull() ?: throw IOException("not the browser engine")
            val h = HashMap<String, String>()
            while (true) {
                val l = line(input)
                if (l.isEmpty()) return status to h
                h[l.substringBefore(':').trim().lowercase()] = l.substringAfter(':', "").trim()
            }
        }

        private fun line(input: InputStream): String {
            val sb = StringBuilder()
            while (true) {
                val c = input.read()
                if (c < 0) throw IOException("the browser closed")
                if (c == '\n'.code) return sb.toString().trimEnd('\r')
                if (sb.length > 8192) throw IOException("a header line that never ends")
                sb.append(c.toChar())
            }
        }
    }
}
