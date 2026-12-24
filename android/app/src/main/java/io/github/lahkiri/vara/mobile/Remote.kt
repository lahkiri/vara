package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.ui.AgentRun
import io.github.lahkiri.vara.mobile.ui.Approval
import io.github.lahkiri.vara.mobile.ui.ApprovalFact
import io.github.lahkiri.vara.mobile.ui.ProofView
import io.github.lahkiri.vara.mobile.ui.Steps
import io.github.lahkiri.vara.mobile.ui.ToolRows
import io.github.lahkiri.vara.mobile.ui.formatWait
import io.github.lahkiri.vara.mobile.ui.ChatItem
import io.github.lahkiri.vara.mobile.ui.ChatState
import io.github.lahkiri.vara.mobile.ui.Conn
import io.github.lahkiri.vara.mobile.ui.InboxItem
import io.github.lahkiri.vara.mobile.ui.Place
import io.github.lahkiri.vara.mobile.ui.PlanPoint
import io.github.lahkiri.vara.mobile.ui.ModelWait
import io.github.lahkiri.vara.mobile.ui.Question
import io.github.lahkiri.vara.mobile.ui.SessionItem
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant

/**
 * Offline copies of the computer's sessions (spec §3.8): the list and every session you opened, saved as the host
 * sent them, so they can be read with no connection. Reading a copy always says it is one and when it was saved.
 */
class Mirror(root: File) {
    private val dir = File(root, "mirror").also { it.mkdirs() }

    fun saveList(arr: JSONArray) = write(File(dir, "sessions.json"), JSONObject().put("savedAt", Instant.now().toString()).put("sessions", arr))
    fun list(): Pair<JSONArray, String>? = read(File(dir, "sessions.json"))?.let { it.getJSONArray("sessions") to it.optString("savedAt") }

    fun saveSession(id: String, view: JSONObject) = write(File(dir, "s_${safe(id)}.json"), JSONObject().put("savedAt", Instant.now().toString()).put("view", view))
    fun session(id: String): Pair<JSONObject, String>? = read(File(dir, "s_${safe(id)}.json"))?.let { it.getJSONObject("view") to it.optString("savedAt") }
    fun has(id: String) = File(dir, "s_${safe(id)}.json").isFile

    fun bytes(): Long = dir.listFiles()?.sumOf { it.length() } ?: 0
    fun clear() { dir.listFiles()?.forEach { it.delete() } }

    private fun safe(id: String) = id.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(64)
    private fun write(f: File, j: JSONObject) {
        val tmp = File(f.path + ".tmp")
        tmp.writeText(j.toString())
        if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
    }
    private fun read(f: File): JSONObject? = try { if (f.isFile) JSONObject(f.readText()) else null } catch (_: Exception) { null }
}

object RemoteViews {
    fun item(s: JSONObject, needs: Set<String>, mirror: Mirror): SessionItem {
        val id = s.getString("id")
        return SessionItem(
            "h:$id", Place.COMPUTER, s.optString("objective"), s.optString("state"),
            if (s.isNull("costUsd") || !s.has("costUsd")) null else s.optDouble("costUsd"),
            s.optInt("unpricedCalls") > 0, s.optString("updatedAt"),
            needsYou = id in needs || s.optString("state") == "waiting_user",
            offlineCopy = mirror.has(id),
            proven = s.optJSONObject("proof")?.optInt("proven") ?: 0,
            points = s.optJSONObject("proof")?.optInt("total") ?: 0,
            asks = s.optJSONObject("asks")?.optString("text")?.ifBlank { null },
            chat = s.optString("intent") == "chat" || s.optString("intent") == "question",
        )
    }
}

