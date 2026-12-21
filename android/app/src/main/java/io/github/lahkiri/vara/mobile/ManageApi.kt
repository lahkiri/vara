package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.linux.LinuxLink
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder

/** Which VARA the settings screens change: the paired computer, or the VARA inside this phone's Linux. */
enum class HostTarget { COMPUTER, LINUX }

/**
 * Why a settings call failed, in a form each screen can say plainly. Both hosts answer the same `/api/manage/…`
 * routes; the app never guesses beyond the status and the host's own message.
 */
enum class ManageProblem {
    /** The host turned that feature off ("That feature is turned off on this host."). */
    OFF,
    /** The host is an older VARA without this route: update VARA there. */
    OLD_HOST,
    /** Only the owner may change this (a guest token, or a device that lost owner rights). */
    DENIED,
    /** No answer: the computer is off, on another network, or Linux is stopped. */
    UNREACHABLE,
    /** The host refused with its own message (a wrong model id, a key it could not use…). */
    REFUSED,
}

data class ManageFailure(val problem: ManageProblem, val message: String?)

fun manageFailure(e: Throwable): ManageFailure {
    val status = when (e) {
        is HttpError -> e.status
        is LinuxLink.Refused -> e.status
        else -> null
    }
    val msg = e.message?.takeIf { it.isNotBlank() }
    return when {
        status == null && e is IOException -> ManageFailure(ManageProblem.UNREACHABLE, null)
        status == 403 && msg?.contains("turned off", ignoreCase = true) == true -> ManageFailure(ManageProblem.OFF, msg)
        status == 403 -> ManageFailure(ManageProblem.DENIED, msg)
        // The router answers a route it does not know with a bare "not found"; a known route says what is missing.
        status == 404 && (msg == null || msg.equals("not found", ignoreCase = true)) -> ManageFailure(ManageProblem.OLD_HOST, msg)
        else -> ManageFailure(ManageProblem.REFUSED, msg)
    }
}

/* ---------------- models and providers ---------------- */

data class HostModel(
    val id: String,
    /** ok | failed | unknown (never tried). */
    val status: String,
    val statusDetail: String?,
    val active: Boolean,
    val contextTokens: Long?,
    val contextOrigin: String?,
    val maxOutputTokens: Long?,
    val thinkingLevels: List<String>,
    val thinking: String?,
)

data class HostProvider(
    val name: String,
    val label: String,
    val type: String,
    val baseUrl: String,
    val keyless: Boolean,
    /** Where the key is: vault (saved on the host), env (an environment variable there) or none. Never the key. */
    val key: String,
    val active: Boolean,
    val models: List<HostModel>,
)

/** One work budget: 0 in any field means that limit is off. */
data class HostBudget(val maxTurns: Int, val maxMinutes: Int, val maxModelCalls: Int)

/** Settings -> Agent of one host, exactly as GET /api/manage/settings answers it. */
data class HostAgentSettings(
    val autoIntent: Boolean, val defaultMode: String, val shellApproval: String, val privacy: String,
    val approvalTimeoutMin: Int, val otherChats: String, val cheapModel: String,
    val browser: Boolean, val desktop: Boolean, val webSearch: Boolean, val webFetch: Boolean,
    val verifyCommand: String, val allowPublish: Boolean,
    val swarmTasks: Int, val swarmParallel: Int, val swarmCalls: Int, val swarmCostUsd: Double?,
    val updatesCheck: Boolean, val updatesChannel: String,
    val task: HostBudget, val goal: HostBudget,
    val contextWindow: Long?, val contextReserve: Long,
)

data class HostPreset(val name: String, val label: String, val type: String, val baseUrl: String, val keyless: Boolean, val note: String, val added: Boolean)

data class HostProviders(val activeName: String, val activeModel: String, val providers: List<HostProvider>, val presets: List<HostPreset>, val found: Int?)


