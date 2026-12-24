package io.github.lahkiri.vara.mobile

import org.json.JSONObject
import java.io.IOException
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

/** The host refused: its status, its message and, on newer hosts, the kind of failure ([Problems]). */
/** [provider]: whose key it was, when a provider was being added and the key says so. */
class HttpError(val status: Int, message: String, val code: String? = null, val provider: String? = null) : IOException(message)

/**
 * Who is asking, sent to every VARA this app talks to (the computer and the phone's own Linux) as `x-vara-client`.
 * It tells the agent it is seen inside the Android app, in which language, so it never points the person to a
 * computer menu. A hint only: the server grants nothing on it.
 */
object ClientIdentity {
    const val HEADER = "x-vara-client"
    @Volatile private var version: String = ""
    @Volatile private var lang: () -> String = { java.util.Locale.getDefault().language }

    fun configure(appVersion: String, language: () -> String) {
        version = appVersion
        lang = language
    }

    fun value(): String = format(version, lang())

    /** `android-app; v=0.8.2; lang=ar`: the version only if it is plain, the language only Arabic or English. */
    fun format(appVersion: String, language: String): String {
        val v = appVersion.takeIf { Regex("^[0-9A-Za-z.+-]{1,40}$").matches(it) }
        val l = if (language.lowercase().startsWith("ar")) "ar" else "en"
        return listOfNotNull("android-app", v?.let { "v=$it" }, "lang=$l").joinToString("; ")
    }
}

/** Where the paired host is and who this device is (Prefs on the phone; a plain object in tests). */
interface HostConfig {
    val deviceId: String?
    val localUrl: String?
    val remoteUrl: String?
}

/**
 * Talks to the paired host. Tries the address that worked last, then the local one, then the public one.
 * Signs in with the device key whenever it has no token or the host says 401 (tokens live an hour and
 * only in the host's memory, so a host restart simply means signing in again).
 */
class HostClient(private val prefs: HostConfig, private val signer: (String) -> String = DeviceKey::sign) : StreamSource {
    @Volatile private var token: String? = null
    @Volatile var base: String? = null
        private set

    private fun bases(): List<String> = listOfNotNull(base, prefs.localUrl, prefs.remoteUrl).distinct()

