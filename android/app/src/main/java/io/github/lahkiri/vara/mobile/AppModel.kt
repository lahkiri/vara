package io.github.lahkiri.vara.mobile

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.lahkiri.vara.mobile.ui.AuditEntry
import io.github.lahkiri.vara.mobile.ui.ChatActions
import io.github.lahkiri.vara.mobile.ui.ChatItem
import io.github.lahkiri.vara.mobile.ui.ChatState
import io.github.lahkiri.vara.mobile.ui.Conn
import io.github.lahkiri.vara.mobile.ui.CostRow
import io.github.lahkiri.vara.mobile.ui.CostSummary
import io.github.lahkiri.vara.mobile.ui.DeviceItem
import io.github.lahkiri.vara.mobile.ui.FileEntry
import io.github.lahkiri.vara.mobile.ui.HostInfo
import io.github.lahkiri.vara.mobile.ui.InboxItem
import io.github.lahkiri.vara.mobile.ui.Approval
import io.github.lahkiri.vara.mobile.ui.ApprovalDecision
import io.github.lahkiri.vara.mobile.ui.formatWait
import io.github.lahkiri.vara.mobile.ui.Place
import io.github.lahkiri.vara.mobile.ui.ProviderInfo
import io.github.lahkiri.vara.mobile.ui.Question
import io.github.lahkiri.vara.mobile.ui.SessionItem
import io.github.lahkiri.vara.mobile.ui.StartOption
import io.github.lahkiri.vara.mobile.ui.StartSet
import io.github.lahkiri.vara.mobile.ui.WorkActions
import io.github.lahkiri.vara.mobile.ui.WorkState
import io.github.lahkiri.vara.mobile.ui.WorkTab
import io.github.lahkiri.vara.mobile.ui.apart
import io.github.lahkiri.vara.mobile.ui.shortModel
import io.github.lahkiri.vara.mobile.ui.Workspace
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

/** A card decision as the host takes it. */
fun decisionJson(d: ApprovalDecision): JSONObject = JSONObject()
    .put("scope", d.scope).put("duration", d.duration).put("ruleKind", d.ruleKind).put("rulePattern", d.rulePattern)
    .apply { if (d.editedDetail != null) put("editedDetail", d.editedDetail) }

/** The answer to a card, as the host takes it. A typed key travels beside the decision, never in it. */
fun answerJson(approved: Boolean, d: ApprovalDecision): JSONObject = JSONObject().put("approved", approved).put("decision", decisionJson(d)).apply { if (approved && d.secret != null) put("secret", d.secret) }

/** One approval decision for the proof receipt, in the app's language. */
fun proofDecisionLine(act: MainActivity, d: JSONObject): String {
    val who = when {
        d.optBoolean("expired") -> act.getString(R.string.n_expired, d.optString("by").ifEmpty { "—" })
        d.optBoolean("autoRule") -> act.getString(R.string.ap_by_rule)
        d.optBoolean("approved") -> act.getString(R.string.approved_by, d.optString("by").ifEmpty { "—" })
        else -> act.getString(R.string.declined_by, d.optString("by").ifEmpty { "—" })
    }
    return decisionLine(act, d.optString("title") + ": " + who, d.optLong("waitedMs"), d.optString("scope"), d.optString("duration"), d.optString("ruleKind"), d.optString("rulePattern"), edited(d))
}

/** What the person changed on the card before the yes; "" when nothing. A missing one is written as null, which must not be read as the word. */
fun edited(d: JSONObject): String = if (d.isNull("editedDetail")) "" else d.optString("editedDetail")

/** What was decided, by whom, and how far the answer reaches when that is more than "this once". */
fun decisionLine(c: android.content.Context, said: String, waitedMs: Long, scope: String, duration: String, rule: String, pattern: String, edited: String): String {
    val parts = arrayListOf(said)
    if (waitedMs >= 5_000) parts += c.getString(R.string.pf_waited, formatWait(waitedMs))
    if (scope.isNotEmpty() && scope != "action") parts += scopeWord(c, scope)
    if (duration.isNotEmpty() && duration != "once") parts += durationWord(c, duration)
    if (rule.isNotEmpty() && rule != "exact") parts += ruleWord(c, rule) + ": " + pattern
    if (edited.isNotEmpty()) parts += c.getString(R.string.ap_edited) + ": " + edited
    return parts.joinToString(c.getString(R.string.comma))
}