/* ---------------- workspaces, team/guests, scheduling ---------------- */

/** One workspace of a host: a named group of chats with shared instructions and, if set, a folder. */
data class HostWorkspace(
    val id: String, val name: String, val instructions: String, val folder: String,
    val sessions: Int, val createdAt: String, val updatedAt: String,
)

/**
 * What a guest may do, exactly as the host stores it. [maxModelCalls]/[maxCostUsd] null = no cap;
 * [expiresAt] null = access does not end by itself. The host enforces every field; the app only edits.
 */
data class HostGrant(
    val preset: String,
    val watch: Boolean, val sendShared: Boolean, val ownSession: Boolean,
    val modelPolicy: String, val allowedModels: List<String>,
    val mode: String, val canChangeMode: Boolean, val canInterrupt: Boolean,
    val maxModelCalls: Int?, val maxCostUsd: Double?, val expiresAt: String?,
)

/** The host's three presets (src/server/access.ts), used only to prefill the invite form. */
fun presetGrant(preset: String): HostGrant = when (preset) {
    "viewer" -> HostGrant("viewer", true, false, false, "locked", emptyList(), "plan", false, false, null, null, null)
    "participant" -> HostGrant("participant", true, true, false, "locked", emptyList(), "plan", false, false, null, null, null)
    else -> HostGrant("collaborator", true, true, true, "locked", emptyList(), "plan", false, false, null, null, null)
}

/**
 * Only the fields that differ from the preset, so the host keeps the preset's name. A cap emptied in
 * the form is sent as null (clear it): leaving it out would silently keep the old cap.
 */
fun grantOverrides(base: HostGrant, next: HostGrant): JSONObject {
    val out = JSONObject()
    if (next.watch != base.watch) out.put("watch", next.watch)
    if (next.sendShared != base.sendShared) out.put("sendShared", next.sendShared)
    if (next.ownSession != base.ownSession) out.put("ownSession", next.ownSession)
    if (next.modelPolicy != base.modelPolicy) out.put("modelPolicy", next.modelPolicy)
    if (next.allowedModels != base.allowedModels) out.put("allowedModels", JSONArray(next.allowedModels))
    if (next.mode != base.mode) out.put("mode", next.mode)
    if (next.canChangeMode != base.canChangeMode) out.put("canChangeMode", next.canChangeMode)
    if (next.canInterrupt != base.canInterrupt) out.put("canInterrupt", next.canInterrupt)
    if (next.maxModelCalls != base.maxModelCalls) out.put("maxModelCalls", next.maxModelCalls ?: JSONObject.NULL)
    if (next.maxCostUsd != base.maxCostUsd) out.put("maxCostUsd", next.maxCostUsd ?: JSONObject.NULL)
    if (next.expiresAt != base.expiresAt) out.put("expiresAt", next.expiresAt ?: JSONObject.NULL)
    return out
}

/** The whole grant, for editing a guest. Caps are always sent (null = no cap) so emptying one clears it. */
fun grantJson(g: HostGrant): JSONObject = JSONObject()
    .put("preset", g.preset)
    .put("watch", g.watch).put("sendShared", g.sendShared).put("ownSession", g.ownSession)
    .put("modelPolicy", g.modelPolicy).put("allowedModels", JSONArray(g.allowedModels))
    .put("mode", g.mode).put("canChangeMode", g.canChangeMode && g.mode == "build").put("canInterrupt", g.canInterrupt)
    .put("maxModelCalls", g.maxModelCalls ?: JSONObject.NULL)
    .put("maxCostUsd", g.maxCostUsd ?: JSONObject.NULL)
    .put("expiresAt", g.expiresAt ?: JSONObject.NULL)

/**
 * Why this grant must not be saved yet ("calls", "cost" or "models"), or null. A cap of 0 is refused
 * here and on the host: it must never be read as "no limit". Empty means no limit.
 */
