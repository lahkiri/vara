package io.github.lahkiri.vara.mobile.engine

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.time.Instant
import java.util.UUID

/** What the list needs about a phone session, kept next to its log. The log is the truth; this is a summary of it. */
data class Meta(
    val id: String,
    val uid: String,
    var title: String,
    var mode: String,
    var provider: String,
    var model: String,
    var budgetUsd: Double,
    val createdAt: String,
    var updatedAt: String,
    var state: String = "ready",
    var stateReason: String? = null,
    /** Sum of the calls whose price is known. */
    var knownCostUsd: Double = 0.0,
    var pricedCalls: Int = 0,
    var unpricedCalls: Int = 0,
    var movedTo: String? = null,
    var remoteId: String? = null,
    var pendingQuestion: String? = null,
    /** The kind of the failure that stopped it (Problems), or null. */
    var problem: String? = null,
) {
    /** Unknown when nothing could be priced; "at least" when some calls could not be. */
    val costUsd: Double? get() = if (pricedCalls == 0 && unpricedCalls > 0) null else knownCostUsd
    val costPartial: Boolean get() = unpricedCalls > 0 && pricedCalls > 0

    fun toJson(): JSONObject = Json.obj(
        "id" to id, "uid" to uid, "title" to title, "mode" to mode, "provider" to provider, "model" to model,
        "budgetUsd" to budgetUsd, "createdAt" to createdAt, "updatedAt" to updatedAt, "state" to state, "stateReason" to stateReason,
        "knownCostUsd" to knownCostUsd, "pricedCalls" to pricedCalls, "unpricedCalls" to unpricedCalls,
        "movedTo" to movedTo, "remoteId" to remoteId, "pendingQuestion" to pendingQuestion, "problem" to problem,
    )

    companion object {
        fun from(j: JSONObject) = Meta(
            j.getString("id"), j.getString("uid"), j.optString("title"), j.optString("mode", "build"), j.optString("provider"), j.optString("model"),
            j.optDouble("budgetUsd", 0.5), j.optString("createdAt"), j.optString("updatedAt"), j.optString("state", "ready"), j.optStr("stateReason"),
            j.optDouble("knownCostUsd", 0.0), j.optInt("pricedCalls"), j.optInt("unpricedCalls"), j.optStr("movedTo"), j.optStr("remoteId"), j.optStr("pendingQuestion"), j.optStr("problem"),
        )
    }
}

fun JSONObject.optStr(k: String): String? = if (!has(k) || isNull(k)) null else optString(k)

fun now(): String = Instant.now().toString()

/**
 * Phone sessions on disk, in the app's private folder: `sessions/<id>/meta.json`, an append-only `events.jsonl`
 * (numbered, one JSON line each, synced to disk on decisions and endings) and `files/`, the session's workspace.
 */
class LocalStore(val root: File) {
    private val sessions = File(root, "sessions").also { it.mkdirs() }
    val memory = File(root, "memory.md")
    private val ledger = File(root, "ledger.jsonl")
    private val audit = File(root, "audit.jsonl")
    private val approvalRulesFile = File(root, "approval-rules.json")
    private val seqs = HashMap<String, Long>()

    fun dir(id: String) = File(sessions, id)
    fun workspace(id: String) = Workspace(File(dir(id), "files"))

    @Synchronized
    fun create(title: String, mode: String, provider: String, model: String, budgetUsd: Double): Meta {
        var uid: String
        var id: String
        do {
            uid = UUID.randomUUID().toString()
            id = uid.substring(0, 8)
        } while (dir(id).exists())
        val t = now()
        val m = Meta(id, uid, title.take(200), mode, provider, model, budgetUsd, t, t)
        dir(id).mkdirs()
        save(m)
        append(id, "session_created", Json.obj("title" to m.title, "mode" to mode, "provider" to provider, "model" to model, "budgetUsd" to budgetUsd, "uid" to uid))
        return m
    }