/** The host's proof receipt as lines in the app's language. */
fun proofLines(act: MainActivity, receipt: JSONObject): List<String> {
    val lines = ArrayList<String>()
    if (receipt.optString("state") == "completed" && receipt.has("checkedBy")) {
        val by = if (receipt.isNull("checkedBy")) null else receipt.optString("checkedBy").ifBlank { null }
        lines += if (by != null) act.getString(R.string.checked_by, by) else act.getString(R.string.not_checked)
    }
    // Only a finished session is summed up: in one that stopped half way the count said nothing anyone could use.
    val ev = receipt.optJSONObject("evidence")
    if (receipt.optString("state") == "completed" && ev != null && ev.optInt("total") > 0) {
        val run = ev.optJSONObject("latest")?.optString("command").orEmpty()
        lines += act.getString(R.string.pf_evidence, ev.optInt("ok"), ev.optInt("total")) + if (run.isNotEmpty()) act.getString(R.string.comma) + apart(run) else ""
    }
    val decisions = receipt.optJSONArray("decisions")
    if (decisions != null) for (i in decisions.length() - 1 downTo 0) lines += proofDecisionLine(act, decisions.getJSONObject(i))
    return lines
}

/** `month` of the host's cost board (src/core/usage-meter.ts monthReport). */
data class HostMonth(val days: List<Double>, val today: Double, val spent: Double, val forecast: Double?, val unpriced: Int, val sessions: List<Pair<String, Double>>, val limit: Double?) {
    companion object {
        fun of(board: JSONObject): HostMonth? {
            val m = board.optJSONObject("month") ?: return null
            val days = m.optJSONArray("days") ?: JSONArray()
            val list = m.optJSONArray("sessions") ?: JSONArray()
            val l = board.optJSONObject("limits")
            val monthly = l != null && l.optString("unit") == "usd" && l.optJSONObject("window")?.optString("kind") == "month" && l.optDouble("amount", 0.0) > 0
            return HostMonth(
                List(days.length()) { days.optDouble(it, 0.0) }, m.optDouble("today", 0.0), m.optDouble("spent", 0.0),
                if (m.isNull("forecast")) null else m.optDouble("forecast"), m.optInt("unpriced"),
                List(list.length()) { i -> list.getJSONObject(i).let { x -> x.optString("id") to x.optDouble("usd", 0.0) } },
                if (monthly) l!!.optDouble("amount") else null,
            )
        }
    }
}

/**
 * Everything the screens show, from both engines: this phone's sessions (the local engine) and the paired
 * computer's (its API, with offline copies). The screens hold no logic; they read these values and call these
 * functions. All network and file work runs on [App.io]; results are applied on the main thread.
 */
class AppModel(private val act: MainActivity) {
    private val app = act.app
    private val prefs = app.prefs
    private val rt = app.local
    val mirror = app.mirror

    var sessions by mutableStateOf<List<SessionItem>>(emptyList())
        private set
    var inbox by mutableStateOf<List<InboxItem>>(emptyList())
        private set
    var host by mutableStateOf<HostInfo?>(null)
        private set
    var devices by mutableStateOf<List<DeviceItem>>(emptyList())
        private set
    var workspaces by mutableStateOf<List<Workspace>>(emptyList())
        private set
    var loading by mutableStateOf(false)
        private set
    /** Whether the Linux VARA on this phone has a usable model (its own, or one shared from this phone). */
    var linuxHasModel by mutableStateOf(false)
        private set
    /** The computer's own account of the month (null: not asked yet, or a VARA too old to say). */
    var hostMonth by mutableStateOf<HostMonth?>(null)
        private set
    /** Bumped when a setting changes, so screens reading [prefs] recompose. */
    var version by mutableStateOf(0)
        private set

    private var remoteSessions: List<SessionItem> = emptyList()
    private var remoteInbox: List<InboxItem> = emptyList()
    private var localInbox: List<InboxItem> = emptyList()
    private var localSessions: List<SessionItem> = emptyList()
    private var linuxSessions: List<SessionItem> = emptyList()
    private var linuxInbox: List<InboxItem> = emptyList()

    fun touch() { version++ }

    val provider: ProviderInfo?
        get() = app.models.active()?.let { ProviderInfo(it.label, it.model) }

