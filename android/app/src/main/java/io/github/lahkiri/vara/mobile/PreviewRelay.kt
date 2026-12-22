package io.github.lahkiri.vara.mobile

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom

/**
 * The computer's running app, on this phone. A dev server's page asks for `/assets/app.js`, so it only works at the
 * root of an address of its own: this small server gives it one, on 127.0.0.1, and passes each request to the paired
 * computer with the device's sign-in ([open]). Other apps on the phone can reach 127.0.0.1 too, so every request must
 * carry a cookie that only the first address ([url]) hands out; the page never sees VARA's token. No live reload:
 * websockets do not pass. Pure JVM code, tested in PreviewRelayTest.
 */
class PreviewRelay(private val open: (method: String, path: String, headers: Map<String, String>, body: ByteArray) -> HttpURLConnection) {
    private val server = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
    private val secret = ByteArray(24).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
    private val host = "127.0.0.1:${server.localPort}"

    /** What to open first: it leaves the cookie and goes to the page. */
    val url: String = "http://$host/$ENTER$secret"

    fun start(): PreviewRelay {
        Thread({
            while (!server.isClosed) {
                val s = try { server.accept() } catch (_: Exception) { break }
                Thread({ s.use { runCatching { serve(it) } } }, "vara-preview").apply { isDaemon = true }.start()
            }
        }, "vara-preview-relay").apply { isDaemon = true }.start()
        return this
    }

    fun close() = runCatching { server.close() }.let { }

    private fun serve(s: Socket) {
        s.soTimeout = 30_000
        val input = BufferedInputStream(s.getInputStream())
        val first = line(input)?.split(' ') ?: return
        if (first.size < 3) return
        val (method, path) = first
        val headers = LinkedHashMap<String, String>()
        while (true) {
            val l = line(input) ?: return
            if (l.isEmpty()) break
            headers[l.substringBefore(':').trim().lowercase()] = l.substringAfter(':', "").trim()
        }
        if (headers["host"] != host || !path.startsWith("/")) return answer(s, 421, "unexpected host")
        if (path == "/$ENTER$secret") return answer(s, 302, "", listOf("location: /", "set-cookie: $COOKIE=$secret; Path=/; HttpOnly; SameSite=Strict"))
        val cookies = headers["cookie"].orEmpty().split(';').map { it.trim() }.filter { it.isNotEmpty() }
        if ("$COOKIE=$secret" !in cookies) return answer(s, 403, "")
        val length = headers["content-length"]?.toIntOrNull() ?: 0
        if (length < 0 || length > MAX_BODY) return answer(s, 413, "")
        val body = ByteArray(length)
        var at = 0
        while (at < length) { val n = input.read(body, at, length - at); if (n < 0) return; at += n }
        val pass = headers.filterKeys { it in PASSED }.toMutableMap()
        cookies.filter { !it.startsWith("$COOKIE=") }.joinToString("; ").ifEmpty { null }?.let { pass["x-page-cookie"] = it }
        val c = try { open(method, path, pass, body) } catch (e: Exception) { return answer(s, 502, e.message ?: "") }
        try {
            val status = c.responseCode
            val out = s.getOutputStream().buffered()
            out.write("HTTP/1.1 $status ${reason(status)}\r\n".toByteArray())
            for ((k, values) in c.headerFields) {
                if (k == null || k.lowercase() in DROPPED) continue
                for (v in values) out.write("$k: $v\r\n".toByteArray())
            }
            out.write("connection: close\r\n\r\n".toByteArray())
            (if (status >= 400) c.errorStream else c.inputStream)?.use { it.copyTo(out) }
            out.flush()
        } finally {
            c.disconnect()
        }
    }

    private fun answer(s: Socket, status: Int, text: String, extra: List<String> = emptyList()) {
        val body = text.toByteArray()
        val head = listOf("HTTP/1.1 $status ${reason(status)}", "content-type: text/plain; charset=utf-8", "content-length: ${body.size}", "connection: close") + extra
        s.getOutputStream().apply { write((head.joinToString("\r\n") + "\r\n\r\n").toByteArray()); write(body); flush() }
    }

    private fun reason(status: Int) = if (status < 300) "OK" else if (status < 400) "Found" else "Refused"

    /** One header line without its end; null when the connection ended or the line is absurdly long. */
    private fun line(i: InputStream): String? {
        val b = ByteArrayOutputStream()
        while (b.size() < 16_384) {
            when (val c = i.read()) {
                -1 -> return null
                '\n'.code -> return b.toString("UTF-8").trimEnd('\r')
                else -> b.write(c)
            }
        }
        return null
    }

    companion object {
        private const val ENTER = "__vara/"
        private const val COOKIE = "vara_preview"
        private const val MAX_BODY = 20 * 1024 * 1024
        private val PASSED = setOf("accept", "accept-language", "content-type", "range", "user-agent", "x-requested-with", "if-none-match", "if-modified-since")
        /** What the computer adds so the page can never run on VARA's own address; here the page has one of its own. */
        private val DROPPED = setOf("content-security-policy", "x-content-type-options", "x-frame-options", "transfer-encoding", "connection", "content-length", "cache-control")
    }
}
