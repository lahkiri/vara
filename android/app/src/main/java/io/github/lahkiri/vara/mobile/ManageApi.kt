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
    val updatesCheck: Boolean, val updatesChannel: String, val updatesIntervalMinutes: Int,
    val task: HostBudget, val goal: HostBudget,
    val contextWindow: Long?, val contextReserve: Long,
)

data class HostPreset(val name: String, val label: String, val type: String, val baseUrl: String, val keyless: Boolean, val note: String, val added: Boolean)

data class HostProviders(val activeName: String, val activeModel: String, val providers: List<HostProvider>, val presets: List<HostPreset>, val found: Int?)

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
            updatesIntervalMinutes = if (up.has("intervalMinutes")) up.optInt("intervalMinutes", 60) else 60,
            task = budget("task"),
            goal = budget("goal"),
            contextWindow = cx.longOrNull("windowTokens"),
            contextReserve = cx.optLong("maxOutputTokens"),
        )
    }

    /** The cheap model from GET /api/manage/settings (`agent.cheapModel`; empty = none). */
    fun cheapModel(o: JSONObject): String = o.optJSONObject("agent")?.optString("cheapModel", "").orEmpty()
}

/**
 * The settings of one VARA host (`/api/manage/…`), the same routes the browser's Settings use. [call] is the
 * computer's signed client or the Linux link; both return the body text or throw with the host's message.
 * Keys only ever travel to the host: no call here returns one.
 */
class ManageApi(val target: HostTarget, private val call: (method: String, path: String, body: JSONObject?) -> String) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
    private fun obj(method: String, path: String, body: JSONObject? = null): JSONObject = JSONObject(call(method, "/api/manage$path", body))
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
}