fun grantProblem(g: HostGrant): String? = when {
    g.maxModelCalls != null && g.maxModelCalls < 1 -> "calls"
    g.maxCostUsd != null && !(g.maxCostUsd > 0) -> "cost"
    g.modelPolicy == "list" && g.allowedModels.isEmpty() -> "models"
    else -> null
}

data class HostGuest(
    val id: String, val name: String, val grant: HostGrant,
    val createdAt: String, val lastSeenAt: String,
    val sessions: Int, val running: Int, val modelCalls: Int, val costUsd: Double?,
)

data class HostInvite(
    val id: String, val label: String, val grant: HostGrant,
    val expiresAt: String, val uses: Int, val maxUses: Int,
)

/** The Team screen: guests with what they used, open invites, and the models a grant may name. */
data class HostTeam(val guests: List<HostGuest>, val invites: List<HostInvite>, val currentModel: String, val models: List<String>)

/** A new invite, shown once: the link, its QR as rows of 1/0 from the host, and the grant it carries. */
data class HostCreatedInvite(val id: String, val expiresAt: String, val link: String, val qr: List<String>, val grant: HostGrant)

data class HostJob(
    val id: String, val name: String, val spec: String, val prompt: String, val cwd: String,
    val mode: String, val paused: Boolean, val running: Boolean,
    val createdAt: String, val nextAt: String,
    val lastStartedAt: String?, val lastFinishedAt: String?, val lastStatus: String?, val lastNote: String?,
)

/** The Scheduling screen of one host: on/off, its limits, and every job. */
data class HostSchedule(
    val enabled: Boolean, val maxJobs: Int, val maxRunMinutes: Int, val minIntervalMinutes: Int,
    val canRun: Boolean, val jobs: List<HostJob>,
)

/** Pure JSON → data, tested on the computer against the host's real answers. */
object ManageParse {
    private fun JSONObject.str(k: String): String = optString(k, "").takeUnless { isNull(k) } ?: ""
    private fun JSONObject.strOrNull(k: String): String? = if (has(k) && !isNull(k)) optString(k).ifBlank { null } else null
    private fun JSONObject.longOrNull(k: String): Long? = if (has(k) && !isNull(k)) optLong(k).takeIf { it > 0 } else null
    private fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
    private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else (0 until length()).mapNotNull { optString(it).ifBlank { null } }

    fun providers(o: JSONObject): HostProviders {
        val active = o.optJSONObject("active") ?: JSONObject()
        return HostProviders(
            activeName = active.str("name"),
            activeModel = active.str("model"),
            providers = o.optJSONArray("providers").objects().map { p ->
                HostProvider(
                    name = p.str("name"),
                    label = p.str("label").ifBlank { p.str("name") },
                    type = p.str("type"),
                    baseUrl = p.str("baseUrl"),
                    keyless = p.optBoolean("keyless"),
                    key = p.str("key").ifBlank { "none" },
                    active = p.optBoolean("active"),
                    models = p.optJSONArray("models").objects().map { m ->
                        val t = m.optJSONObject("thinking")
                        HostModel(
                            id = m.str("id"),
                            status = m.str("status").ifBlank { "unknown" },
                            statusDetail = m.strOrNull("statusDetail"),
                            active = m.optBoolean("active"),
                            contextTokens = m.longOrNull("contextTokens"),
                            contextOrigin = m.strOrNull("contextOrigin"),
                            maxOutputTokens = m.longOrNull("maxOutputTokens"),
                            thinkingLevels = t?.optJSONArray("levels").strings(),
                            thinking = t?.strOrNull("level"),
                        )
                    },
                )
            },
            presets = o.optJSONArray("presets").objects().map { p ->
                HostPreset(p.str("name"), p.str("label").ifBlank { p.str("name") }, p.str("type"), p.str("baseUrl"), p.optBoolean("keyless"), p.str("note"), p.optBoolean("added"))
            },
            found = if (o.has("found")) o.optInt("found") else null,
        )
    }