/** The Linux VARA's lists, shown as this phone's sessions (they run on it), keyed "l:<id>". Pure. */
object LinuxViews {
    fun read(pending: JSONArray, list: JSONArray, mirror: Mirror): Pair<List<SessionItem>, List<InboxItem>> {
        val needs = HashSet<String>()
        val waiting = ArrayList<InboxItem>()
        for (i in 0 until pending.length()) {
            val it = pending.getJSONObject(i)
            val sid = it.optString("sessionId")
            needs += sid
            val e = it.optJSONObject("event") ?: continue
            when (e.optString("type")) {
                "approval_request" -> e.optJSONObject("request")?.let { q ->
                    waiting += InboxItem("l:$sid", Place.PHONE, it.optString("title"), approval = approvalFromJson(q))
                }
                "question" -> e.optJSONObject("question")?.let { q -> waiting += InboxItem("l:$sid", Place.PHONE, it.optString("title"), question = Question(q.optString("id"), q.optString("text"))) }
            }
        }
        val items = (0 until list.length()).map { RemoteViews.item(list.getJSONObject(it), needs, mirror).let { s -> s.copy(key = "l:" + s.key.removePrefix("h:"), place = Place.PHONE, offlineCopy = false) } }
        return items to waiting
    }

    /** The saved list, while Linux is off or starting: nothing is at work in it, and what was will say so when it is back. */
    fun saved(list: JSONArray, mirror: Mirror): List<SessionItem> =
        read(JSONArray(), list, mirror).first.map { if (it.state == "running" || it.state == "waiting_user") it.copy(state = "interrupted", needsYou = false, asks = null) else it }
}

/** An approval request as the host sent it, card grammar included (older hosts send the first fields only). */
fun approvalFromJson(q: JSONObject): Approval {
    val rule = q.optJSONObject("rule")
    return Approval(
        id = q.getString("id"),
        title = q.optString("title"),
        detail = q.optString("detail"),
        expiresAt = q.optString("expiresAt").ifEmpty { null },
        tool = q.optString("action").ifEmpty { null },
        at = q.optString("at").ifEmpty { null },
        folder = q.optString("folder").ifEmpty { null },
        alwaysAsk = q.optBoolean("alwaysAsk"),
        editable = q.optBoolean("editable"),
        editLabel = q.optString("editLabel").ifEmpty { null },
        editValue = if (q.has("editValue") && !q.isNull("editValue")) q.optString("editValue") else null,
        ruleKind = rule?.optString("kind")?.ifEmpty { null } ?: "exact",
        rulePattern = rule?.optString("pattern") ?: q.optString("detail"),
        facts = q.optJSONArray("facts")?.let { a -> List(a.length()) { i -> a.getJSONObject(i).let { f -> ApprovalFact(f.optString("label"), f.optString("text"), f.optString("key").ifEmpty { null }) } } } ?: emptyList(),
        rulePartial = rule?.optBoolean("partial") ?: false,
        secret = q.optJSONObject("secret")?.let { io.github.lahkiri.vara.mobile.ui.ApprovalSecret(it.optString("label"), it.optString("help")) },
        github = q.optJSONObject("github")?.let { io.github.lahkiri.vara.mobile.ui.ApprovalGithub(it.optString("repo").ifBlank { null }, it.optBoolean("write"), it.optBoolean("here")) },
        browser = q.optJSONObject("browser")?.optString("reason"),
    )
}

/** The proof receipt's lines in English; the app passes its own words (AppModel). */
fun proofLinesEn(receipt: JSONObject): List<String> {
    val lines = ArrayList<String>()
    if (receipt.optString("state") == "completed" && receipt.has("checkedBy")) {
        val by = if (receipt.isNull("checkedBy")) null else receipt.optString("checkedBy").ifBlank { null }
        lines += if (by != null) "Checked by $by" else "Done, not checked automatically"
    }
    val ev = receipt.optJSONObject("evidence")
    if (ev != null && ev.optInt("total") > 0) {
        var line = "${ev.optInt("ok")}/${ev.optInt("total")} evidence records passed"
        val latest = ev.optJSONObject("latest")
        if (latest != null) {
            line += " · latest: " + latest.optString("kind")
            if (latest.optString("command").isNotEmpty()) line += " " + latest.optString("command") + if (latest.has("exitCode")) " → " + latest.optInt("exitCode") else ""
        }
        lines += line
    }
    val decisions = receipt.optJSONArray("decisions")
    if (decisions != null) for (i in decisions.length() - 1 downTo 0) lines += proofDecisionEn(decisions.getJSONObject(i))
    return lines
}

