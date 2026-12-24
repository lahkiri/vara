package io.github.lahkiri.vara.mobile.linux

import io.github.lahkiri.vara.mobile.ClientIdentity
import io.github.lahkiri.vara.mobile.Upload
import io.github.lahkiri.vara.mobile.HttpError
import io.github.lahkiri.vara.mobile.Problems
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

    class Refused(val status: Int, message: String, val code: String? = null, val provider: String? = null) : IOException(message)

    private fun refused(status: Int, body: String): Refused = Problems.read(status, body).let { (message, code) -> Refused(status, message, code, Problems.provider(body)) }

    val base: String get() = "http://127.0.0.1:$port"

    fun call(method: String, path: String, body: JSONObject? = null): String {
        require(path.startsWith("/api/") && !path.contains("..") && !path.contains("://")) { "bad path" }
        val (status, text) = http.request(method, base + path, body, token())
        if (status >= 400) throw refused(status, text)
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
        val (message, code) = Problems.read(status, text)
        throw HttpError(status, message, code)
    }

    /** One answer that is not text (a picture). The caller reads and closes it. */
    fun get(path: String): HttpURLConnection {
        require(path.startsWith("/api/") && !path.contains("..") && !path.contains("://")) { "bad path" }
        val c = URL(base + path).openConnection() as HttpURLConnection
        c.connectTimeout = 4000
        c.readTimeout = 60_000
        c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
        c.setRequestProperty("authorization", "Bearer ${token()}")
        return c
    }

    /** Upload one attachment's raw bytes to the Linux VARA; returns the upload id for the message. */
    fun upload(up: Upload): String {
        val c = URL("$base/api/uploads").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 4000
            c.readTimeout = 180_000
            c.doOutput = true
            c.setRequestProperty("content-type", "application/octet-stream")
            c.setRequestProperty("x-file-name", java.net.URLEncoder.encode(up.name, "UTF-8").replace("+", "%20"))
            c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
            c.setRequestProperty("authorization", "Bearer ${token()}")
            up.sendTo(c)
            val status = c.responseCode
            val text = (if (status >= 400) c.errorStream else c.inputStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            if (status >= 400) throw refused(status, text)
            return JSONObject(text).getString("id")
        } finally {
            c.disconnect()
        }
    }

    fun sessions(): JSONArray = JSONArray(call("GET", "/api/sessions?all=1"))
    fun approvals(): JSONArray = JSONArray(call("GET", "/api/approvals"))

    /** Whether the Linux VARA has a provider it can use (its active one has a key, or needs none). */
    fun hasModel(): Boolean = ready(JSONObject(call("GET", "/api/manage/providers")))

    /**
     * Give the Linux VARA the model this phone already uses (same provider, model and key), so the first message
     * works. The key goes from the Keystore to 127.0.0.1 only, into the Linux VARA's own vault on this phone.
     */
    fun useThisPhonesModel(c: io.github.lahkiri.vara.mobile.PhoneModels.Choice, key: String?) {
        val state = JSONObject(call("GET", "/api/manage/providers"))
        for (s in plan(c.provider, c.type, c.model, c.baseUrl, state, keyless = key == null)) {
            val body = s.body?.let { JSONObject(it.toString()) }
            if (s.withKey && key != null) body?.put("apiKey", key)
            try {
                call(s.method, s.path, body)
            } catch (e: Refused) {
                if (!s.optional) throw e
            }
        }
    }

    data class Step(val method: String, val path: String, val body: JSONObject?, val withKey: Boolean = false, val optional: Boolean = false)

    companion object {
        fun ready(providers: JSONObject): Boolean {
            val active = providers.optJSONObject("active")?.optString("name") ?: return false
            val arr = providers.optJSONArray("providers") ?: return false
            for (i in 0 until arr.length()) {
                val p = arr.getJSONObject(i)
                if (p.optString("name") == active) return p.optString("key") != "none"
            }
            return false
        }

        /** The requests that make [name]/[model] the active model, given what the Linux VARA has now. Pure. */
        fun plan(name: String, type: String, model: String, baseUrl: String, state: JSONObject, keyless: Boolean = false): List<Step> {
            val added = HashSet<String>()
            state.optJSONArray("providers")?.let { arr -> for (i in 0 until arr.length()) added += arr.getJSONObject(i).optString("name") }
            val presets = HashSet<String>()
            state.optJSONArray("presets")?.let { arr -> for (i in 0 until arr.length()) presets += arr.getJSONObject(i).optString("name") }
            val enc = java.net.URLEncoder.encode(name, "UTF-8")
            val steps = ArrayList<Step>()
            steps += when {
                // One of your own goes as a whole, also when it is there already: its address may have been corrected here,
                // and the new key must never go to the old address.
                name !in presets -> Step("POST", "/api/manage/providers", JSONObject().put("custom", JSONObject().put("name", name).put("type", type).put("baseUrl", baseUrl).put("keyless", keyless)), withKey = true)
                name in added -> Step("PUT", "/api/manage/providers/$enc/key", JSONObject(), withKey = true)
                else -> Step("POST", "/api/manage/providers", JSONObject().put("preset", name), withKey = true)
            }
            // The model may be listed already; "add" then fails harmlessly.
            steps += Step("POST", "/api/manage/providers/$enc/model", JSONObject().put("action", "add").put("id", model), optional = true)
            steps += Step("POST", "/api/manage/providers/activate", JSONObject().put("name", name).put("model", model))
            return steps
        }
    }
}
