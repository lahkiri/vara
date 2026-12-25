package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.linux.LinuxLink
import io.github.lahkiri.vara.mobile.ui.HostPermissions
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder

/** What the settings screens change: the paired computer, the VARA inside this phone's Linux, or this phone's own sessions (models only). */
enum class HostTarget { COMPUTER, LINUX, PHONE }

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
    /** The kind of [statusDetail] when the check failed (core/problem.ts). */
    val problem: String? = null,
    /** False: it answers with something else than words (vectors, speech, pictures). */
    val chat: Boolean = true,
    /** Dollars per million tokens, in and out. Null: nobody said it, and the cost is shown as unknown. */
    val price: Pair<Double, Double>? = null,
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
    val updatesCheck: Boolean, val updatesChannel: String, val updatesIntervalMinutes: Int,
    val task: HostBudget, val goal: HostBudget,
    val contextWindow: Long?, val contextReserve: Long,
    /** The largest team this host carries (4 and 3 on hosts that do not say). */
    val swarmMostTasks: Int = 4, val swarmMostParallel: Int = 3,
    /** With [otherChats]: their files too, to read. */
    val otherFiles: Boolean = false,
    /** Every new session gets a folder of its own. Null on hosts that do not know it. */
    val ownFolder: Boolean? = null,
)

data class HostPreset(val name: String, val label: String, val type: String, val baseUrl: String, val keyless: Boolean, val note: String, val added: Boolean)

/* ---------------- skills, proposals and MCP servers ---------------- */

/** One sign of hidden orders in a skill's text (the host's scan): hidden | override | sends | private. */
data class HostScanWarning(val code: String, val detail: String?)

/** One skill of a host, exactly as GET /api/manage/skills answers it. No delete route exists: off is the removal. */
data class HostSkill(
    val name: String,
    val description: String,
    /** builtin | user | project. */
    val source: String,
    val enabled: Boolean,
    val body: String,
    /** False for a built-in: view only, override it with a skill of the same name. */
    val editable: Boolean,
    val warnings: List<HostScanWarning>,
)

/** A skill the agent proposed: nothing is installed until the owner approves it. */
data class HostProposal(
    val id: String,
    val name: String,
    /** user | project. */
    val scope: String,
    val description: String,
    val reason: String,
    val body: String,
    /** none | builtin | user | project: what approving would replace. */
    val replaces: String,
    val cwd: String,
    val createdAt: String,
    val warnings: List<HostScanWarning>,
)

data class HostMcpTool(val name: String, val description: String, val readOnly: Boolean)

/** One MCP server of a host, exactly as GET /api/manage/mcp answers it. Never a key or a token. */
data class HostMcpServer(
    val name: String,
    /** disabled | connecting | ready | error. */
    val status: String,
    val tools: Int,
    val error: String,
    /** Refused for want of a key or a sign-in. */
    val needsAuth: Boolean,
    /** none | key | oauth. */
    val auth: String,
    /** Where its key goes (Authorization, X-API-Key…), when it has one. */
    val keyHeader: String?,
    val enabled: Boolean,
    /** remote | local. */
    val kind: String,
    /** The URL, or the command line it runs. */
    val target: String,
    val toolList: List<HostMcpTool>,
    /** Added by a connector: changed under Connectors, not here. */
    val connector: Boolean,
    /** The kind of [error] (core/problem.ts), on hosts that name it. */
    val problem: String? = null,
)

data class HostMcpPreset(val name: String, val label: String, val note: String, val added: Boolean)

data class HostMcp(val servers: List<HostMcpServer>, val presets: List<HostMcpPreset>)

/** A browser sign-in the host started: the address to open, and where the browser lands after approving. No token. */
data class HostLoginStart(val authUrl: String, val redirectUri: String)

/** none | pending | done | error. */
data class HostLoginStatus(val state: String, val error: String, val redirectUri: String?, val code: String? = null)
/* ---------------- connectors ---------------- */

/** One secret a connector needs. [stored] says the vault already has it; the value itself never comes back. */
data class HostConnectorSecret(val name: String, val label: String, val help: String, val stored: Boolean)

/** Browser sign-in state of a connector. Never holds a token. */
data class HostConnectorOAuth(
    /** dynamic (the service registers VARA itself) | registered (the owner creates an OAuth app first). */
    val client: String,
    val signedIn: Boolean,
    val canRefresh: Boolean,
    val expiresAt: Long?,
    /** A sign-in in progress on the host: pending | done | error, or null. */
    val loginState: String?,
    val loginError: String,
)

data class HostConnector(
    val id: String,
    val name: String,
    /** code | knowledge | ops | data | web | files */
    val category: String,
    val description: String,
    /** What was verified about this connector, and when (the host's own honesty note). */
    val checked: String,
    val secrets: List<HostConnectorSecret>,
    val added: Boolean,
    val enabled: Boolean,
    /** disabled | connecting | ready | error, or null when not added. */
    val status: String?,
    val tools: Int,
    val error: String,
    val oauth: HostConnectorOAuth?,
    /** The kind of [error] (core/problem.ts), on hosts that name it. */
    val problem: String? = null,
)


/* ---------------- messaging gateways ---------------- */

/** Text the host sends in both languages; the screen shows the person's. */
data class HostWords(val en: String, val ar: String) {
    fun pick(ar: Boolean): String = if (ar) this.ar.ifBlank { en } else en.ifBlank { this.ar }
}

/** One value a gateway needs (a bot token…). [stored] says the vault has it; never its value. */
data class HostGatewayField(val name: String, val label: HostWords, val help: HostWords, val stored: Boolean)

