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

    /** Every provider that can answer is offered; only a model of another one than the default names its provider. */
    @Test fun offersEveryProvidersModelsForANewSession() {
        val list = hostModels(JSONObject("""{"provider":"one","current":"a","allowed":["a","b"],"providers":[{"name":"one","label":"One","models":["a","b"]},{"name":"two","label":"Two","models":["a","x/y"]}]}"""))
        assertEquals(listOf("One", "One", "Two", "Two"), list.map { it.hint })
        assertEquals(listOf("a", "b"), list.take(2).map { it.id })
        assertEquals("""{"model":"a"}""", JSONObject().putModel(list[0].id).toString())
        val other = JSONObject().putModel(list[3].id)
        assertEquals("two", other.getString("provider"))
        assertEquals("x/y", other.getString("model"))
        assertEquals(4, list.map { it.id }.distinct().size)
        // An older VARA names only the default one's.
        assertEquals(listOf("a", "b"), hostModels(JSONObject("""{"provider":"one","allowed":["a","b"]}""")).map { it.id })
        assertTrue(hostModels(JSONObject("""{"provider":"one","allowed":"any"}""")).isEmpty())
    }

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
        override fun invoke(m: String, p: String, b: JSONObject?): String { calls += Triple(m, p, b?.toString()); return answers["$m $p"] ?: if (m == "GET") answers[p] ?: answer else answer }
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
                "GET /api/admin/overview", "GET /api/admin/guests", "GET /api/admin/invites", "GET /api/models", "GET /api/admin/reach",
                "POST /api/admin/invites", "DELETE /api/admin/invites/i9", "PATCH /api/admin/guests/g1", "DELETE /api/admin/guests/g1",
            ),
            r.calls.map { "${it.first} ${it.second}" },
        )
        val invite = JSONObject(r.calls[5].third!!)
        assertEquals(1440, invite.getInt("ttlMinutes")); assertEquals(1, invite.getInt("maxUses"))
        assertTrue(JSONObject(r.calls[7].third!!).getJSONObject("grant").isNull("maxModelCalls"))
        assertFalse("an older host is not asked for a way it does not know", invite.has("via"))
    }

    @Test fun aWayInIsOpenedBeforeTheInvite() {
        val opening = """{"lan":{"state":"off"},"public":{"state":"opening","download":{"done":10000000,"total":38000000}}}"""
        val open = """{"lan":{"state":"off"},"public":{"state":"on","url":"https://abc.trycloudflare.com","expiresAt":"2026-12-24T10:00:00Z","checked":true}}"""
        val r = Rec()
        r.answers["POST /api/admin/reach"] = opening
        r.answers["GET /api/admin/reach"] = opening
        val api = ManageApi(HostTarget.LINUX, r)
        var waits = 0
        val got = api.openReach("public", 90) { if (++waits == 2) r.answers["GET /api/admin/reach"] = open }
        assertEquals(2, waits)
        assertEquals(10_000_000L to 38_000_000L, ManageParse.reach(JSONObject(opening)).anywhere.fetched)
        assertEquals("https://abc.trycloudflare.com", got.anywhere.url); assertTrue(got.anywhere.checked)
        assertEquals(90, JSONObject(r.calls[0].third!!).getInt("minutes"))

        r.answers["GET /api/admin/reach"] = """{"lan":{"state":"off"},"public":{"state":"failed","error":"no tunnel tool found","code":"program_missing"}}"""
        val e = runCatching { api.openReach("public", 90) {} }.exceptionOrNull()
        assertEquals("program_missing", (e as ReachFailed).code)

        r.answers["POST /api/admin/reach"] = """{"lan":{"state":"on","url":"http://192.168.1.7:7791"},"public":{"state":"off"}}"""
        assertTrue(api.openReach("lan", 90, "192.168.1.7").lan.on)
        assertEquals("192.168.1.7", JSONObject(r.calls.last().third!!).getString("address"))
        r.answers["POST /api/admin/invites"] = """{"id":"i1","link":"http://192.168.1.7:7791/join/x"}"""
        assertEquals("lan", api.createInvite("viewer", "", 60, 1, JSONObject(), "lan").via)
        assertEquals("lan", JSONObject(r.calls.last().third!!).getString("via"))
        r.answers["DELETE /api/admin/reach/lan"] = """{"lan":{"state":"off"},"public":{"state":"off"}}"""
        assertFalse(api.closeReach("lan").lan.on)
    }

    @Test fun thePhoneGivesItsWifiAddressNotItsMobileOne() {
        assertEquals("192.168.1.7", LanAddress.pick(listOf("rmnet_data0" to "10.21.3.4", "wlan0" to "192.168.1.7", "tun0" to "10.8.0.2")))
        assertEquals("192.168.43.1", LanAddress.pick(listOf("rmnet_data0" to "10.21.3.4", "ap0" to "192.168.43.1")))
        assertNull(LanAddress.pick(listOf("rmnet_data0" to "10.21.3.4", "wlan0" to "169.254.1.1")))
        assertNull(LanAddress.pick(emptyList()))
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
        assertEquals("started\nok", api.jobLog("j1"))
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

    /* ---------------- connectors, gateways, memory ---------------- */

    private val connectorRows = """[
        {"id":"github","name":"GitHub","category":"code","description":"Repositories, issues and pull requests.","checked":"endpoint checked","secrets":[{"name":"GITHUB_PERSONAL_ACCESS_TOKEN","label":"GitHub personal access token","help":"github.com settings","stored":true}],"added":true,"enabled":true,"status":"ready","tools":12,"error":""},
        {"id":"notion-remote","name":"Notion (sign in)","category":"knowledge","description":"Approve access in your browser.","checked":"not run","secrets":[],"added":false,"enabled":false,"status":null,"tools":0,"error":"","oauth":{"client":"dynamic","signedIn":false,"canRefresh":false,"login":null}},
        {"id":"sentry","name":"Sentry","category":"ops","description":"Issues.","checked":"npm exists","secrets":[{"name":"SENTRY_ACCESS_TOKEN","label":"Sentry user auth token","help":"sentry.io settings","stored":false}],"added":true,"enabled":false,"status":"disabled","tools":0,"error":""}]"""

    @Test fun connectorsAreReadAsTheHostAnswersThem() {
        val rows = ManageParse.connectors(org.json.JSONArray(connectorRows))
        assertEquals(3, rows.size)
        val gh = rows[0]
        assertTrue(gh.added); assertTrue(gh.enabled); assertEquals("ready", gh.status); assertEquals(12, gh.tools)
        assertTrue(gh.secrets[0].stored); assertNull(gh.oauth)
        val notion = rows[1]
        assertFalse(notion.added); assertNull(notion.status)
        assertEquals("dynamic", notion.oauth?.client); assertFalse(notion.oauth!!.signedIn); assertNull(notion.oauth!!.loginState)
        assertFalse(rows[2].enabled); assertFalse(rows[2].secrets[0].stored)
        // An older host that omits fields never crashes the screen.
        val old = ManageParse.connectors(org.json.JSONArray("""[{"id":"x"}]"""))[0]
        assertEquals("x", old.name); assertTrue(old.secrets.isEmpty()); assertEquals(0, old.tools)
    }

    /** Answers in order, so a call that reloads after writing (on/off, remove) can be told apart. */
    private class QueueRec(vararg answers: String) : (String, String, JSONObject?) -> String {
        val calls = mutableListOf<Triple<String, String, String?>>()
        private val queue = ArrayDeque(answers.toList())
        override fun invoke(m: String, p: String, b: JSONObject?): String {
            calls += Triple(m, p, b?.toString())
            return if (queue.size > 1) queue.removeFirst() else queue.first()
        }
    }

    @Test fun connectorActionsCallTheSameRoutesAsTheBrowser() {
        val r = QueueRec(connectorRows, connectorRows, connectorRows, "{}", connectorRows, "{}", connectorRows,
            """{"authUrl":"https://example.test/authorize?x=1","redirectUri":"http://127.0.0.1:8123/callback"}""",
            """{"state":"pending","error":"","redirectUri":"http://127.0.0.1:8123/callback"}""",
            """{"state":"done","error":"","redirectUri":"http://127.0.0.1:8123/callback"}""",
            """{"state":"none","error":""}""",
            """{"revoked":true,"wasSignedIn":true,"connectors":$connectorRows}""")
        val api = ManageApi(HostTarget.COMPUTER, r)
        api.connectors()
        api.addConnector("sentry", mapOf("SENTRY_ACCESS_TOKEN" to " tok ", "IGNORED" to "  "))
        api.connectorSecrets("github", mapOf("GITHUB_PERSONAL_ACCESS_TOKEN" to "new"))
        api.setConnectorEnabled("github", false)
        api.removeConnector("sentry")
        val start = api.startLogin("notion-remote")
        assertEquals("http://127.0.0.1:8123/callback", start.redirectUri)
        assertEquals("pending", api.loginStatus("notion-remote").state)
        assertEquals("done", api.loginCode("notion-remote", " http://127.0.0.1:8123/callback?code=a&state=b ").state)
        api.cancelLogin("notion-remote")
        assertEquals(3, api.logoutConnector("notion-remote").size)
        assertEquals(
            listOf(
                "GET /api/manage/connectors",
                "POST /api/manage/connectors",
                "PUT /api/manage/connectors/github/secrets",
                "PATCH /api/manage/mcp/github", "GET /api/manage/connectors",
                "DELETE /api/manage/mcp/sentry", "GET /api/manage/connectors",
                "POST /api/manage/connectors/notion-remote/login",
                "GET /api/manage/connectors/notion-remote/login",
                "POST /api/manage/connectors/notion-remote/login/code",
                "DELETE /api/manage/connectors/notion-remote/login",
                "POST /api/manage/connectors/notion-remote/logout",
            ),
            r.calls.map { "${it.first} ${it.second}" },
        )
        val add = JSONObject(r.calls[1].third!!)
        assertEquals("sentry", add.getString("id"))
        assertEquals("tok", add.getJSONObject("secrets").getString("SENTRY_ACCESS_TOKEN"))
        assertFalse("an empty secret is never sent", add.getJSONObject("secrets").has("IGNORED"))
        assertEquals(false, JSONObject(r.calls[3].third!!).getBoolean("enabled"))
        assertEquals("http://127.0.0.1:8123/callback?code=a&state=b", JSONObject(r.calls[9].third!!).getString("pasted"))
    }

    private val gatewayState = """{"providers":[{"id":"telegram","name":"Telegram",
        "intro":{"en":"Chat with VARA in Telegram.","ar":"تحدث مع VARA في تيليجرام."},
        "steps":[{"en":"Open @BotFather.","ar":"افتح @BotFather."}],
        "fields":[{"name":"TELEGRAM_BOT_TOKEN","label":{"en":"Bot token","ar":"توكن البوت"},"help":{"en":"From @BotFather.","ar":"من @BotFather."},"stored":true}],
        "enabled":true,"running":true,"paired":false,"pairing":{"code":"123456","expiresAt":1893456000000},"bot":"@vara_bot"}]}"""

    @Test fun gatewaysAreReadInBothLanguages() {
        val g = ManageParse.gateways(JSONObject(gatewayState)).providers[0]
        assertEquals("telegram", g.id); assertTrue(g.enabled); assertTrue(g.running); assertFalse(g.paired)
        assertEquals("Bot token", g.fields[0].label.pick(false))
        assertEquals("توكن البوت", g.fields[0].label.pick(true))
        assertEquals("Open @BotFather.", g.steps[0].pick(false))
        assertTrue(g.fields[0].stored)
        assertEquals("123456", g.pairingCode); assertEquals(1893456000000L, g.pairingExpiresAt)
        assertEquals("@vara_bot", g.bot)
        // A host that offers no gateways answers an empty list, not an error.
        assertTrue(ManageParse.gateways(JSONObject("""{"providers":[]}""")).providers.isEmpty())
        assertTrue(ManageParse.gateways(JSONObject("{}")).providers.isEmpty())
    }

    @Test fun gatewayActionsCallTheSameRoutesAsTheBrowser() {
        val r = QueueRec(gatewayState, gatewayState, gatewayState,
            """{"code":"123456","minutes":10,"status":$gatewayState}""", gatewayState, gatewayState)
        val api = ManageApi(HostTarget.LINUX, r)
        api.gateways()
        api.gatewaySecrets("telegram", mapOf("TELEGRAM_BOT_TOKEN" to " 123:abc "))
        api.gatewayEnable("telegram", false)
        assertEquals("123456", api.gatewayPair("telegram").providers[0].pairingCode)
        api.gatewayUnpair("telegram")
        api.gatewayForget("telegram")
        assertEquals(
            listOf(
                "GET /api/manage/gateways",
                "POST /api/manage/gateways/telegram/secrets",
                "POST /api/manage/gateways/telegram/enable",
                "POST /api/manage/gateways/telegram/pair",
                "POST /api/manage/gateways/telegram/unpair",
                "DELETE /api/manage/gateways/telegram",
            ),
            r.calls.map { "${it.first} ${it.second}" },
        )
        assertEquals("123:abc", JSONObject(r.calls[1].third!!).getJSONObject("secrets").getString("TELEGRAM_BOT_TOKEN"))
        assertEquals(false, JSONObject(r.calls[2].third!!).getBoolean("enabled"))
    }

    private val memoryState = """{"enabled":true,"agentWrites":"ask","maxTokens":400,
        "user":{"file":"/home/w/.vara/memory.md","notes":["Prefers Arabic answers"]},
        "project":{"file":"/work/app/.vara/memory.md","notes":["Uses npm","Tests: npm run check"]},
        "session":{"file":"/home/w/.vara/sessions/abc/memory.md","notes":["This chat only"]}}"""

    @Test fun memoryIsReadAsTheHostAnswersIt() {
        val m = ManageParse.memory(JSONObject(memoryState))
        assertTrue(m.enabled); assertEquals("ask", m.agentWrites); assertEquals(400, m.maxTokens)
        assertEquals(listOf("Prefers Arabic answers"), m.user.notes)
        assertEquals(2, m.project.notes.size)
        assertEquals(listOf("This chat only"), m.session?.notes)
        val plain = ManageParse.memory(JSONObject("""{"enabled":false,"agentWrites":"off","maxTokens":50,"user":{"file":"u","notes":[]},"project":{"file":"p","notes":[]}}"""))
        assertNull(plain.session)
        val old = ManageParse.memory(JSONObject("{}"))
        assertEquals("ask", old.agentWrites); assertEquals(400, old.maxTokens); assertTrue(old.user.notes.isEmpty())
    }

    @Test fun memoryActionsCallTheSameRoutesAsTheBrowser() {
        val r = QueueRec(memoryState)
        val api = ManageApi(HostTarget.COMPUTER, r)
        api.memory()
        api.memory("chat 1")
        api.setMemoryEnabled(false)
        api.setMemoryAgentWrites("auto")
        api.setMemoryMaxTokens(800)
        api.saveMemoryNotes("project", listOf("Uses npm", "Ships on Fridays"))
        api.saveSessionNotes("chat 1", listOf("This chat only"))
        assertEquals(
            listOf(
                "GET /api/manage/memory",
                "GET /api/manage/memory/chat%201",
                "PUT /api/manage/memory", "PUT /api/manage/memory", "PUT /api/manage/memory",
                "PUT /api/manage/memory", "PUT /api/manage/memory/chat%201",
            ),
            r.calls.map { "${it.first} ${it.second}" },
        )
        assertEquals(false, JSONObject(r.calls[2].third!!).getBoolean("enabled"))
        assertEquals("auto", JSONObject(r.calls[3].third!!).getString("agentWrites"))
        assertEquals(800, JSONObject(r.calls[4].third!!).getInt("maxTokens"))
        val notes = JSONObject(r.calls[5].third!!)
        assertEquals("project", notes.getString("scope"))
        assertEquals("Ships on Fridays", notes.getJSONArray("notes").getString(1))
        assertEquals("session", JSONObject(r.calls[6].third!!).getString("scope"))
    }

    @Test fun whatTheOwnerAllowedForGoodIsReadAndTakenBack() {
        val calls = mutableListOf<Triple<String, String, String?>>()
        val api = ManageApi(HostTarget.COMPUTER) { m, p, b ->
            calls += Triple(m, p, b?.toString())
            if ("trusted" in p) """{"folders":[{"path":"/home/w/app","at":"2026-12-20T10:00:00.000Z","files":["AGENTS.md"],"current":false}]}"""
            else """{"rules":[{"id":"a1","action":"shell","effect":"allow","scope":"folder","duration":"always","kind":"prefix","pattern":"npm test","folder":"/home/w/app","createdAt":"2026-12-20T10:00:00.000Z"},{"id":"a2","action":"shell","effect":"deny","scope":"all","duration":"day","kind":"exact","pattern":"git push","createdAt":"x","expiresAt":"2026-12-22T10:00:00.000Z"}]}"""
        }
        assertEquals(HostTrustedFolder("/home/w/app", listOf("AGENTS.md"), "2026-12-20T10:00:00.000Z", false), api.trustedFolders().single())
        api.forgetFolder("/home/w/app")
        val rules = api.approvalRules()
        assertEquals(RememberedRule("a1", "shell", "allow", "folder", "always", "prefix", "npm test", "/home/w/app", null), rules[0])
        assertEquals(null, rules[1].folder)
        assertEquals("2026-12-22T10:00:00.000Z", rules[1].expiresAt)
        api.forgetRule("a1")
        assertEquals(
            listOf("GET /api/manage/trusted-folders", "POST /api/manage/trusted-folders/forget", "GET /api/manage/approval-rules", "DELETE /api/manage/approval-rules/a1"),
            calls.map { "${it.first} ${it.second}" },
        )
    }
}
