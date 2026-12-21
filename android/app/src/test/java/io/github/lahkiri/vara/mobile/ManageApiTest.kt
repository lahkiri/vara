package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.linux.LinuxLink
import org.json.JSONArray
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
        val answers = mutableMapOf<String, String>()
        override fun invoke(m: String, p: String, b: JSONObject?): String { calls += Triple(m, p, b?.toString()); return answers[p] ?: answer }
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

    @Test fun workspacesAreReadAndChangedOnTheBrowserRoutes() {
        val list = ManageParse.workspaces(JSONArray("""[{"id":"w1","name":"Shop","instructions":"Be brief.","folder":"/home/w/shop","sessions":3,"createdAt":"2026-12-01T10:00:00Z","updatedAt":"2026-12-02T10:00:00Z"},{"name":"no id"}]"""))
        assertEquals(1, list.size)
        assertEquals("Shop", list[0].name); assertEquals(3, list[0].sessions); assertEquals("/home/w/shop", list[0].folder)
        val r = Rec()
        r.answers["/api/workspaces"] = """[{"id":"w1","name":"Shop","instructions":"","sessions":0}]"""
        val api = ManageApi(HostTarget.COMPUTER, r)
        assertEquals("Shop", api.workspaces()[0].name)
        r.answer = """{"id":"w2","name":"New","instructions":"Hi","folder":""}"""
        assertEquals("w2", api.createWorkspace("New", "Hi", "").id)
        api.updateWorkspace("w 2", "New", "Hi", "/tmp/x")
        r.answer = "true" // deleting answers a bare true, not an object
        api.deleteWorkspace("w2")
        assertEquals(
            listOf("GET /api/workspaces", "POST /api/workspaces", "PATCH /api/workspaces/w%202", "DELETE /api/workspaces/w2"),
            r.calls.map { "${it.first} ${it.second}" },
        )
        assertEquals("/tmp/x", JSONObject(r.calls[2].third!!).getString("folder"))
    }

    @Test fun teamMergesUsageAndHidesRevokedAndSpent() {
        val now = java.time.Instant.parse("2026-12-21T00:00:00Z").toEpochMilli()
        val overview = JSONObject("""{"guests":[{"id":"g1","sessions":4,"running":1,"modelCalls":25,"costUsd":0.42},{"id":"g2","sessions":1,"running":0,"modelCalls":3}]}""")
        val guests = JSONArray("""[
            {"id":"g1","name":"Sara","createdAt":"2026-12-01T10:00:00Z","lastSeenAt":"2026-12-20T10:00:00Z","grant":{"preset":"collaborator","watch":true,"sendShared":true,"ownSession":true,"modelPolicy":"list","allowedModels":["m1"],"mode":"build","canChangeMode":true,"canInterrupt":false,"maxModelCalls":100}},
            {"id":"g2","name":"Omar","lastSeenAt":"2026-12-19T10:00:00Z","grant":{"preset":"viewer","watch":true}},
            {"id":"g3","name":"Gone","revoked":true,"grant":{"preset":"viewer","watch":true}}]""")
        val invites = JSONArray("""[
            {"id":"i1","label":"For Sara","expiresAt":"2026-12-22T00:00:00Z","uses":0,"maxUses":1,"grant":{"preset":"participant","watch":true,"sendShared":true}},
            {"id":"i2","label":"Spent","expiresAt":"2026-12-22T00:00:00Z","uses":1,"maxUses":1,"grant":{}},
            {"id":"i3","label":"Old","expiresAt":"2026-12-20T00:00:00Z","uses":0,"maxUses":1,"grant":{}}]""")
        val models = JSONObject("""{"provider":"anthropic","current":"m1","allowed":["m1","m2"]}""")
        val t = ManageParse.team(overview, guests, invites, models, now)
        assertEquals(listOf("Sara", "Omar"), t.guests.map { it.name })
        assertEquals(25, t.guests[0].modelCalls); assertEquals(0.42, t.guests[0].costUsd!!, 0.0)
        assertEquals("build", t.guests[0].grant.mode); assertEquals(100, t.guests[0].grant.maxModelCalls)
        assertNull("cost the host does not report stays unknown, never zero", t.guests[1].costUsd)
        assertEquals(listOf("i1"), t.invites.map { it.id })
        assertEquals("m1", t.currentModel); assertEquals(listOf("m1", "m2"), t.models)
        // Missing answers never crash the screen.
        val bare = ManageParse.team(JSONObject("{}"), JSONArray("[]"), JSONArray("[]"), null, now)
        assertTrue(bare.guests.isEmpty() && bare.models.isEmpty() && bare.currentModel.isEmpty())
    }

    @Test fun grantOverridesSendOnlyWhatChangedAndNullClearsACap() {
        val base = presetGrant("collaborator")
        assertEquals(0, grantOverrides(base, base).length())
        val changed = base.copy(mode = "build", maxModelCalls = 50)
        val o = grantOverrides(base, changed)
        assertEquals("build", o.getString("mode")); assertEquals(50, o.getInt("maxModelCalls"))
        assertFalse(o.has("watch"))
        // Emptying a cap that was set is an explicit null: leaving it out would keep the old cap.
        val cleared = grantOverrides(changed, changed.copy(maxModelCalls = null, maxCostUsd = null))
        assertTrue(cleared.isNull("maxModelCalls"))
        val full = grantJson(base.copy(maxModelCalls = null))
        assertTrue(full.isNull("maxModelCalls")); assertTrue(full.isNull("maxCostUsd")); assertTrue(full.isNull("expiresAt"))
        assertFalse("plan never carries canChangeMode", grantJson(base.copy(canChangeMode = true)).getBoolean("canChangeMode"))
        assertEquals("calls", grantProblem(base.copy(maxModelCalls = 0)))
        assertEquals("cost", grantProblem(base.copy(maxCostUsd = 0.0)))
        assertEquals("models", grantProblem(base.copy(modelPolicy = "list")))
        assertNull(grantProblem(base))
        assertFalse(presetGrant("viewer").sendShared)
        assertTrue(presetGrant("participant").sendShared)
        assertFalse(presetGrant("participant").ownSession)
    }

    @Test fun teamActionsCallTheAdminRoutes() {
        val r = Rec()
        r.answers["/api/admin/overview"] = """{"guests":[]}"""
        r.answers["/api/admin/guests"] = """[]"""
        r.answers["/api/admin/invites"] = """[]"""
        r.answers["/api/models"] = """{"current":"m1","allowed":["m1"]}"""
        val api = ManageApi(HostTarget.LINUX, r)
        assertEquals("m1", api.team().currentModel)
        r.answer = """{"id":"i9","expiresAt":"2026-12-22T00:00:00Z","link":"http://192.168.1.2:7777/#join=x","qr":["101","010","101"],"grant":{"preset":"viewer","watch":true}}"""
        val created = api.createInvite("viewer", "Sara", 1440, 1, JSONObject())
        assertEquals(listOf("101", "010", "101"), created.qr)
        assertEquals("viewer", created.grant.preset)
        r.answer = """{"ok":true}"""
        api.revokeInvite("i9")
        r.answer = """{"preset":"custom","watch":true,"mode":"plan"}"""
        assertEquals("custom", api.updateGuest("g1", presetGrant("viewer")).preset)
        r.answer = """{"ok":true}"""
        api.revokeGuest("g1")
        assertEquals(
            listOf(
                "GET /api/admin/overview", "GET /api/admin/guests", "GET /api/admin/invites", "GET /api/models",
                "POST /api/admin/invites", "DELETE /api/admin/invites/i9", "PATCH /api/admin/guests/g1", "DELETE /api/admin/guests/g1",
            ),
            r.calls.map { "${it.first} ${it.second}" },
        )
        val invite = JSONObject(r.calls[4].third!!)
        assertEquals(1440, invite.getInt("ttlMinutes")); assertEquals(1, invite.getInt("maxUses"))
        assertTrue(JSONObject(r.calls[6].third!!).getJSONObject("grant").isNull("maxModelCalls"))
    }

    @Test fun scheduleIsReadAndChangedThroughManage() {
        val state = """{"enabled":true,"maxJobs":10,"maxRunMinutes":20,"minIntervalMinutes":5,"canRun":true,"jobs":[
            {"id":"j1","name":"Morning check","spec":"0 8 * * *","prompt":"Run the tests","cwd":"/home/w/shop","mode":"plan","paused":false,"running":true,"createdAt":"2026-12-01T10:00:00Z","nextAt":"2026-12-22T08:00:00Z","lastStatus":"failed","lastNote":"2 tests failed","lastFinishedAt":"2026-12-21T08:03:00Z"},
            {"id":"j2","name":"Paused one","spec":"every 1d","prompt":"Summarise","cwd":"/home/w","mode":"build","paused":true,"running":false,"nextAt":"2026-12-22T10:00:00Z"}]}"""
        val d = ManageParse.schedule(JSONObject(state))
        assertTrue(d.enabled); assertEquals(2, d.jobs.size)
        assertTrue(d.jobs[0].running); assertEquals("failed", d.jobs[0].lastStatus)
        assertTrue(d.jobs[1].paused); assertNull(d.jobs[1].lastStatus)
        val bare = ManageParse.schedule(JSONObject("{}"))
        assertFalse(bare.enabled); assertEquals(10, bare.maxJobs); assertTrue(bare.canRun)
        val r = Rec()
        r.answer = state
        val api = ManageApi(HostTarget.COMPUTER, r)
        api.schedule()
        api.patchSchedule(JSONObject().put("enabled", false))
        api.addJob("Nightly", "every 1d", "Check", "", "plan")
        api.updateJob("j1", JSONObject().put("paused", true))
        api.runJob("j1")
        api.removeJob("j1")
        r.answer = """{"id":"j1","name":"Morning check","log":"started\nok"}"""
        assertEquals("started
ok", api.jobLog("j1"))
        assertEquals(
            listOf(
                "GET /api/manage/schedule", "PATCH /api/manage/schedule", "POST /api/manage/schedule/jobs",
                "PATCH /api/manage/schedule/jobs/j1", "POST /api/manage/schedule/jobs/j1/run",
                "DELETE /api/manage/schedule/jobs/j1", "GET /api/manage/schedule/jobs/j1/log",
            ),
            r.calls.map { "${it.first} ${it.second}" },
        )
        assertEquals("every 1d", JSONObject(r.calls[2].third!!).getString("spec"))
    }
}