    val phoneReady: Boolean get() = app.models.active() != null

    /** A session in the phone's Linux is at work or waits for an answer: its VARA must not restart now. */
    val linuxWorking: Boolean get() = linuxInbox.isNotEmpty() || linuxSessions.any { it.state == "running" }

    var hostStart by mutableStateOf(StartSet())
        private set
    private var linuxStart by mutableStateOf(StartSet())
    private var startAt = 0L

    /** What a new session here can start with: this phone's own models, or those of its Linux while that runs. */
    val phoneStart: StartSet
        get() = if (app.linux.running && linuxStart.models.isNotEmpty()) linuxStart else app.models.active().let { on ->
            StartSet(app.models.choices().map { StartOption(it.provider + "\n" + it.model, shortModel(it.model), it.label) }, on?.let { it.provider + "\n" + it.model })
        }

    /** Models, modes and folders of the computer and the Linux: read at most once a minute, quietly. */
    private fun loadStarts() {
        if (System.currentTimeMillis() - startAt < 60_000) return
        startAt = System.currentTimeMillis()
        if (prefs.paired) App.io.execute { startSet { m, p -> app.client.call(m, p) }?.let { s -> App.main.post { hostStart = s } } }
        // Without a usable model there its list is only a default nobody chose (gpt-4o): this phone's own models show instead.
        if (app.linux.running) App.io.execute { (if (runCatching { app.linuxLink.hasModel() }.getOrDefault(true)) startSet { m, p -> app.linuxLink.call(m, p) } else StartSet())?.let { s -> App.main.post { linuxStart = s } } }
    }

    /** A model or folder was changed from here: read again now, so the next session starts with it. */
    fun startsChanged() { startAt = 0; loadStarts() }

    private fun startSet(call: (String, String) -> String): StartSet? {
        val m = runCatching { JSONObject(call("GET", "/api/models")) }.getOrNull() ?: return null
        val modes = runCatching { JSONArray(call("GET", "/api/manage/modes")) }.getOrNull()
        val f = runCatching { JSONObject(call("GET", "/api/folder")) }.getOrNull()
        val recent = f?.optJSONArray("recent")
        return StartSet(
            hostModels(m),
            m.optString("current").ifBlank { null },
            listOf("plan", "build") + if (modes == null) emptyList() else List(modes.length()) { modes.getJSONObject(it).optString("name") }.filter { it.isNotBlank() && it != "plan" && it != "build" },
            listOfNotNull(f?.optString("current")?.ifBlank { null }) + if (recent == null) emptyList() else List(recent.length()) { recent.getString(it) },
        )
    }

    fun hostOffline(): HostInfo? = if (!prefs.paired) null else HostInfo(prefs.hostName ?: prefs.localUrl ?: "", null, prefs.hostFingerprint, prefs.localUrl, prefs.remoteUrl, Conn.CONNECTING, null)

    private fun combine() {
        sessions = (localSessions + linuxSessions + remoteSessions).sortedByDescending { it.updatedAt }
        inbox = localInbox + linuxInbox + remoteInbox
    }

    /** This phone's sessions and what they wait for (files only, no network). */
    fun refreshLocal() {
        App.io.execute {
            // One that went on in the full agent is in the list as that one.
            val metas = rt.store.list().filter { it.movedTo != "linux" }
            val items = metas.map { LocalViews.item(it) }
            val waiting = ArrayList<InboxItem>()
            for (m in metas) if (m.state == "waiting_user") {
                val chat = LocalViews.chat(rt, m.id, null, act, rt.fullAgentHere()) ?: continue
                for (ap in chat.approvals) waiting += InboxItem("p:" + m.id, Place.PHONE, m.title, approval = ap)
                chat.question?.let { waiting += InboxItem("p:" + m.id, Place.PHONE, m.title, question = it) }
            }
            App.main.post {
                localSessions = items
                localInbox = waiting
                combine()
            }
        }
    }

