package io.github.lahkiri.vara.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The same protocol/vectors.json the host checks in tests/protocol-vectors.test.ts: if either side changes
 * a signed string or the fingerprint, both test suites fail instead of a phone failing to pair.
 */
class ProtocolVectorsTest {
    private val v: Map<String, String> by lazy {
        val f = listOf("../../protocol/vectors.json", "../protocol/vectors.json", "protocol/vectors.json").map(::File).first { it.exists() }
        // Flat "key": "value" pairs are all this file needs; no JSON library in the test either.
        Regex("\"(\\w+)\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").findAll(f.readText()).associate { m ->
            m.groupValues[1] to m.groupValues[2].replace("\\n", "\n").replace("\\\"", "\"").replace("\\/", "/")
        }
    }

    @Test fun fingerprintsMatchTheHost() {
        assertEquals(v["hostFingerprint"], Protocol.fingerprint(v["hostKey"]!!))
        assertEquals(v["deviceFingerprint"], Protocol.fingerprint(v["deviceKey"]!!))
    }

    @Test fun signedStringsMatchTheHost() {
        assertEquals(v["pairPayload"], Protocol.pairPayload(v["nonce"]!!, v["code"]!!, v["deviceKey"]!!))
        assertEquals(v["pairPayload"], Protocol.pairPayload(v["nonce"]!!, v["code"]!!.lowercase(), v["deviceKey"]!!))
        assertEquals(v["authPayload"], Protocol.authPayload(v["deviceId"]!!, v["challenge"]!!))
    }

    @Test fun hostSignatureVerifiesAndCatchesASwappedKey() {
        assertTrue(Protocol.verifyP256(v["hostKey"]!!, v["pairPayload"]!!, v["hostSignature"]!!))
        assertNull(Protocol.checkHostAnswer(v["hostFingerprint"]!!, v["hostKey"]!!, v["hostSignature"]!!, v["nonce"]!!, v["code"]!!, v["deviceKey"]!!))
        // A host signature made for another device key (someone in the middle swapped it) is refused.
        assertEquals("signature", Protocol.checkHostAnswer(v["hostFingerprint"]!!, v["hostKey"]!!, v["hostSignature"]!!, v["nonce"]!!, v["code"]!!, v["hostKey"]!!))
        // A host whose key is not the one in the QR is refused.
        assertEquals("host-key", Protocol.checkHostAnswer("AAAAAAAAAAAAAAAA", v["hostKey"]!!, v["hostSignature"]!!, v["nonce"]!!, v["code"]!!, v["deviceKey"]!!))
    }

    @Test fun deviceSignatureFromTheVectorsVerifies() {
        assertTrue(Protocol.verifyP256(v["deviceKey"]!!, v["authPayload"]!!, v["deviceSignature"]!!))
        assertFalse(Protocol.verifyP256(v["deviceKey"]!!, v["authPayload"]!! + "x", v["deviceSignature"]!!))
    }

    @Test fun pairingLinkFromTheHostParses() {
        val p = Protocol.parsePairLink(v["link"]!!)!!
        assertEquals(v["u"], p.address)
        assertEquals(v["c"], p.code)
        assertEquals(v["f"], p.fingerprint)
        assertEquals(v["t"], p.remote)
    }

    @Test fun badLinksAreRefused() {
        assertNull(Protocol.parsePairLink("https://evil.example/pair?u=x"))
        assertNull(Protocol.parsePairLink("vara://pair?u=javascript%3Aalert(1)&c=K7MPQ2XR9T&f=5z6vUYj3owhrhwfx"))
        assertNull(Protocol.parsePairLink("vara://pair?u=http%3A%2F%2F10.0.0.2%3A7777&c=SHORT&f=5z6vUYj3owhrhwfx"))
        assertNull(Protocol.parsePairLink("vara://pair?u=http%3A%2F%2F10.0.0.2%3A7777&c=K7MPQ2XR9T&f=bad"))
    }
}
