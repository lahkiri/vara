package io.github.lahkiri.vara.mobile

import com.sun.net.httpserver.HttpServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.URL
import java.util.concurrent.ConcurrentLinkedQueue

/** The computer's page on this phone: only the app's own page may ask, and VARA's token never reaches it. */
class PreviewRelayTest {
    private data class Seen(val method: String, val path: String, val cookie: String?, val body: String)
    private val seen = ConcurrentLinkedQueue<Seen>()
    private lateinit var computer: HttpServer
    private lateinit var relay: PreviewRelay

    @Before fun up() {
        computer = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        computer.createContext("/") { x ->
            seen += Seen(x.requestMethod, x.requestURI.toString(), x.requestHeaders.getFirst("x-page-cookie"), x.requestBody.readBytes().decodeToString())
            val body = "<h1>shop</h1>".toByteArray()
            x.responseHeaders.add("content-type", "text/html")
            x.responseHeaders.add("content-security-policy", "sandbox; default-src 'none'")
            x.sendResponseHeaders(200, body.size.toLong())
            x.responseBody.use { it.write(body) }
        }
        computer.start()
        relay = PreviewRelay { method, path, headers, body ->
            (URL("http://127.0.0.1:${computer.address.port}$path").openConnection() as HttpURLConnection).apply {
                requestMethod = method
                for ((k, v) in headers) setRequestProperty(k, v)
                if (body.isNotEmpty()) { doOutput = true; outputStream.use { it.write(body) } }
            }
        }.start()
    }

    @After fun down() { relay.close(); computer.stop(0) }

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