    @Synchronized
    fun save(m: Meta) {
        m.updatedAt = now()
        val f = File(dir(m.id), "meta.json")
        val tmp = File(dir(m.id), "meta.json.tmp")
        tmp.writeText(m.toJson().toString())
        if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
    }

    @Synchronized
    fun meta(id: String): Meta? = try { Meta.from(JSONObject(File(dir(id), "meta.json").readText())) } catch (_: Exception) { null }

    fun list(): List<Meta> = (sessions.listFiles() ?: emptyArray()).filter { it.isDirectory }.mapNotNull { meta(it.name) }.sortedByDescending { it.updatedAt }

    private val critical = setOf("approval_request", "approval_resolved", "state", "error", "session_migrated", "msg")

    /** Adds one event and returns it (with its seq and time). */
    @Synchronized
    fun append(id: String, type: String, payload: JSONObject = JSONObject()): JSONObject {
        val f = File(dir(id), "events.jsonl")
        val seq = (seqs[id] ?: lastSeq(id)) + 1
        seqs[id] = seq
        val e = JSONObject(payload.toString()).put("seq", seq).put("at", now()).put("type", type)
        // A line torn by a crash must not swallow the next event: start on a fresh line.
        val fresh = f.length() > 0 && java.io.RandomAccessFile(f, "r").use { it.seek(f.length() - 1); it.read() != '\n'.code }
        FileOutputStream(f, true).use { out ->
            out.write(((if (fresh) "\n" else "") + e.toString() + "\n").toByteArray(Charsets.UTF_8))
            if (type in critical) out.fd.sync()
        }
        return e
    }

    /** Every readable event. A torn last line (the app was killed mid-write) is skipped, not fatal. */
    fun events(id: String): List<JSONObject> {
        val f = File(dir(id), "events.jsonl")
        if (!f.isFile) return emptyList()
        return f.readLines().mapNotNull { l -> if (l.isBlank()) null else try { JSONObject(l) } catch (_: Exception) { null } }
    }

    private fun lastSeq(id: String): Long = events(id).lastOrNull()?.optLong("seq") ?: 0

    /** The conversation the model sees, rebuilt from the log. A line this build cannot read is skipped, like a torn one. */
    fun conversation(id: String): List<Msg> = events(id).filter { it.optString("type") == "msg" }.mapNotNull { e -> e.optJSONObject("msg")?.let(::msgFrom) }

    fun delete(id: String) {
        dir(id).deleteRecursively()
        synchronized(this) { seqs.remove(id) }
    }

    fun ledgerAdd(sessionId: String, model: String, costUsd: Double?) {
        synchronized(ledger) { ledger.appendText(Json.obj("at" to now(), "session" to sessionId, "model" to model, "costUsd" to costUsd).toString() + "\n") }
    }

    fun ledgerEntries(): List<JSONObject> = if (!ledger.isFile) emptyList() else ledger.readLines().mapNotNull { try { JSONObject(it) } catch (_: Exception) { null } }

    /**
     * [what] and [where] are plain English for anyone reading the file; [code] and [arg] let the app show the entry
     * in the user's language ("ap_ok", "moved", "paired", … see AppModel.audit).
     */
    fun auditAdd(what: String, where: String, code: String? = null, arg: String? = null, extra: JSONObject? = null) {
        val j = Json.obj("at" to now(), "what" to what, "where" to where, "code" to code, "arg" to arg)
        if (extra != null) for (k in extra.keys()) j.put(k, extra.get(k))
        synchronized(audit) { audit.appendText(j.toString() + "\n") }
    }

    /** Remembered approval choices that apply everywhere on this phone (scope `all`); session rules live in the log. */
    @Synchronized
    fun approvalRules(): List<JSONObject> = try {
        val arr = JSONArray(approvalRulesFile.readText())
        (0 until arr.length()).map { arr.getJSONObject(it) }
    } catch (_: Exception) {
        emptyList()
    }

