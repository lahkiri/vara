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
        r.answer = """{"agent":{"autoIntent":true,"defaultMode":"plan","shellApproval":"all","privacy":"block","approvalTimeoutMin":60,"otherChats":"workspace","cheapModel":"claude-haiku-5-5","browser":true,"desktop":false,"webSearch":{"enabled":true,"fetch":false,"providers":[]}},"defaultVerifyCommand":"npm test","allowPublish":false,"swarm":{"maxTasks":3,"maxParallel":2,"maxModelCalls":90,"maxCostUsd":1.5},"updates":{"check":true,"channel":"beta"},"budgets":{"task":{"maxTurns":60,"maxMinutes":0,"maxModelCalls":300},"goal":{"maxTurns":400,"maxMinutes":240,"maxModelCalls":1500}},"context":{"windowTokens":null,"maxOutputTokens":8192}}"""
        val api = ManageApi(HostTarget.COMPUTER, r)
        val d = api.agentSettings()
        assertEquals("GET /api/manage/settings", "${r.calls[0].first} ${r.calls[0].second}")
        assertTrue(d.autoIntent); assertEquals("plan", d.defaultMode); assertEquals("all", d.shellApproval)
        assertEquals("block", d.privacy); assertEquals(60, d.approvalTimeoutMin); assertEquals("workspace", d.otherChats)
        assertTrue(d.browser); assertFalse(d.desktop); assertTrue(d.webSearch); assertFalse(d.webFetch)
        assertEquals("npm test", d.verifyCommand); assertEquals(3, d.swarmTasks); assertEquals(1.5, d.swarmCostUsd!!, 0.0)
        assertEquals("beta", d.updatesChannel); assertEquals(0, d.task.maxMinutes); assertEquals(1500, d.goal.maxModelCalls)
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
    @Test fun skillsAndProposalsAreReadAsTheHostAnswersThem() {
        val skills = ManageParse.skills(org.json.JSONArray("""[{"name":"release-notes","description":"Write release notes","source":"user","enabled":true,"body":"Steps…","editable":true,"warnings":[{"code":"sends"}]},{"name":"review","description":"Review code","source":"builtin","enabled":false,"body":"Look…","editable":false,"warnings":[]}]"""))
        assertEquals(2, skills.size)
        assertEquals("user", skills[0].source)
        assertTrue(skills[0].editable)
        assertEquals(listOf("sends"), skills[0].warnings.map { it.code })
        assertFalse(skills[1].enabled)
        assertFalse(skills[1].editable)
        // An older host that omits fields never crashes the screen.
        val bare = ManageParse.skills(org.json.JSONArray("""[{"name":"x"}]"""))
        assertEquals("user", bare[0].source)
        assertTrue(bare[0].warnings.isEmpty())

        val proposals = ManageParse.proposals(org.json.JSONArray("""[{"id":"p1","name":"deploy","scope":"project","description":"Deploy it","reason":"Asked twice","body":"Run…","replaces":"user","cwd":"/home/w/app","createdAt":"2026-12-20T10:00:00Z","warnings":[{"code":"private","detail":".env"}]}]"""))
        assertEquals("p1", proposals[0].id)
        assertEquals("project", proposals[0].scope)
        assertEquals("user", proposals[0].replaces)
        assertEquals(".env", proposals[0].warnings[0].detail)
    }

    @Test fun mcpServersAreReadAsTheHostAnswersThem() {
        val m = ManageParse.mcp(JSONObject("""{"servers":[
            {"name":"docs","status":"ready","tools":3,"error":"","needsAuth":false,"auth":"key","keyHeader":"X-API-Key","enabled":true,"kind":"remote","target":"https://docs.example/mcp","toolList":[{"name":"search","description":"Search the docs","readOnly":true}]},
            {"name":"github","status":"error","tools":0,"error":"401","needsAuth":true,"auth":"oauth","enabled":true,"kind":"remote","target":"https://api.githubcopilot.com/mcp/","toolList":[],"connector":true},
            {"name":"memory","status":"disabled","tools":0,"error":"","auth":"none","enabled":false,"kind":"local","target":"npx -y @modelcontextprotocol/server-memory","toolList":[]}],
            "presets":[{"name":"memory","label":"Memory","note":"remember things","added":true},{"name":"playwright","label":"Playwright (browser)","note":"drive a real browser","added":false}]}"""))
        assertEquals(3, m.servers.size)
        val docs = m.servers[0]
        assertEquals("ready", docs.status)
        assertEquals(3, docs.tools)
        assertEquals("X-API-Key", docs.keyHeader)
        assertEquals("search", docs.toolList[0].name)
        assertTrue(docs.toolList[0].readOnly)
        assertTrue(m.servers[1].needsAuth)
        assertTrue(m.servers[1].connector)
        assertFalse(m.servers[2].enabled)
        assertEquals(listOf(true, false), m.presets.map { it.added })
        // An older host that omits fields never crashes the screen.
        val bare = ManageParse.mcp(JSONObject("""{"servers":[{"name":"x"}]}"""))
        assertTrue(bare.servers[0].enabled)
        assertEquals("none", bare.servers[0].auth)
        assertTrue(bare.presets.isEmpty())
    }

    @Test fun skillAndMcpActionsCallTheSameRoutesAsTheBrowser() {
        val r = Rec()
        val api = ManageApi(HostTarget.COMPUTER, r)
        r.answer = "[]"
        api.skills()
        api.createSkill("release-notes", "project")
        api.setSkillEnabled("release-notes", false)
        api.saveSkill("release-notes", "---\nname: release-notes\n---\nSteps")
        api.proposals()
        api.approveProposal("p 1")
        api.rejectProposal("p2")
        r.answer = """{"content":"---\nname: x\n---\nBody"}"""
        assertEquals("---\nname: x\n---\nBody", api.skillSource("x"))
        r.answer = """{"servers":[],"presets":[]}"""
        api.mcp()
        api.addMcpPreset("memory")
        api.addMcp("docs", "https://docs.example/mcp", "key", "X-API-Key", "sekret")
        api.addMcp("linear", "https://mcp.linear.app/mcp", "oauth", null, null)
        api.addMcp("local", "npx -y server", "none", null, null)
        api.setMcpEnabled("docs", false)
        api.reconnectMcp("docs")
        api.editMcp("docs", "https://other.example/mcp")
        api.putMcpKey("docs", "", "sekret2")
        api.removeMcp("docs")
        api.logoutMcp("linear")
        r.answer = """{"authUrl":"https://linear.app/oauth/authorize?x=1","redirectUri":"http://127.0.0.1:8917/callback"}"""
        val start = api.startMcpLogin("linear")
        assertEquals("http://127.0.0.1:8917/callback", start.redirectUri)
        r.answer = """{"state":"pending","error":"","redirectUri":"http://127.0.0.1:8917/callback"}"""
        assertEquals("pending", api.mcpLoginStatus("linear").state)
        api.submitMcpLoginCode("linear", "http://127.0.0.1:8917/callback?code=abc")
        api.cancelMcpLogin("linear")

        assertEquals(
            listOf(
                "GET /api/manage/skills", "POST /api/manage/skills", "PATCH /api/manage/skills/release-notes",
                "PATCH /api/manage/skills/release-notes", "GET /api/manage/skill-proposals",
                "POST /api/manage/skill-proposals/p%201/approve", "DELETE /api/manage/skill-proposals/p2",
                "GET /api/manage/skills/x/source",
                "GET /api/manage/mcp", "POST /api/manage/mcp", "POST /api/manage/mcp", "POST /api/manage/mcp", "POST /api/manage/mcp",
                "PATCH /api/manage/mcp/docs", "PATCH /api/manage/mcp/docs", "PATCH /api/manage/mcp/docs",
                "PUT /api/manage/mcp/docs/key", "DELETE /api/manage/mcp/docs", "POST /api/manage/mcp/linear/logout",
                "POST /api/manage/mcp/linear/login", "GET /api/manage/mcp/linear/login",
                "POST /api/manage/mcp/linear/login/code", "DELETE /api/manage/mcp/linear/login",
            ),
            r.calls.map { "${it.first} ${it.second}" },
        )
        val body = { i: Int -> JSONObject(r.calls[i].third!!) }
        assertEquals("project", body(1).getString("scope"))
        assertEquals(false, body(2).getBoolean("enabled"))
        assertEquals("memory", body(9).getString("preset"))
        assertEquals("key", body(10).getJSONObject("auth").getString("type"))
        assertEquals("X-API-Key", body(10).getJSONObject("auth").getString("header"))
        assertEquals("oauth", body(11).getJSONObject("auth").getString("type"))
        assertFalse("a local command sends no auth", body(12).has("auth"))
        assertEquals(true, body(14).getBoolean("reconnect"))
        assertEquals("https://other.example/mcp", body(15).getString("input"))
        assertEquals("Authorization", body(16).getString("header"))
        assertEquals("http://127.0.0.1:8917/callback?code=abc", body(21).getString("pasted"))
    }

}
