package io.github.lahkiri.vara.mobile.engine

import io.github.lahkiri.vara.mobile.SseParser
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

/** A streamed JSON POST: the response's server-sent events go to [onEvent] until the stream ends or is cancelled. */
object Http {
    /** How long a provider may stay silent while it is read, in ms. A check asks for less than a real answer ([PhoneModels]). */
    val silenceMs: ThreadLocal<Int> = ThreadLocal.withInitial { 180_000 }

    fun streamPost(url: String, headers: Map<String, String>, body: String, cancelled: () -> Boolean, onEvent: (event: String, data: String) -> Unit) {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 15_000
            c.readTimeout = silenceMs.get() ?: 180_000
            c.doOutput = true
            c.setRequestProperty("content-type", "application/json")
            c.setRequestProperty("accept", "text/event-stream")
            for ((k, v) in headers) c.setRequestProperty(k, v)
            c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val status = c.responseCode
            if (status >= 400) {
                val text = c.errorStream?.use { InputStreamReader(it, Charsets.UTF_8).readText() } ?: ""
                throw ModelError(status, errorText(status, text))
            }
            val parser = SseParser { event, _, data -> onEvent(event, data) }
            InputStreamReader(c.inputStream, Charsets.UTF_8).use { r ->
                val buf = CharArray(4096)
                while (!cancelled()) {
                    val n = r.read(buf)
                    if (n < 0) break
                    parser.feed(String(buf, 0, n))
                }
            }
        } finally {
            c.disconnect()
        }
    }

    /** A plain JSON answer (a provider's list of models). */
    fun getJson(url: String, headers: Map<String, String>): org.json.JSONObject {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.setRequestProperty("accept", "application/json")
            for ((k, v) in headers) c.setRequestProperty(k, v)
            val status = c.responseCode
            val text = (if (status >= 400) c.errorStream else c.inputStream)?.use { InputStreamReader(it, Charsets.UTF_8).readText() } ?: ""
            if (status >= 400) throw ModelError(status, errorText(status, text))
            return org.json.JSONObject(text)
        } finally {
            c.disconnect()
        }
    }

    /** The provider's own error message (both formats put it at error.message), never the request or the key. */
    fun errorText(status: Int, body: String): String {
        val msg = try {
            val j = org.json.JSONObject(body)
            j.optJSONObject("error")?.optString("message")?.takeIf { it.isNotBlank() } ?: j.optString("message")
        } catch (_: Exception) { null }
        val hint = when (status) {
            401, 403 -> "the provider refused the key"
            404 -> "unknown model or address"
            429 -> "rate limited or out of credit"
            in 500..599 -> "the provider had an error"
            else -> "HTTP $status"
        }
        return if (msg.isNullOrBlank()) hint else "$hint: ${msg.take(300)}"
    }
}
