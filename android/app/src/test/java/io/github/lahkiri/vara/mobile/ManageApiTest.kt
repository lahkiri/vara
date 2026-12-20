package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.linux.LinuxLink
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The app's reading of `/api/manage/providers` (the JSON below is the host's real answer, from Manager.providers(),
 * plus a second provider with a failed model and thinking levels), the calls the provider screens make, and how a
 * refusal is told apart: turned off, an older host, not the owner, no answer, or the host's own reason.
 */
class ManageApiTest {
    private val real = """{"active":{"name":"openai","model":"gpt-4o"},"providers":[{"name":"openai","label":"OpenAI","type":"openai","baseUrl":"https://api.openai.com/v1","keyless":false,"key":"vault","active":true,"models":[{"id":"gpt-4o","status":"unknown","active":true,"contextTokens":128000,"contextOrigin":"known","thinking":null}]},
        {"name":"local","label":"local","type":"openai","baseUrl":"http://192.168.1.5:11434/v1","keyless":true,"key":"none","active":false,"models":[{"id":"qwen3:8b","status":"failed","statusDetail":"connection refused","active":false,"contextTokens":64000,"contextOrigin":"assumed","maxOutputTokens":8192,"thinking":{"levels":["off","low","high"],"level":"low","note":""}}]}],
        "presets":[{"name":"openai","label":"OpenAI","type":"openai","baseUrl":"https://api.openai.com/v1","keyless":false,"note":"platform.openai.com/api-keys","added":true},{"name":"anthropic","label":"Anthropic","type":"anthropic","baseUrl":"https://api.anthropic.com","keyless":false,"note":"console.anthropic.com/settings/keys","added":false}]}"""

    @Test fun readsTheHostsProviderList() {
        val p = ManageParse.providers(JSONObject(real))
        assertEquals("openai", p.activeName)
        assertEquals("gpt-4o", p.activeModel)
        assertEquals(2, p.providers.size)
        val openai = p.providers[0]
        assertTrue(openai.active)
        assertEquals("vault", openai.key)
        assertEquals(128000L, openai.models[0].contextTokens)
        assertTrue(openai.models[0].thinkingLevels.isEmpty())
        assertNull(openai.models[0].thinking)
        val local = p.providers[1]
        assertTrue(local.keyless)
        val m = local.models[0]
        assertEquals("failed", m.status)
        assertEquals("connection refused", m.statusDetail)
        assertEquals("assumed", m.contextOrigin)
        assertEquals(8192L, m.maxOutputTokens)
        assertEquals(listOf("off", "low", "high"), m.thinkingLevels)
        assertEquals("low", m.thinking)
        assertEquals(listOf(true, false), p.presets.map { it.added })
        assertNull(p.found)
        assertEquals(7, ManageParse.providers(JSONObject(real).put("found", 7)).found)
    }

    @Test fun aMissingFieldNeverCrashesTheScreen() {
        val p = ManageParse.providers(JSONObject("""{"providers":[{"name":"x","models":[{"id":"m"}]}]}"""))
        assertEquals("x", p.providers[0].label)
        assertEquals("none", p.providers[0].key)
        assertEquals("unknown", p.providers[0].models[0].status)
        assertTrue(p.presets.isEmpty())
    }

    private class Rec : (String, String, JSONObject?) -> String {
        val calls = mutableListOf<Triple<String, String, String?>>()
        var answer = """{"active":{"name":"a","model":"m"},"providers":[],"presets":[]}"""
        override fun invoke(m: String, p: String, b: JSONObject?): String { calls += Triple(m, p, b?.toString()); return answer }
    }

    @Test fun eachActionCallsTheSameRouteAsTheBrowser() {
        val r = Rec()
        val api = ManageApi(HostTarget.COMPUTER, r)
        api.providers()
        api.addPreset("anthropic", "sk-ant-x")
        api.addPreset("openrouter", null)
        api.addCustom("lab", "openai", "http://10.0.0.2:8000/v1", true, null)
        api.setKey("my provider", "k1")
        api.deleteKey("openai")
        api.refresh("openai")
        api.test("openai", null)
        api.test("openai", "gpt-4o")
        api.activate("openai", "gpt-4o")
        api.addModel("openai", "o3")
        api.removeModel("openai", "o3")
        api.thinking("openai", "o3", "high")
        api.context("openai", "o3", 200000, null)
        api.removeProvider("lab")
        val routes = r.calls.map { "${it.first} ${it.second}" }
        assertEquals(
            listOf(
                "GET /api/manage/providers", "POST /api/manage/providers", "POST /api/manage/providers", "POST /api/manage/providers",
                "PUT /api/manage/providers/my%20provider/key", "DELETE /api/manage/providers/openai/key", "POST /api/manage/providers/openai/refresh",
                "POST /api/manage/providers/openai/test", "POST /api/manage/providers/openai/test", "POST /api/manage/providers/activate",
                "POST /api/manage/providers/openai/model", "POST /api/manage/providers/openai/model", "POST /api/manage/providers/openai/model", "POST /api/manage/providers/openai/model",
                "DELETE /api/manage/providers/lab",
            ),
            routes,
        )
        val body = { i: Int -> JSONObject(r.calls[i].third!!) }
        assertEquals("sk-ant-x", body(1).getString("apiKey"))
        assertFalse("no empty key is sent", body(2).has("apiKey"))
        assertEquals(true, body(3).getJSONObject("custom").getBoolean("keyless"))
        assertFalse(body(7).has("model"))
        assertEquals("gpt-4o", body(8).getString("model"))
        assertEquals("high", body(12).getString("level"))
        assertEquals(200000, body(13).getInt("contextWindow"))
        assertTrue("null clears the override", body(13).isNull("maxOutputTokens"))
    }

