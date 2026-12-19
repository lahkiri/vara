package io.github.lahkiri.vara.mobile

import java.io.InputStreamReader
import java.net.HttpURLConnection

/** One SSE endpoint: the paired computer (with device sign-in) or this phone's Linux (with its owner token). */
interface StreamSource {
    fun openStream(path: String, lastEventId: String?): HttpURLConnection
}

/**
 * A live SSE stream on its own thread that reconnects by itself (1 s, 2 s, 4 s … up to 30 s) and resumes from the
 * last event id it saw, so nothing in between is lost. `onState` reports connected/disconnected for the UI.
 */
class EventStream(
    private val client: StreamSource,
    private val path: String,
    startAfter: String?,
    private val onEvent: (event: String, id: String?, data: String) -> Unit,
    private val onState: (connected: Boolean, error: String?) -> Unit,
) {
    @Volatile private var running = true
    @Volatile private var lastId: String? = startAfter
    @Volatile private var conn: java.net.HttpURLConnection? = null
    private val thread = Thread({ loop() }, "vara-sse")

    fun start(): EventStream {
        thread.isDaemon = true
        thread.start()
        return this
    }

    fun stop() {
        running = false
        try { conn?.disconnect() } catch (_: Exception) {}
        thread.interrupt()
    }

    private fun loop() {
        var backoff = 1000L
        while (running) {
            try {
                val c = client.openStream(path, lastId)
                conn = c
                onState(true, null)
                backoff = 1000L
                val parser = SseParser { e, id, d ->
                    if (id != null) lastId = id
                    onEvent(e, id, d)
                }
                InputStreamReader(c.inputStream, Charsets.UTF_8).use { r ->
                    val buf = CharArray(4096)
                    while (running) {
                        val n = r.read(buf)
                        if (n < 0) break
                        parser.feed(String(buf, 0, n))
                    }
                }
            } catch (e: HttpError) {
                onState(false, if (e.message == "unknown or revoked device") "this phone was signed out on the host" else e.message)
                // Signed out or not allowed: retrying will not help.
                if (e.status == 403 || e.status == 404 || e.status == 410) return
            } catch (e: Exception) {
                if (running) onState(false, e.message)
            } finally {
                try { conn?.disconnect() } catch (_: Exception) {}
                conn = null
            }
            if (!running) return
            try { Thread.sleep(backoff) } catch (_: InterruptedException) { return }
            backoff = minOf(backoff * 2, 30_000L)
        }
    }
}
