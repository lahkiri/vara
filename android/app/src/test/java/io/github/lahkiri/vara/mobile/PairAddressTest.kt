package io.github.lahkiri.vara.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The pairing address as typed or pasted on a real phone (Redmi A5, trycloudflare link with :7777 left on it). */
class PairAddressTest {
    @Test fun aPastedAddressIsCleanedNotCut() {
        assertEquals("https://cool-productions.trycloudflare.com", Protocol.normAddress("  https://cool-productions.trycloudflare.com/\n"))
        assertEquals("https://cool-productions.trycloudflare.com", Protocol.normAddress("‏https://cool-productions.trycloudflare.com/#/devices"))
        assertEquals("https://a.trycloudflare.com", Protocol.normAddress("HTTPS://A.trycloudflare.com"))
    }

    @Test fun aBareHostGetsTheRightScheme() {
        assertEquals("https://cool-productions.trycloudflare.com", Protocol.normAddress("cool-productions.trycloudflare.com"))
        assertEquals("http://192.168.1.20:7777", Protocol.normAddress("192.168.1.20:7777"))
        assertEquals("http://localhost:7777", Protocol.normAddress("localhost:7777"))
    }

    @Test fun nothingUsableIsRefused() {
        assertNull(Protocol.normAddress(""))
        assertNull(Protocol.normAddress("   "))
        assertNull(Protocol.normAddress("ftp://x.example.com"))
    }

    @Test fun aTunnelWithTheComputersPortLeftOnItIsAlsoTriedWithoutIt() {
        assertEquals(
            listOf("https://cool-productions.trycloudflare.com:7777", "https://cool-productions.trycloudflare.com"),
            Protocol.pairCandidates("https://cool-productions.trycloudflare.com:7777", null),
        )
        // Typed without a scheme, with the port: https with the port, then without.
        assertEquals(
            listOf("https://x.trycloudflare.com:7777", "https://x.trycloudflare.com"),
            Protocol.pairCandidates("x.trycloudflare.com:7777", null),
        )
    }

    @Test fun theLocalAddressFirstThenThePublicLink() {
        assertEquals(
            listOf("http://192.168.1.20:7777", "https://cool-productions.trycloudflare.com"),
            Protocol.pairCandidates("http://192.168.1.20:7777", "https://cool-productions.trycloudflare.com/"),
        )
        // A name over http is also tried over https (a tunnel never serves plain http on the computer's port).
        assertEquals(
            listOf("http://x.trycloudflare.com:7777", "https://x.trycloudflare.com"),
            Protocol.pairCandidates("http://x.trycloudflare.com:7777", "https://x.trycloudflare.com"),
        )
    }

    @Test fun eachFailureHasItsOwnReason() {
        assertEquals("dns", Protocol.reachProblem(java.net.UnknownHostException("x")))
        assertEquals("tls", Protocol.reachProblem(javax.net.ssl.SSLHandshakeException("x")))
        assertEquals("timeout", Protocol.reachProblem(java.net.SocketTimeoutException()))
        assertEquals("refused", Protocol.reachProblem(java.net.ConnectException()))
        assertEquals("network", Protocol.reachProblem(java.io.IOException()))
    }
}
