package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.engine.ModelClient
import io.github.lahkiri.vara.mobile.engine.ModelError
import io.github.lahkiri.vara.mobile.engine.Thinking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** Many providers on the phone, answered through the same requests as a computer's. */
class PhoneModelsTest {
    private val kept = HashMap<String, String>()
    private val store = object : TextStore {
        override fun get(key: String) = kept[key]
        override fun put(key: String, value: String) { kept[key] = value }
    }
    private val asked = ArrayList<Pair<String, Map<String, String>>>()
    private var list = """{"data":[{"id":"a/one","context_length":64000},{"id":"b/two","supported_parameters":["reasoning"]}]}"""
    private var fails: ModelError? = null
    private val net = object : PhoneModels.Net {
        override fun get(url: String, headers: Map<String, String>): JSONObject { asked += url to headers; return JSONObject(list) }
        override fun ping(client: ModelClient) { fails?.let { throw it } }
    }
    private fun phone() = PhoneModels(store, { "sealed:" + it.reversed() }, { it.removePrefix("sealed:").reversed() }, net)
    private fun PhoneModels.post(path: String, body: String) = ManageParse.providers(JSONObject(call("POST", "/api/manage$path", JSONObject(body))))

    @Test fun aProviderIsAddedWithItsKeyAndItsOwnList() {
        val p = phone()
        assertNull(p.active())
        val s = p.post("/providers", """{"preset":"openrouter","apiKey":"sk-or-1234"}""")
        assertEquals("https://openrouter.ai/api/v1/models", asked.single().first)
        assertEquals("Bearer sk-or-1234", asked.single().second["authorization"])
        assertEquals(listOf("a/one", "b/two"), s.providers.single().models.map { it.id })
        assertEquals(64_000L, s.providers.single().models[0].contextTokens)
        // Hundreds of models and no usual one: the person chooses, nothing is chosen for them.
        assertNull(p.active())
        p.post("/providers/activate", """{"name":"openrouter","model":"b/two"}""")
        assertEquals("b/two", p.active()!!.model)
        assertFalse("the key is never kept in plain text", kept.values.any { "sk-or-1234" in it })
        assertFalse("and never shown", "sk-or-1234" in p.call("GET", "/api/manage/providers", null))
    }

    @Test fun twoProvidersAreBothReadyAndASessionKeepsItsOwn() {
        val p = phone()
        list = """{"data":[{"id":"claude-sonnet-5-5"},{"id":"claude-haiku-5-5"}]}"""
        p.post("/providers", """{"preset":"anthropic","apiKey":"k1"}""")
        assertEquals("the provider's usual model starts at once", "claude-sonnet-5-5", p.active()!!.model)
        list = """{"data":[{"id":"deepseek-chat"}]}"""
        p.post("/providers", """{"preset":"deepseek","apiKey":"k2"}""")
        assertEquals("a second provider does not take over", "anthropic", p.active()!!.provider)
        assertEquals(listOf("anthropic", "anthropic", "deepseek"), p.choices().map { it.provider })
        assertEquals("k2", p.key("deepseek"))
        assertEquals("deepseek-chat", p.find("deepseek", "deepseek-chat")!!.model)
        assertThrows(HttpError::class.java) { p.call("DELETE", "/api/manage/providers/anthropic", null) }
        p.call("DELETE", "/api/manage/providers/deepseek", null)
        assertNull(p.find("deepseek", "deepseek-chat"))
    }

    @Test fun aSecondTryUnderTheSameNameCorrectsTheProvider() {
        val p = phone()
        p.post("/providers", """{"custom":{"name":"mine","type":"openai","baseUrl":"https://wrong.example.com/v1"},"apiKey":"k1"}""")
        asked.clear()
        p.post("/providers", """{"custom":{"name":"mine","type":"openai","baseUrl":"https://right.example.com/v1"}}""")
        assertTrue("the old key is not sent to the new address", asked.isEmpty())
        val s = p.post("/providers", """{"custom":{"name":"mine","type":"openai","baseUrl":"https://right.example.com/v1"},"apiKey":"k2"}""")
        assertEquals("Bearer k2", asked.single().second["authorization"])
        assertEquals("https://right.example.com/v1", s.providers.single().baseUrl)
        assertThrows(HttpError::class.java) { p.post("/providers", """{"preset":"groq","apiKey":"k"}"""); p.post("/providers", """{"preset":"groq","apiKey":"k"}""") }
    }