    /** Both engines. The computer's list falls back to the offline copy when it cannot be reached. */
    fun refresh() {
        refreshLocal()
        refreshLinux()
        loadStarts()
        if (!prefs.paired) {
            host = null
            remoteSessions = emptyList()
            remoteInbox = emptyList()
            combine()
            return
        }
        if (host == null) host = hostOffline()
        loading = true
        val c = app.client
        App.io.execute {
            val r = runCatching {
                val refused = if (app.outbox.items().isNotEmpty()) app.flushOutbox() else emptyList()
                val pending = JSONArray(c.call("GET", "/api/approvals"))
                val list = JSONArray(c.call("GET", "/api/sessions?all=1"))
                val h = JSONObject(c.call("GET", "/api/host"))
                mirror.saveList(list)
                Triple(pending, list, h) to (refused to c.base)
            }
            App.main.post {
                loading = false
                r.onSuccess { (data, extra) ->
                    val (pending, list, h) = data
                    val (refused, base) = extra
                    refused.forEach { act.toast(act.getString(R.string.outbox_refused) + " " + it) }
                    val needs = HashSet<String>()
                    val waiting = ArrayList<InboxItem>()
                    for (i in 0 until pending.length()) {
                        val it = pending.getJSONObject(i)
                        val sid = it.getString("sessionId")
                        needs += sid
                        val e = it.getJSONObject("event")
                        when (e.optString("type")) {
                            "approval_request" -> {
                                val q = e.getJSONObject("request")
                                waiting += InboxItem("h:$sid", Place.COMPUTER, it.optString("title"), approval = approvalFromJson(q))
                            }
                            "question" -> {
                                val q = e.getJSONObject("question")
                                waiting += InboxItem("h:$sid", Place.COMPUTER, it.optString("title"), question = Question(q.optString("id"), q.optString("text")))
                            }
                        }
                    }
                    remoteSessions = (0 until list.length()).map { RemoteViews.item(list.getJSONObject(it), needs, mirror) }
                    remoteInbox = waiting
                    val proto = h.optInt("protocolVersion", 0)
                    host = HostInfo(
                        h.optString("name").ifEmpty { prefs.hostName ?: "" }, h.optString("version").ifEmpty { null }, h.optString("fingerprint").ifEmpty { prefs.hostFingerprint },
                        prefs.localUrl, prefs.remoteUrl, Conn.LIVE,
                        act.getString(if (base == prefs.remoteUrl) R.string.via_public else R.string.via_local),
                        protocolMismatch = if (proto != Protocol.PROTOCOL_VERSION) act.getString(R.string.s_protocol_mismatch, proto, Protocol.PROTOCOL_VERSION) else null,
                    )
                    combine()
                }
                r.onFailure { e ->
                    val copy = mirror.list()
                    remoteSessions = copy?.first?.let { arr -> (0 until arr.length()).map { RemoteViews.item(arr.getJSONObject(it), emptySet(), mirror) } } ?: remoteSessions
                    remoteInbox = emptyList()
                    host = hostOffline()?.copy(conn = Conn.OFFLINE, error = friendly(act, e))
                    combine()
                }
            }
        }
    }

    /**
     * Sessions of the VARA in this phone's Linux, in the list and in "Needs you" (keys "l:<id>"). While it is off or
     * starting they come from the saved copy: they never leave the list because a program is not running.
     */
    fun refreshLinux() {
        if (!app.linux.running) {
            App.io.execute {
                val saved = if (app.linux.installed() == null) emptyList() else app.linuxMirror.list()?.first?.let { LinuxViews.saved(it, app.linuxMirror) } ?: emptyList()
                App.main.post { if (!app.linux.running) { linuxSessions = saved; linuxInbox = emptyList(); combine() } }
            }
            return
        }
        val link = app.linuxLink
        App.io.execute {
            val r = runCatching { Triple(link.approvals(), link.sessions().also(app.linuxMirror::saveList), runCatching { link.hasModel() }.getOrDefault(false)) }
            App.main.post {
                r.onSuccess { (pending, list, model) ->
                    val (items, waiting) = LinuxViews.read(pending, list, app.linuxMirror)
                    linuxSessions = items
                    linuxInbox = waiting
                    linuxHasModel = model
                    combine()
                }
            }
        }
    }

    fun loadDevices() {
        if (!prefs.paired) return
        val c = app.client
        App.io.execute {
            val r = runCatching { JSONObject(c.call("GET", "/api/devices")).optJSONArray("devices") ?: JSONArray() }
            App.main.post {
                r.onSuccess { arr -> devices = (0 until arr.length()).map { arr.getJSONObject(it) }.map { DeviceItem(it.getString("id"), it.optString("name"), it.optString("kind"), it.optBoolean("current")) } }
            }
        }
    }

