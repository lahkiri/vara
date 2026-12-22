package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.ui.ChatItem
import io.github.lahkiri.vara.mobile.ui.Place
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** A computer session on the phone's screen: the host's view, then its live events, then the offline copy. */
class RemoteTranscriptTest {
    private fun t() = RemoteTranscript({ ok, by -> (if (ok) "approved by " else "declined by ") + by }, "s1")
    private fun ev(vararg kv: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in kv) put(k, v) }

    private val view = JSONObject("""{
        "objective":"Fix the login bug","state":"waiting_user","stateReason":"approval",
        "config":{"mode":"build","model":"m1"},
        "usage":{"costUsd":0.42,"costPartial":true},
        "transcript":[
          {"role":"user","content":"Fix the login bug"},
          {"role":"assistant","content":"Looking.","toolCalls":[{"id":"c1","name":"read_file","arguments":"{\"path\":\"src/login.ts\"}"}]},
          {"role":"tool","content":"...file..."}
        ],
        "pendingApprovals":[{"id":"a1","title":"Run a command","detail":"npm test","expiresAt":"2026-12-19T15:00:00Z"}]
    }""")

    @Test fun viewBecomesChat() {
        val r = t()
        r.load(view)
        val s = r.state(emptyList())
        assertEquals("Fix the login bug", s.title)
        assertEquals("build", s.mode)
        assertEquals(0.42, s.costUsd!!, 1e-9)
        assertTrue(s.costPartial)
        assertEquals(listOf("User", "Assistant", "Tool"), s.items.map { it.javaClass.simpleName })
        assertEquals("src/login.ts", (s.items[2] as ChatItem.Tool).summary)
        assertEquals("npm test", s.approvals.single().detail)
        assertTrue(s.canContinueHere)
    }

    @Test fun permissionModeAndWhoMayChangeIt() {
        val r = t()
        r.load(JSONObject().put("objective", "x").put("state", "idle").put("permissions", "risky").put("can", JSONObject().put("setPermissions", true)))
        assertEquals("risky", r.state(emptyList()).permissions)
        assertEquals(true, r.canSetPermissions)
        r.event(ev("type" to "permissions", "permissions" to "bypass"))
        assertEquals("bypass", r.state(emptyList()).permissions)
        // A guest's view says it may not: the app then shows the mode without letting them change it.
        val g = t()
        g.load(JSONObject().put("objective", "x").put("state", "idle").put("permissions", "ask").put("can", JSONObject().put("setPermissions", false)))
        assertEquals(false, g.canSetPermissions)
    }

    /** After a web page, an MCP reply or a guest, the host guards changes to VARA and sending out: the chat says so. */
    @Test fun outsideTextIsShown() {
        val r = t()
        r.load(JSONObject().put("objective", "x").put("state", "idle"))
        assertNull(r.state(emptyList()).outside)
        r.event(ev("type" to "outside_read", "by" to "a web page (docs.example.com)", "kind" to "web", "detail" to "docs.example.com"))
        assertEquals(Outside("web", "docs.example.com", "a web page (docs.example.com)"), r.state(emptyList()).outside)
        // The first source stays the one named.
        r.event(ev("type" to "outside_read", "by" to "web search results", "kind" to "search"))
        assertEquals("web", r.state(emptyList()).outside?.kind)
        val again = t()
        again.load(JSONObject().put("objective", "x").put("state", "idle").put("outside", "a message from Sami (a guest)").put("outsideKind", "guest").put("outsideDetail", "Sami"))
        assertEquals(Outside("guest", "Sami", "a message from Sami (a guest)"), again.state(emptyList()).outside)
    }

    /** The computer runs the chat without the folder's own files until the owner trusts them: the chat says which. */
    @Test fun untrustedFolderIsShown() {
        val r = t()
        r.load(JSONObject().put("objective", "x").put("state", "idle"))
        assertEquals(emptyList<String>(), r.state(emptyList()).projectOff)
        r.event(ev("type" to "project_untrusted", "files" to org.json.JSONArray(listOf("AGENTS.md", ".vara/memory.md")), "reason" to "declined"))
        assertEquals(listOf("AGENTS.md", ".vara/memory.md"), r.state(emptyList()).projectOff)
        // Trusted elsewhere: the next view no longer lists them.
        r.usage(JSONObject().put("usage", JSONObject()))
        assertEquals(emptyList<String>(), r.state(emptyList()).projectOff)
        val again = t()
        again.load(JSONObject().put("objective", "x").put("state", "idle").put("projectOff", org.json.JSONArray(listOf("CLAUDE.md"))))
        assertEquals(listOf("CLAUDE.md"), again.state(emptyList()).projectOff)
    }

    @Test fun unknownCostStaysUnknown() {
        val r = t()
        r.load(JSONObject(view.toString()).put("usage", JSONObject().put("costUsd", JSONObject.NULL)))
        assertNull(r.state(emptyList()).costUsd)
    }

    @Test fun streamedTextJoinsOneBubbleThenEnds() {
        val r = t()
        r.load(view)
        r.event(ev("type" to "text", "delta" to "Hel"))
        r.event(ev("type" to "text", "delta" to "lo"))
        val live = r.state(emptyList()).items.last() as ChatItem.Assistant
        assertEquals("Hello", live.text)
        assertTrue(live.streaming)
        assertTrue("a stopped run asks for a fresh view (cost)", r.event(ev("type" to "state", "state" to "ready")))
        assertFalse((r.state(emptyList()).items.last() as ChatItem.Assistant).streaming)
    }

    @Test fun toolStepsAndApprovals() {
        val r = t()
        r.load(view)
        r.event(ev("type" to "tool_start", "id" to "c2", "name" to "run_command", "args" to "{\"command\":\"npm test\"}"))
        assertEquals("running", (r.state(emptyList()).items.last() as ChatItem.Tool).status)
        r.event(ev("type" to "tool_end", "id" to "c2", "name" to "run_command", "ok" to false, "output" to "1 failing"))
        val tool = r.state(emptyList()).items.last() as ChatItem.Tool
        assertEquals("failed", tool.status)
        assertEquals("npm test", tool.summary)
        assertEquals("1 failing", tool.output)
        r.event(ev("type" to "approval_resolved", "id" to "a1", "approved" to true, "by" to "Firefox"))
        val s = r.state(emptyList())
        assertTrue(s.approvals.isEmpty())
        assertEquals("approved by Firefox", (s.items.last() as ChatItem.Notice).text)
    }

    @Test fun ownMessageIsShownOnceAndOthersAreNamed() {
        val r = t()
        r.load(view)
        r.addOwn("run it", "m-1", queued = true)
        r.event(ev("type" to "message", "text" to "run it", "clientMsgId" to "m-1", "author" to ev("id" to "owner", "name" to "Owner", "owner" to true)))
        val mine = r.state(emptyList()).items.filterIsInstance<ChatItem.User>().filter { it.text == "run it" }
        assertEquals(1, mine.size)
        assertFalse(mine.single().queued)
        r.event(ev("type" to "message", "text" to "looks good", "author" to ev("id" to "g1", "name" to "Sara", "owner" to false)))
        assertEquals("Sara", (r.state(emptyList()).items.last() as ChatItem.User).author)
    }

    @Test fun outboxMessagesShowAsWaiting() {
        val r = t()
        r.load(view)
        val s = r.state(listOf(Outbox.Item("s1", "while offline", "m-9")))
        val last = s.items.last() as ChatItem.User
        assertEquals("while offline", last.text)
        assertTrue(last.queued)
    }

    @Test fun historyKeepsOnlyTheWords() {
        val r = t()
        r.load(view)
        assertEquals(listOf("user" to "Fix the login bug", "assistant" to "Looking."), r.history())
    }

    @Test fun mirrorSavesReadsAndStaysInItsFolder() {
        val root = Files.createTempDirectory("mirror").toFile()
        val m = Mirror(root)
        assertNull(m.list())
        m.saveList(JSONArray().put(JSONObject().put("id", "s1")))
        assertEquals("s1", m.list()!!.first.getJSONObject(0).getString("id"))
        m.saveSession("../../escape", view)
        assertTrue("a hostile id cannot leave the mirror folder", File(root, "mirror").listFiles()!!.all { it.parentFile == File(root, "mirror") })
        assertFalse(File(root.parentFile, "escape").exists())
        assertTrue(m.has("../../escape"))
        assertEquals("Fix the login bug", m.session("../../escape")!!.first.getString("objective"))
        File(root, "mirror/sessions.json").writeText("{torn")
        assertNull("a damaged copy reads as none, not a crash", m.list())
        m.clear()
        assertEquals(0L, m.bytes())
    }

    @Test fun modelSettingsAreChecked() {
        assertEquals(R.string.pv_need_key, Validate.provider("anthropic", "claude-opus-5-5", null, hasKey = false))
        assertEquals(R.string.pv_need_model, Validate.provider("anthropic", " ", null, true))
        assertEquals("the key is never sent over plain http", R.string.pv_https, Validate.provider("compatible", "m", "http://192.168.1.5:8000/v1", true))
        assertEquals(R.string.pv_need_base, Validate.provider("compatible", "m", null, true))
        assertEquals(R.string.err_generic, Validate.provider("evil", "m", "https://x.example", true))
        assertNull(Validate.provider("openrouter", "some/model", "https://openrouter.ai/api/v1", true))
    }

    @Test fun aSavedKeyGoesOnlyWhereItWasSavedFor() {
        val saved = Validate.target("anthropic", "https://api.anthropic.com/")
        assertTrue(Validate.keyMatches(saved, "anthropic", null))
        assertTrue(Validate.keyMatches(saved, "anthropic", "https://api.anthropic.com"))
        // Switching provider or address without typing a new key must not carry the old key along.
        assertFalse("provider changed", Validate.keyMatches(saved, "compatible", "https://api.anthropic.com"))
        assertFalse("address changed", Validate.keyMatches(saved, "anthropic", "https://proxy.example.com"))
        assertFalse("to an attacker's compatible host", Validate.keyMatches(saved, "compatible", "https://anything.example"))
        assertFalse("nothing saved", Validate.keyMatches(null, "anthropic", null))
        assertFalse("a compatible key does not move to another compatible host", Validate.keyMatches(Validate.target("compatible", "https://a.example/v1"), "compatible", "https://b.example/v1"))
    }

    @Test fun linuxSessionIsANativePhoneChatWithShellNpmAndGitSteps() {
        val r = RemoteTranscript({ ok, by -> (if (ok) "approved by " else "declined by ") + by }, "s1", Place.PHONE)
        r.load(JSONObject().put("objective", "Build the app").put("state", "running"))
        r.event(ev("type" to "tool_start", "id" to "t1", "name" to "shell", "args" to """{"command":"npm test"}"""))
        r.event(ev("type" to "tool_end", "id" to "t1", "name" to "shell", "ok" to true, "output" to "12 passing"))
        r.event(ev("type" to "tool_start", "id" to "t2", "name" to "git", "args" to """{"command":"git status --short"}"""))
        r.event(ev("type" to "tool_end", "id" to "t2", "name" to "git", "ok" to false, "output" to "not a git repository"))
        val s = r.state(emptyList())
        assertEquals(Place.PHONE, s.place)
        assertFalse("a Linux session has no web page to open", s.canContinueHere)
        assertFalse(s.shared)
        val steps = s.items.filterIsInstance<ChatItem.Tool>()
        assertEquals(listOf("shell", "git"), steps.map { it.name })
        assertEquals(listOf("npm test", "git status --short"), steps.map { it.summary })
        assertEquals(listOf("ok", "failed"), steps.map { it.status })
        assertEquals("12 passing", steps[0].output)
        assertEquals("not a git repository", steps[1].output)
    }

    /** "Done" checked by a command and "done" on the agent's own word must never look the same (audit item 2). */
    @Test fun finishedWorkSaysWhetherAnythingCheckedIt() {
        val notices = { r: RemoteTranscript -> r.state(emptyList()).items.filterIsInstance<ChatItem.Notice>() }
        val live = t(); live.load(JSONObject().put("objective", "x").put("state", "running"))
        live.event(ev("type" to "completed", "summary" to "Fixed.", "checkedBy" to JSONObject.NULL))
        assertEquals("warn", notices(live).single().tone)
        assertEquals("Done, not checked automatically", notices(live).single().text)
        val ok = t(); ok.load(JSONObject().put("objective", "x").put("state", "running"))
        ok.event(ev("type" to "completed", "summary" to "Fixed.", "checkedBy" to "npm test"))
        assertEquals("good", notices(ok).single().tone)
        assertEquals("Checked by npm test", notices(ok).single().text)
        // Opening a finished session later shows the same line, from the host's view.
        val later = t(); later.load(JSONObject().put("objective", "x").put("state", "completed").put("checkedBy", JSONObject.NULL))
        assertEquals("warn", notices(later).single().tone)
        // An older host that does not say gets no line rather than a guess.
        val old = t(); old.load(JSONObject().put("objective", "x").put("state", "completed"))
        old.event(ev("type" to "completed", "summary" to "Fixed."))
        assertTrue(notices(old).isEmpty())
    }

    /** Opening a session later: each step says how it went, the answer is not lost, and the proof is a card. */
    @Test fun finishedSessionKeepsOutcomesAnswerAndProof() {
        val r = t()
        val done = JSONObject("""{"objective":"x","state":"completed","checkedBy":"npm test","usage":{"costUsd":0.1},"transcript":[
          {"role":"user","content":"x","at":"2026-12-22T10:00:00Z"},
          {"role":"assistant","content":"","at":"2026-12-22T10:00:01Z","toolCalls":[{"id":"1","name":"edit_file","arguments":"{\"path\":\"a.ts\",\"oldString\":\"a\",\"newString\":\"b\\nc\"}"},{"id":"2","name":"shell","arguments":"{\"command\":\"npm test\"}"}]},
          {"role":"tool","toolCallId":"1","content":"[OK] done","at":"2026-12-22T10:00:02Z"},{"role":"tool","toolCallId":"2","content":"[FAIL] 1 failed","at":"2026-12-22T10:00:05Z"},
          {"role":"assistant","content":"","at":"2026-12-22T10:00:06Z","toolCalls":[{"id":"3","name":"complete","arguments":"{\"summary\":\"Tax is added once.\"}"}]},
          {"role":"tool","toolCallId":"3","content":"[OK] ","at":"2026-12-22T10:00:07Z"}],
          "proof":{"proven":1,"total":1,"points":[{"n":1,"text":"Once","proven":true,"files":[],"check":{"state":"passed","command":"npm test"}}]}}""")
        r.load(done)
        val items = r.state(emptyList()).items
        val tools = items.filterIsInstance<ChatItem.Tool>()
        assertEquals(listOf("ok", "failed"), tools.map { it.status })
        assertEquals(2 to 1, tools[0].adds to tools[0].dels)
        assertEquals(4_000L, tools[1].ms)
        assertEquals("1 failed", tools[1].output)
        assertEquals("Tax is added once.", items.filterIsInstance<ChatItem.Assistant>().single().text)
        assertEquals(1, (items.last() as ChatItem.Proof).view!!.proven)
        // The same view again (the run stopped, the cost was read): still one card.
        r.refresh(done)
        assertEquals(1, r.state(emptyList()).items.count { it is ChatItem.Proof })
    }

    @Test fun approvalCardGrammarAndProofReceipt() {
        val r = t()
        r.load(JSONObject("""{
            "objective":"x","state":"waiting_user",
            "pendingApprovals":[{"id":"a1","title":"Run a shell command","detail":"npm test","action":"shell",
              "at":"2026-12-19T14:05:00Z","folder":"/work","editable":true,"editLabel":"Command","editValue":"npm test",
              "facts":[{"label":"touches","text":"package.json"}],"rule":{"kind":"exact","pattern":"npm test"}}],
            "proofReceipt":{"state":"waiting_user","waiting":1,"evidence":{"total":2,"ok":2,"failed":0},
              "decisions":[{"title":"Run a shell command","approved":true,"by":"owner","waitedMs":42000,
                "scope":"session","duration":"day","ruleKind":"exact","rulePattern":"npm run build"}]}
        }"""))
        val s = r.state(emptyList())
        val ap = s.approvals.single()
        assertEquals("/work", ap.folder)
        assertEquals(listOf(io.github.lahkiri.vara.mobile.ui.ApprovalFact("touches", "package.json")), ap.facts)
        assertFalse(ap.rulePartial)
        assertTrue(ap.editable)
        assertEquals("npm test", ap.editValue)
        assertEquals("exact", ap.ruleKind)
        assertEquals("npm test", ap.rulePattern)
        val proof = s.items.filterIsInstance<ChatItem.Proof>().single()
        assertTrue(proof.lines.any { it.contains("2/2 evidence") })
        assertTrue(proof.lines.any { it.contains("waited 0:42") && it.contains("session") })
        assertTrue(proof.lines.any { it.contains("waiting now") })
        // A live decision becomes a proof line, not a bare notice.
        r.event(ev(
            "type" to "approval_resolved", "id" to "a1", "approved" to true, "by" to "this phone", "waitedMs" to 5000,
            "decision" to JSONObject().put("scope", "action").put("duration", "once").put("ruleKind", "exact").put("rulePattern", "npm test"),
        ))
        val after = r.state(emptyList())
        assertTrue(after.approvals.isEmpty())
        assertTrue(after.items.filterIsInstance<ChatItem.Proof>().any { it.lines.any { l -> l.contains("waited 0:05") } })
    }

    /** The view holds the message being written and its event number: the live stream goes on from there, without a gap or a repeat. */
    @Test fun aMessageBeingWrittenGoesOnWhereTheViewStopped() {
        val r = t()
        r.load(JSONObject().put("objective", "x").put("state", "running").put("seq", 41).put("draft", "The tax is ")
            .put("transcript", JSONArray("""[{"role":"user","content":"why?"},{"role":"user","content":"and the coupon?","queued":true}]""")))
        assertEquals(41L, r.seq)
        r.event(ev("type" to "text", "delta" to "added twice."))
        val s = r.state(emptyList())
        assertTrue((s.items[1] as ChatItem.User).queued)
        assertEquals("The tax is added twice.", (s.items.last() as ChatItem.Assistant).text)
        assertEquals(3, s.items.size)
    }

    @Test fun whyItStoppedStaysUntilItWorksAgain() {
        val r = t()
        r.load(JSONObject().put("objective", "x").put("state", "failed").put("problem", JSONObject().put("code", "no_credit").put("detail", "HTTP 402")))
        assertEquals(Problem("no_credit", "HTTP 402"), r.state(emptyList()).problem)
        r.event(ev("type" to "state", "state" to "running"))
        assertNull(r.state(emptyList()).problem)
    }

    @Test fun agentsAtWorkAreFoundAgainAfterOpening() {
        val r = t()
        r.load(JSONObject().put("objective", "x").put("state", "running").put("seq", 9).put("transcript", JSONArray("""[
            {"role":"assistant","content":"","toolCalls":[{"id":"d1","name":"delegate","arguments":"{\"tasks\":[{\"id\":\"a\",\"title\":\"Read\"}]}"}]}]""")))
        assertEquals("waiting", r.state(emptyList()).agentRuns.single().agents.single().status)
        // An agent of an earlier run, then this run from its start: only this one counts.
        r.past(ev("type" to "subagent", "id" to "a", "status" to "failed"))
        r.past(ev("type" to "tool_start", "id" to "d1", "name" to "delegate"))
        r.past(ev("type" to "subagent", "id" to "a", "status" to "running", "steps" to 3))
        assertEquals("running", r.state(emptyList()).agentRuns.single().agents.single().status)
        r.event(ev("type" to "tool_end", "id" to "d1", "name" to "delegate", "ok" to true, "output" to "## Swarm result: 1 done, 0 failed, 0 skipped · 2 model calls · cost unknown\n### a · Read — DONE\nfine"))
        assertEquals("done", r.state(emptyList()).agentRuns.single().agents.single().status)
    }
}
