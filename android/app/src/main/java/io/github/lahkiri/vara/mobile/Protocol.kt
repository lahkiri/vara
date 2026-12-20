package io.github.lahkiri.vara.mobile

import java.net.URLDecoder
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

/**
 * The host protocol, in plain Kotlin (no Android classes) so the JVM tests check it against
 * protocol/vectors.json, the same file the host's tests read. See docs/MOBILE.md §5 and §7.
 */
object Protocol {
    /** Bumped by the host when an app built for the previous version would break. */
    const val PROTOCOL_VERSION = 1

    private const val CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

    /** The host's short key fingerprint: sha256 of the SPKI bytes, base64url, first 16 characters. */
    fun fingerprint(spki: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(spki)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(digest).substring(0, 16)
    }

    fun fingerprint(spkiBase64: String): String = fingerprint(Base64.getDecoder().decode(spkiBase64))

    /** Codes are typed by people: upper case, no spaces or dashes. */
    fun normCode(code: String): String = code.uppercase().filter { it in CODE_ALPHABET }

    /** What the host signs when we ask to pair: our nonce, the code and the fingerprint of OUR key. */
    fun pairPayload(nonce: String, code: String, deviceKeyBase64: String): String =
        "vara-host-pair\n$nonce\n${normCode(code)}\n${fingerprint(deviceKeyBase64)}"

    /** What we sign to sign in. */
    fun authPayload(deviceId: String, nonce: String): String = "vara-device-auth\n$deviceId\n$nonce"

    /** Verify an ECDSA P-256 / SHA-256 signature (DER) with a public key in SPKI form. */
    fun verifyP256(spkiBase64: String, data: String, signatureBase64: String): Boolean = try {
        val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(Base64.getDecoder().decode(spkiBase64)))
        val s = Signature.getInstance("SHA256withECDSA")
        s.initVerify(key)
        s.update(data.toByteArray(Charsets.UTF_8))
        s.verify(Base64.getDecoder().decode(signatureBase64))
    } catch (e: Exception) {
        false
    }

    data class PairLink(val address: String, val code: String, val fingerprint: String, val remote: String?)

    /** Read `vara://pair?u=…&c=…&f=…[&t=…]` (the QR). Null when it is not one, or an address is not http(s). */
    fun parsePairLink(link: String): PairLink? {
        val s = link.trim()
        if (!s.startsWith("vara://pair?")) return null
        val q = s.substringAfter('?').split('&').mapNotNull {
            val i = it.indexOf('=')
            if (i <= 0) null else it.substring(0, i) to URLDecoder.decode(it.substring(i + 1), "UTF-8")
        }.toMap()
        val u = q["u"] ?: return null
        val c = normCode(q["c"] ?: return null)
        val f = q["f"] ?: return null
        if (!isHttpUrl(u) || c.length != 10 || !Regex("^[A-Za-z0-9_-]{16}$").matches(f)) return null
        val t = q["t"]?.takeIf { isHttpUrl(it) }
        return PairLink(u.trimEnd('/'), c, f, t?.trimEnd('/'))
    }

    /**
     * An address as typed or pasted, made usable: spaces, line breaks and invisible marks a paste can carry are removed,
     * a path or trailing slash is dropped, and a bare host gets `http://` (an IP or localhost) or `https://` (a name,
     * such as a Cloudflare tunnel). Null when nothing usable is left.
     */
    fun normAddress(raw: String): String? {
        var s = raw.replace(Regex("[\\s\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]"), "")
        if (s.isEmpty()) return null
        if (!s.contains("://")) s = (if (isLocalHost(hostOf("http://$s"))) "http://" else "https://") + s
        val scheme = s.substringBefore("://").lowercase()
        if (scheme != "http" && scheme != "https") return null
        val hostPort = s.substringAfter("://").substringBefore('/').substringBefore('?').substringBefore('#').lowercase()
        val out = "$scheme://$hostPort"
        return out.takeIf { hostPort.isNotEmpty() && isHttpUrl(it) }
    }

    private fun hostOf(url: String): String = url.substringAfter("://").substringBefore('/').substringBefore('?').let {
        if (it.startsWith("[")) it.substringBefore(']') + "]" else it.substringBefore(':')
    }.lowercase()

    /** localhost or a literal IP: reached over plain http on the local network (a name is reached over https). */
    fun isLocalHost(host: String): Boolean =
        host == "localhost" || host.startsWith("[") || Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(host)

    /**
     * The addresses to try, in order, when pairing: the one given; for a name over https with a port (a tunnel with
     * the computer's port left on it), the same without the port; for a name over http, the https form; then the
     * public link. The first that answers is used.
     */
    fun pairCandidates(address: String, remote: String?): List<String> {
        val out = mutableListOf<String>()
        normAddress(address)?.let { a ->
            out += a
            val host = hostOf(a)
            if (!isLocalHost(host)) {
                val hostPort = a.substringAfter("://")
                if (a.startsWith("https://") && hostPort.contains(':')) out += "https://$host"
                if (a.startsWith("http://")) out += "https://$host"
            }
        }
        remote?.let { normAddress(it) }?.let { out += it }
        return out.distinct()
    }

    /** Why an address could not be reached, as a short code the screen turns into words (see [pairCandidates]). */
    fun reachProblem(e: Throwable): String = when (e) {
        is java.net.UnknownHostException -> "dns"
        is javax.net.ssl.SSLException -> "tls"
        is java.net.SocketTimeoutException -> "timeout"
        is java.net.ConnectException -> "refused"
        is java.net.MalformedURLException -> "address"
        else -> "network"
    }

    fun isHttpUrl(s: String): Boolean = Regex("^https?://[^\\s/?#]+(:\\d+)?/?$").matches(s.trim())

    /** The three checks before we trust a host's answer to our pairing request (docs/MOBILE.md §5). */
    fun checkHostAnswer(expectedFingerprint: String, hostKey: String, hostSignature: String, nonce: String, code: String, ourKey: String): String? {
        if (fingerprint(hostKey) != expectedFingerprint) return "host-key"
        if (!verifyP256(hostKey, pairPayload(nonce, code, ourKey), hostSignature)) return "signature"
        return null
    }

    fun newNonce(): String {
        val b = ByteArray(18)
        java.security.SecureRandom().nextBytes(b)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b)
    }

    /** A request id the host uses to do a retried message once (8-64 of A-Z a-z 0-9 - _). */
    fun clientMsgId(): String = "m" + newNonce().take(23)
}

/**
 * Server-Sent Events, fed in chunks as they arrive. Keeps the last `id:` so a reconnect resumes there.
 * Comment lines (`: ping`) are ignored.
 */
class SseParser(private val onEvent: (event: String, id: String?, data: String) -> Unit) {
    private val buf = StringBuilder()
    var lastId: String? = null
        private set

    fun feed(chunk: String) {
        buf.append(chunk.replace("\r\n", "\n"))
        while (true) {
            val i = buf.indexOf("\n\n")
            if (i < 0) return
            val block = buf.substring(0, i)
            buf.delete(0, i + 2)
            var event = "message"
            var id: String? = null
            val data = StringBuilder()
            for (line in block.split('\n')) {
                if (line.isEmpty() || line.startsWith(":")) continue
                val k = line.substringBefore(':')
                val v = line.substringAfter(':', "").removePrefix(" ")
                when (k) {
                    "event" -> event = v
                    "id" -> id = v
                    "data" -> {
                        if (data.isNotEmpty()) data.append('\n')
                        data.append(v)
                    }
                }
            }
            if (id != null) lastId = id
            if (data.isNotEmpty()) onEvent(event, id, data.toString())
        }
    }
}
