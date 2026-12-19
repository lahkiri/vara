package io.github.lahkiri.vara.mobile

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException

class OutboxTest {
    private class Mem : TextStore {
        val m = HashMap<String, String>()
        override fun get(key: String) = m[key]
        override fun put(key: String, value: String) { m[key] = value }
    }

    @Test fun sendsOldestFirstOnceAndKeepsItsIds() {
        val box = Outbox(Mem())
        box.add(Outbox.Item("s1", "one", "id-000000001"))
        box.add(Outbox.Item("s1", "two", "id-000000002"))
        box.add(Outbox.Item("s1", "two", "id-000000002")) // the same message twice is kept once
        val got = mutableListOf<String>()
        val (sent, refused) = box.flush({ got += "${it.text}/${it.clientMsgId}" })
        assertEquals(listOf("one/id-000000001", "two/id-000000002"), got)
        assertEquals(2, sent.size)
        assertEquals(0, refused.size)
        assertEquals(0, box.items().size)
    }

    @Test fun aNetworkFailureStopsTheRunSoTheOrderHolds() {
        val box = Outbox(Mem())
        for (i in 1..3) box.add(Outbox.Item("s1", "m$i", "id-00000000$i"))
        var calls = 0
        box.flush({ calls++; if (it.text == "m2") throw IOException("offline") })
        assertEquals(2, calls)
        assertEquals(listOf("m2", "m3"), box.items().map { it.text })
        // next time, m2 goes before m3, with the same id as before
        val ids = mutableListOf<String>()
        box.flush({ ids += it.clientMsgId })
        assertEquals(listOf("id-000000002", "id-000000003"), ids)
    }

    @Test fun aRefusedMessageIsDroppedWithTheReasonButASignInProblemIsRetried() {
        val box = Outbox(Mem())
        box.add(Outbox.Item("gone", "x", "id-000000010"))
        box.add(Outbox.Item("s1", "y", "id-000000011"))
        val (_, refused) = box.flush({ if (it.sessionId == "gone") throw HttpError(404, "no such session") })
        assertEquals("no such session", refused.single().second)
        assertEquals(0, box.items().size)
        box.add(Outbox.Item("s1", "z", "id-000000012"))
        box.flush({ throw HttpError(401, "sign in") })
        assertEquals(1, box.items().size)
    }

    @Test fun onlyTheAskedSessionIsSent() {
        val box = Outbox(Mem())
        box.add(Outbox.Item("a", "1", "id-000000021"))
        box.add(Outbox.Item("b", "2", "id-000000022"))
        box.flush({}, "b")
        assertEquals(listOf("a"), box.items().map { it.sessionId })
    }
}
