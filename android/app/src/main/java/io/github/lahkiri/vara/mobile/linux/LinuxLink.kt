package io.github.lahkiri.vara.mobile.linux

import io.github.lahkiri.vara.mobile.ClientIdentity
import io.github.lahkiri.vara.mobile.HttpError
import io.github.lahkiri.vara.mobile.StreamSource
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * The app talking to the VARA inside the phone's Linux: always http://127.0.0.1:<port> (never another address),
 * always with the owner token. Pure planning functions are tested on the computer; [call] does the request.
 */
class LinuxLink(private val port: Int = LinuxEnv.PORT, private val token: () -> String, private val http: Http) : StreamSource {
    /** One HTTP request; returns (status, body). Implemented by HostClient.raw on the phone, by a fake in tests. */
    fun interface Http {
        fun request(method: String, url: String, body: JSONObject?, bearer: String): Pair<Int, String>
    }

    class Refused(val status: Int, message: String) : IOException(message)

    val base: String get() = "http://127.0.0.1:$port"

    fun call(method: String, path: String, body: JSONObject? = null): String {
        require(path.startsWith("/api/") && !path.contains("..") && !path.contains("://")) { "bad path" }
        val (status, text) = http.request(method, base + path, body, token())
        if (status >= 400) throw Refused(status, runCatching { JSONObject(text).optString("error") }.getOrNull()?.ifBlank { null } ?: "HTTP $status")
        return text
    }

    /** Open the session's live event stream on 127.0.0.1 with the owner token. The caller reads and closes it. */
    override fun openStream(path: String, lastEventId: String?): HttpURLConnection {
        require(path.startsWith("/api/") && !path.contains("..") && !path.contains("://")) { "bad path" }
        val c = URL(base + path).openConnection() as HttpURLConnection
        c.connectTimeout = 4000
        c.readTimeout = 45_000
        c.setRequestProperty("accept", "text/event-stream")
        c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
        c.setRequestProperty("authorization", "Bearer ${token()}")
        if (lastEventId != null) c.setRequestProperty("last-event-id", lastEventId)
        val status = c.responseCode
        if (status == 200) return c
        val text = (if (status >= 400) c.errorStream else c.inputStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
        c.disconnect()
        val msg = runCatching { JSONObject(text).optString("error") }.getOrNull()?.ifBlank { null } ?: "HTTP $status"
        throw HttpError(status, msg)
    }

    /** Upload one attachment's raw bytes to the Linux VARA; returns the upload id for the message. */
    fun upload(name: String, bytes: ByteArray): String {
        val c = URL("$base/api/uploads").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 4000
            c.readTimeout = 60_000
            c.doOutput = true
            c.setRequestProperty("content-type", "application/octet-stream")
            c.setRequestProperty("x-file-name", java.net.URLEncoder.encode(name, "UTF-8").replace("+", "%20"))
            c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
            c.setRequestProperty("authorization", "Bearer ${token()}")
            c.outputStream.use { it.write(bytes) }
            val status = c.responseCode
            val text = (if (status >= 400) c.errorStream else c.inputStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            if (status >= 400) throw Refused(status, runCatching { JSONObject(text).optString("error") }.getOrNull()?.ifBlank { null } ?: "HTTP $status")
            return JSONObject(text).getString("id")
        } finally {
            c.disconnect()
        }
    }

    fun sessions(): JSONArray = JSONArray(call("GET", "/api/sessions"))
    fun approvals(): JSONArray = JSONArray(call("GET", "/api/approvals"))

    /** Whether the Linux VARA has a provider it can use (its active one has a key, or needs none). */
    fun hasModel(): Boolean = ready(JSONObject(call("GET", "/api/manage/providers")))

    /**
     * Give the Linux VARA the model this phone already uses (same provider, model and key), so the first message
     * works. The key goes from the Keystore to 127.0.0.1 only, into the Linux VARA's own vault on this phone.
     */
    fun useThisPhonesModel(provider: String, model: String, baseUrl: String?, key: String) {
        val state = JSONObject(call("GET", "/api/manage/providers"))
        for (s in plan(provider, model, baseUrl, state)) {
            val body = s.body?.let { JSONObject(it.toString()) }
            if (s.withKey) body?.put("apiKey", key)
            try {
                call(s.method, s.path, body)
            } catch (e: Refused) {
                if (!s.optional) throw e
            }
        }
    }

    data class Step(val method: String, val path: String, val body: JSONObject?, val withKey: Boolean = false, val optional: Boolean = false)

    companion object {
        /** The phone's provider id → the name VARA gives it (its preset), or null for "compatible" (a custom one). */
        fun preset(provider: String): String? = when (provider) { "anthropic", "openai", "openrouter" -> provider; else -> null }

        const val CUSTOM = "phone"

        fun ready(providers: JSONObject): Boolean {
            val active = providers.optJSONObject("active")?.optString("name") ?: return false
            val arr = providers.optJSONArray("providers") ?: return false
            for (i in 0 until arr.length()) {
                val p = arr.getJSONObject(i)
                if (p.optString("name") == active) return p.optString("key") != "none"
            }
            return false
        }

        /** The requests that make [provider]/[model] the active model, given what the Linux VARA has now. Pure. */
        fun plan(provider: String, model: String, baseUrl: String?, state: JSONObject): List<Step> {
            val name = preset(provider) ?: CUSTOM
            val added = HashSet<String>()
            state.optJSONArray("providers")?.let { arr -> for (i in 0 until arr.length()) added += arr.getJSONObject(i).optString("name") }
            val enc = java.net.URLEncoder.encode(name, "UTF-8")
            val steps = ArrayList<Step>()
            steps += when {
                name in added -> Step("PUT", "/api/manage/providers/$enc/key", JSONObject(), withKey = true)
                name == CUSTOM -> Step("POST", "/api/manage/providers", JSONObject().put("custom", JSONObject().put("name", CUSTOM).put("type", "openai").put("baseUrl", baseUrl ?: "")), withKey = true)
                else -> Step("POST", "/api/manage/providers", JSONObject().put("preset", name), withKey = true)
            }
            // The model may be listed already; "add" then fails harmlessly.
            steps += Step("POST", "/api/manage/providers/$enc/model", JSONObject().put("action", "add").put("id", model), optional = true)
            steps += Step("POST", "/api/manage/providers/activate", JSONObject().put("name", name).put("model", model))
            return steps
        }
    }
}