    fun loadWorkspaces() {
        if (!prefs.paired) return
        val c = app.client
        App.io.execute {
            val r = runCatching { JSONArray(c.call("GET", "/api/workspaces")) }
            App.main.post { r.onSuccess { arr -> workspaces = (0 until arr.length()).map { arr.getJSONObject(it) }.map { Workspace(it.getString("id"), it.optString("name")) } } }
        }
    }

    /** The month as the computer's own meter counts it: each day, the forecast, and the limit it stops at. */
    fun loadMonth() {
        if (!prefs.paired) return
        val c = app.client
        App.io.execute {
            val r = runCatching { HostMonth.of(JSONObject(c.call("GET", "/api/manage/cost"))) }.getOrNull()
            App.main.post { hostMonth = r }
        }
    }

    /** Approve or decline from the inbox. On the phone it is answered here; on the computer, the host records it. */
    fun decide(item: InboxItem, approve: Boolean, decision: ApprovalDecision) {
        val ap = item.approval ?: return
        val body = answerJson(approve, decision)
        if (item.sessionKey.startsWith("l:")) {
            val sid = item.sessionKey.removePrefix("l:")
            answer { app.linuxLink.call("POST", "/api/sessions/$sid/approvals/${ap.id}", body) }
            return
        }
        if (item.place == Place.PHONE) {
            rt.decide(ap.id, approve, decision) // the engine records the decision in the activity log
            App.main.postDelayed({ refreshLocal() }, 400)
            return
        }
        val sid = item.sessionKey.removePrefix("h:")
        val c = app.client
        answer { c.call("POST", "/api/sessions/$sid/approvals/${ap.id}", body) }
    }

    /** Whatever the host says, the list is read again: a request that is over leaves it. */
    private fun answer(send: () -> Unit) = act.work({
        try { send(); true } catch (e: HttpError) { if (e.status == 404 || e.status == 409 || e.status == 410) false else throw e }
    }, { counted -> if (!counted) act.toast(act.getString(R.string.ap_over)); refresh() }, { act.toast(it.line); refresh() })

    /** Spending, from what this phone recorded per call and what the computer reports per session. */
    fun costSummary(): CostSummary {
        val zone = ZoneId.systemDefault()
        val today = Instant.now().atZone(zone).toLocalDate()
        var dPhone = 0.0; var mPhone = 0.0; var dUnknown = false; var mUnknown = false
        val phoneSessions = HashSet<String>()
        for (e in rt.store.ledgerEntries()) {
            val at = try { Instant.parse(e.optString("at")).atZone(zone).toLocalDate() } catch (_: Exception) { continue }
            if (at.year != today.year || at.month != today.month) continue
            phoneSessions += e.optString("session")
            val c = if (e.isNull("costUsd")) null else e.optDouble("costUsd")
            if (c == null) { mUnknown = true; if (at == today) dUnknown = true } else { mPhone += c; if (at == today) dPhone += c }
        }
        var dPc = 0.0; var mPc = 0.0; var pcN = 0; var pcUnknown = false
        for (s in remoteSessions) {
            val at = try { Instant.parse(s.updatedAt).atZone(zone).toLocalDate() } catch (_: Exception) { continue }
            if (at.year != today.year || at.month != today.month) continue
            pcN++
            if (s.costUsd == null) pcUnknown = true else { mPc += s.costUsd; if (at == today) dPc += s.costUsd }
            if (s.costPartial) pcUnknown = true
        }
        val month = hostMonth
        val phoneDays = DoubleArray(32)
        val bySession = HashMap<String, Double>()
        for (e in rt.store.ledgerEntries()) {
            val at = try { Instant.parse(e.optString("at")).atZone(zone).toLocalDate() } catch (_: Exception) { continue }
            if (at.year != today.year || at.month != today.month || e.isNull("costUsd")) continue
            phoneDays[at.dayOfMonth] += e.optDouble("costUsd")
            bySession.merge(e.optString("session"), e.optDouble("costUsd")) { a, b -> a + b }
        }
        val titles = (localSessions + remoteSessions).associate { it.key to it.title }
        val phoneRows = bySession.map { (id, usd) -> CostRow(titles["p:$id"] ?: act.getString(R.string.untitled), Place.PHONE, usd, false, 1) }
        val hostRows = if (month != null) month.sessions.map { (id, usd) -> CostRow(titles["h:$id"] ?: id, Place.COMPUTER, usd, false, 1) }
            else remoteSessions.filter { (it.costUsd ?: 0.0) > 0 && it.updatedAt.startsWith(today.toString().take(7)) }.map { CostRow(it.title, Place.COMPUTER, it.costUsd, it.costPartial, 1) }
        val rows = (phoneRows + hostRows).sortedByDescending { it.costUsd ?: 0.0 }.take(12)
        if (month != null) {
            val from = maxOf(1, today.dayOfMonth - 8)
            return CostSummary(
                dPhone + month.today, dUnknown || month.unpriced > 0, mPhone + month.spent, mUnknown || month.unpriced > 0, rows,
                limit = month.limit, forecast = month.forecast,
                days = (from..today.dayOfMonth).map { d -> d to phoneDays[d] + (month.days.getOrNull(d - 1) ?: 0.0) },
            )
        }
        return CostSummary(dPhone + dPc, dUnknown || pcUnknown, mPhone + mPc, mUnknown || pcUnknown, rows)
    }