    /** Settings -> Agent on the host (GET /api/manage/settings), the same state the browser panel edits. */
    fun agentSettings(o: JSONObject): HostAgentSettings {
        val a = o.optJSONObject("agent") ?: JSONObject()
        val ws = a.optJSONObject("webSearch") ?: JSONObject()
        val sw = o.optJSONObject("swarm") ?: JSONObject()
        val up = o.optJSONObject("updates") ?: JSONObject()
        val bg = o.optJSONObject("budgets") ?: JSONObject()
        val cx = o.optJSONObject("context") ?: JSONObject()
        fun budget(k: String): HostBudget {
            val b = bg.optJSONObject(k) ?: JSONObject()
            return HostBudget(b.optInt("maxTurns"), b.optInt("maxMinutes"), b.optInt("maxModelCalls"))
        }
        return HostAgentSettings(
            autoIntent = a.optBoolean("autoIntent"),
            defaultMode = a.str("defaultMode").ifBlank { "build" },
            shellApproval = a.str("shellApproval").ifBlank { "risky" },
            privacy = a.str("privacy").ifBlank { "ask" },
            approvalTimeoutMin = if (a.has("approvalTimeoutMin")) a.optInt("approvalTimeoutMin") else 15,
            otherChats = a.str("otherChats").ifBlank { "off" },
            cheapModel = a.str("cheapModel"),
            browser = a.optBoolean("browser"),
            desktop = a.optBoolean("desktop"),
            webSearch = ws.optBoolean("enabled"),
            webFetch = ws.optBoolean("fetch"),
            verifyCommand = o.str("defaultVerifyCommand"),
            allowPublish = o.optBoolean("allowPublish"),
            swarmTasks = sw.optInt("maxTasks", 1),
            swarmParallel = sw.optInt("maxParallel", 1),
            swarmCalls = sw.optInt("maxModelCalls"),
            swarmCostUsd = if (sw.has("maxCostUsd") && !sw.isNull("maxCostUsd")) sw.optDouble("maxCostUsd").takeIf { it > 0 } else null,
            updatesCheck = up.optBoolean("check"),
            updatesChannel = up.str("channel").ifBlank { "stable" },
            task = budget("task"),
            goal = budget("goal"),
            contextWindow = cx.longOrNull("windowTokens"),
            contextReserve = cx.optLong("maxOutputTokens"),
        )
    }


    private fun JSONObject.doubleOrNull(k: String): Double? = if (has(k) && !isNull(k)) optDouble(k).takeIf { !it.isNaN() } else null
    private fun JSONObject.intOrNull(k: String): Int? = if (has(k) && !isNull(k)) optInt(k) else null

    fun workspace(o: JSONObject): HostWorkspace = HostWorkspace(
        id = o.str("id"), name = o.str("name"), instructions = o.str("instructions"), folder = o.str("folder"),
        sessions = o.optInt("sessions"), createdAt = o.str("createdAt"), updatedAt = o.str("updatedAt"),
    )

    fun workspaces(a: JSONArray): List<HostWorkspace> = a.objects().map { workspace(it) }.filter { it.id.isNotBlank() }

    fun grant(o: JSONObject?): HostGrant {
        val g = o ?: JSONObject()
        return HostGrant(
            preset = g.str("preset").ifBlank { "custom" },
            watch = g.optBoolean("watch"), sendShared = g.optBoolean("sendShared"), ownSession = g.optBoolean("ownSession"),
            modelPolicy = g.str("modelPolicy").ifBlank { "locked" },
            allowedModels = g.optJSONArray("allowedModels").strings(),
            mode = g.str("mode").ifBlank { "plan" },
            canChangeMode = g.optBoolean("canChangeMode"), canInterrupt = g.optBoolean("canInterrupt"),
            maxModelCalls = g.intOrNull("maxModelCalls"), maxCostUsd = g.doubleOrNull("maxCostUsd"),
            expiresAt = g.strOrNull("expiresAt"),
        )
    }