    /** One call, no retry, no sign-in: used for pairing too (before there is a device id). */
    fun raw(method: String, url: String, body: JSONObject? = null, bearer: String? = null, timeoutMs: Int = 8000): Pair<Int, String> {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            // HttpURLConnection has no PATCH: the host reads POST + x-http-method-override: PATCH as PATCH.
            if (method == "PATCH") {
                c.requestMethod = "POST"
                c.setRequestProperty("x-http-method-override", "PATCH")
            } else c.requestMethod = method
            c.connectTimeout = minOf(timeoutMs, 4000)
            c.readTimeout = timeoutMs
            c.setRequestProperty("accept", "application/json")
            c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
            if (bearer != null) c.setRequestProperty("authorization", "Bearer $bearer")
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("content-type", "application/json")
                c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = c.responseCode
            val stream = if (status >= 400) c.errorStream else c.inputStream
            val text = stream?.use { InputStreamReader(it, Charsets.UTF_8).readText() } ?: ""
            return status to text
        } finally {
            c.disconnect()
        }
    }

    private fun errorOf(status: Int, text: String): HttpError {
        val (message, code) = Problems.read(status, text)
        return HttpError(status, message, code, Problems.provider(text))
    }

    @Synchronized
    private fun signIn(at: String): String {
        val id = prefs.deviceId ?: throw HttpError(401, "not paired")
        val (s1, t1) = raw("POST", "$at/api/device/challenge", JSONObject().put("deviceId", id))
        if (s1 != 200) throw errorOf(s1, t1)
        val nonce = JSONObject(t1).getString("nonce")
        val sig = signer(Protocol.authPayload(id, nonce))
        val (s2, t2) = raw("POST", "$at/api/device/session", JSONObject().put("deviceId", id).put("nonce", nonce).put("signature", sig))
        if (s2 != 200) throw errorOf(s2, t2)
        return JSONObject(t2).getString("token").also { token = it }
    }

    /** A JSON call to the host. Returns the body text; throws HttpError (with the host's message) or IOException. */
    fun call(method: String, path: String, body: JSONObject? = null): String {
        var last: IOException = IOException("no address for the host")
        for (b in bases()) {
            try {
                val t = token ?: signIn(b)
                val wait = patience(method, path)
                var (status, text) = raw(method, b + path, body, t, wait)
                if (status == 401) {
                    token = null
                    val fresh = signIn(b)
                    val again = raw(method, b + path, body, fresh, wait)
                    status = again.first
                    text = again.second
                }
                base = b
                if (status >= 400) throw errorOf(status, text)
                return text
            } catch (e: HttpError) {
                // The host answered: do not try the other address with the same request (it could do it twice).
                // The host no longer knows this device (revoked, or unpaired there): say so plainly.
                if (e.status == 404 && e.message == "unknown or revoked device") throw HttpError(410, "this phone was signed out on the host")
                throw e
            } catch (e: IOException) {
                last = e
                if (base == b) base = null
            }
        }
        throw last
    }

    /** Fetch a file's bytes into [dest] (at most [max] bytes; more is refused), signing in first. */
    fun download(path: String, dest: java.io.File, max: Long) {
        var last: IOException = IOException("no address for the host")
        for (b in bases()) {
            try {
                var c = fileAt(b, path, token ?: signIn(b))
                if (c.responseCode == 401) {
                    c.disconnect()
                    token = null
                    c = fileAt(b, path, signIn(b))
                }
                try {
                    val code = c.responseCode
                    if (code != 200) throw errorOf(code, c.errorStream?.use { InputStreamReader(it, Charsets.UTF_8).readText() } ?: "")
                    if (c.contentLengthLong > max) throw HttpError(413, "file too big")
                    base = b
                    c.inputStream.use { input ->
                        dest.outputStream().use { out ->
                            val buf = ByteArray(64 * 1024)
                            var total = 0L
                            while (true) {
                                val n = input.read(buf)
                                if (n < 0) break
                                total += n
                                if (total > max) throw HttpError(413, "file too big")
                                out.write(buf, 0, n)
                            }
                        }
                    }
                    return
                } finally {
                    c.disconnect()
                }
            } catch (e: HttpError) {
                dest.delete()
                throw e
            } catch (e: IOException) {
                dest.delete()
                last = e
                if (base == b) base = null
            }
        }
        throw last
    }

    private fun fileAt(b: String, path: String, bearer: String): HttpURLConnection {
        val c = URL(b + path).openConnection() as HttpURLConnection
        c.connectTimeout = 4000
        c.readTimeout = 60_000
        c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
        c.setRequestProperty("authorization", "Bearer $bearer")
        return c
    }

    /** One request of a previewed page ([PreviewRelay]), signed in; redirects go back to the page as they are. */
    fun page(method: String, path: String, headers: Map<String, String>, body: ByteArray): HttpURLConnection {
        val b = base ?: bases().firstOrNull() ?: throw IOException("no address for the host")
        fun once(bearer: String): HttpURLConnection {
            val c = URL(b + path).openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 4000
            c.readTimeout = 60_000
            if (method == "PATCH") {
                c.requestMethod = "POST"
                c.setRequestProperty("x-http-method-override", "PATCH")
            } else c.requestMethod = method
            for ((k, v) in headers) c.setRequestProperty(k, v)
            c.setRequestProperty("authorization", "Bearer $bearer")
            if (body.isNotEmpty()) {
                c.doOutput = true
                c.outputStream.use { it.write(body) }
            }
            return c
        }
        val c = once(token ?: signIn(b))
        if (c.responseCode != 401) return c
        c.disconnect()
        token = null
        return once(signIn(b))
    }

    /** Open an SSE stream, signing in first. The caller reads and closes it. */
    override fun openStream(path: String, lastEventId: String?): HttpURLConnection {
        var last: IOException = IOException("no address for the host")
        for (b in bases()) {
            try {
                val c = streamAt(b, path, lastEventId, token ?: signIn(b))
                if (c.responseCode == 401) {
                    c.disconnect()
                    token = null
                    val again = streamAt(b, path, lastEventId, signIn(b))
                    if (again.responseCode != 200) throw HttpError(again.responseCode, "stream refused")
                    base = b
                    return again
                }
                if (c.responseCode != 200) {
                    val code = c.responseCode
                    c.disconnect()
                    throw HttpError(code, "stream refused")
                }
                base = b
                return c
            } catch (e: HttpError) {
                throw e
            } catch (e: IOException) {
                last = e
                if (base == b) base = null
            }
        }
        throw last
    }

    private fun streamAt(b: String, path: String, lastEventId: String?, bearer: String): HttpURLConnection {
        val c = URL(b + path).openConnection() as HttpURLConnection
        c.connectTimeout = 4000
        // The host pings every 15 s: silence for 45 s means the connection is dead.
        c.readTimeout = 45_000
        c.setRequestProperty("accept", "text/event-stream")
        c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
        c.setRequestProperty("authorization", "Bearer $bearer")
        if (lastEventId != null) c.setRequestProperty("last-event-id", lastEventId)
        return c
    }

    /**
     * Upload one attachment's raw bytes (POST /api/uploads); returns the upload id to
     * reference from the message. Same sign-in and address rules as [call]; a host that
     * answered with an error is never retried at the other address.
     */
    fun upload(up: Upload): String {
        var last: IOException = IOException("no address for the host")
        for (b in bases()) {
            try {
                var c = uploadAt(b, up, token ?: signIn(b))
                if (c.first == 401) {
                    token = null
                    c = uploadAt(b, up, signIn(b))
                }
                base = b
                if (c.first >= 400) throw errorOf(c.first, c.second)
                return JSONObject(c.second).getString("id")
            } catch (e: HttpError) {
                throw e
            } catch (e: IOException) {
                last = e
                if (base == b) base = null
            }
        }
        throw last
    }

    private fun uploadAt(b: String, up: Upload, bearer: String): Pair<Int, String> {
        val c = URL("$b/api/uploads").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 4000
            c.readTimeout = 180_000
            c.doOutput = true
            c.setRequestProperty("content-type", "application/octet-stream")
            c.setRequestProperty("x-file-name", java.net.URLEncoder.encode(up.name, "UTF-8").replace("+", "%20"))
            c.setRequestProperty(ClientIdentity.HEADER, ClientIdentity.value())
            c.setRequestProperty("authorization", "Bearer $bearer")
            up.sendTo(c)
            val status = c.responseCode
            val stream = if (status >= 400) c.errorStream else c.inputStream
            return status to (stream?.use { InputStreamReader(it, Charsets.UTF_8).readText() } ?: "")
        } finally {
            c.disconnect()
        }
    }

    fun forgetToken() {
        token = null
    }
}

/**
 * How long one call may take. The host asks a model provider something before it answers these, and a slow provider
 * is not a host that is gone: cut short, the app said "VARA is not running" about one that was.
 */
fun patience(method: String, path: String, usual: Int = 8000): Int = when {
    method != "GET" && path.startsWith("/api/manage/providers") -> 120_000
    // It answers when the browser changed, or after 20 seconds; and starting one takes a while.
    path.startsWith("/api/sessions/") && Regex("/browser(/[a-z]+)?$").containsMatchIn(path.substringBefore('?')) -> 60_000
    else -> usual
}
