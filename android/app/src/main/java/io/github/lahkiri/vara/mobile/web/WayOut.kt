package io.github.lahkiri.vara.mobile.web

import android.os.Build
import android.webkit.WebView
import org.chromium.support_lib_boundary.ProxyControllerBoundaryInterface
import org.chromium.support_lib_boundary.WebViewProviderFactoryBoundaryInterface
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.lang.reflect.InvocationHandler
import java.lang.reflect.Proxy
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ProxySelector
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.util.concurrent.Executors

/**
 * The browser's only way out: a small proxy in its own process, as src/browser/way-out.ts is on a computer. The gate
 * ([WebTab]) sees every page, picture and script, but the engine shows it no WebSockets, and it judges names, not where
 * they lead. Here every connection passes, so:
 *  - a name that leads to this phone or the network around it is refused, whatever it is called (DNS rebinding);
 *  - a WebSocket to this phone (its other apps, VARA's own Linux) is for pages of this phone, never for a page of the web.
 * What goes around it: WebRTC, which speaks UDP and no protocol a program here answers.
 */
class WayOut(
    /** A page of this phone is open: then its encrypted connections to this phone may pass. */
    private val localPage: () -> Boolean,
    private val resolve: (String) -> InetAddress = { InetAddress.getByName(it) },
    /** The proxy the phone itself is set to use for this host, if any. */
    private val upstream: (host: String, tunnel: Boolean) -> InetSocketAddress? = ::phonesProxy,
) : Closeable {
    private val server = ServerSocket(0, 100, InetAddress.getByName("127.0.0.1"))
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "vara-way-out").apply { isDaemon = true } }
    val port: Int get() = server.localPort

    init {
        pool.execute {
            while (!server.isClosed) {
                val s = try { server.accept() } catch (_: IOException) { break }
                pool.execute { runCatching { s.use(::serve) } }
            }
        }
    }

    override fun close() { server.close(); pool.shutdownNow() }

    private class Goal(val at: InetAddress, val inner: Boolean)

    /** Where a host is reached, or null when a page may not go there. */
    private fun find(name: String): Goal? {
        val host = name.lowercase().removeSurrounding("[", "]")
        if (WebRules.isLoopback(host)) return Goal(InetAddress.getByName(if (host == "::1" || host.startsWith("127.")) host else "127.0.0.1"), true)
        val a = try { resolve(host) } catch (_: IOException) { return null }
        return if (io.github.lahkiri.vara.mobile.engine.WebPolicy.isPublic(a)) Goal(a, false) else null
    }

    private fun serve(s: Socket) {
        s.soTimeout = 60_000
        val input = s.getInputStream()
        val head = head(input) ?: return
        val (method, target) = head.lineSequence().first().split(' ').let { if (it.size < 3) return else it[0] to it[1] }
        if (method == "CONNECT") return tunnel(s, input, target)
        // A plain page, not a tunnel: one request, one answer.
        val u = runCatching { URI(target.substringBefore('?').replace(Regex("[^\\x21-\\x7e]|[\\[\\]{}|\\\\^`\"<>]")) { if (it.value == "[" || it.value == "]") it.value else "_" }) }.getOrNull()
        if (u?.scheme != "http" || u.host == null) return refuse(s, 400)
        val goal = find(u.host) ?: return refuse(s, 502, "There is no such site on the internet, or the name leads to this phone's own network, where a page may not go.")
        val via = if (goal.inner) null else upstream(u.host, false)
        val out = try { dial(via ?: InetSocketAddress(goal.at, if (u.port > 0) u.port else 80)) } catch (_: IOException) { return refuse(s, 502) }
        out.use {
            val path = target.substringAfter("://").let { t -> t.indexOfFirst { it == '/' || it == '?' }.let { i -> if (i < 0) "/" else t.substring(i).let { p -> if (p.startsWith("?")) "/$p" else p } } }
            val lines = head.split("\r\n").filter { it.isNotEmpty() }.drop(1).filterNot { l -> l.substringBefore(':').trim().lowercase() in setOf("proxy-connection", "connection", "keep-alive") }
            it.getOutputStream().apply { write(("$method ${if (via != null) target else path} HTTP/1.1\r\n" + lines.joinToString("") { l -> "$l\r\n" } + "Connection: close\r\n\r\n").toByteArray(Charsets.ISO_8859_1)); flush() }
            join(s, input, it)
        }
    }

    private fun tunnel(s: Socket, input: InputStream, target: String) {
        val host = target.substringBeforeLast(':')
        val port = target.substringAfterLast(':').toIntOrNull() ?: return refuse(s, 400)
        val goal = find(host) ?: return refuse(s, 403)
        if (!goal.inner) {
            val via = upstream(host, true)
            val out = try { dial(via ?: InetSocketAddress(goal.at, port)) } catch (_: IOException) { return refuse(s, 502) }
            return out.use {
                if (via != null) {
                    it.getOutputStream().apply { write("CONNECT $target HTTP/1.1\r\nHost: $target\r\n\r\n".toByteArray()); flush() }
                    if (head(it.getInputStream())?.let { h -> Regex("^HTTP/1\\.\\d 200").containsMatchIn(h) } != true) return refuse(s, 502)
                }
                established(s)
                join(s, input, it)
            }
        }
        established(s)
        // To this phone: the engine itself says which page asks (`Origin`), and a page cannot change what it says.
        val first = input.read()
        if (first < 0) return
        val tls = first == 0x16
        val said = if (tls) byteArrayOf(0x16) else byteArrayOf(first.toByte()) + (head(input) ?: return).toByteArray(Charsets.ISO_8859_1)
        val origin = Regex("\r\norigin: *([^\r\n]*)", RegexOption.IGNORE_CASE).find(String(said, Charsets.ISO_8859_1))?.groupValues?.get(1)
        if (!(if (tls) localPage() else origin != null && WebRules.isLoopback(WebRules.hostOf(origin) ?: ""))) return
        dial(InetSocketAddress(goal.at, port)).use {
            it.getOutputStream().apply { write(said); flush() }
            join(s, input, it)
        }
    }

    private fun established(s: Socket) = s.getOutputStream().run { write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray()); flush() }
    /** With words of its own: an empty answer makes the engine draw an error page, and version 113 falls over that. */
    private fun refuse(s: Socket, status: Int, why: String = "The page did not answer.") = s.getOutputStream().run { write("HTTP/1.1 $status Refused\r\nContent-Type: text/plain\r\nContent-Length: ${why.length}\r\nConnection: close\r\n\r\n$why".toByteArray()); flush() }
    private fun dial(to: InetSocketAddress): Socket = Socket().apply { try { connect(if (to.isUnresolved) InetSocketAddress(to.hostString, to.port) else to, 20_000) } catch (e: IOException) { close(); throw e } }

    /** Both ways until one side ends. */
    private fun join(a: Socket, fromA: InputStream, b: Socket) {
        a.soTimeout = 0
        b.soTimeout = 0
        val up = pool.submit { runCatching { pour(fromA, b.getOutputStream()) }; runCatching { b.shutdownOutput() } }
        runCatching { pour(b.getInputStream(), a.getOutputStream()) }
        runCatching { a.close() }
        runCatching { b.close() }
        up.cancel(true)
    }

    private fun pour(from: InputStream, to: OutputStream) {
        val buf = ByteArray(32 * 1024)
        while (true) { val n = from.read(buf); if (n < 0) return; to.write(buf, 0, n); to.flush() }
    }

    /** Up to the empty line; null when it never comes. */
    private fun head(input: InputStream): String? {
        val b = ByteArrayOutputStream()
        var end = 0
        while (b.size() < 128 * 1024) {
            val c = input.read()
            if (c < 0) return null
            b.write(c)
            end = if (c == (if (end % 2 == 0) 13 else 10)) end + 1 else if (c == 13) 1 else 0
            if (end == 4) return b.toString("ISO-8859-1")
        }
        return null
    }

    companion object {
        /** Lead every connection of this process's web engine through [port], this phone's own addresses included. Throws when the engine cannot. */
        fun use(port: Int) {
            val loader = if (Build.VERSION.SDK_INT >= 28) WebView.getWebViewClassLoader() else WebView::class.java.getDeclaredMethod("getFactory").apply { isAccessible = true }.invoke(null)!!.javaClass.classLoader
            val factory = Class.forName("org.chromium.support_lib_glue.SupportLibReflectionUtil", false, loader).getDeclaredMethod("createWebViewProviderFactory").invoke(null) as InvocationHandler
            fun <T> way(c: Class<T>, h: InvocationHandler): T = c.cast(Proxy.newProxyInstance(WayOut::class.java.classLoader, arrayOf(c), h))!!
            way(ProxyControllerBoundaryInterface::class.java, way(WebViewProviderFactoryBoundaryInterface::class.java, factory).proxyController)
                .setProxyOverride(arrayOf(arrayOf("*", "http://127.0.0.1:$port")), arrayOf("<-loopback>"), {}, { it.run() })
        }

        private fun phonesProxy(host: String, tunnel: Boolean): InetSocketAddress? = runCatching {
            ProxySelector.getDefault()?.select(URI(if (tunnel) "https" else "http", host, "/", null))?.firstOrNull { it.type() == java.net.Proxy.Type.HTTP }?.address() as? InetSocketAddress
        }.getOrNull()
    }
}