    /**
     * Team from its three answers: the overview (usage per guest), the guest records (their grants) and
     * the invites, plus the model list a grant may name. Revoked guests and spent/expired invites are
     * not shown, as in the browser. A guest the overview has not caught up with still shows, with zeros.
     */
    fun team(overview: JSONObject, guests: JSONArray, invites: JSONArray, models: JSONObject?, nowMs: Long = System.currentTimeMillis()): HostTeam {
        val usage = overview.optJSONArray("guests").objects().associateBy { it.str("id") }
        val rows = guests.objects().filter { !it.optBoolean("revoked") }.map { r ->
            val u = usage[r.str("id")]
            HostGuest(
                id = r.str("id"), name = r.str("name"), grant = grant(r.optJSONObject("grant")),
                createdAt = r.str("createdAt"), lastSeenAt = r.str("lastSeenAt"),
                sessions = u?.optInt("sessions") ?: 0, running = u?.optInt("running") ?: 0,
                modelCalls = u?.optInt("modelCalls") ?: 0, costUsd = u?.doubleOrNull("costUsd"),
            )
        }.filter { it.id.isNotBlank() }
        val open = invites.objects()
            .filter { !it.optBoolean("revoked") && it.optInt("uses") < it.optInt("maxUses", 1) }
            .filter { runCatching { java.time.Instant.parse(it.str("expiresAt")).toEpochMilli() > nowMs }.getOrDefault(false) }
            .map { HostInvite(it.str("id"), it.str("label"), grant(it.optJSONObject("grant")), it.str("expiresAt"), it.optInt("uses"), it.optInt("maxUses", 1)) }
            .filter { it.id.isNotBlank() }
        val allowed = models?.optJSONArray("allowed").strings()
        return HostTeam(rows, open, models?.str("current").orEmpty(), allowed)
    }

    fun createdInvite(o: JSONObject): HostCreatedInvite = HostCreatedInvite(
        id = o.str("id"), expiresAt = o.str("expiresAt"), link = o.str("link"),
        qr = o.optJSONArray("qr").strings(), grant = grant(o.optJSONObject("grant")),
    )

    fun schedule(o: JSONObject): HostSchedule = HostSchedule(
        enabled = o.optBoolean("enabled"),
        maxJobs = o.optInt("maxJobs", 10), maxRunMinutes = o.optInt("maxRunMinutes", 20),
        minIntervalMinutes = o.optInt("minIntervalMinutes", 5),
        canRun = o.optBoolean("canRun", true),
        jobs = o.optJSONArray("jobs").objects().map { j ->
            HostJob(
                id = j.str("id"), name = j.str("name"), spec = j.str("spec"), prompt = j.str("prompt"), cwd = j.str("cwd"),
                mode = j.str("mode").ifBlank { "plan" }, paused = j.optBoolean("paused"), running = j.optBoolean("running"),
                createdAt = j.str("createdAt"), nextAt = j.str("nextAt"),
                lastStartedAt = j.strOrNull("lastStartedAt"), lastFinishedAt = j.strOrNull("lastFinishedAt"),
                lastStatus = j.strOrNull("lastStatus"), lastNote = j.strOrNull("lastNote"),
            )
        }.filter { it.id.isNotBlank() },
    )

    /** The cheap model from GET /api/manage/settings (`agent.cheapModel`; empty = none). */
    fun cheapModel(o: JSONObject): String = o.optJSONObject("agent")?.optString("cheapModel", "").orEmpty()
}

/**
 * The settings of one VARA host (`/api/manage/…`, plus the owner's `/api/workspaces` and `/api/admin`), the same routes the browser uses. [call] is the
 * computer's signed client or the Linux link; both return the body text or throw with the host's message.
 * Keys only ever travel to the host: no call here returns one.
 */