    @Test fun theCheapModelIsReadAndSetThroughSettings() {
        val r = Rec()
        r.answer = """{"agent":{"cheapModel":"claude-haiku-5-5","defaultMode":"build"}}"""
        val api = ManageApi(HostTarget.LINUX, r)
        assertEquals("claude-haiku-5-5", api.cheapModel())
        api.setCheapModel("")
        assertEquals("PATCH /api/manage/settings", "${r.calls[1].first} ${r.calls[1].second}")
        assertEquals("", JSONObject(r.calls[1].third!!).getJSONObject("agent").getString("cheapModel"))
    }

    @Test fun agentSettingsAreReadAndPatchedThroughSettings() {
        val r = Rec()
        r.answer = """{"agent":{"autoIntent":true,"defaultMode":"plan","shellApproval":"all","privacy":"block","approvalTimeoutMin":60,"otherChats":"workspace","cheapModel":"claude-haiku-5-5","browser":true,"desktop":false,"webSearch":{"enabled":true,"fetch":false,"providers":[]}},"defaultVerifyCommand":"npm test","allowPublish":false,"swarm":{"maxTasks":3,"maxParallel":2,"maxModelCalls":90,"maxCostUsd":1.5},"updates":{"check":true,"channel":"beta","intervalMinutes":15},"budgets":{"task":{"maxTurns":60,"maxMinutes":0,"maxModelCalls":300},"goal":{"maxTurns":400,"maxMinutes":240,"maxModelCalls":1500}},"context":{"windowTokens":null,"maxOutputTokens":8192}}"""
        val api = ManageApi(HostTarget.COMPUTER, r)
        val d = api.agentSettings()
        assertEquals("GET /api/manage/settings", "${r.calls[0].first} ${r.calls[0].second}")
        assertTrue(d.autoIntent); assertEquals("plan", d.defaultMode); assertEquals("all", d.shellApproval)
        assertEquals("block", d.privacy); assertEquals(60, d.approvalTimeoutMin); assertEquals("workspace", d.otherChats)
        assertTrue(d.browser); assertFalse(d.desktop); assertTrue(d.webSearch); assertFalse(d.webFetch)
        assertEquals("npm test", d.verifyCommand); assertEquals(3, d.swarmTasks); assertEquals(1.5, d.swarmCostUsd!!, 0.0)
        assertEquals("beta", d.updatesChannel); assertEquals(15, d.updatesIntervalMinutes); assertEquals(0, d.task.maxMinutes); assertEquals(1500, d.goal.maxModelCalls)
        assertNull(d.contextWindow); assertEquals(8192L, d.contextReserve)
        api.patchAgentSettings(JSONObject().put("agent", JSONObject().put("shellApproval", "risky")))
        assertEquals("PATCH /api/manage/settings", "${r.calls[1].first} ${r.calls[1].second}")
        assertEquals("risky", JSONObject(r.calls[1].third!!).getJSONObject("agent").getString("shellApproval"))
        // An older host that omits fields never crashes the screen: defaults match the browser panel.
        val old = ManageParse.agentSettings(JSONObject("{}"))
        assertEquals("build", old.defaultMode); assertEquals("ask", old.privacy); assertEquals(15, old.approvalTimeoutMin)
    }

    @Test fun refusalsAreToldApart() {
        assertEquals(ManageProblem.OFF, manageFailure(HttpError(403, "That feature is turned off on this host.")).problem)
        assertEquals(ManageProblem.DENIED, manageFailure(HttpError(403, "only the owner can do that")).problem)
        assertEquals(ManageProblem.OLD_HOST, manageFailure(HttpError(404, "not found")).problem)
        // A route that exists but a thing that does not: the host's own words, not "update VARA".
        assertEquals(ManageProblem.REFUSED, manageFailure(HttpError(404, "No such provider.")).problem)
        assertEquals(ManageProblem.REFUSED, manageFailure(LinuxLink.Refused(400, "Model id looks wrong.")).problem)
        assertEquals("Model id looks wrong.", manageFailure(LinuxLink.Refused(400, "Model id looks wrong.")).message)
        assertEquals(ManageProblem.OFF, manageFailure(LinuxLink.Refused(403, "That feature is turned off on this host.")).problem)
        assertEquals(ManageProblem.UNREACHABLE, manageFailure(java.net.ConnectException("refused")).problem)
    }
}