data class HostGateway(
    val id: String,
    val name: String,
    val intro: HostWords,
    val steps: List<HostWords>,
    val fields: List<HostGatewayField>,
    val enabled: Boolean,
    val running: Boolean,
    val paired: Boolean,
    /** A one-time pairing code waiting to be sent to the bot, and when it stops working (epoch ms). */
    val pairingCode: String?,
    val pairingExpiresAt: Long?,
    /** The bot's own name once its token checked out. */
    val bot: String?,
)

data class HostGateways(val providers: List<HostGateway>)

/* ---------------- memory ---------------- */

/** One file of notes, exactly as it is on disk (one note per entry). */
data class HostMemoryFile(val file: String, val notes: List<String>)

data class HostMemory(
    val enabled: Boolean,
    /** ask | auto | off */
    val agentWrites: String,
    val maxTokens: Int,
    val user: HostMemoryFile,
    val project: HostMemoryFile,
    /** One chat's own notes; only when that chat was asked for. */
    val session: HostMemoryFile?,
)

data class HostProviders(val activeName: String, val activeModel: String, val providers: List<HostProvider>, val presets: List<HostPreset>, val found: Int?, val proven: HostProven? = null)

/** The provider just added answered: with which model, and what still stands in the way (core/problem.ts). */
data class HostProven(val model: String?, val note: String?)

/** A provider as the form has it. [preset] or an address of its own; the key goes to the host only. */
data class NewProvider(val preset: String?, val name: String, val type: String = "openai", val baseUrl: String = "", val keyless: Boolean = false, val key: String? = null, val model: String? = null)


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

/** One way people reach a host. [state]: on, opening, off, failed or unavailable. [fixed]: the host was started with it. */
data class HostWay(val state: String, val url: String? = null, val expiresAt: String? = null, val checked: Boolean = false, val fixed: Boolean = false, val error: String? = null, val code: String? = null, /** The relay slows free links to minutes per page. */ val slow: Boolean = false, /** About how many MB are fetched before a link can open. */ val needsMb: Int = 0, /** Bytes fetched so far and in all, while that runs. */ val fetched: Pair<Long, Long>? = null) {
    val on: Boolean get() = state == "on"
}

/** How people reach a host now: on its own network, and from anywhere through a temporary link (src/server/reach.ts). */
data class HostReach(val lan: HostWay, val anywhere: HostWay) {
    fun of(where: String): HostWay = if (where == "public") anywhere else lan
}

/** The temporary link did not open; [code] is the kind the host named. */
class ReachFailed(message: String, val code: String) : IllegalStateException(message)

/** One thing a VARA is connected to (src/core/connections.ts). [places]: opened repositories with read or write; null where a service has none. */
data class HostConnection(
    val id: String, val name: String, val account: String?, val host: String, val state: String, val rules: Map<String, String>,
    val tools: Map<String, Int>, val places: List<Pair<String, String>>?, val lastUsed: String?,
)
data class HostSharing(val matters: Map<String, String>, val all: List<String>, val personal: List<String>)
/** One line of the record (src/security/audit.ts). */
data class HostAuditLine(val seq: Long, val at: String, val who: String, val what: String, val text: String, val to: String?, val result: String?)

/** The Team screen: guests with what they used, open invites, the models a grant may name, and how people get in (null: an older host). */
data class HostTeam(val guests: List<HostGuest>, val invites: List<HostInvite>, val currentModel: String, val models: List<String>, val reach: HostReach? = null)

/** A new invite, shown once: the link, its QR as rows of 1/0 from the host, and the grant it carries. */
data class HostCreatedInvite(val id: String, val expiresAt: String, val link: String, val qr: List<String>, val grant: HostGrant, /** lan or public; null: an older host. */ val via: String? = null, /** The host reached itself through the public link. */ val checked: Boolean = false, val slow: Boolean = false)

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

/* ---------------- what the owner allowed for good ---------------- */

/** A folder whose own instructions, skills and memory the owner trusted. `current` false: its files changed since. */
data class HostTrustedFolder(val path: String, val files: List<String>, val at: String, val current: Boolean)

/** A remembered approval choice: [effect] allow|deny, [scope] folder|all, [kind] exact|prefix|action. */
data class RememberedRule(val id: String, val action: String, val effect: String, val scope: String, val duration: String, val kind: String, val pattern: String, val folder: String?, val expiresAt: String?)

/* ---------------- your agents and modes, the limit, the computer ---------------- */

/** An agent of the owner's, called with @Name. [work] = it may change files. */
data class HostOwnAgent(val name: String, val work: Boolean, val instructions: String, val color: String, val description: String)

/** A named restriction of plan or build. */
data class HostMode(val name: String, val description: String, val base: String, val allowTools: List<String>, val denyTools: List<String>, val allowCommands: List<String>, val denyCommands: List<String>)

/** The owner's limit over every session (GET /api/manage/cost), and the month so far. */
data class HostLimits(
    val unit: String, val amount: Double, val window: String, val hours: Int, val stop: Boolean, val autoEco: Boolean, val ecoAt: Int,
    val smartRead: Boolean, val summarize: Boolean, val spent: Double, val forecast: Double?,
)

/** One thing VARA leans on there: node | git | rg | keys | browser. */
data class HostHealth(val key: String, val ok: Boolean, val value: String)