    /** The activity log in the app's language; entries without a known code show as written. */
    fun audit(): List<AuditEntry> = rt.store.auditEntries().map { e ->
        val arg = e.optString("arg")
        val tool = approvalTitle(act, e.optString("tool"), e.optString("tool"))
        val what = when (e.optString("code")) {
            "ap_ok" -> act.getString(R.string.au_approved, "$tool — $arg")
            "ap_no" -> act.getString(R.string.au_declined, "$tool — $arg")
            "ap_expired" -> act.getString(R.string.au_expired, "$tool — $arg")
            "browser_forgot" -> act.getString(R.string.au_browser_forgot)
            "moved" -> act.getString(R.string.au_moved, arg)
            "continued" -> act.getString(R.string.au_continued, arg)
            "model" -> act.getString(R.string.au_model_set, arg)
            "model_key" -> act.getString(R.string.au_model_set_key, arg)
            "key_removed" -> act.getString(R.string.au_key_removed)
            "paired" -> act.getString(R.string.au_paired, arg)
            "signed_out" -> act.getString(R.string.au_signed_out, arg)
            "unpaired" -> act.getString(R.string.au_unpaired, arg)
            else -> e.optString("what")
        }
        val where = when {
            e.has("session") -> act.getString(R.string.au_phone_session, e.optString("session").take(8))
            e.has("hostKey") -> act.getString(R.string.au_host_key, e.optString("hostKey"))
            e.optString("where") == "this phone" -> act.getString(R.string.place_phone)
            e.optString("where").contains("computer") -> act.getString(R.string.place_computer)
            else -> e.optString("where")
        }
        AuditEntry(e.optString("at"), what, where)
    }

    /** The folder a session works in: the app's own one for a phone session, /root/work for a Linux session. */
    fun filesRoot(id: String): java.io.File? = try {
        if (id.startsWith("l:")) app.linux.installed()?.first?.let { d -> java.io.File(app.linux.rootfs(d), "root/work").takeIf { it.isDirectory } }
        else rt.store.workspace(id).root
    } catch (_: Exception) { null }

    fun fileTree(id: String): io.github.lahkiri.vara.mobile.engine.FileTree? = filesRoot(id)?.let { io.github.lahkiri.vara.mobile.engine.FileTree(it) }

    /** Where the Files screen reads: "h:<id>" is a computer session (through the host), anything else is local. */
    fun fileSource(id: String): FileSource? =
        if (id.startsWith("h:")) RemoteFiles(app.client, id.removePrefix("h:")) else fileTree(id)?.let { LocalFiles(it) }
}

/** One open conversation, on either engine. */
abstract class ChatCtl(val key: String) {
    var state by mutableStateOf<ChatState?>(null)
        protected set
    /** The work beside the conversation: which tab is in front, and what it shows. */
    var work by mutableStateOf(WorkState())
        protected set
    abstract fun start()
    abstract fun close()
    abstract fun actions(nav: Nav): ChatActions
}

