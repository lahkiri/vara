package io.github.lahkiri.vara.mobile.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * What happens when the log on disk holds lines this build did not write (an older app version, a torn write,
 * a hand-edited file): listing, reading the history and start-up recovery must skip the bad lines and keep the
 * app alive — a phone closes on itself when this goes wrong, on every launch.
 */
class RecoveryTest {
    private fun tempDir(): File = Files.createTempDirectory("vara-recovery").toFile()

    private fun engine(store: LocalStore): Engine =
        Engine(store, { ScriptedClient(script = mutableListOf()) }, FixedApprover(true), FakeFetcher(), Scrubber { listOf("sk-ant-api03-TESTKEYTESTKEYTESTKEY0123456789") })

    private fun eventFile(store: LocalStore, id: String): File = File(store.dir(id), "events.jsonl")

    private fun run(store: LocalStore, state: String, reason: String? = null): Meta {
        val m = store.create("old session", "build", "anthropic", "claude-haiku-5-5", 0.5)
        m.state = state
        m.stateReason = reason
        store.save(m)
        return m
    }

    @Test fun `a msg event whose body is not an object is skipped and the rest of the history survives`() {
        val store = LocalStore(tempDir())
        val m = run(store, "ready")
        eventFile(store, m.id).appendText(
            "{\"seq\":900,\"type\":\"msg\",\"msg\":\"a string from nowhere\"}\n" +
                "{\"seq\":901,\"type\":\"msg\",\"msg\":{\"role\":\"user\",\"text\":\"hello\"}}\n",
        )
        val conv = store.conversation(m.id)
        assertEquals(1, conv.size)
        assertEquals("hello", (conv.single() as Msg.User).text)
    }

    @Test fun `assistant tool calls without an id or a name are dropped, the message stays`() {
        val store = LocalStore(tempDir())
        val m = run(store, "ready")
        eventFile(store, m.id).appendText(
            "{\"seq\":902,\"type\":\"msg\",\"msg\":{\"role\":\"assistant\",\"text\":\"doing it\",\"calls\":" +
                "[{\"name\":\"no-id-call\"},{\"id\":\"c2\"},{\"id\":\"c3\",\"name\":\"write_file\",\"input\":{\"path\":\"a.md\"}}]}}\n",
        )
        val conv = store.conversation(m.id)
        assertEquals(1, conv.size)
        val calls = (conv.single() as Msg.Assistant).calls
        assertEquals(listOf("c3"), calls.map { it.id })
        assertEquals("write_file", calls.single().name)
    }

    @Test fun `a torn last line is skipped, and an assistant call left open is answered by recovery`() {
        val store = LocalStore(tempDir())
        val m = run(store, "running")
        eventFile(store, m.id).appendText(
            "{\"seq\":903,\"type\":\"msg\",\"msg\":{\"role\":\"assistant\",\"text\":\"\",\"calls\":[{\"id\":\"c9\",\"name\":\"read_file\",\"input\":{}}]}}\n" +
                "{\"seq\":904,\"type\":\"ms",
        )
        val e = engine(store)
        e.recover() // must not throw
        assertEquals("interrupted", store.meta(m.id)?.state)
        assertEquals("the app was closed while the agent was working", store.meta(m.id)?.stateReason)
        val last = store.conversation(m.id).lastOrNull()
        assertTrue(last is Msg.Results)
    }

    @Test fun `open approvals of a waiting session are expired by recovery, not lost`() {
        val store = LocalStore(tempDir())
        val m = run(store, "waiting_user", "approval")
        store.append(m.id, "approval_request", org.json.JSONObject("{\"id\":\"a1\",\"tool\":\"write_file\",\"title\":\"write\",\"detail\":\"a.md\",\"expiresAt\":\"2026-01-01T00:00:00Z\"}"))
        val e = engine(store)
        e.recover()
        val resolved = store.events(m.id).filter { it.optString("type") == "approval_resolved" }
        assertEquals(1, resolved.size)
        assertEquals("a1", resolved.single().optString("id"))
        assertTrue(resolved.single().optBoolean("expired"))
        assertEquals("interrupted", store.meta(m.id)?.state)
    }

    @Test fun `a corrupt meta file hides the session from the list instead of closing the app`() {
        val store = LocalStore(tempDir())
        val m = store.create("broken", "build", "anthropic", "claude-haiku-5-5", 0.5)
        File(store.dir(m.id), "meta.json").writeText("{ not json at all")
        assertTrue(store.list().isEmpty())
        assertNull(store.meta(m.id))
        // The same session with a valid file is still listed and recoverable.
        val ok = run(store, "running")
        assertNotNull(store.meta(ok.id))
        engine(store).recover()
        assertEquals("interrupted", store.meta(ok.id)?.state)
    }
}
