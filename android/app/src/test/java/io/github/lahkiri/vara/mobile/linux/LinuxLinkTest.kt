package io.github.lahkiri.vara.mobile.linux

import io.github.lahkiri.vara.mobile.LinuxViews
import io.github.lahkiri.vara.mobile.Mirror
import io.github.lahkiri.vara.mobile.ui.Place
import org.json.JSONArray
import io.github.lahkiri.vara.mobile.PhoneModels
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LinuxLinkTest {
    @get:Rule val tmp = TemporaryFolder()

    private class Fake(val answers: (String, String, JSONObject?) -> Pair<Int, String>) : LinuxLink.Http {
        val seen = ArrayList<Triple<String, String, JSONObject?>>()
        val bearers = ArrayList<String>()
        override fun request(method: String, url: String, body: JSONObject?, bearer: String): Pair<Int, String> {
            seen += Triple(method, url, body); bearers += bearer
            return answers(method, url, body)
        }
    }

    private val none = """{"active":{"name":"openai","model":"gpt-4o"},"providers":[{"name":"openai","key":"none"}],"presets":[{"name":"anthropic"},{"name":"openai"},{"name":"openrouter"}]}"""

    @Test fun sharesThePhonesModelOnlyWith127001AndTheOwnerToken() {
        val f = Fake { m, url, _ -> if (m == "GET") 200 to none else 200 to "{}" }
        LinuxLink(7791, { "owner-token-xxxxxxxxxxxxxxxxxxxx" }, f).useThisPhonesModel(PhoneModels.Choice("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", "claude-opus-5-5"), "sk-ant-secret")
        assertTrue(f.seen.all { it.second.startsWith("http://127.0.0.1:7791/api/manage/providers") })
        assertTrue(f.bearers.all { it == "owner-token-xxxxxxxxxxxxxxxxxxxx" })
        val add = f.seen.first { it.first == "POST" }
        assertEquals("anthropic", add.third!!.getString("preset"))
        assertEquals("sk-ant-secret", add.third!!.getString("apiKey"))
        // The key is sent once, in the step that stores it, and nowhere else.
        assertEquals(1, f.seen.count { it.third?.has("apiKey") == true })
        val act = f.seen.last()
        assertEquals("http://127.0.0.1:7791/api/manage/providers/activate", act.second)
        assertEquals("claude-opus-5-5", act.third!!.getString("model"))
    }

    @Test fun anAddedProviderGetsItsKeyReplacedAndACompatibleOneIsCustom() {
        val state = JSONObject("""{"active":{"name":"openai"},"providers":[{"name":"openai","key":"none"},{"name":"openrouter","key":"vault"}],"presets":[{"name":"openai"},{"name":"openrouter"}]}""")
        val p1 = LinuxLink.plan("openrouter", "openai", "deepseek/x", "https://openrouter.ai/api/v1", state)
        assertEquals("PUT" to "/api/manage/providers/openrouter/key", p1[0].method to p1[0].path)
        val p2 = LinuxLink.plan("my-server", "openai", "m", "https://llm.example.com/v1", state)
        assertEquals("https://llm.example.com/v1", p2[0].body!!.getJSONObject("custom").getString("baseUrl"))
        assertEquals("my-server", p2[2].body!!.getString("name"))
        assertTrue(p2[1].optional)
        // Corrected on the phone while it is there already: the address goes with the key, which must not reach the old one.
        val again = LinuxLink.plan("mine", "openai", "m", "https://new.example.com/v1", JSONObject("""{"active":{"name":"mine"},"providers":[{"name":"mine","key":"vault"}],"presets":[{"name":"openrouter"}]}"""))
        assertEquals("POST" to "https://new.example.com/v1", again[0].method to again[0].body!!.getJSONObject("custom").getString("baseUrl"))
    }

    @Test fun refusesPathsThatLeaveTheApi() {
        val l = LinuxLink(7791, { "t".repeat(30) }, Fake { _, _, _ -> 200 to "[]" })
        assertThrows(IllegalArgumentException::class.java) { l.call("GET", "@evil.com/api/x") }
        assertThrows(IllegalArgumentException::class.java) { l.call("GET", "/api/../x") }
        assertThrows(IllegalArgumentException::class.java) { l.call("GET", "/api/x?u=http://evil") }
        assertThrows(LinuxLink.Refused::class.java) { LinuxLink(7791, { "t" }, Fake { _, _, _ -> 401 to """{"error":"unauthorized"}""" }).call("GET", "/api/sessions") }
    }

    @Test fun eventStreamRefusesPathsThatLeaveTheApi() {
        val l = LinuxLink(7791, { "t".repeat(30) }, Fake { _, _, _ -> 200 to "[]" })
        assertThrows(IllegalArgumentException::class.java) { l.openStream("http://evil/api/x", null) }
        assertThrows(IllegalArgumentException::class.java) { l.openStream("/api/../x", null) }
    }

    @Test fun readyMeansTheActiveProviderHasAKey() {
        assertFalse(LinuxLink.ready(JSONObject(none)))
        assertTrue(LinuxLink.ready(JSONObject("""{"active":{"name":"anthropic"},"providers":[{"name":"anthropic","key":"vault"}]}""")))
        assertTrue(LinuxLink.ready(JSONObject("""{"active":{"name":"ollama"},"providers":[{"name":"ollama","key":"not needed"}]}""")))
    }

    @Test fun linuxSessionsShowAsThisPhonesWithWhatTheyWaitFor() {
        val list = JSONArray("""[{"id":"a1","objective":"Fix tests","state":"waiting_user","updatedAt":"2026-12-19T20:00:00Z"},{"id":"b2","objective":"Docs","state":"idle"}]""")
        val pending = JSONArray("""[{"sessionId":"a1","title":"Fix tests","event":{"type":"approval_request","request":{"id":"ap1","title":"Run npm test","detail":"npm test","action":"shell"}}}]""")
        val (items, inbox) = LinuxViews.read(pending, list, Mirror(tmp.root))
        assertEquals(listOf("l:a1", "l:b2"), items.map { it.key })
        assertTrue(items.all { it.place == Place.PHONE && !it.offlineCopy })
        assertTrue(items[0].needsYou)
        assertEquals("l:a1", inbox.single().sessionKey)
        assertEquals("ap1", inbox.single().approval!!.id)
    }
}