/** What a chat can ask the app to do: open another screen. */
interface Nav {
    fun back()
    fun openChat(key: String)
    fun openFiles(sessionId: String)
    fun openProvider()
    /** Put the full agent on this phone, and show how far it is. */
    fun installLinux()
    /** Where the models of that session's VARA are kept ("h:<id>", "l:<id>"), or this phone's own ("p:<id>"). */
    fun openModels(key: String)
}

/** A session on this phone: rebuilt from its log after each event, with the answer streamed in as it is written. */
class LocalChat(private val act: MainActivity, private val model: AppModel, private val id: String) : ChatCtl("p:$id") {
    private val rt = act.app.local
    private var off: (() -> Unit)? = null
    private val browser = BrowserWatch(rt.desk(id), { Problems.of(act, it) }, act::copyPlain) { b -> work = work.copy(browser = b) }

    init { work = work.copy(tabs = listOf(WorkTab.TALK, WorkTab.BROWSER)) }
    private val live = StringBuilder()
    private var base: ChatState? = null
    /** A message just sent, shown at once until the log has it (0.7.0 showed an empty chat for that moment). */
    private var pending: String? = null

    override fun start() {
        off = rt.listen { sid, e ->
            if (sid != id) return@listen
            val type = e.optString("type")
            App.main.post {
                if (type == "browser") { if (off != null) browser.news(e) }
                else if (type == "text" && e.has("delta")) {
                    live.append(e.optString("delta"))
                    show()
                } else {
                    if (type == "text" || type == "error" || type == "turn_end" || type == "tool_start") live.setLength(0)
                    reload()
                }
            }
        }
        reload()
        browser.peek()
        // The full agent is on this phone: the session goes on in it, with its commands, changes and preview.
        val m = rt.store.meta(id)
        if (rt.fullAgentHere() && !rt.isRunning(id) && m != null && m.movedTo == null && m.state != "waiting_user") upgrade { act.openChat("l:$it") }
    }

    private fun upgrade(then: (String) -> Unit) {
        if (upgrading) return
        upgrading = true
        act.work({ act.app.toFullAgent(id) }, { upgrading = false; if (off != null) then(it) }, { upgrading = false; if (off != null) act.toast(it.line) })
    }
    private var upgrading = false

    override fun close() { off?.invoke(); off = null; browser.end() }

    private fun reload() {
        App.io.execute {
            val s = LocalViews.chat(rt, id, null, act, rt.fullAgentHere())
            App.main.post {
                base = s
                show()
                model.refreshLocal()
            }
        }
    }

    private fun show() {
        val b = base ?: return
        val p = pending
        if (p != null && b.items.any { it is ChatItem.User && it.text == p }) pending = null
        var items = b.items
        pending?.let { items = items + ChatItem.User("pending", it) }
        if (live.isNotEmpty() && b.running) items = items + ChatItem.Assistant("live", live.toString(), streaming = true)
        state = b.copy(items = items, running = b.running || pending != null)
    }

    /** startSession sends the first message before this chat opens: show it until the log catches up. */
    fun expect(text: String) {
        pending = text.trim()
        show()
    }

    override fun actions(nav: Nav) = ChatActions(
        back = nav::back,
        send = { text, picks -> send(text, picks, nav) },
        copy = act::copyPlain,
        share = act::shareText,
        decide = { aid, ok, decision -> rt.decide(aid, ok, decision) }, // the engine records the decision in the activity log
        pause = { rt.stop(id) },
        stop = { rt.stop(id); rt.closeBrowser(id) },
        moveToComputer = { moveToComputer(nav) },
        installLinux = nav::installLinux,
        files = { nav.openFiles(id) },
        openMoved = { rt.store.meta(id)?.let { m -> m.remoteId?.let { nav.openChat((if (m.movedTo == "linux") "l:" else "h:") + it) } } },
        retry = { reload() },
        setLimit = {
            val current = rt.store.meta(id)?.budgetUsd ?: act.app.prefs.budgetUsd
            act.pickLimit(R.string.budget_this_session, current) { v -> App.io.execute { rt.engine.setBudget(id, v); App.main.post { reload() } } }
        },
        pickModel = { pickModel(nav) },
        setMode = ::pickMode,
        goOn = { send(act.getString(R.string.er_continue_say), emptyList(), nav) },
        models = nav::openProvider,
        browser = browser.actions(act::updateWebEngine),
        work = WorkActions(tab = { t -> work = work.copy(tab = t) }),
    )