fun proofDecisionEn(d: JSONObject): String {
    val who = when {
        d.optBoolean("expired") -> "Expired unanswered"
        d.optBoolean("autoRule") -> "by your remembered rule"
        d.optBoolean("approved") -> "Approved by " + d.optString("by").ifEmpty { "—" }
        else -> "Declined by " + d.optString("by").ifEmpty { "—" }
    }
    val edited = if (edited(d).isNotEmpty()) " · edited by you" else ""
    return "${d.optString("title")} — $who · waited ${formatWait(d.optLong("waitedMs"))} · ${d.optString("scope")} · ${d.optString("duration")} · ${d.optString("ruleKind")}: ${edited(d).ifEmpty { d.optString("rulePattern") }}$edited"
}

/**
 * A computer session on screen: the host's view of it, then the live stream applied on top. Holds no Android
 * views: it produces a [ChatState] for the Compose screen.
 */
class RemoteTranscript(
    private val resolvedLabel: (approved: Boolean, by: String) -> String,
    val id: String,
    private val place: Place = Place.COMPUTER,
    /** The line under a finished session: the command that checked the work, or null when nothing checked it. */
    private val checkLabel: (checkedBy: String?) -> String = { if (it != null) "Checked by $it" else "Done, not checked automatically" },
    /** The proof receipt's lines, in the app's language. */
    private val proofLabel: (receipt: JSONObject) -> List<String> = ::proofLinesEn,
    private val proofDecisionLabel: (decision: JSONObject) -> String = ::proofDecisionEn,
) {
    private val items = ArrayList<ChatItem>()
    private val tools = HashMap<String, Int>()
    private val approvals = LinkedHashMap<String, Approval>()
    private var question: Question? = null
    private var live: Int = -1
    private var n = 0
    var title = ""
    var state = ""
    var reason: String? = null
    var mode: String? = null
    var model: String? = null
    /** The provider that model is asked from; null from a VARA that has one provider for every chat (before 0.9.2-beta.65). */
    var provider: String? = null
    /** The session's permission mode (ask, risky, auto, bypass) and whether this device may change it (owner only). */
    var permissions: String? = null
    var canSetPermissions = false
    var cost: Double? = null
    var partial = false
    var tokens: Long? = null
    var conn = Conn.CONNECTING
    var copyFrom: String? = null
    /** The host's enabled skills ("/" in the box); empty when the host does not list them. */
    var skills: List<SkillHint> = emptyList()
    /** Your agents, from the session view ("@" in the box, coloured tags); empty on older hosts. */
    var agents: List<AgentHint> = emptyList()
    /** What outside text the chat has read (a web page, an MCP reply, a guest): VARA changes and sending out now ask. */
    var outside: Outside? = null
    /** The folder's own files this chat runs without (the owner has not trusted them as they are now). */
    var projectOff: List<String> = emptyList()
    /** Where the session works, and whether the host refuses to work there (a home or system folder). Null when it does not say. */
    var folder: String? = null
    var folderRefused = false
    var problem: Problem? = null
    /** Every mode this person may switch the session to; empty when they may not. */
    var modes: List<String> = emptyList()
    var canSetModel = false
    var agentRuns: List<AgentRun> = emptyList()
        private set
    private var plan: List<PlanPoint> = emptyList()
    /** The number of the last event the loaded view holds, or null on a host that does not say. */
    var seq: Long? = null
        private set

    private fun k(p: String) = p + (n++)

    fun load(view: JSONObject) {
        items.clear(); tools.clear(); approvals.clear(); question = null; live = -1; agentRuns = emptyList()
        seq = if (view.has("seq")) view.optLong("seq") else null
        taken = seq ?: 0L
        title = view.optString("objective")
        state = view.optString("state")
        reason = view.optString("stateReason").ifEmpty { null }
        mode = view.optJSONObject("config")?.optString("mode")?.ifEmpty { null } ?: view.optString("mode").ifEmpty { null }
        model = view.optJSONObject("config")?.optString("model")?.ifEmpty { null } ?: view.optString("model").ifEmpty { null }
        provider = view.optString("provider").ifEmpty { null }
        permissions = view.optString("permissions").ifEmpty { null }
        val can = view.optJSONObject("can")
        canSetPermissions = can?.optBoolean("setPermissions") ?: false
        canSetModel = can?.optBoolean("setModel") ?: false
        modes = if (can?.optBoolean("setMode") == true) files(view.optJSONArray("modeChoices")) else emptyList()
        view.optString("customMode").ifEmpty { null }?.let { mode = it }
        standing(view)
        agents = Mentions.parse(view.optJSONArray("agents"))
        projectOff = files(view.optJSONArray("projectOff"))
        folder = view.optString("folder").ifEmpty { null }
        folderRefused = view.optBoolean("folderRefused")
        outside = view.optString("outside").ifEmpty { null }?.let { Outside(view.optString("outsideKind"), view.optString("outsideDetail").ifEmpty { null }, it) }
        usage(view)
        val t = view.optJSONArray("transcript") ?: JSONArray()
        // What each call answered, by its id: "[OK] …" or "[FAIL] …".
        val answers = HashMap<String, JSONObject>()
        for (i in 0 until t.length()) t.getJSONObject(i).let { m -> if (m.optString("role") == "tool" && m.optString("toolCallId").isNotEmpty()) answers[m.optString("toolCallId")] = m }
        val open = state == "running" || state == "waiting_user"
        for (i in 0 until t.length()) {
            val m = t.getJSONObject(i)
            when (m.optString("role")) {
                "user" -> items += ChatItem.User(k("u"), Attachments.displayText(m.optString("content")), queued = m.optBoolean("queued"))
                "assistant" -> {
                    if (m.optString("content").isNotBlank()) items += ChatItem.Assistant(k("a"), m.optString("content"))
                    val calls = m.optJSONArray("toolCalls")
                    if (calls != null) for (j in 0 until calls.length()) {
                        val call = calls.getJSONObject(j)
                        val name = call.optString("name")
                        val args = call.opt("arguments") ?: call.opt("input")
                        val answer = answers[call.optString("id")]
                        val text = answer?.optString("content").orEmpty()
                        if (name == "complete" && !text.startsWith("[FAIL]")) {
                            // The closing words live in the call itself; said once, even when the model also wrote them out.
                            val summary = runCatching { (args as? JSONObject ?: JSONObject(args.toString())).optString("summary") }.getOrDefault("")
                            if (summary.isNotBlank() && items.lastOrNull() !is ChatItem.Assistant) items += ChatItem.Assistant(k("a"), summary)
                            continue
                        }
                        val (adds, dels) = Steps.lines(name, args)
                        if (name == "delegate") {
                            val run = AgentRuns.plan(call.optString("id"), args, live = answer == null && open)
                            agentRuns = AgentRuns.add(agentRuns, if (answer != null) AgentRuns.finish(run, text) else run)
                        }
                        if (answer == null && open) tools[call.optString("id")] = items.size
                        items += ChatItem.Tool(
                            k("t"), name, ToolRows.detail(name, args),
                            if (text.startsWith("[FAIL]")) "failed" else if (answer == null && open && answers.isNotEmpty()) "running" else "ok",
                            text.removePrefix("[OK]").removePrefix("[FAIL]").trimStart(), adds, dels, between(m.optString("at"), answer?.optString("at").orEmpty()),
                        )
                    }
                }
            }
        }
        // What the model has written so far in the message it is writing now: the live stream goes on from here.
        view.optString("draft").ifEmpty { null }?.let { live = items.size; items += ChatItem.Assistant(k("a"), it, streaming = true) }
        val pa = view.optJSONArray("pendingApprovals") ?: JSONArray()
        for (i in 0 until pa.length()) approval(pa.getJSONObject(i))
        view.optJSONObject("pendingQuestion")?.let { question = Question(it.optString("id"), it.optString("text")) }
        val receipt = view.optJSONObject("proofReceipt")
        if (closing(view)) return
        if (receipt != null) {
            val lines = proofLabel(receipt)
            if (lines.isNotEmpty()) items += ChatItem.Proof(k("pf"), lines, if (state == "completed") !receipt.isNull("checkedBy") && receipt.optString("checkedBy").isNotBlank() else null)
        } else if (state == "completed") checked(view)
    }

    /**
     * Done and checked by a command, or done on the model's own word: never shown as the same thing.
     * A host too old to say (no checkedBy field) gets no line rather than a guess.
     */
    private fun checked(o: JSONObject) {
        if (!o.has("checkedBy")) return
        val by = if (o.isNull("checkedBy")) null else o.optString("checkedBy").ifBlank { null }
        items += ChatItem.Notice(k("v"), checkLabel(by), if (by != null) "good" else "warn")
    }

    /** The proof of a finished session, point by point, as the host judged it. False when the host sent none. */
    private fun closing(view: JSONObject): Boolean {
        val proof = if (view.optString("state") == "completed") ProofView.of(view.optJSONObject("proof")) else null
        if (proof == null) return false
        val from = items.indexOfLast { it is ChatItem.User } + 1
        for (i in items.lastIndex downTo from) items[i].let { if ((it is ChatItem.Proof && it.view != null) || (it is ChatItem.Notice && it.key.startsWith("v"))) items.removeAt(i) }
        items += ChatItem.Proof(k("pf"), emptyList(), proof.proven == proof.total, proof)
        return true
    }

    /** What stopped it and what it plans, as the host says now. */
    private fun standing(view: JSONObject) {
        waiting = view.optJSONObject("waiting")?.let { w -> wait(w, runCatching { Instant.parse(w.optString("since")).toEpochMilli() }.getOrDefault(0).coerceIn(System.currentTimeMillis() - 3_600_000, System.currentTimeMillis())) } ?: waiting?.takeIf { view.optString("state") == "running" }
        problem = view.optJSONObject("problem")?.let { Problem(it.optString("code"), it.optString("detail").ifEmpty { null }) }
        plan = view.optJSONArray("plan")?.let { a -> List(a.length()) { i -> a.getJSONObject(i).let { PlanPoint(it.optString("text"), it.optString("status")) } } } ?: emptyList()
    }

    /** After a run stops: what it cost, what it proved, and why it stopped if it was not done. */
    fun refresh(view: JSONObject) {
        usage(view)
        standing(view)
        closing(view)
    }

    private fun between(from: String, to: String): Long? = runCatching { Instant.parse(to).toEpochMilli() - Instant.parse(from).toEpochMilli() }.getOrNull()?.coerceAtLeast(0)

    fun usage(view: JSONObject) {
        // Re-read with the usage: trusting the folder (here or elsewhere) clears it.
        projectOff = files(view.optJSONArray("projectOff"))
        val u = view.optJSONObject("usage") ?: return
        cost = if (u.isNull("costUsd")) null else u.optDouble("costUsd")
        partial = u.optBoolean("costPartial")
        tokens = usageTokens(u)
    }

    private fun files(a: JSONArray?): List<String> = a?.let { List(it.length()) { i -> it.optString(i) }.filter(String::isNotBlank) } ?: emptyList()

    private fun approval(r: JSONObject) {
        approvals[r.getString("id")] = approvalFromJson(r)
    }

    /** An event the loaded view already holds, seen again: only the agents still at work need it (the view does not keep their steps). */
    fun past(e: JSONObject) {
        val run = agentRuns.lastOrNull()?.takeIf { it.live } ?: return
        when (e.optString("type")) {
            "tool_start" -> if (e.optString("id") == run.key) seenStart = run.key
            "subagent" -> if (seenStart == run.key) agentRuns = agentRuns.dropLast(1) + AgentRuns.event(run, e, at(e))
        }
    }
    private var seenStart: String? = null

    private fun at(e: JSONObject): Long = runCatching { Instant.parse(e.optString("at")).toEpochMilli() }.getOrDefault(System.currentTimeMillis())

    /** What the run waits for (host.ts `waiting`, the `model_wait` event). Counted on this phone's clock. */
    private var waiting: ModelWait? = null
    private fun wait(w: JSONObject, since: Long) = ModelWait(
        w.optString("phase") == "again", w.optString("model"), since,
        w.optString("code").ifEmpty { null }, w.optString("reason").ifEmpty { null }, w.optInt("attempt", 1), w.optInt("of", 1), w.optLong("inMs"),
    )

    /** Applies one live event. Returns true when the screen should re-read the session (cost, resync). */
    /** The last event taken into this view. Two streams of one chat can overlap for a moment (opened twice while Linux starts, or an old one still talking): each numbered event counts once. */
    private var taken = 0L

    /** An event of the live stream with its number (null: it has none, and is only for now). */
    fun live(n: Long?, e: JSONObject): Boolean {
        if (n != null) {
            if (n <= taken) return false
            taken = n
        }
        return event(e)
    }

    fun event(e: JSONObject): Boolean {
        when (e.optString("type")) {
            "model_wait" -> waiting = wait(e, System.currentTimeMillis())
            "thinking" -> if (waiting?.heard != true) waiting = ModelWait(false, waiting?.model ?: model.orEmpty(), waiting?.since ?: System.currentTimeMillis(), heard = true)
            "text", "tool_start", "state", "completed" -> waiting = null
        }
        when (e.optString("type")) {
            // Another provider is in use now: this chat goes on with its model.
            "model_changed" -> { model = e.optString("model").ifEmpty { model }; if (provider != null) provider = e.optString("provider").ifEmpty { provider }; return true }
            "permissions" -> permissions = e.optString("permissions").ifEmpty { permissions }
            "project_untrusted" -> projectOff = files(e.optJSONArray("files")).ifEmpty { projectOff }
            "outside_read" -> outside = outside ?: e.optString("by").ifEmpty { null }?.let { Outside(e.optString("kind"), e.optString("detail").ifEmpty { null }, it) }
            "text" -> {
                if (live >= 0 && live < items.size && items[live] is ChatItem.Assistant) {
                    val a = items[live] as ChatItem.Assistant
                    items[live] = a.copy(text = a.text + e.optString("delta"), streaming = true)
                } else {
                    live = items.size
                    items += ChatItem.Assistant(k("a"), e.optString("delta"), streaming = true)
                }
            }
            // The model starts again: what it says now is a new paragraph, not the end of the last one.
            "turn" -> endLive()
            "message" -> {
                endLive()
                val a = e.optJSONObject("author")
                // Our own message may already be on screen (sent from here): the id matches it.
                val cm = e.optString("clientMsgId")
                if (cm.isNotEmpty() && items.any { it is ChatItem.User && it.key == "cm:$cm" }) {
                    val i = items.indexOfFirst { it.key == "cm:$cm" }
                    items[i] = (items[i] as ChatItem.User).copy(queued = false)
                } else items += ChatItem.User(if (cm.isNotEmpty()) "cm:$cm" else k("u"), Attachments.withNames(e.optString("text"), e.optJSONArray("files").let { f -> List(f?.length() ?: 0) { f!!.optString(it) } }), author = if (a != null && !a.optBoolean("owner")) a.optString("name") else null)
            }
            "tool_start" -> {
                endLive()
                tools[e.optString("id")] = items.size
                val args = e.opt("args") ?: e.opt("input") ?: e.opt("arguments")
                val (adds, dels) = Steps.lines(e.optString("name"), args)
                if (e.optString("name") == "delegate") agentRuns = AgentRuns.add(agentRuns, AgentRuns.plan(e.optString("id"), args, live = true))
                items += ChatItem.Tool(k("t"), e.optString("name"), ToolRows.detail(e.optString("name"), args), "running", adds = adds, dels = dels, startedAt = System.currentTimeMillis())
            }
            "subagent" -> agentRuns.lastOrNull()?.let { run -> agentRuns = agentRuns.dropLast(1) + AgentRuns.event(run, e, at(e)) }
            "tool_end" -> tools[e.optString("id")]?.let { i ->
                val id = e.optString("id")
                agentRuns = agentRuns.map { r -> if (r.key == id) AgentRuns.finish(r, e.optString("output").ifEmpty { e.optString("summary") }) else r }
                val t = items[i] as ChatItem.Tool
                items[i] = t.copy(status = if (e.optBoolean("ok")) "ok" else "failed", output = e.optString("output").ifEmpty { e.optString("summary") }, ms = t.startedAt?.let { System.currentTimeMillis() - it })
            }
            "state" -> {
                state = e.optString("state")
                reason = e.optString("reason").ifEmpty { null }
                if (state != "running") { endLive(); return true }
                problem = null
            }
            "approval_request" -> approval(e.getJSONObject("request"))
            "approval_resolved" -> {
                val asked = approvals.remove(e.optString("id"))
                val by = e.optString("by").ifEmpty { "—" }
                val d = e.optJSONObject("decision")
                if (d != null || e.optBoolean("autoRule")) {
                    val rec = JSONObject()
                        .put("title", asked?.title ?: e.optString("id"))
                        .put("approved", e.optBoolean("approved"))
                        .put("by", by)
                        .put("expired", e.optBoolean("expired"))
                        .put("autoRule", e.optBoolean("autoRule"))
                        .put("waitedMs", e.optLong("waitedMs"))
                        .put("scope", d?.optString("scope") ?: "action")
                        .put("duration", d?.optString("duration") ?: "once")
                        .put("ruleKind", d?.optString("ruleKind") ?: "exact")
                        .put("rulePattern", d?.optString("rulePattern") ?: "")
                        .put("editedDetail", edited(e))
                    items += ChatItem.Proof(k("pf"), listOf(proofDecisionLabel(rec)), e.optBoolean("approved"))
                } else {
                    items += ChatItem.Notice(k("n"), resolvedLabel(e.optBoolean("approved"), by), if (e.optBoolean("approved")) "good" else "warn")
                }
            }
            "question" -> e.optJSONObject("question")?.let { question = Question(it.optString("id"), it.optString("text")) }
            "question_answered" -> question = null
            "completed" -> {
                endLive()
                val summary = e.optString("summary")
                if ((items.lastOrNull { it !is ChatItem.Tool } as? ChatItem.Assistant)?.text?.trim() != summary.trim()) items += ChatItem.Assistant(k("a"), summary)
                checked(e)
            }
            "error" -> items += ChatItem.Notice(k("e"), e.optString("message"), "bad")
            "resync" -> return true
        }
        return false
    }

    /** A request nobody waits for any more: its card goes. */
    fun drop(approvalId: String) { approvals.remove(approvalId) }

    private fun endLive() {
        if (live >= 0 && live < items.size) (items[live] as? ChatItem.Assistant)?.let { items[live] = it.copy(streaming = false) }
        live = -1
    }

    fun addOwn(text: String, clientMsgId: String, queued: Boolean) {
        val i = items.indexOfFirst { it.key == "cm:$clientMsgId" }
        if (i < 0) items += ChatItem.User("cm:$clientMsgId", text, queued = queued)
        else items[i] = (items[i] as ChatItem.User).copy(queued = queued)
    }

    /** A message that was not sent after all. */
    fun dropOwn(clientMsgId: String) { items.indexOfFirst { it.key == "cm:$clientMsgId" }.takeIf { it >= 0 }?.let { items.removeAt(it); tools.entries.forEach { t -> if (t.value > it) t.setValue(t.value - 1) }; if (live > it) live-- } }

    fun state(queued: List<Outbox.Item>): ChatState {
        val shown = items.toMutableList()
        for (q in queued) if (shown.none { it.key == "cm:${q.clientMsgId}" }) shown += ChatItem.User("cm:${q.clientMsgId}", q.text, queued = true)
        return ChatState(
            title = title, place = place, state = state, stateReason = reason, mode = mode, model = model, permissions = permissions,
            costUsd = cost, costPartial = partial, tokens = tokens, conn = conn, copyFrom = copyFrom,
            items = shown, approvals = approvals.values.toList(), question = question,
            canContinueHere = place == Place.COMPUTER, running = state == "running", shared = place == Place.COMPUTER,
            skills = skills,
            agents = agents,
            outside = outside,
            projectOff = projectOff,
            folder = folder,
            folderRefused = folderRefused,
            problem = problem?.takeIf { state != "running" },
            waiting = waiting?.takeIf { state == "running" },
            agentRuns = agentRuns,
            plan = plan,
        )
    }

    /** The words of the conversation, for continuing it on the phone. */
    fun history(): List<Pair<String, String>> = items.mapNotNull {
        when (it) {
            is ChatItem.User -> "user" to it.text
            is ChatItem.Assistant -> "assistant" to it.text
            else -> null
        }
    }
}

/** Input + output tokens from a host's usage block; null when it reports neither (never shown as zero). */
fun usageTokens(u: JSONObject): Long? {
    val i = if (u.has("inputTokens") && !u.isNull("inputTokens")) u.optLong("inputTokens") else null
    val o = if (u.has("outputTokens") && !u.isNull("outputTokens")) u.optLong("outputTokens") else null
    return if (i == null && o == null) null else (i ?: 0L) + (o ?: 0L)
}

/**
 * Outside text the chat has read (security/untrusted.ts on the host). [kind] is web, search, chat, mcp or guest, named
 * in the phone's language; [detail] the site, MCP tool or guest name; [by] the host's English words, for older hosts.
 */
data class Outside(val kind: String, val detail: String?, val by: String)