class ManageApi(val target: HostTarget, private val call: (method: String, path: String, body: JSONObject?) -> String) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
    private fun obj(method: String, path: String, body: JSONObject? = null): JSONObject = JSONObject(call(method, "/api/manage$path", body))
    /** The host routes outside /api/manage (workspaces, team): same owner check, same refusals. */
    private fun rawObj(method: String, path: String, body: JSONObject? = null): JSONObject = JSONObject(call(method, path, body))
    private fun rawArr(method: String, path: String): JSONArray = JSONArray(call(method, path, null))
    private fun prov(method: String, path: String, body: JSONObject? = null): HostProviders = ManageParse.providers(obj(method, path, body))

    fun providers(): HostProviders = prov("GET", "/providers")
    fun addPreset(preset: String, apiKey: String?): HostProviders = prov("POST", "/providers", JSONObject().put("preset", preset).apply { if (!apiKey.isNullOrBlank()) put("apiKey", apiKey) })
    fun addCustom(name: String, type: String, baseUrl: String, keyless: Boolean, apiKey: String?): HostProviders =
        prov("POST", "/providers", JSONObject().put("custom", JSONObject().put("name", name).put("type", type).put("baseUrl", baseUrl).put("keyless", keyless)).apply { if (!apiKey.isNullOrBlank()) put("apiKey", apiKey) })
    fun setKey(provider: String, apiKey: String): HostProviders = prov("PUT", "/providers/${enc(provider)}/key", JSONObject().put("apiKey", apiKey))
    fun deleteKey(provider: String): HostProviders = prov("DELETE", "/providers/${enc(provider)}/key")
    fun removeProvider(provider: String): HostProviders = prov("DELETE", "/providers/${enc(provider)}")
    /** Ask the provider for its model list; `found` says how many it returned. */
    fun refresh(provider: String): HostProviders = prov("POST", "/providers/${enc(provider)}/refresh", JSONObject())
    /** A real tiny request per model ([model] null = all of them, a few at a time). */
    fun test(provider: String, model: String?): HostProviders = prov("POST", "/providers/${enc(provider)}/test", JSONObject().apply { if (model != null) put("model", model) })
    /** The provider (and model) new sessions use. */
    fun activate(provider: String, model: String?): HostProviders = prov("POST", "/providers/activate", JSONObject().put("name", provider).apply { if (model != null) put("model", model) })
    fun addModel(provider: String, id: String): HostProviders = prov("POST", "/providers/${enc(provider)}/model", JSONObject().put("action", "add").put("id", id))
    fun removeModel(provider: String, id: String): HostProviders = prov("POST", "/providers/${enc(provider)}/model", JSONObject().put("action", "remove").put("id", id))
    fun thinking(provider: String, id: String, level: String): HostProviders = prov("POST", "/providers/${enc(provider)}/model", JSONObject().put("action", "thinking").put("id", id).put("level", level))
    /** Context window and longest answer, in tokens; null clears the override. */
    fun context(provider: String, id: String, window: Long?, maxOutput: Long?): HostProviders =
        prov("POST", "/providers/${enc(provider)}/model", JSONObject().put("action", "context").put("id", id).put("contextWindow", window ?: JSONObject.NULL).put("maxOutputTokens", maxOutput ?: JSONObject.NULL))

    fun agentSettings(): HostAgentSettings = ManageParse.agentSettings(obj("GET", "/settings"))
    /** One partial change, the same PATCH body the browser sends; the host checks it and answers the whole state. */
    fun patchAgentSettings(body: JSONObject): HostAgentSettings = ManageParse.agentSettings(obj("PATCH", "/settings", body))

    fun cheapModel(): String = ManageParse.cheapModel(obj("GET", "/settings"))
    /** The model sub-tasks and summaries use ("" = the main model). */
    fun setCheapModel(id: String): String = ManageParse.cheapModel(obj("PATCH", "/settings", JSONObject().put("agent", JSONObject().put("cheapModel", id))))

    /* ---------------- workspaces (owner): /api/workspaces, the browser picker's routes ---------------- */

    fun workspaces(): List<HostWorkspace> = ManageParse.workspaces(rawArr("GET", "/api/workspaces"))
    fun createWorkspace(name: String, instructions: String, folder: String): HostWorkspace =
        ManageParse.workspace(rawObj("POST", "/api/workspaces", JSONObject().put("name", name).put("instructions", instructions).put("folder", folder)))
    fun updateWorkspace(id: String, name: String, instructions: String, folder: String): HostWorkspace =
        ManageParse.workspace(rawObj("PATCH", "/api/workspaces/${enc(id)}", JSONObject().put("name", name).put("instructions", instructions).put("folder", folder)))
    /** Deleting a workspace keeps its chats; they belong to none again. */
    fun deleteWorkspace(id: String) { call("DELETE", "/api/workspaces/${enc(id)}", null) } // the host answers a bare `true`

    /* ---------------- team and guests (owner): /api/admin, the browser Team page's routes ---------------- */

    fun team(): HostTeam {
        val overview = rawObj("GET", "/api/admin/overview")
        val guests = rawArr("GET", "/api/admin/guests")
        val invites = rawArr("GET", "/api/admin/invites")
        // The models a grant may name; if that one call fails the rest of the screen still works.
        val models = runCatching { rawObj("GET", "/api/models") }.getOrNull()
        return ManageParse.team(overview, guests, invites, models)
    }

    /** A new invite link, shown once. [grant] is only what differs from the preset (see [grantOverrides]). */
    fun createInvite(preset: String, label: String, ttlMinutes: Int, maxUses: Int, grant: JSONObject): HostCreatedInvite =
        ManageParse.createdInvite(rawObj("POST", "/api/admin/invites", JSONObject().put("preset", preset).put("label", label).put("ttlMinutes", ttlMinutes).put("maxUses", maxUses).put("grant", grant)))

    fun revokeInvite(id: String) { rawObj("DELETE", "/api/admin/invites/${enc(id)}") }

    /** Change what a guest may do; it applies from their very next request. */
    fun updateGuest(id: String, grant: HostGrant): HostGrant =
        ManageParse.grant(rawObj("PATCH", "/api/admin/guests/${enc(id)}", JSONObject().put("grant", grantJson(grant))))

    /** Revoke a guest: their agents stop at once and their token stops working. */
    fun revokeGuest(id: String) { rawObj("DELETE", "/api/admin/guests/${enc(id)}") }

    /* ---------------- scheduling (owner): /api/manage/schedule ---------------- */

    fun schedule(): HostSchedule = ManageParse.schedule(obj("GET", "/schedule"))
    fun patchSchedule(body: JSONObject): HostSchedule = ManageParse.schedule(obj("PATCH", "/schedule", body))
    fun addJob(name: String, spec: String, prompt: String, cwd: String, mode: String): HostSchedule =
        ManageParse.schedule(obj("POST", "/schedule/jobs", JSONObject().put("name", name).put("spec", spec).put("prompt", prompt).put("cwd", cwd).put("mode", mode)))
    fun updateJob(id: String, body: JSONObject): HostSchedule = ManageParse.schedule(obj("PATCH", "/schedule/jobs/${enc(id)}", body))
    fun removeJob(id: String): HostSchedule = ManageParse.schedule(obj("DELETE", "/schedule/jobs/${enc(id)}"))
    /** Start the job now, in the background on that host; the answer shows it as running. */
    fun runJob(id: String): HostSchedule = ManageParse.schedule(obj("POST", "/schedule/jobs/${enc(id)}/run", JSONObject()))
    fun jobLog(id: String): String = obj("GET", "/schedule/jobs/${enc(id)}/log").optString("log", "")
}
