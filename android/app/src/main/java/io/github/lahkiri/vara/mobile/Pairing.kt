package io.github.lahkiri.vara.mobile

import org.json.JSONObject

/** The phone's side of pairing (docs/MOBILE.md §1, §5), shared by the pairing screen and the contract test. */
object Pairing {
    class Request(val requestId: String, val poll: String, val ourFingerprint: String)

    /** Thrown when the host's answer fails a check: nothing is saved, the user is told to stop. */
    class Untrusted(val reason: String) : Exception(reason)

    /**
     * Ask `address` to pair with `ourKey` (SPKI base64). Checks the host key against the scanned fingerprint and
     * the host's signature over our nonce, the code and our key's fingerprint before returning.
     */
    fun request(client: HostClient, address: String, code: String, expectedFingerprint: String, name: String, ourKey: String): Request {
        val nonce = Protocol.newNonce()
        val c = Protocol.normCode(code)
        val (st, body) = client.raw("POST", "$address/api/pair/complete", JSONObject().put("code", c).put("name", name).put("publicKey", ourKey).put("nonce", nonce))
        if (st != 200) throw HttpError(st, try { JSONObject(body).optString("error", "HTTP $st") } catch (e: Exception) { "HTTP $st" })
        val j = JSONObject(body)
        Protocol.checkHostAnswer(expectedFingerprint, j.getString("hostKey"), j.getString("hostSignature"), nonce, c, ourKey)?.let { throw Untrusted(it) }
        return Request(j.getString("requestId"), j.getString("poll"), Protocol.fingerprint(ourKey))
    }

    /** "waiting", "rejected", "unknown", or "accepted:<deviceId>". */
    fun status(client: HostClient, address: String, r: Request): String {
        val (st, body) = client.raw("GET", "$address/api/pair/status?r=${r.requestId}&p=${r.poll}")
        if (st != 200) return "waiting"
        val j = JSONObject(body)
        val state = j.optString("state", "unknown")
        return if (state == "accepted") "accepted:" + j.getString("deviceId") else state
    }
}