    @Synchronized
    fun saveApprovalRule(rule: JSONObject) {
        val now = System.currentTimeMillis()
        val kept = approvalRules().filter { r ->
            val exp = r.optString("expiresAt")
            (exp.isEmpty() || runCatching { Instant.parse(exp).toEpochMilli() > now }.getOrDefault(false)) &&
                !(r.optString("action") == rule.optString("action") && r.optString("kind") == rule.optString("kind") && r.optString("pattern") == rule.optString("pattern"))
        }
        val tmp = File(approvalRulesFile.path + ".tmp")
        tmp.writeText(JSONArray(kept + rule).toString())
        if (!tmp.renameTo(approvalRulesFile)) { approvalRulesFile.delete(); tmp.renameTo(approvalRulesFile) }
    }

    /** The choices still in force (an expired one is not offered to forget). */
    fun activeApprovalRules(now: Long = System.currentTimeMillis()): List<JSONObject> = approvalRules().filter { r ->
        val exp = r.optString("expiresAt")
        exp.isEmpty() || runCatching { Instant.parse(exp).toEpochMilli() > now }.getOrDefault(false)
    }

    /** Forget one choice: the next such action on this phone asks again. False when it is not there. */
    @Synchronized
    fun forgetApprovalRule(id: String): Boolean {
        val all = approvalRules()
        val kept = all.filter { it.optString("id") != id }
        if (kept.size == all.size) return false
        val tmp = File(approvalRulesFile.path + ".tmp")
        tmp.writeText(JSONArray(kept).toString())
        if (!tmp.renameTo(approvalRulesFile)) { approvalRulesFile.delete(); tmp.renameTo(approvalRulesFile) }
        return true
    }

    fun auditEntries(): List<JSONObject> = if (!audit.isFile) emptyList() else audit.readLines().mapNotNull { try { JSONObject(it) } catch (_: Exception) { null } }.reversed()

    companion object {
        fun msgJson(m: Msg): JSONObject = when (m) {
            is Msg.User -> Json.obj("role" to "user", "text" to m.text, "images" to pictures(m.images))
            is Msg.Assistant -> Json.obj(
                "role" to "assistant", "text" to m.text,
                "calls" to Json.arr(m.calls.map { Json.obj("id" to it.id, "name" to it.name, "input" to it.input) }),
                "raw" to m.raw, "rawProvider" to m.rawProvider,
            )
            is Msg.Results -> Json.obj("role" to "results", "results" to Json.arr(m.results.map { Json.obj("id" to it.id, "name" to it.name, "content" to it.content, "isError" to it.isError).apply { if (it.images.isNotEmpty()) put("images", pictures(it.images)) } }))
        }

        private fun pictures(l: List<ImageRef>) = Json.arr(l.map { Json.obj("path" to it.path, "mime" to it.mime, "name" to it.name) })
        private fun pictures(a: JSONArray?) = a.objects().map { o -> ImageRef(o.optString("path"), o.optString("mime"), o.optString("name")) }

        private fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

        /** A tool call or result without an id (or a call without a name) cannot be matched to anything: it is dropped, the rest stays. */
        fun msgFrom(j: JSONObject): Msg? = when (j.optString("role")) {
            "user" -> Msg.User(j.optString("text"), pictures(j.optJSONArray("images")))
            "assistant" -> Msg.Assistant(
                j.optString("text"),
                j.optJSONArray("calls").objects().filter { it.optString("id").isNotEmpty() && it.optString("name").isNotEmpty() }
                    .map { c -> ToolCall(c.getString("id"), c.getString("name"), c.optJSONObject("input") ?: JSONObject()) },
                j.optJSONArray("raw"), j.optStr("rawProvider"),
            )
            "results" -> Msg.Results(j.optJSONArray("results").objects().filter { it.optString("id").isNotEmpty() }.map { r -> ToolOutcome(r.getString("id"), r.optString("name"), r.optString("content"), r.optBoolean("isError"), pictures(r.optJSONArray("images"))) })
            else -> null
        }
    }
}