/** Pure JSON → data, tested on the computer against the host's real answers. */
object ManageParse {
    /** Settings → Permissions: allow, ask or never for each kind of action, and the preset the rules match. */
    fun permissions(o: JSONObject): HostPermissions {
        val r = o.optJSONObject("rules") ?: JSONObject()
        return HostPermissions(r.keys().asSequence().associateWith { r.optString(it) }, o.optString("preset").ifEmpty { "custom" })
    }

    fun agents(a: JSONArray): List<HostOwnAgent> = a.objects().map { HostOwnAgent(it.str("name"), it.str("kind") == "work", it.str("instructions"), it.str("color"), it.str("description")) }

    fun modes(a: JSONArray): List<HostMode> = a.objects().map {
        HostMode(it.str("name"), it.str("description"), it.str("base").ifBlank { "build" }, it.optJSONArray("allowTools").strings(), it.optJSONArray("denyTools").strings(), it.optJSONArray("allowCommands").strings(), it.optJSONArray("denyCommands").strings())
    }

    fun limits(o: JSONObject): HostLimits {
        val l = o.optJSONObject("limits") ?: JSONObject()
        val c = o.optJSONObject("context") ?: JSONObject()
        val m = o.optJSONObject("month") ?: JSONObject()
        val w = l.optJSONObject("window") ?: JSONObject()
        return HostLimits(
            l.str("unit").ifBlank { "none" }, l.optDouble("amount", 0.0), w.str("kind").ifBlank { "month" }, w.optInt("hours"), l.optBoolean("stop"), l.optBoolean("autoEco"), l.optInt("ecoAt"),
            c.optBoolean("smartRead"), c.optBoolean("summarize"), m.optDouble("spent", 0.0), if (m.isNull("forecast") || !m.has("forecast")) null else m.optDouble("forecast"),
        )
    }

    fun health(a: JSONArray): List<HostHealth> = a.objects().map { HostHealth(it.str("key"), it.optBoolean("ok"), it.str("value")) }

    fun trustedFolders(o: JSONObject): List<HostTrustedFolder> = o.optJSONArray("folders").objects().map {
        HostTrustedFolder(it.str("path"), it.optJSONArray("files").strings(), it.str("at"), it.optBoolean("current", true))
    }

