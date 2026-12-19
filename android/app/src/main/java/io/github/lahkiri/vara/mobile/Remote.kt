package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.ui.Approval
import io.github.lahkiri.vara.mobile.ui.ChatItem
import io.github.lahkiri.vara.mobile.ui.ChatState
import io.github.lahkiri.vara.mobile.ui.Conn
import io.github.lahkiri.vara.mobile.ui.Place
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
        )
    }
}

/**
 * A computer session on screen: the host's view of it, then the live stream applied on top. Holds no Android
 * views: it produces a [ChatState] for the Compose screen.
 */
class RemoteTranscript(private val resolvedLabel: (approved: Boolean, by: String) -> String, val id: String) {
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
    var cost: Double? = null
    var partial = false
    var conn = Conn.CONNECTING
    var copyFrom: String? = null

    private fun k(p: String) = p + (n++)

    fun load(view: JSONObject) {
        items.clear(); tools.clear(); approvals.clear(); question = null; live = -1
        title = view.optString("objective")
        state = view.optString("state")
        reason = view.optString("stateReason").ifEmpty { null }
        mode = view.optJSONObject("config")?.optString("mode")?.ifEmpty { null } ?: view.optString("mode").ifEmpty { null }
        model = view.optJSONObject("config")?.optString("model")?.ifEmpty { null } ?: view.optString("model").ifEmpty { null }
        usage(view)
        val t = view.optJSONArray("transcript") ?: JSONArray()
        for (i in 0 until t.length()) {
            val m = t.getJSONObject(i)
            when (m.optString("role")) {
                "user" -> items += ChatItem.User(k("u"), m.optString("content"))
                "assistant" -> {
                    if (m.optString("content").isNotBlank()) items += ChatItem.Assistant(k("a"), m.optString("content"))
                    val calls = m.optJSONArray("toolCalls")
                    if (calls != null) for (j in 0 until calls.length()) {
                        val call = calls.getJSONObject(j)
                        items += ChatItem.Tool(k("t"), call.optString("name"), argSummary(call.opt("arguments") ?: call.opt("input")), "ok")
                    }
                }
            }
        }
        val pa = view.optJSONArray("pendingApprovals") ?: JSONArray()
        for (i in 0 until pa.length()) approval(pa.getJSONObject(i))
        view.optJSONObject("pendingQuestion")?.let { question = Question(it.optString("id"), it.optString("text")) }
    }

    fun usage(view: JSONObject) {
        val u = view.optJSONObject("usage") ?: return
        cost = if (u.isNull("costUsd")) null else u.optDouble("costUsd")
        partial = u.optBoolean("costPartial")
    }

    private fun approval(r: JSONObject) {
        approvals[r.getString("id")] = Approval(r.getString("id"), r.optString("title"), r.optString("detail"), r.optString("expiresAt").ifEmpty { null }, r.optString("action").ifEmpty { null })
    }

    private fun argSummary(a: Any?): String {
        val o = when (a) { is JSONObject -> a; is String -> try { JSONObject(a) } catch (_: Exception) { null }; else -> null } ?: return ""
        for (key in listOf("path", "command", "file", "url", "query", "pattern")) o.optString(key).takeIf { it.isNotEmpty() }?.let { return it }
        return o.toString().take(80)
    }

    /** Applies one live event. Returns true when the screen should re-read the session (cost, resync). */
    fun event(e: JSONObject): Boolean {
        when (e.optString("type")) {
            "text" -> {
                if (live >= 0 && live < items.size && items[live] is ChatItem.Assistant) {
                    val a = items[live] as ChatItem.Assistant
                    items[live] = a.copy(text = a.text + e.optString("delta"), streaming = true)
                } else {
                    live = items.size
                    items += ChatItem.Assistant(k("a"), e.optString("delta"), streaming = true)
                }
            }
            "message" -> {
                endLive()
                val a = e.optJSONObject("author")
                // Our own message may already be on screen (sent from here): the id matches it.
                val cm = e.optString("clientMsgId")
                if (cm.isNotEmpty() && items.any { it is ChatItem.User && it.key == "cm:$cm" }) {
                    val i = items.indexOfFirst { it.key == "cm:$cm" }
                    items[i] = (items[i] as ChatItem.User).copy(queued = false)
                } else items += ChatItem.User(if (cm.isNotEmpty()) "cm:$cm" else k("u"), e.optString("text"), author = if (a != null && !a.optBoolean("owner")) a.optString("name") else null)
            }
            "tool_start" -> {
                endLive()
                tools[e.optString("id")] = items.size
                items += ChatItem.Tool(k("t"), e.optString("name"), argSummary(e.opt("args") ?: e.opt("input") ?: e.opt("arguments")), "running")
            }
            "tool_end" -> tools[e.optString("id")]?.let { i ->
                val t = items[i] as ChatItem.Tool
                items[i] = t.copy(status = if (e.optBoolean("ok")) "ok" else "failed", output = e.optString("output").ifEmpty { e.optString("summary") })
            }
            "state" -> {
                state = e.optString("state")
                reason = e.optString("reason").ifEmpty { null }
                if (state != "running") { endLive(); return true }
            }
            "approval_request" -> approval(e.getJSONObject("request"))
            "approval_resolved" -> {
                approvals.remove(e.optString("id"))
                val by = e.optString("by").ifEmpty { "—" }
                items += ChatItem.Notice(k("n"), resolvedLabel(e.optBoolean("approved"), by), if (e.optBoolean("approved")) "good" else "warn")
            }
            "question" -> e.optJSONObject("question")?.let { question = Question(it.optString("id"), it.optString("text")) }
            "question_answered" -> question = null
            "completed" -> { endLive(); items += ChatItem.Assistant(k("a"), e.optString("summary")) }
            "error" -> items += ChatItem.Notice(k("e"), e.optString("message"), "bad")
            "resync" -> return true
        }
        return false
    }

    private fun endLive() {
        if (live >= 0 && live < items.size) (items[live] as? ChatItem.Assistant)?.let { items[live] = it.copy(streaming = false) }
        live = -1
    }

    fun addOwn(text: String, clientMsgId: String, queued: Boolean) {
        val i = items.indexOfFirst { it.key == "cm:$clientMsgId" }
        if (i < 0) items += ChatItem.User("cm:$clientMsgId", text, queued = queued)
        else items[i] = (items[i] as ChatItem.User).copy(queued = queued)
    }

    fun state(queued: List<Outbox.Item>): ChatState {
        val shown = items.toMutableList()
        for (q in queued) if (shown.none { it.key == "cm:${q.clientMsgId}" }) shown += ChatItem.User("cm:${q.clientMsgId}", q.text, queued = true)
        return ChatState(
            title = title, place = Place.COMPUTER, state = state, stateReason = reason, mode = mode, model = model,
            costUsd = cost, costPartial = partial, conn = conn, copyFrom = copyFrom,
            items = shown, approvals = approvals.values.toList(), question = question,
            canContinueHere = true, running = state == "running", shared = true,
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
