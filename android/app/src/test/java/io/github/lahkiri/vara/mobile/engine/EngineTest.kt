package io.github.lahkiri.vara.mobile.engine

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class EngineTest {
    private val key = "sk-ant-api03-TESTKEYTESTKEYTESTKEY0123456789"

    private fun setup(script: MutableList<ModelTurn>, approve: Boolean? = true, mode: String = "build", model: String = "claude-haiku-5-5", budget: Double = 0.5, fetcher: Fetcher = FakeFetcher(), decision: LocalApprovalDecision = LocalApprovalDecision()): Triple<Engine, Meta, ScriptedClient> {
        val store = LocalStore(tempDir())
        val client = ScriptedClient(model, script)
        val engine = Engine(store, { client }, FixedApprover(approve, decision), fetcher, Scrubber { listOf(key) })
        val m = engine.create("test", mode, "anthropic", model, budget)
        return Triple(engine, m, client)
    }

    private fun Engine.store(): LocalStore = javaClass.getDeclaredField("store").apply { isAccessible = true }.get(this) as LocalStore

    private fun types(e: Engine, id: String) = e.store().events(id).map { it.optString("type") }

    @Test fun `a plain answer ends the turn ready, with the text in the log`() {
        val (e, m, c) = setup(mutableListOf(say("Hello")))
        assertEquals("ready", e.send(m.id, "hi"))
        val conv = e.store().conversation(m.id)
        assertEquals(listOf("user", "assistant"), conv.map { if (it is Msg.User) "user" else "assistant" })
        assertTrue(types(e, m.id).containsAll(listOf("user_message", "text", "model_usage", "state")))
        assertEquals(1, c.seenHistories.size)
    }

    @Test fun `a file change waits for approval and is written only when approved`() {
        val (e, m, _) = setup(mutableListOf(calls(call("write_file", "path" to "notes/a.md", "content" to "hi")), say("written")))
        e.send(m.id, "write it")
        assertEquals("hi", File(e.store().workspace(m.id).root, "notes/a.md").readText())
        val t = types(e, m.id)
        assertTrue(t.indexOf("approval_request") < t.indexOf("approval_resolved"))
    }

    @Test fun `an edited write is what runs, and the receipt says so`() {
        val decision = LocalApprovalDecision(rulePattern = "a.md", editedDetail = "edited by you")
        val (e, m, _) = setup(mutableListOf(calls(call("write_file", "path" to "a.md", "content" to "original")), say("done")), decision = decision)
        e.send(m.id, "write it")
        assertEquals("edited by you", File(e.store().workspace(m.id).root, "a.md").readText())
        val resolved = e.store().events(m.id).single { it.optString("type") == "approval_resolved" }
        assertEquals("edited by you", resolved.optString("editedDetail"))
        assertTrue(resolved.has("waitedMs"))
        val request = e.store().events(m.id).single { it.optString("type") == "approval_request" }
        assertTrue(request.optBoolean("editable"))
        assertEquals("a.md", request.optString("rulePattern"))
    }

    @Test fun `a remembered session choice answers the second identical write without asking`() {
        val decision = LocalApprovalDecision(scope = "session", duration = "day", rulePattern = "a.md")
        val (e, m, _) = setup(
            mutableListOf(
                calls(call("write_file", "path" to "a.md", "content" to "one")),
                calls(call("write_file", "path" to "a.md", "content" to "two")),
                say("done"),
            ),
            decision = decision,
        )
        e.send(m.id, "write it twice")
        assertEquals("two", File(e.store().workspace(m.id).root, "a.md").readText())
        val events = e.store().events(m.id)
        assertEquals(1, events.count { it.optString("type") == "approval_request" })
        assertEquals(1, events.count { it.optString("type") == "approval_rule" })
        assertTrue(events.any { it.optString("type") == "approval_resolved" && it.optBoolean("autoRule") })
    }

    @Test fun `a remembered decline keeps declining without asking`() {
        val decision = LocalApprovalDecision(scope = "all", duration = "always", rulePattern = "a.md")
        val (e, m, _) = setup(
            mutableListOf(
                calls(call("write_file", "path" to "a.md", "content" to "one")),
                calls(call("write_file", "path" to "a.md", "content" to "two")),
                say("done"),
            ),
            approve = false, decision = decision,
        )
        e.send(m.id, "write it twice")
        assertFalse(File(e.store().workspace(m.id).root, "a.md").exists())
        val events = e.store().events(m.id)
        assertEquals(1, events.count { it.optString("type") == "approval_request" })
        assertTrue(events.any { it.optString("type") == "approval_resolved" && it.optBoolean("autoRule") && !it.optBoolean("approved") })
        assertEquals(1, e.store().approvalRules().size)
    }

    @Test fun `a declined change is not written and the model is told`() {
        val (e, m, c) = setup(mutableListOf(calls(call("write_file", "path" to "a.md", "content" to "x")), say("ok")), approve = false)
        e.send(m.id, "write it")
        assertFalse(File(e.store().workspace(m.id).root, "a.md").exists())
        val results = c.seenHistories[1].last() as Msg.Results
        assertTrue(results.results[0].isError)
        assertTrue(results.results[0].content.contains("declined"))
    }

    @Test fun `an approval nobody answers expires and nothing is written`() {
        val (e, m, _) = setup(mutableListOf(calls(call("delete_file", "path" to "a.md")), say("ok")), approve = null)
        File(e.store().workspace(m.id).root, "a.md").writeText("keep")
        e.send(m.id, "delete")
        assertTrue(File(e.store().workspace(m.id).root, "a.md").exists())
        assertTrue(e.store().events(m.id).any { it.optString("type") == "approval_resolved" && it.optBoolean("expired") })
    }

    @Test fun `plan mode offers no write tool and refuses one that arrives anyway`() {
        val (e, m, c) = setup(mutableListOf(calls(call("write_file", "path" to "a.md", "content" to "x")), say("ok")), mode = "plan")
        e.send(m.id, "write")
        assertFalse(c.seenTools[0].contains("write_file"))
        assertFalse(c.seenTools[0].contains("edit_file"))
        assertFalse(c.seenTools[0].contains("delete_file"))
        assertFalse(File(e.store().workspace(m.id).root, "a.md").exists())
        // Refused before any approval was asked.
        assertFalse(types(e, m.id).contains("approval_request"))
    }

    @Test fun `paths that leave the session folder are refused`() {
        val ws = Workspace(tempDir())
        for (bad in listOf("../x", "a/../../x", "/etc/passwd", "~/x", "C:/x", "a\\..\\..\\x")) {
            try { ws.resolve(bad); throw AssertionError("accepted $bad") } catch (_: ToolError) {}
        }
        assertEquals(File(ws.root, "a/b.txt").path, ws.resolve("a/b.txt").path)
    }

    @Test fun `a link inside the folder that points outside is not followed`() {
        val outside = tempDir()
        File(outside, "secret.txt").writeText("s")
        val ws = Workspace(tempDir())
        Files.createSymbolicLink(File(ws.root, "link").toPath(), outside.toPath())
        try { ws.resolve("link/secret.txt"); throw AssertionError("followed a link") } catch (_: ToolError) {}
        val ctx = ToolContext(ws, File(tempDir(), "m.md"), FakeFetcher())
        assertFalse(Tools.listFiles.run(ctx, JSONObject()).contains("secret"))
        assertEquals("no matches", Tools.searchFiles.run(ctx, JSONObject().put("query", "s")))
    }

    @Test fun `web fetch refuses local and private addresses`() {
        for (bad in listOf("http://127.0.0.1/", "http://10.0.0.5/", "http://192.168.1.20:7777/api", "http://172.20.0.1/", "http://169.254.169.254/latest", "http://100.64.0.1/", "http://localhost:8080/", "http://printer.local/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fd00::1]/", "http://user:pw@example.com/", "file:///etc/passwd", "ftp://example.com/", "http://intranet/")) {
            try { WebPolicy.check(bad); throw AssertionError("allowed $bad") } catch (_: ToolError) {}
        }
        assertEquals("93.184.216.34", WebPolicy.check("https://93.184.216.34/"))
        // A public name that resolves to a private address (DNS rebinding) is refused too.
        try { WebPolicy.check("https://evil.example/", { arrayOf(java.net.InetAddress.getByName("10.1.2.3")) }); throw AssertionError() } catch (_: ToolError) {}
    }

    @Test fun `a web host is approved once per session and the page comes back as text`() {
        val f = FakeFetcher()
        val (e, m, c) = setup(mutableListOf(
            calls(call("web_fetch", "url" to "https://93.184.216.34/a")),
            calls(call("web_fetch", "url" to "https://93.184.216.34/b")),
            say("ok"),
        ), fetcher = f)
        e.send(m.id, "read")
        assertEquals(1, e.store().events(m.id).count { it.optString("type") == "approval_request" })
        assertEquals(2, f.urls.size)
        val out = (c.seenHistories[1].last() as Msg.Results).results[0].content
        assertTrue(out.contains("Hello web"))
        assertFalse(out.contains("x()"))
    }

    @Test fun `a fetch to a private address is refused without asking`() {
        val f = FakeFetcher()
        val (e, m, _) = setup(mutableListOf(calls(call("web_fetch", "url" to "http://192.168.1.1/admin")), say("ok")), fetcher = f)
        e.send(m.id, "read")
        assertTrue(f.urls.isEmpty())
        assertFalse(types(e, m.id).contains("approval_request"))
    }

    @Test fun `the spending limit stops new model calls`() {
        // 1M input tokens of Haiku 5.5 at the long-prompt rate is $0.50: the limit is reached after the first call.
        val big = ModelTurn("", listOf(call("list_files")), "tool_use", Usage(1_000_000, 0))
        val (e, m, c) = setup(mutableListOf(big, say("never")), budget = 0.5)
        assertEquals("stopped", e.send(m.id, "go"))
        assertEquals(1, c.seenHistories.size)
        assertEquals("budget", e.store().meta(m.id)!!.stateReason)
    }

    @Test fun `no limit, when the user chose it, never stops a session for its cost`() {
        val big = ModelTurn("", listOf(call("list_files")), "tool_use", Usage(1_000_000, 0))
        val (e, m, c) = setup(mutableListOf(big, big, say("done")), budget = Budget.NONE)
        assertEquals("ready", e.send(m.id, "go"))
        assertEquals(3, c.seenHistories.size)
    }

    @Test fun `a raised limit lets a stopped session go on`() {
        val big = ModelTurn("", listOf(call("list_files")), "tool_use", Usage(1_000_000, 0))
        val (e, m, c) = setup(mutableListOf(big, say("done")), budget = 0.5)
        assertEquals("stopped", e.send(m.id, "go"))
        e.setBudget(m.id, 2.0)
        assertEquals(2.0, e.store().meta(m.id)!!.budgetUsd, 0.0)
        assertEquals("ready", e.send(m.id, "go on"))
        assertEquals(2, c.seenHistories.size)
    }

    @Test fun `a nonsense limit is stored as no limit, not as zero`() {
        val (e, m, _) = setup(mutableListOf(say("hi")))
        e.setBudget(m.id, Double.NaN)
        assertEquals(Budget.NONE, e.store().meta(m.id)!!.budgetUsd, 0.0)
    }

    @Test fun `a model without a known price shows an unknown cost, never zero`() {
        val (e, m, _) = setup(mutableListOf(say("hi")), model = "some-local-model")
        e.send(m.id, "go")
        val meta = e.store().meta(m.id)!!
        assertNull(meta.costUsd)
        assertEquals(1, meta.unpricedCalls)
        assertTrue(e.store().events(m.id).first { it.optString("type") == "model_usage" }.isNull("costUsd"))
    }

    @Test fun `the provider key and key-shaped text never reach the log`() {
        val leak = ModelTurn("your key is $key and also sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX", listOf(call("write_file", "path" to "k.txt", "content" to key)), "tool_use", Usage(1, 1))
        val (e, m, _) = setup(mutableListOf(leak, say("ok")))
        e.send(m.id, "my key is $key")
        val log = File(e.store().dir(m.id), "events.jsonl").readText()
        assertFalse(log.contains(key))
        assertFalse(log.contains("sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX"))
        assertTrue(log.contains("[secret]"))
    }

    @Test fun `ask_user waits for the answer, which the next message gives`() {
        val (e, m, c) = setup(mutableListOf(calls(call("ask_user", "question" to "Which file?")), say("thanks")))
        assertEquals("waiting_user", e.send(m.id, "edit my notes"))
        assertEquals("Which file?", e.store().meta(m.id)!!.pendingQuestion)
        assertEquals("ready", e.send(m.id, "notes.md"))
        assertNull(e.store().meta(m.id)!!.pendingQuestion)
        val last = c.seenHistories.last()
        assertTrue(last[last.size - 2] is Msg.Results && (last.last() as Msg.User).text == "notes.md")
    }

    @Test fun `stopping ends the turn paused`() {
        var stop = false
        val store = LocalStore(tempDir())
        val client = object : ModelClient {
            override val provider = "anthropic"
            override val model = "claude-haiku-5-5"
            override fun turn(system: String, history: List<Msg>, tools: List<ToolSpec>, onText: (String) -> Unit, cancelled: () -> Boolean): ModelTurn {
                stop = true
                return calls(call("list_files"))
            }
        }
        val e = Engine(store, { client }, FixedApprover(true), FakeFetcher())
        val m = e.create("t", "build", "anthropic", "claude-haiku-5-5", 1.0)
        assertEquals("paused", e.send(m.id, "go", { stop }))
    }

    @Test fun `a refusal before sending (no usable key) fails the turn instead of leaving it running`() {
        val store = LocalStore(tempDir())
        val client = object : ModelClient {
            override val provider = "openai"
            override val model = "m"
            override fun turn(system: String, history: List<Msg>, tools: List<ToolSpec>, onText: (String) -> Unit, cancelled: () -> Boolean): ModelTurn =
                throw IllegalStateException("the saved key was for another provider or address: add the key again in Settings")
        }
        val e = Engine(store, { client }, FixedApprover(true), FakeFetcher())
        val m = e.create("t", "build", "openai", "m", 1.0)
        assertEquals("failed", e.send(m.id, "go"))
        assertEquals("failed", store.meta(m.id)!!.state)
        assertTrue(store.meta(m.id)!!.stateReason!!.contains("another provider"))
        assertEquals("key_refused", store.meta(m.id)!!.problem)
    }

    @Test fun `the same message id is delivered once`() {
        val (e, m, c) = setup(mutableListOf(say("a"), say("b")))
        e.send(m.id, "hi", clientMsgId = "m1")
        e.send(m.id, "hi", clientMsgId = "m1")
        assertEquals(1, c.seenHistories.size)
    }

    @Test fun `the step limit pauses a run that never ends`() {
        val store = LocalStore(tempDir())
        val loop = ScriptedClient(script = MutableList(100) { calls(call("list_files")) })
        val e = Engine(store, { loop }, FixedApprover(true), FakeFetcher(), maxStepsPerMessage = 5)
        val m = e.create("t", "build", "anthropic", "claude-haiku-5-5", 100.0)
        assertEquals("paused", e.send(m.id, "go"))
        assertEquals(5, loop.seenHistories.size)
    }

    @Test fun `after the app is killed mid-turn the session reads interrupted and its calls are closed`() {
        val (e, m, _) = setup(mutableListOf(say("x")))
        val s = e.store()
        s.append(m.id, "msg", JSONObject().put("msg", LocalStore.msgJson(Msg.User("go"))))
        s.append(m.id, "msg", JSONObject().put("msg", LocalStore.msgJson(Msg.Assistant("", listOf(call("write_file", "path" to "a", "content" to "b"))))))
        s.append(m.id, "approval_request", JSONObject().put("id", "ap_1"))
        val meta = s.meta(m.id)!!.apply { state = "waiting_user"; stateReason = "approval" }
        s.save(meta)
        // A torn last line, as if the process died mid-write.
        File(s.dir(m.id), "events.jsonl").appendText("{\"seq\":99,\"type\":\"tex")
        e.recover()
        assertEquals("interrupted", s.meta(m.id)!!.state)
        assertTrue(s.events(m.id).any { it.optString("type") == "approval_resolved" && it.optString("id") == "ap_1" && it.optBoolean("expired") })
        assertTrue(s.conversation(m.id).last() is Msg.Results)
    }

    @Test fun `the export for the computer keeps the conversation in order and lists the phone files`() {
        val (e, m, _) = setup(mutableListOf(calls(call("write_file", "path" to "a.md", "content" to "x")), say("Done.")))
        e.send(m.id, "write a.md")
        val b = e.exportBundle(m.id)
        val h = b.getJSONArray("history")
        assertEquals("user", h.getJSONObject(0).getString("role"))
        assertEquals("assistant", h.getJSONObject(1).getString("role"))
        assertTrue(h.getJSONObject(1).getString("content").contains("write_file"))
        assertTrue(h.getJSONObject(1).getString("content").contains("Done."))
        assertEquals("a.md", b.getJSONArray("phoneFiles").getString(0))
        assertNotNull(b.optString("uid"))
    }

    @Test fun `edit_file needs one exact match`() {
        val ws = Workspace(tempDir())
        File(ws.root, "a.txt").writeText("one two two")
        val ctx = ToolContext(ws, File(tempDir(), "m"), FakeFetcher())
        try { Tools.editFile.run(ctx, JSONObject().put("path", "a.txt").put("old_text", "two").put("new_text", "2")); throw AssertionError() } catch (_: ToolError) {}
        Tools.editFile.run(ctx, JSONObject().put("path", "a.txt").put("old_text", "one").put("new_text", "1"))
        assertEquals("1 two two", File(ws.root, "a.txt").readText())
        Tools.editFile.run(ctx, JSONObject().put("path", "a.txt").put("old_text", "two").put("new_text", "2").put("replace_all", true))
        assertEquals("1 2 2", File(ws.root, "a.txt").readText())
    }

    @Test fun `invalid tool input is reported to the model, not run`() {
        val bad = ModelTurn("", listOf(ToolCall("t1", "write_file", JSONObject(), "{\"path\": \"a")), "max_tokens", Usage(1, 1))
        val (e, m, c) = setup(mutableListOf(bad, say("ok")))
        e.send(m.id, "go")
        val r = (c.seenHistories[1].last() as Msg.Results).results[0]
        assertTrue(r.isError && r.content.startsWith("INVALID_JSON"))
        assertFalse(types(e, m.id).contains("approval_request"))
    }

    @Test fun `the light agent denies the shell only while the full one is not installed`() {
        val store = LocalStore(tempDir())
        val fake = ScriptedClient(script = mutableListOf())
        val withLinux = Engine(store, { fake }, FixedApprover(true), FakeFetcher(), fullAgentHere = { true })
        val m = withLinux.create("t", "build", "anthropic", "claude-haiku-5-5", 1.0)
        val on = withLinux.systemPrompt(m)
        assertTrue("points to the full agent on this phone", on.contains("is on this same phone"))
        assertTrue("says that the session goes on there by itself", on.contains("goes on in it by itself"))
        assertFalse("does not deny the shell the full agent has", on.contains("You cannot run code, a shell, git, npm"))
        assertTrue("does not send the user to a menu or a computer", on.contains("Never send them to a menu, a setting or a computer"))
        val without = Engine(store, { fake }, FixedApprover(true), FakeFetcher(), fullAgentHere = { false })
        val off = without.systemPrompt(m)
        assertTrue(off.contains("You cannot run code, a shell, git, npm"))
        assertTrue(off.contains("without a computer"))
    }

    @Test fun `the light agent knows its version, its browser and whether its model sees pictures`() {
        val e = Engine(LocalStore(tempDir()), { ScriptedClient(script = mutableListOf()) }, FixedApprover(true), FakeFetcher())
        val sees = e.create("t", "build", "anthropic", "claude-haiku-5-5", 1.0)
        val with = e.systemPrompt(sees, browser = true)
        assertTrue(with.contains(io.github.lahkiri.vara.mobile.BuildConfig.VERSION_NAME) && with.contains("claude-haiku-5-5"))
        assertTrue(with.contains("never say you have none") && with.contains("You see attached pictures"))
        assertFalse("no browser on this phone: it does not claim one", e.systemPrompt(sees).contains("You have a real browser"))
        val blind = e.create("t", "plan", "openai", "deepseek-chat", 1.0)
        assertTrue(e.systemPrompt(blind).contains("not known to see pictures"))
        assertFalse("plan mode has no browser tool", e.systemPrompt(blind, browser = true).contains("You have a real browser"))
    }
}
