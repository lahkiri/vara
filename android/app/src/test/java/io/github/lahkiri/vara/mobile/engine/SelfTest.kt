package io.github.lahkiri.vara.mobile.engine

import io.github.lahkiri.vara.mobile.web.BrowserDoor
import io.github.lahkiri.vara.mobile.web.DoorTabs
import io.github.lahkiri.vara.mobile.web.Link
import io.github.lahkiri.vara.mobile.web.PageSize
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.HttpURLConnection
import java.net.URL

/** The agent of the app knows itself from the running app, and changes a setting only after a yes on a clear card. */
class SelfTest {
    private class FakeSelf : AgentSelf {
        var look = "system"
        var limit = "0.50"
        override fun app(): JSONObject = Json.obj("version" to "1.2.3", "computer" to "paired")
        override val settings = listOf(
            SelfSetting("app.theme", "colours: system, dark, light", { "Look" }, { look }, { x -> x.takeIf { it in listOf("system", "dark", "light") } }, { look = it }),
            SelfSetting("app.sessionLimitUsd", "spending limit: a number, none", { "Limit" }, { limit }, { x -> x.toDoubleOrNull()?.toString() }, { limit = it }, shared = false),
        )
        override val byHand = mapOf("app.providers" to "keys: Settings, AI model")
        override fun card(s: SelfSetting, now: String, next: String) = "Change a setting: ${s.name()}" to "Now: $now\nAfter your yes: $next\nSetting: ${s.key}"
    }

    private fun run(self: AgentSelf?, answer: Boolean?, mode: String = "build", vararg c: ToolCall): Triple<ScriptedClient, List<ToolOutcome>, LocalStore> {
        val store = LocalStore(tempDir())
        val client = ScriptedClient(script = mutableListOf(calls(*c), say("done")))
        val e = Engine(store, { client }, FixedApprover(answer), FakeFetcher(), self = self)
        val m = e.create("t", mode, "anthropic", "claude-haiku-5-5", 1.0)
        e.send(m.id, "go")
        return Triple(client, (client.seenHistories[1].last() as Msg.Results).results, store)
    }

    private fun card(store: LocalStore): JSONObject? = store.events(store.list().single().id).firstOrNull { it.optString("type") == "approval_request" }

    @Test fun `it reports exactly the tools the model was sent, in build and in plan`() {
        for (mode in listOf("build", "plan")) {
            val (client, out, _) = run(FakeSelf(), true, mode, call("vara_system"))
            val r = JSONObject(out.single().content)
            val told = r.getJSONObject("session").getJSONArray("toolsNow").let { a -> (0 until a.length()).map { a.getString(it) } }
            assertEquals(client.seenTools[0].sorted(), told.sorted())
            assertEquals("system", r.getJSONObject("settings").getJSONObject("app.theme").getString("now"))
            assertTrue(r.getJSONObject("byHandOnly").has("app.providers"))
            assertTrue(r.getJSONObject("session").getBoolean("seesPictures"))
            assertEquals("1.2.3", r.getJSONObject("app").getString("version"))
        }
    }

    @Test fun `a setting changes after a yes on a card that shows both values, and not after a no`() {
        val self = FakeSelf()
        val (_, no, s1) = run(self, false, "build", call("setting_change", "key" to "app.theme", "value" to "dark"))
        assertEquals("Now: system\nAfter your yes: dark\nSetting: app.theme", card(s1)!!.getString("detail"))
        assertTrue("never by a remembered answer", card(s1)!!.getBoolean("alwaysAsk"))
        assertTrue(no.single().isError)
        assertEquals("system", self.look)
        val (_, yes, _) = run(self, true, "plan", call("setting_change", "key" to "theme", "value" to "dark"))
        assertFalse(yes.single().isError)
        assertEquals("dark", self.look)
    }

    @Test fun `nobody is asked about what cannot be done or is so already`() {
        val self = FakeSelf()
        for ((key, value, says) in listOf(Triple("app.theme", "pink", "it takes system, dark, light"), Triple("app.providers", "x", "by hand"), Triple("app.magic", "x", "not a setting"), Triple("app.theme", "system", "already"))) {
            val (_, out, store) = run(self, true, "build", call("setting_change", "key" to key, "value" to value))
            assertTrue("$key: ${out.single().content}", out.single().content.contains(says))
            assertEquals(null, card(store))
        }
    }

    @Test fun `without the app around it the tools are not offered`() {
        val (client, _, _) = run(null, true, "build", call("list_files"))
        assertFalse(client.seenTools[0].any { it == "vara_system" || it == "setting_change" })
    }

    @Test fun `the phone's Linux sees and sets the harmless ones through the door, with the secret only`() {
        val self = FakeSelf()
        val door = BrowserDoor(object : DoorTabs {
            override fun open(size: PageSize) = 1
            override fun page(tab: Int) = "p"
            override fun size(tab: Int, size: PageSize) = Unit
            override fun close(tab: Int) = Unit
            override fun wipe() = Unit
            override fun raw(): Link = throw java.io.IOException("none")
        }, "s3cret", 0, self)
        fun post(at: String): Pair<Int, JSONObject> = (URL(at).openConnection() as HttpURLConnection).run {
            requestMethod = "POST"
            val st = responseCode
            st to JSONObject((if (st < 400) inputStream else errorStream).bufferedReader().readText())
        }
        door.use {
            assertEquals(403, post("http://127.0.0.1:${door.port}/wrong/app").first)
            val (_, all) = post("${door.address}/app")
            assertEquals(setOf("app.theme"), all.getJSONObject("settings").keys().asSequence().toSet())
            assertEquals("Now: system\nAfter your yes: light\nSetting: app.theme", post("${door.address}/plan?key=app.theme&value=light").second.getString("detail"))
            assertEquals("asking for the card changes nothing", "system", self.look)
            assertEquals("light", post("${door.address}/set?key=app.theme&value=light").second.getString("now"))
            assertEquals("light", self.look)
            assertEquals("money is not its business", 403, post("${door.address}/set?key=app.sessionLimitUsd&value=900").first)
            assertEquals("0.50", self.limit)
            assertEquals(400, post("${door.address}/set?key=app.theme&value=pink").first)
        }
    }
}