    fun rule(r: JSONObject): RememberedRule = RememberedRule(r.str("id"), r.str("action"), r.str("effect"), r.str("scope"), r.str("duration"), r.str("kind"), r.str("pattern"), r.strOrNull("folder"), r.strOrNull("expiresAt"))
    fun rules(o: JSONObject): List<RememberedRule> = o.optJSONArray("rules").objects().map(::rule)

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
                            // The host says "fail"; the screens say what they always did.
                            status = when (val v = m.str("status")) { "fail" -> "failed"; "" -> "unknown"; else -> v },
                            statusDetail = m.strOrNull("statusDetail"),
                            active = m.optBoolean("active"),
                            contextTokens = m.longOrNull("contextTokens"),
                            contextOrigin = m.strOrNull("contextOrigin"),
                            maxOutputTokens = m.longOrNull("maxOutputTokens"),
                            thinkingLevels = t?.optJSONArray("levels").strings(),
                            thinking = t?.strOrNull("level"),
                            problem = m.strOrNull("problem"),
                            chat = m.optBoolean("chat", true),
                            price = m.optJSONObject("price")?.let { it.optDouble("input") to it.optDouble("output") }?.takeIf { !it.first.isNaN() && !it.second.isNaN() },
                        )
                    },
                )
            },
            // A plan one signs in to on the computer's own page: there is no key to type here.
            presets = o.optJSONArray("presets").objects().filter { it.str("signIn") != "chatgpt" }.map { p ->
                HostPreset(p.str("name"), p.str("label").ifBlank { p.str("name") }, p.str("type"), p.str("baseUrl"), p.optBoolean("keyless"), p.str("note"), p.optBoolean("added"))
            },
            found = if (o.has("found")) o.optInt("found") else null,
            proven = o.optJSONObject("proven")?.let { HostProven(it.strOrNull("model"), it.strOrNull("note")) },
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
            otherFiles = a.optBoolean("otherFiles"),
            ownFolder = if (a.has("ownFolder")) a.optBoolean("ownFolder") else null,
            browser = a.optBoolean("browser"),
            desktop = a.optBoolean("desktop"),
            webSearch = ws.optBoolean("enabled"),
            webFetch = ws.optBoolean("fetch"),
            verifyCommand = o.str("defaultVerifyCommand"),
            allowPublish = o.optBoolean("allowPublish"),
            swarmTasks = sw.optInt("maxTasks", 1),
            swarmParallel = sw.optInt("maxParallel", 1),
            swarmMostTasks = sw.optJSONObject("most")?.optInt("tasks", 4) ?: 4,
            swarmMostParallel = sw.optJSONObject("most")?.optInt("parallel", 3) ?: 3,
            swarmCalls = sw.optInt("maxModelCalls"),
            swarmCostUsd = if (sw.has("maxCostUsd") && !sw.isNull("maxCostUsd")) sw.optDouble("maxCostUsd").takeIf { it > 0 } else null,
            updatesCheck = up.optBoolean("check"),
            updatesChannel = up.str("channel").ifBlank { "stable" },
            updatesIntervalMinutes = if (up.has("intervalMinutes")) up.optInt("intervalMinutes", 60) else 60,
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

    fun connections(o: JSONObject): List<HostConnection> = o.optJSONArray("connections").objects().map { c ->
        val rules = c.optJSONObject("rules")
        val can = c.optJSONObject("can")
        val verbs = listOf("read", "change", "remove")
        HostConnection(
            id = c.str("id"), name = c.str("name").ifBlank { c.str("id") }, account = c.strOrNull("account"), host = c.str("host"), state = c.str("state"),
            rules = verbs.associateWith { rules?.str(it).orEmpty().ifBlank { "ask" } }, tools = verbs.associateWith { can?.optJSONArray(it)?.length() ?: 0 },
            places = c.optJSONArray("places")?.objects()?.map { it.str("name") to it.str("access") }, lastUsed = c.strOrNull("lastUsed"),
        )
    }.filter { it.id.isNotBlank() }

    fun sharing(o: JSONObject): HostSharing {
        val m = o.optJSONObject("matters")
        return HostSharing(m?.keys()?.asSequence()?.associateWith { m.optString(it) }.orEmpty(), o.optJSONArray("all").strings(), o.optJSONArray("personal").strings())
    }

    fun audit(o: JSONObject): List<HostAuditLine> = o.optJSONArray("lines").objects().map { HostAuditLine(it.optLong("seq"), it.str("at"), it.str("who"), it.str("what"), it.str("text"), it.strOrNull("to"), it.strOrNull("result")) }

    private fun way(o: JSONObject?): HostWay = HostWay(
        state = o?.str("state").orEmpty().ifBlank { "off" }, url = o?.strOrNull("url"), expiresAt = o?.strOrNull("expiresAt"),
        checked = o?.optBoolean("checked") == true, fixed = o?.optBoolean("fixed") == true, error = o?.strOrNull("error"), code = o?.strOrNull("code"),
        slow = o?.optBoolean("slow") == true, needsMb = o?.optInt("needsMb") ?: 0,
        fetched = o?.optJSONObject("download")?.let { it.optLong("done") to it.optLong("total") },
    )

    fun reach(o: JSONObject): HostReach = HostReach(way(o.optJSONObject("lan")), way(o.optJSONObject("public")))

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

    private fun warnings(o: JSONObject): List<HostScanWarning> =
        o.optJSONArray("warnings").objects().map { HostScanWarning(it.str("code"), it.strOrNull("detail")) }

    /** GET /api/manage/skills: a bare list. */
    fun skills(a: JSONArray): List<HostSkill> = a.objects().map { s ->
        HostSkill(
            name = s.str("name"),
            description = s.str("description"),
            source = s.str("source").ifBlank { "user" },
            enabled = s.optBoolean("enabled"),
            body = s.str("body"),
            editable = s.optBoolean("editable"),
            warnings = warnings(s),
        )
    }

    /** GET /api/manage/skill-proposals: a bare list. */
    fun proposals(a: JSONArray): List<HostProposal> = a.objects().map { p ->
        HostProposal(
            id = p.str("id"),
            name = p.str("name"),
            scope = p.str("scope").ifBlank { "user" },
            description = p.str("description"),
            reason = p.str("reason"),
            body = p.str("body"),
            replaces = p.str("replaces").ifBlank { "none" },
            cwd = p.str("cwd"),
            createdAt = p.str("createdAt"),
            warnings = warnings(p),
        )
    }

    /** GET /api/manage/mcp. */
    fun mcp(o: JSONObject): HostMcp = HostMcp(
        servers = o.optJSONArray("servers").objects().map { s ->
            HostMcpServer(
                name = s.str("name"),
                status = s.str("status").ifBlank { "connecting" },
                tools = s.optInt("tools"),
                error = s.str("error"),
                needsAuth = s.optBoolean("needsAuth"),
                auth = s.str("auth").ifBlank { "none" },
                keyHeader = s.strOrNull("keyHeader"),
                enabled = s.optBoolean("enabled", true),
                kind = s.str("kind").ifBlank { "local" },
                target = s.str("target"),
                toolList = s.optJSONArray("toolList").objects().map { HostMcpTool(it.str("name"), it.str("description"), it.optBoolean("readOnly")) },
                connector = s.optBoolean("connector"),
                problem = s.strOrNull("problem"),
            )
        },
        presets = o.optJSONArray("presets").objects().map { HostMcpPreset(it.str("name"), it.str("label").ifBlank { it.str("name") }, it.str("note"), it.optBoolean("added")) },
    )

    fun loginStart(o: JSONObject): HostLoginStart = HostLoginStart(o.str("authUrl"), o.str("redirectUri"))

    fun loginStatus(o: JSONObject): HostLoginStatus = HostLoginStatus(o.str("state").ifBlank { "none" }, o.str("error"), o.strOrNull("redirectUri"), o.strOrNull("code"))
    /** Settings -> Connectors (GET /api/manage/connectors answers a bare array). */
    fun connectors(a: JSONArray): List<HostConnector> = a.objects().map { c ->
        val o = c.optJSONObject("oauth")
        val login = o?.optJSONObject("login")
        HostConnector(
            id = c.str("id"),
            name = c.str("name").ifBlank { c.str("id") },
            category = c.str("category"),
            description = c.str("description"),
            checked = c.str("checked"),
            secrets = c.optJSONArray("secrets").objects().map { s ->
                HostConnectorSecret(s.str("name"), s.str("label").ifBlank { s.str("name") }, s.str("help"), s.optBoolean("stored"))
            },
            added = c.optBoolean("added"),
            enabled = c.optBoolean("enabled"),
            status = c.strOrNull("status"),
            tools = c.optInt("tools"),
            error = c.str("error"),
            oauth = o?.let {
                HostConnectorOAuth(
                    client = it.str("client"),
                    signedIn = it.optBoolean("signedIn"),
                    canRefresh = it.optBoolean("canRefresh"),
                    expiresAt = it.longOrNull("expiresAt"),
                    loginState = login?.strOrNull("state"),
                    loginError = login?.str("error").orEmpty(),
                )
            },
            problem = c.strOrNull("problem"),
        )
    }

    private fun words(o: JSONObject?): HostWords = HostWords(o?.str("en").orEmpty(), o?.str("ar").orEmpty())

    /** Settings -> Gateways (GET /api/manage/gateways). An empty list: that host offers no gateways. */
    fun gateways(o: JSONObject): HostGateways = HostGateways(
        o.optJSONArray("providers").objects().map { g ->
            val pairing = g.optJSONObject("pairing")
            HostGateway(
                id = g.str("id"),
                name = g.str("name").ifBlank { g.str("id") },
                intro = words(g.optJSONObject("intro")),
                steps = g.optJSONArray("steps").objects().map { words(it) },
                fields = g.optJSONArray("fields").objects().map { f ->
                    HostGatewayField(f.str("name"), words(f.optJSONObject("label")), words(f.optJSONObject("help")), f.optBoolean("stored"))
                },
                enabled = g.optBoolean("enabled"),
                running = g.optBoolean("running"),
                paired = g.optBoolean("paired"),
                pairingCode = pairing?.strOrNull("code"),
                pairingExpiresAt = pairing?.longOrNull("expiresAt"),
                bot = g.strOrNull("bot"),
            )
        },
    )

    /** Settings -> Memory (GET /api/manage/memory, or /memory/<chat id> for that chat's notes too). */
    fun memory(o: JSONObject): HostMemory {
        fun file(k: String): HostMemoryFile? {
            val f = o.optJSONObject(k) ?: return null
            return HostMemoryFile(f.str("file"), f.optJSONArray("notes").strings())
        }
        return HostMemory(
            enabled = o.optBoolean("enabled"),
            agentWrites = o.str("agentWrites").ifBlank { "ask" },
            maxTokens = if (o.has("maxTokens")) o.optInt("maxTokens") else 400,
            user = file("user") ?: HostMemoryFile("", emptyList()),
            project = file("project") ?: HostMemoryFile("", emptyList()),
            session = file("session"),
        )
    }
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
    private fun arr(method: String, path: String, body: JSONObject? = null): JSONArray = JSONArray(call(method, "/api/manage$path", body))
    private fun prov(method: String, path: String, body: JSONObject? = null): HostProviders = ManageParse.providers(obj(method, path, body))

    fun providers(): HostProviders = prov("GET", "/providers")
    /**
     * Add a provider and use it. With [check] the host asks it first and keeps nothing that does not work: the refusal
     * comes as an [HttpError] or a refusal of the Linux link, with its kind. A host too old to check adds it as before.
     */
    fun add(p: NewProvider, check: Boolean): HostProviders {
        val body = JSONObject().put("check", check).put("use", true)
        if (p.preset != null) body.put("preset", p.preset) else body.put("custom", JSONObject().put("name", p.name).put("type", p.type).put("baseUrl", p.baseUrl).put("keyless", p.keyless))
        if (!p.key.isNullOrBlank()) body.put("apiKey", p.key)
        if (!p.model.isNullOrBlank()) body.put("model", p.model)
        val now = prov("POST", "/providers", body)
        if (now.proven != null || now.activeName == p.name || p.key.isNullOrBlank() && !p.keyless) return now
        return runCatching { activate(p.name, p.model) }.getOrDefault(now)
    }
    fun addPreset(preset: String, apiKey: String?): HostProviders = prov("POST", "/providers", JSONObject().put("preset", preset).apply { if (!apiKey.isNullOrBlank()) put("apiKey", apiKey) })
    fun addCustom(name: String, type: String, baseUrl: String, keyless: Boolean, apiKey: String?): HostProviders =
        prov("POST", "/providers", JSONObject().put("custom", JSONObject().put("name", name).put("type", type).put("baseUrl", baseUrl).put("keyless", keyless)).apply { if (!apiKey.isNullOrBlank()) put("apiKey", apiKey) })
    fun setKey(provider: String, apiKey: String): HostProviders = prov("PUT", "/providers/${enc(provider)}/key", JSONObject().put("apiKey", apiKey).put("check", true))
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

    /** What a model costs, when its provider or VARA does not say; null forgets it. */
    fun price(provider: String, id: String, price: Pair<Double, Double>?): HostProviders =
        prov("POST", "/providers/${enc(provider)}/model", JSONObject().put("action", "context").put("id", id).put("price", if (price == null) JSONObject.NULL else JSONObject().put("input", price.first).put("output", price.second)))

    fun agentSettings(): HostAgentSettings = ManageParse.agentSettings(obj("GET", "/settings"))
    /** One partial change, the same PATCH body the browser sends; the host checks it and answers the whole state. */
    fun patchAgentSettings(body: JSONObject): HostAgentSettings = ManageParse.agentSettings(obj("PATCH", "/settings", body))

    fun cheapModel(): String = ManageParse.cheapModel(obj("GET", "/settings"))

    fun agents(): List<HostOwnAgent> = ManageParse.agents(arr("GET", "/agents"))
    fun saveAgent(a: HostOwnAgent): List<HostOwnAgent> =
        ManageParse.agents(arr("PUT", "/agents/${enc(a.name)}", JSONObject().put("kind", if (a.work) "work" else "explore").put("instructions", a.instructions).put("color", a.color).put("description", a.description)))
    fun deleteAgent(name: String): List<HostOwnAgent> = ManageParse.agents(arr("DELETE", "/agents/${enc(name)}"))

    fun modes(): List<HostMode> = ManageParse.modes(arr("GET", "/modes"))
    fun saveMode(m: HostMode): List<HostMode> = ManageParse.modes(arr("PUT", "/modes/${enc(m.name)}", JSONObject().put("description", m.description).put("base", m.base)
        .put("allowTools", JSONArray(m.allowTools)).put("denyTools", JSONArray(m.denyTools)).put("allowCommands", JSONArray(m.allowCommands)).put("denyCommands", JSONArray(m.denyCommands))))
    fun deleteMode(name: String): List<HostMode> = ManageParse.modes(arr("DELETE", "/modes/${enc(name)}"))

    fun limits(): HostLimits = ManageParse.limits(obj("GET", "/cost"))
    fun patchCost(body: JSONObject): HostLimits = ManageParse.limits(obj("PATCH", "/cost", body))
    fun health(): List<HostHealth> = ManageParse.health(arr("GET", "/health"))
    fun version(): String? = JSONObject(call("GET", "/api/host", null)).optString("version").ifBlank { null }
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

    /* ---------------- connections, rules and the record (owner) ---------------- */

    fun connections(): List<HostConnection> = ManageParse.connections(rawObj("GET", "/api/connections"))
    fun connectionRule(id: String, verb: String, answer: String): List<HostConnection> = ManageParse.connections(rawObj("PATCH", "/api/connections/${enc(id)}", JSONObject().put("verb", verb).put("answer", answer)))
    /** Cut it. First: whether the other side is known to have ended it (yes, local, unsure). */
    fun disconnect(id: String): Pair<String, List<HostConnection>> = rawObj("DELETE", "/api/connections/${enc(id)}").let { it.optString("ended") to ManageParse.connections(it) }
    fun githubOpen(repo: String, access: String?) { rawObj("POST", "/api/github/open", JSONObject().put("repo", repo).put("access", access ?: JSONObject.NULL)) }
    fun sharing(): HostSharing = ManageParse.sharing(rawObj("GET", "/api/sharing"))
    fun sharingMatter(matter: String, answer: String): HostSharing = ManageParse.sharing(rawObj("PATCH", "/api/sharing", JSONObject().put("area", "matters").put("id", "").put("matter", matter).put("answer", answer)))
    fun audit(before: Long?): List<HostAuditLine> = ManageParse.audit(rawObj("GET", "/api/audit?limit=100" + (before?.let { "&before=$it" } ?: "")))
    fun auditWhole(): Boolean = rawObj("GET", "/api/audit/check").optBoolean("ok")

    /* ---------------- team and guests (owner): /api/admin, the browser Team page's routes ---------------- */

    fun team(): HostTeam {
        val overview = rawObj("GET", "/api/admin/overview")
        val guests = rawArr("GET", "/api/admin/guests")
        val invites = rawArr("GET", "/api/admin/invites")
        // The models a grant may name; if that one call fails the rest of the screen still works.
        val models = runCatching { rawObj("GET", "/api/models") }.getOrNull()
        // An older host has no such route: invites work there as before.
        val reach = runCatching { ManageParse.reach(rawObj("GET", "/api/admin/reach")) }.getOrNull()
        return ManageParse.team(overview, guests, invites, models).copy(reach = reach)
    }

    /**
     * Let people in on the host's network ("lan") or through a temporary link ("public"), and wait until that works.
     * [address] is this phone's own, for the Linux on it. Blocking: the link takes up to a minute.
     */
    fun openReach(where: String, minutes: Int, address: String? = null, onStep: (HostReach) -> Unit = {}, pause: (Long) -> Unit = Thread::sleep): HostReach {
        val body = JSONObject().put("where", where)
        if (where == "public") body.put("minutes", minutes) else if (address != null) body.put("address", address)
        var r = ManageParse.reach(rawObj("POST", "/api/admin/reach", body))
        while (where == "public" && r.anywhere.state == "opening") {
            onStep(r)
            pause(1500)
            r = ManageParse.reach(rawObj("GET", "/api/admin/reach"))
        }
        if (!r.of(where).on) throw ReachFailed(r.anywhere.error.orEmpty(), r.anywhere.code ?: "no_link")
        return r
    }

    fun closeReach(where: String): HostReach = ManageParse.reach(rawObj("DELETE", "/api/admin/reach/${enc(where)}"))

    /** A new invite link, shown once. [grant] is only what differs from the preset (see [grantOverrides]). */
    fun createInvite(preset: String, label: String, ttlMinutes: Int, maxUses: Int, grant: JSONObject, via: String? = null): HostCreatedInvite {
        val body = JSONObject().put("preset", preset).put("label", label).put("ttlMinutes", ttlMinutes).put("maxUses", maxUses).put("grant", grant)
        if (via != null) body.put("via", via)
        return ManageParse.createdInvite(rawObj("POST", "/api/admin/invites", body)).copy(via = via)
    }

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
    /* ---------------- skills and proposals ---------------- */

    fun skills(): List<HostSkill> = ManageParse.skills(arr("GET", "/skills"))
    /** A new empty skill to fill in: [scope] user (every project) or project (this one only). */
    fun createSkill(name: String, scope: String): List<HostSkill> = ManageParse.skills(arr("POST", "/skills", JSONObject().put("name", name).put("scope", scope)))
    /** The raw file, front matter included, for the editor. */
    fun skillSource(name: String): String = obj("GET", "/skills/${enc(name)}/source").optString("content", "")
    fun setSkillEnabled(name: String, enabled: Boolean): List<HostSkill> = ManageParse.skills(arr("PATCH", "/skills/${enc(name)}", JSONObject().put("enabled", enabled)))
    /** The whole file replaces the old one; the host refuses a built-in and an empty skill. */
    fun saveSkill(name: String, content: String): List<HostSkill> = ManageParse.skills(arr("PATCH", "/skills/${enc(name)}", JSONObject().put("content", content)))

    fun proposals(): List<HostProposal> = ManageParse.proposals(arr("GET", "/skill-proposals"))
    /** Install the proposed skill; the answer is what is still proposed. */
    fun approveProposal(id: String): List<HostProposal> = ManageParse.proposals(arr("POST", "/skill-proposals/${enc(id)}/approve", JSONObject()))
    /** Delete the proposal without installing anything. */
    fun rejectProposal(id: String): List<HostProposal> = ManageParse.proposals(arr("DELETE", "/skill-proposals/${enc(id)}"))

    /* ---------------- MCP servers ---------------- */

    private fun mcpState(method: String, path: String, body: JSONObject? = null): HostMcp = ManageParse.mcp(obj(method, path, body))

    fun mcp(): HostMcp = mcpState("GET", "/mcp")
    fun addMcpPreset(preset: String): HostMcp = mcpState("POST", "/mcp", JSONObject().put("preset", preset))
    /**
     * A server of your own: [input] is a command line (a local program) or a URL (a remote server). A URL may take
     * [authType] key (with [header] and [key], which goes only to the host's vault) or oauth (sign in after adding).
     */
    fun addMcp(name: String, input: String, authType: String, header: String?, key: String?): HostMcp {
        val body = JSONObject().put("name", name).put("input", input)
        when (authType) {
            "key" -> body.put("auth", JSONObject().put("type", "key").put("header", header?.ifBlank { "Authorization" } ?: "Authorization").put("key", key.orEmpty()))
            "oauth" -> body.put("auth", JSONObject().put("type", "oauth"))
        }
        return mcpState("POST", "/mcp", body)
    }
    fun setMcpEnabled(name: String, enabled: Boolean): HostMcp = mcpState("PATCH", "/mcp/${enc(name)}", JSONObject().put("enabled", enabled))
    fun reconnectMcp(name: String): HostMcp = mcpState("PATCH", "/mcp/${enc(name)}", JSONObject().put("reconnect", true))
    /** Change its command or URL; the name stays. Moving to another host drops its key and sign-in there. */
    fun editMcp(name: String, input: String): HostMcp = mcpState("PATCH", "/mcp/${enc(name)}", JSONObject().put("input", input))
    fun removeMcp(name: String): HostMcp = mcpState("DELETE", "/mcp/${enc(name)}")
    /** Enter or replace a remote server's key; the value goes only to the host's vault and never comes back. */
    fun putMcpKey(name: String, header: String, key: String): HostMcp =
        mcpState("PUT", "/mcp/${enc(name)}/key", JSONObject().put("header", header.ifBlank { "Authorization" }).put("key", key))

    /** Start a browser sign-in; the reply is the address to open. Poll [mcpLoginStatus]. */
    fun startMcpLogin(name: String): HostLoginStart = ManageParse.loginStart(obj("POST", "/mcp/${enc(name)}/login", JSONObject()))
    fun mcpLoginStatus(name: String): HostLoginStatus = ManageParse.loginStatus(obj("GET", "/mcp/${enc(name)}/login"))
    /** The address the browser landed on, pasted by hand when it is not the host's own browser. */
    fun submitMcpLoginCode(name: String, pasted: String): HostLoginStatus =
        ManageParse.loginStatus(obj("POST", "/mcp/${enc(name)}/login/code", JSONObject().put("pasted", pasted)))
    fun cancelMcpLogin(name: String): HostLoginStatus = ManageParse.loginStatus(obj("DELETE", "/mcp/${enc(name)}/login"))
    /** Revoke and forget the sign-in; the answer carries the whole MCP state again. */
    fun logoutMcp(name: String): HostMcp = mcpState("POST", "/mcp/${enc(name)}/logout", JSONObject())
    /* ---------------- connectors ---------------- */

    private fun conns(method: String, path: String, body: JSONObject? = null): List<HostConnector> = ManageParse.connectors(arr(method, path, body))
    private fun secretsBody(secrets: Map<String, String>): JSONObject =
        JSONObject().put("secrets", JSONObject().apply { for ((k, v) in secrets) if (v.isNotBlank()) put(k, v.trim()) })

    fun connectors(): List<HostConnector> = conns("GET", "/connectors")
    /** Connect one: the secrets go only into that VARA's vault; a secret already stored there may be left out. */
    fun addConnector(id: String, secrets: Map<String, String>): List<HostConnector> =
        conns("POST", "/connectors", secretsBody(secrets).put("id", id))
    /** Replace the key(s) of a connected connector; only the ones given change. */
    fun connectorSecrets(id: String, secrets: Map<String, String>): List<HostConnector> =
        conns("PUT", "/connectors/${enc(id)}/secrets", secretsBody(secrets))
    /** A connector is an MCP server on the host: on/off and remove go through the MCP routes, as in the browser. */
    fun setConnectorEnabled(id: String, enabled: Boolean): List<HostConnector> {
        obj("PATCH", "/mcp/${enc(id)}", JSONObject().put("enabled", enabled))
        return connectors()
    }
    fun removeConnector(id: String): List<HostConnector> {
        obj("DELETE", "/mcp/${enc(id)}")
        return connectors()
    }
    /** Start a browser sign-in on the host. The reply holds only the address to open — no token ever. */
    fun startLogin(id: String): HostLoginStart = ManageParse.loginStart(obj("POST", "/connectors/${enc(id)}/login", JSONObject()))
    fun loginStatus(id: String): HostLoginStatus = ManageParse.loginStatus(obj("GET", "/connectors/${enc(id)}/login"))
    /** The browser landed somewhere the host cannot see: the person pastes the whole address it ended on. */
    fun loginCode(id: String, pasted: String): HostLoginStatus =
        ManageParse.loginStatus(obj("POST", "/connectors/${enc(id)}/login/code", JSONObject().put("pasted", pasted.trim())))
    fun cancelLogin(id: String): HostLoginStatus = ManageParse.loginStatus(obj("DELETE", "/connectors/${enc(id)}/login"))
    /** Sign out: the host revokes at the service when it can and deletes the stored tokens. */
    fun logoutConnector(id: String): List<HostConnector> =
        ManageParse.connectors(obj("POST", "/connectors/${enc(id)}/logout", JSONObject()).optJSONArray("connectors") ?: JSONArray())

    /* ---------------- messaging gateways ---------------- */

    private fun gws(method: String, path: String, body: JSONObject? = null): HostGateways = ManageParse.gateways(obj(method, path, body))

    fun gateways(): HostGateways = gws("GET", "/gateways")
    /** Paste a platform's tokens: checked with the platform, kept in the vault, and that platform switched on. */
    fun gatewaySecrets(id: String, secrets: Map<String, String>): HostGateways =
        gws("POST", "/gateways/${enc(id)}/secrets", secretsBody(secrets))
    fun gatewayEnable(id: String, enabled: Boolean): HostGateways =
        gws("POST", "/gateways/${enc(id)}/enable", JSONObject().put("enabled", enabled))
    /** Make a one-time pairing code to send to the bot in a private chat. */
    fun gatewayPair(id: String): HostGateways =
        ManageParse.gateways(obj("POST", "/gateways/${enc(id)}/pair", JSONObject()).optJSONObject("status") ?: JSONObject())
    fun gatewayUnpair(id: String): HostGateways = gws("POST", "/gateways/${enc(id)}/unpair", JSONObject())
    /** Remove a platform's setup: switched off, its tokens deleted from the vault, its paired chat forgotten. */
    fun gatewayForget(id: String): HostGateways = gws("DELETE", "/gateways/${enc(id)}")

    /* ---------------- memory ---------------- */

    fun memory(): HostMemory = ManageParse.memory(obj("GET", "/memory"))
    /** That chat's own notes too (`session`), the same answer the browser's chat panel reads. */
    fun memory(sessionId: String): HostMemory = ManageParse.memory(obj("GET", "/memory/${enc(sessionId)}"))
    /** One change — a switch, the budget, or one file's notes replaced whole; the host checks it and answers all of it. */
    fun putMemory(body: JSONObject): HostMemory = ManageParse.memory(obj("PUT", "/memory", body))
    fun putMemory(sessionId: String, body: JSONObject): HostMemory = ManageParse.memory(obj("PUT", "/memory/${enc(sessionId)}", body))
    fun setMemoryEnabled(enabled: Boolean): HostMemory = putMemory(JSONObject().put("enabled", enabled))
    /** ask | auto | off */
    fun setMemoryAgentWrites(value: String): HostMemory = putMemory(JSONObject().put("agentWrites", value))
    /** Most tokens of notes put into a request (the host keeps it between 50 and 2000). */
    fun setMemoryMaxTokens(tokens: Int): HostMemory = putMemory(JSONObject().put("maxTokens", tokens))
    /** Replace one file's notes whole: scope user | project (session goes through the chat's own route). */
    fun saveMemoryNotes(scope: String, notes: List<String>): HostMemory =
        putMemory(JSONObject().put("scope", scope).put("notes", JSONArray(notes)))
    fun saveSessionNotes(sessionId: String, notes: List<String>): HostMemory =
        putMemory(sessionId, JSONObject().put("scope", "session").put("notes", JSONArray(notes)))

    /* ---------------- what the owner allowed for good ---------------- */

    fun permissions(): HostPermissions = ManageParse.permissions(obj("GET", "/permissions"))
    fun setPreset(preset: String): HostPermissions = ManageParse.permissions(obj("PATCH", "/permissions", JSONObject().put("preset", preset)))
    fun setRule(kind: String, rule: String): HostPermissions = ManageParse.permissions(obj("PATCH", "/permissions", JSONObject().put("rules", JSONObject().put(kind, rule))))

    fun trustedFolders(): List<HostTrustedFolder> = ManageParse.trustedFolders(obj("GET", "/trusted-folders"))
    /** The next chat in that folder asks again before using its own files. */
    fun forgetFolder(path: String): List<HostTrustedFolder> = ManageParse.trustedFolders(obj("POST", "/trusted-folders/forget", JSONObject().put("path", path)))
    fun approvalRules(): List<RememberedRule> = ManageParse.rules(obj("GET", "/approval-rules"))
    /** The next such action asks again. */
    fun forgetRule(id: String): List<RememberedRule> = ManageParse.rules(obj("DELETE", "/approval-rules/${enc(id)}"))
}