    /** This session's model, from every provider with a key on this phone. New sessions keep their own default. */
    private fun pickModel(nav: Nav) {
        val list = act.app.models.choices()
        val m = rt.store.meta(id) ?: return
        val labels = list.map { apart(shortModel(it.model)) + ", " + apart(it.label) } + act.getString(R.string.models_more)
        act.showDialog(io.github.lahkiri.vara.mobile.ui.DialogSpec.Choice(act.getString(R.string.pv_model), labels, list.indexOfFirst { it.provider == m.provider && it.model == m.model }, { i ->
            val c = list.getOrNull(i)
            if (c == null) nav.openProvider() else App.io.execute { rt.setModel(id, c); App.main.post { reload() } }
        }))
    }

    private fun pickMode() {
        val modes = listOf("plan", "build")
        act.showDialog(io.github.lahkiri.vara.mobile.ui.DialogSpec.Choice(act.getString(R.string.ns_mode), modes.map { modeWord(act, it) }, modes.indexOf(rt.store.meta(id)?.mode ?: "build"), { i ->
            App.io.execute { rt.setMode(id, modes[i]); App.main.post { reload() } }
        }))
    }

    private fun send(text: String, picks: List<PickedFile>, nav: Nav) {
        // The light agent answers only while the full one is not on this phone.
        if (rt.fullAgentHere() && !rt.isRunning(id)) {
            expect(text)
            act.work({
                val there = act.app.toFullAgent(id)
                val body = JSONObject().put("text", text).put("clientMsgId", Protocol.clientMsgId())
                if (picks.isNotEmpty()) body.put("attachments", JSONArray().apply { for (p in picks) put(act.app.linuxLink.upload(AttachmentIO.open(act, p))) })
                act.app.linuxLink.call("POST", "/api/sessions/$there/messages", body)
                there
            }, { nav.openChat("l:$it") }, { pending = null; show(); act.toast(it.line) })
            return
        }
        if (act.app.models.choices().isEmpty()) {
            act.toast(act.getString(R.string.need_key))
            nav.openProvider()
            return
        }
        val shown = text.ifBlank { act.getString(R.string.attach_sending) }
        if (!rt.send(id, text, Protocol.clientMsgId(), picks)) act.toast(act.getString(R.string.still_working)) else expect(shown)
    }

    /** Spec §4.3: the bundle goes up and is checked by the computer; only then does this copy stop being the owner. */
    private fun moveToComputer(nav: Nav) {
        val app = act.app
        if (!app.prefs.paired) {
            act.toast(act.getString(R.string.move_need_pair))
            return
        }
        val c = app.client
        act.work({
            val bundle = rt.engine.exportBundle(id)
            JSONObject(c.call("POST", "/api/sessions/import", bundle)).getString("id")
        }, { remoteId ->
            rt.engine.markMoved(id, "computer", remoteId)
            rt.closeBrowser(id)
            act.toast(act.getString(R.string.moved_done))
            nav.openChat("h:$remoteId")
        }, { err ->
            // Nothing changed here: the session is still this phone's.
            act.toast(act.getString(R.string.move_failed, err.line))
        })
    }
}

/** Between a provider and its model in a [StartOption] of a computer. */
private const val FROM = '\t'

/** What a new session on a computer may start with: every provider that can answer there, the default one first. */
internal fun hostModels(m: JSONObject): List<StartOption> {
    val default = m.optString("provider")
    val all = m.optJSONArray("providers")
    if (all == null || all.length() == 0) {
        val names = m.optJSONArray("allowed") ?: return emptyList()
        return List(names.length()) { i -> names.getString(i).let { StartOption(it, shortModel(it), default.ifBlank { null }) } }
    }
    return List(all.length()) { all.getJSONObject(it) }.flatMap { p ->
        val name = p.optString("name")
        val ids = p.optJSONArray("models") ?: JSONArray()
        List(ids.length()) { i -> ids.getString(i).let { StartOption(if (name == default) it else name + FROM + it, shortModel(it), p.optString("label").ifBlank { name }) } }
    }
}

/** The chosen model, and its provider when it is not the default one. */
internal fun JSONObject.putModel(id: String): JSONObject = if (FROM in id) put("provider", id.substringBefore(FROM)).put("model", id.substringAfter(FROM)) else put("model", id)
