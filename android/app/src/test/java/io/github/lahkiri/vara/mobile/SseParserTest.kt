package io.github.lahkiri.vara.mobile

import org.junit.Assert.assertEquals
import org.junit.Test

class SseParserTest {
    @Test fun eventsSplitAcrossChunksArriveWhole() {
        val got = mutableListOf<Triple<String, String?, String>>()
        val p = SseParser { e, id, d -> got += Triple(e, id, d) }
        p.feed(": connected\n\nid: 7\ndata: {\"type\":\"te")
        p.feed("xt\"}\n\nevent: item\nid: 8\r\ndata: a\r\ndata: b\r\n\r\n: ping\n\n")
        assertEquals(listOf(Triple("message", "7", "{\"type\":\"text\"}"), Triple("item", "8", "a\nb")), got)
        assertEquals("8", p.lastId)
    }

    @Test fun eventsWithoutIdKeepTheLastOne() {
        val p = SseParser { _, _, _ -> }
        p.feed("id: 3\ndata: x\n\ndata: live-only\n\n")
        assertEquals("3", p.lastId)
    }
}