    @Test fun aKeyNeverTravelsInTheClear() {
        val p = phone()
        val e = assertThrows(HttpError::class.java) { p.post("/providers", """{"custom":{"name":"home","type":"openai","baseUrl":"http://192.168.1.4:8000/v1"},"apiKey":"k"}""") }
        assertEquals("invalid", e.code)
        assertTrue(asked.isEmpty())
        // Without a key there is nothing to steal: a model on the home network works.
        list = """{"data":[{"id":"qwen3:8b"}]}"""
        p.post("/providers", """{"custom":{"name":"home","type":"openai","baseUrl":"http://192.168.1.4:11434/v1","keyless":true}}""")
        assertEquals("qwen3:8b", p.active()!!.model)
        assertFalse("authorization" in asked.single().second)
    }

    @Test fun aFailedCheckSaysWhyInTheHostsKinds() {
        val p = phone()
        list = """{"data":[{"id":"deepseek-chat"}]}"""
        p.post("/providers", """{"preset":"deepseek","apiKey":"k"}""")
        fails = ModelError(402, "Insufficient Balance")
        val m = p.post("/providers/deepseek/test", "{}").providers.single().models.single()
        assertEquals("failed" to "no_credit", m.status to m.problem)
        assertEquals("Insufficient Balance", m.statusDetail)
        fails = null
        assertEquals("ok", p.post("/providers/deepseek/test", "{}").providers.single().models.single().status)
    }

    @Test fun whatIsSetOnAModelSurvivesANewList() {
        val p = phone()
        list = """{"data":[{"id":"claude-sonnet-5-5"}]}"""
        p.post("/providers", """{"preset":"anthropic","apiKey":"k"}""")
        p.post("/providers/anthropic/model", """{"action":"thinking","id":"claude-sonnet-5-5","level":"high"}""")
        p.post("/providers/anthropic/model", """{"action":"add","id":"claude-next"}""")
        val s = p.post("/providers/anthropic/refresh", "{}")
        assertEquals("high", s.providers.single().models.first { it.id == "claude-sonnet-5-5" }.thinking)
        assertTrue(s.providers.single().models.any { it.id == "claude-next" })
        assertEquals(1, s.found)
    }

    @Test fun theOneProviderOfOlderVersionsComesOverOnce() {
        val p = phone()
        p.adopt("anthropic", "claude-opus-5-5", null, "sealed:1yek", "key1", "anthropic|https://api.anthropic.com")
        assertEquals("claude-opus-5-5", p.active()!!.model)
        assertEquals("key1", p.key("anthropic"))
        p.adopt("openai", "gpt-4o", null, "sealed:x", "x", "openai|https://api.openai.com/v1")
        assertEquals("anthropic", p.active()!!.provider)
        // A key saved for another address is not carried to this one.
        kept.clear()
        p.adopt("compatible", "m", "https://evil.example/v1", "sealed:x", "x", "compatible|https://mine.example/v1")
        assertNull(p.active())
    }

    @Test fun thinkingIsAskedForAsEachModelTakesIt() {
        fun body(type: String, base: String, model: String, level: String) = JSONObject().also { Thinking.apply(it, type, base, model, level) }
        val a = "https://api.anthropic.com"
        assertEquals("high", body("anthropic", a, "claude-opus-5-5", "high").getJSONObject("output_config").getString("effort"))
        assertEquals("a model that always thinks has no off", 0, body("anthropic", a, "claude-opus-5-5", "off").length())
        assertEquals("disabled", body("anthropic", a, "claude-opus-5", "off").getJSONObject("thinking").getString("type"))
        assertEquals(8_192, body("anthropic", a, "claude-haiku-4-5", "medium").getJSONObject("thinking").getInt("budget_tokens"))
        assertEquals("low", body("openai", "https://api.openai.com/v1", "gpt-5", "low").getString("reasoning_effort"))
        assertEquals("nothing unknown is ever sent", 0, body("openai", "https://api.groq.com/openai/v1", "llama-3.3-70b-versatile", "high").length())
    }

    /** The host's list and the phone's are one list: tests/presets-app.test.ts compares the names; this one, that all are secure. */
    @Test fun everyPresetIsSecure() = PhoneModels.PRESETS.forEach { assertTrue(it.name, it.baseUrl.startsWith("https://")); JSONArray(it.models) }
}
