package io.github.lahkiri.vara.mobile

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URL
import java.util.concurrent.ConcurrentLinkedQueue

/** The computer's page on this phone: only the app's own page may ask, and VARA's token never reaches it. */
class PreviewRelayTest {
    private data class Seen(val method: String, val path: String, val cookie: String?, val body: String)
    private val seen = ConcurrentLinkedQueue<Seen>()
    private lateinit var computer: ServerSocket
    private lateinit var relay: PreviewRelay

    @Before fun up() {
        computer = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))
        Thread {
            while (!computer.isClosed) {
                val s = try { computer.accept() } catch (_: Exception) { break }
                s.use {
                    val i = it.getInputStream()
                    val head = StringBuilder()
                    while (!head.endsWith("\r\n\r\n")) { val c = i.read(); if (c < 0) break; head.append(c.toChar()) }
                    val lines = head.toString().trim().split("\r\n")
                    val headers = lines.drop(1).associate { l -> l.substringBefore(':').lowercase() to l.substringAfter(':').trim() }
                    val body = ByteArray(headers["content-length"]?.toInt() ?: 0)
                    var at = 0
                    while (at < body.size) at += i.read(body, at, body.size - at)
                    val (method, path) = lines[0].split(' ')
                    seen += Seen(method, path, headers["x-page-cookie"], body.decodeToString())
                    it.getOutputStream().write("HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-security-policy: sandbox; default-src 'none'\r\ncontent-length: 13\r\nconnection: close\r\n\r\n<h1>shop</h1>".toByteArray())
                }
            }
        }.apply { isDaemon = true }.start()
        relay = PreviewRelay { method, path, headers, body ->
            (URL("http://127.0.0.1:${computer.localPort}$path").openConnection() as HttpURLConnection).apply {
                requestMethod = method
                for ((k, v) in headers) setRequestProperty(k, v)
                if (body.isNotEmpty()) { doOutput = true; outputStream.use { it.write(body) } }
            }
        }.start()
    }

    @After fun down() { relay.close(); computer.close() }

    private fun get(url: String, cookie: String? = null, post: String? = null): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        if (cookie != null) setRequestProperty("cookie", cookie)
        if (post != null) { doOutput = true; outputStream.use { it.write(post.toByteArray()) } }
    }

    @Test fun theFirstAddressOpensThePageAndNothingElseDoes() {
        val root = relay.url.substringBefore("__vara")
        // Another app on the phone, without the address: refused, and the computer never hears of it.
        assertEquals(403, get(root + "secret").responseCode)
        assertTrue(seen.isEmpty())

        val enter = get(relay.url)
        assertEquals(302, enter.responseCode)
        assertEquals("/", enter.getHeaderField("location"))
        val cookie = enter.getHeaderField("set-cookie").substringBefore(';')

        val page = get(root, "$cookie; theme=dark")
        assertEquals(200, page.responseCode)
        assertEquals("<h1>shop</h1>", page.inputStream.readBytes().decodeToString())
        // The computer boxes the page in for its own address; here it has one of its own.
        assertNull(page.getHeaderField("content-security-policy"))
        assertEquals(Seen("GET", "/", "theme=dark", ""), seen.poll())

        assertEquals(200, get(root + "api/cart?x=1", cookie, "{\"n\":2}").responseCode)
        assertEquals(Seen("POST", "/api/cart?x=1", null, "{\"n\":2}"), seen.poll())
    }
}
