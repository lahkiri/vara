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
import io.github.lahkiri.vara.mobile.ui.Workspace
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

/** A card decision as the host takes it. */
fun decisionJson(d: ApprovalDecision): JSONObject = JSONObject()
    .put("scope", d.scope).put("duration", d.duration).put("ruleKind", d.ruleKind).put("rulePattern", d.rulePattern)
    .apply { if (d.editedDetail != null) put("editedDetail", d.editedDetail) }

/** One approval decision for the proof receipt, in the app's language. */
fun proofDecisionLine(act: MainActivity, d: JSONObject): String {
    val who = when {
        d.optBoolean("expired") -> act.getString(R.string.n_expired, d.optString("by").ifEmpty { "—" })
        d.optBoolean("autoRule") -> act.getString(R.string.ap_by_rule)
        d.optBoolean("approved") -> act.getString(R.string.approved_by, d.optString("by").ifEmpty { "—" })
        else -> act.getString(R.string.declined_by, d.optString("by").ifEmpty { "—" })
    }
    val line = act.getString(
        R.string.pf_decision, d.optString("title") + " — " + who, formatWait(d.optLong("waitedMs")),
        scopeWord(act, d.optString("scope").ifEmpty { "action" }), durationWord(act, d.optString("duration").ifEmpty { "once" }),
        ruleWord(act, d.optString("ruleKind").ifEmpty { "exact" }) + ": " + d.optString("editedDetail").ifEmpty { d.optString("rulePattern") },
    )
    return line + if (d.optString("editedDetail").isNotEmpty()) ", " + act.getString(R.string.ap_edited) else ""
}

/** The host's proof receipt as lines in the app's language. */
fun proofLines(act: MainActivity, receipt: JSONObject): List<String> {
    val lines = ArrayList<String>()
    if (receipt.optString("state") == "completed" && receipt.has("checkedBy")) {
        val by = if (receipt.isNull("checkedBy")) null else receipt.optString("checkedBy").ifBlank { null }
        lines += if (by != null) act.getString(R.string.checked_by, by) else act.getString(R.string.not_checked)
    }
    val ev = receipt.optJSONObject("evidence")
    if (ev != null && ev.optInt("total") > 0) {
        lines += act.getString(R.string.pf_evidence, ev.optInt("ok"), ev.optInt("total"))
        val latest = ev.optJSONObject("latest")
        if (latest != null) {
            var what = latest.optString("kind")
            if (latest.optString("command").isNotEmpty()) what += " " + latest.optString("command") + if (latest.has("exitCode")) " → " + latest.optInt("exitCode") else ""
            val files = latest.optJSONArray("files")
            if (files != null && files.length() > 0) what += " " + (0 until minOf(3, files.length())).joinToString(", ") { files.optString(it) }
            lines += act.getString(R.string.pf_latest, what)
        }
    }
    val decisions = receipt.optJSONArray("decisions")
    if (decisions != null) for (i in decisions.length() - 1 downTo 0) lines += proofDecisionLine(act, decisions.getJSONObject(i))
    if (receipt.optInt("waiting") > 0) lines += act.getString(R.string.pf_waiting_now, receipt.optInt("waiting"))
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
        get() = if (!prefs.hasKey) null else ProviderInfo(prefs.provider, prefs.model, prefs.baseUrl, true, prefs.keyHint)

    val phoneReady: Boolean get() = prefs.hasKey

    /** A session in the phone's Linux is at work or waits for an answer: its VARA must not restart now. */
    val linuxWorking: Boolean get() = linuxInbox.isNotEmpty() || linuxSessions.any { it.state == "running" }

    fun hostOffline(): HostInfo? = if (!prefs.paired) null else HostInfo(prefs.hostName ?: prefs.localUrl ?: "", null, prefs.hostFingerprint, prefs.localUrl, prefs.remoteUrl, Conn.CONNECTING, null)

    private fun combine() {
        sessions = (localSessions + linuxSessions + remoteSessions).sortedByDescending { it.updatedAt }
        inbox = localInbox + linuxInbox + remoteInbox
    }

    /** This phone's sessions and what they wait for (files only, no network). */
    fun refreshLocal() {
        App.io.execute {
            val metas = rt.store.list()
            val items = metas.map { LocalViews.item(it) }
            val waiting = ArrayList<InboxItem>()
            for (m in metas) if (m.state == "waiting_user") {
                val chat = LocalViews.chat(rt, m.id, null, act, rt.linuxRunning()) ?: continue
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
                val list = JSONArray(c.call("GET", "/api/sessions"))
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

    /** Sessions of the VARA in this phone's Linux, when it runs: in the list and in "Needs you" (keys "l:<id>"). */
    fun refreshLinux() {
        if (!app.linux.running) {
            if (linuxSessions.isNotEmpty() || linuxInbox.isNotEmpty() || linuxHasModel) { linuxSessions = emptyList(); linuxInbox = emptyList(); linuxHasModel = false; combine() }
            return
        }
        val link = app.linuxLink
        App.io.execute {
            val r = runCatching { Triple(link.approvals(), link.sessions(), runCatching { link.hasModel() }.getOrDefault(false)) }
            App.main.post {
                r.onSuccess { (pending, list, model) ->
                    val (items, waiting) = LinuxViews.read(pending, list, mirror)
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
        val body = JSONObject().put("approved", approve).put("decision", decisionJson(decision))
        if (item.sessionKey.startsWith("l:")) {
            val sid = item.sessionKey.removePrefix("l:")
            act.work({ app.linuxLink.call("POST", "/api/sessions/$sid/approvals/${ap.id}", body) }, { refresh() })
            return
        }
        if (item.place == Place.PHONE) {
            rt.decide(ap.id, approve, decision) // the engine records the decision in the activity log
            App.main.postDelayed({ refreshLocal() }, 400)
            return
        }
        val sid = item.sessionKey.removePrefix("h:")
        val c = app.client
        act.work({ c.call("POST", "/api/sessions/$sid/approvals/${ap.id}", body) }, { refresh() })
    }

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
    /** Every change a session made; [key] is "h:<id>" or "l:<id>". */
    fun openChanges(key: String)
}

/** A session on this phone: rebuilt from its log after each event, with the answer streamed in as it is written. */
class LocalChat(private val act: MainActivity, private val model: AppModel, private val id: String) : ChatCtl("p:$id") {
    private val rt = act.app.local
    private var off: (() -> Unit)? = null
    private val live = StringBuilder()
    private var base: ChatState? = null
    /** A message just sent, shown at once until the log has it (0.7.0 showed an empty chat for that moment). */
    private var pending: String? = null

    override fun start() {
        off = rt.listen { sid, e ->
            if (sid != id) return@listen
            val type = e.optString("type")
            App.main.post {
                if (type == "text" && e.has("delta")) {
                    live.append(e.optString("delta"))
                    show()
                } else {
                    if (type == "text" || type == "error" || type == "turn_end" || type == "tool_start") live.setLength(0)
                    reload()
                }
            }
        }
        reload()
    }

    override fun close() { off?.invoke(); off = null }

    private fun reload() {
        App.io.execute {
            val s = LocalViews.chat(rt, id, null, act, rt.linuxRunning())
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
        decide = { aid, ok, decision -> rt.decide(aid, ok, decision) }, // the engine records the decision in the activity log
        pause = { rt.stop(id) },
        stop = { rt.stop(id) },
        moveToComputer = { moveToComputer(nav) },
        continueOnLinux = { continueOnLinux(nav) },
        files = { nav.openFiles(id) },
        openMoved = { rt.store.meta(id)?.remoteId?.let { nav.openChat("h:$it") } },
        retry = { reload() },
        setLimit = {
            val current = rt.store.meta(id)?.budgetUsd ?: act.app.prefs.budgetUsd
            act.pickLimit(R.string.budget_this_session, current) { v -> App.io.execute { rt.engine.setBudget(id, v); App.main.post { reload() } } }
        },
        pickModel = nav::openProvider,
    )

    private fun send(text: String, picks: List<PickedFile>, nav: Nav) {
        if (!act.app.prefs.hasKey) {
            act.toast(act.getString(R.string.need_key))
            nav.openProvider()
            return
        }
        val shown = text.ifBlank { act.getString(R.string.attach_sending) }
        if (!rt.send(id, text, Protocol.clientMsgId(), picks)) act.toast(act.getString(R.string.still_working)) else expect(shown)
    }

    /** One tap: the words so far become a session in the Linux VARA on this phone (127.0.0.1 only). */
    private fun continueOnLinux(nav: Nav) {
        val app = act.app
        if (!app.linux.running) {
            act.toast(act.getString(R.string.lx_start_first))
            return
        }
        act.work({
            val link = app.linuxLink
            if (!link.hasModel() && !app.shareModelWithLinux()) null
            else JSONObject(link.call("POST", "/api/sessions/import", rt.engine.exportBundle(id))).getString("id")
        }, { linuxId ->
            if (linuxId == null) act.toast(act.getString(R.string.lx_need_model)) else nav.openChat("l:$linuxId")
        })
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
            act.toast(act.getString(R.string.moved_done))
            nav.openChat("h:$remoteId")
        }, { err ->
            // Nothing changed here: the session is still this phone's.
            act.toast(act.getString(R.string.move_failed, err))
        })
    }
}

/** A session on the computer: its view, the live stream on top, and an offline copy saved after each change. */
class RemoteChat(private val act: MainActivity, private val model: AppModel, private val id: String) : ChatCtl("h:$id") {
    private val app = act.app
    private val rc = RemoteTranscript({ ok, by -> act.getString(if (ok) R.string.approved_by else R.string.declined_by, by) }, id, checkLabel = { if (it != null) act.getString(R.string.checked_by, it) else act.getString(R.string.not_checked) }, proofLabel = { proofLines(act, it) }, proofDecisionLabel = { proofDecisionLine(act, it) })
    private var stream: EventStream? = null
    private var unsent: Pair<String, String>? = null
    @Volatile private var closed = false

    override fun start() = load()

    override fun close() {
        closed = true
        stream?.stop()
        stream = null
    }

    private fun publish() { state = rc.state(app.outbox.forSession(id)) }

    private fun load() {
        stream?.stop()
        val c = app.client
        App.io.execute {
            val r = runCatching {
                val lastSeq = JSONObject(c.call("GET", "/api/sessions/$id/log?since=0&limit=1")).optLong("lastSeq", 0)
                lastSeq to JSONObject(c.call("GET", "/api/sessions/$id"))
            }
            r.onSuccess { (_, view) -> app.mirror.saveSession(id, view) }
            val skills = if (r.isSuccess) runCatching { Slash.parse(JSONArray(c.call("GET", "/api/manage/skills"))) }.getOrDefault(emptyList()) else emptyList()
            App.main.post {
                if (closed) return@post
                r.onSuccess { (lastSeq, view) ->
                    rc.load(view)
                    rc.skills = skills
                    rc.copyFrom = null
                    rc.conn = Conn.CONNECTING
                    publish()
                    openStream(lastSeq)
                }
                r.onFailure { e ->
                    val copy = app.mirror.session(id)
                    if (copy != null) {
                        rc.load(copy.first)
                        rc.copyFrom = copy.second
                    } else act.toast(friendly(act, e))
                    rc.conn = Conn.OFFLINE
                    publish()
                }
            }
        }
    }

    private fun openStream(lastSeq: Long) {
        val c = app.client
        stream = EventStream(c, "/api/sessions/$id/events", lastSeq.toString(), { _, _, data ->
            App.main.post {
                if (closed) return@post
                val e = try { JSONObject(data) } catch (_: Exception) { return@post }
                if (e.optString("type") == "revoked") {
                    act.toast(act.getString(R.string.err_signed_out))
                    stream?.stop()
                    return@post
                }
                if (e.optString("type") == "resync") return@post load()
                if (rc.event(e)) refreshView()
                publish()
            }
        }, { ok, _ ->
            val refused = if (ok && app.outbox.forSession(id).isNotEmpty()) app.flushOutbox(id) else emptyList()
            App.main.post {
                if (closed) return@post
                rc.conn = if (ok) Conn.LIVE else Conn.OFFLINE
                refused.forEach { act.toast(act.getString(R.string.outbox_refused) + " " + it) }
                publish()
            }
        }).start()
    }

    /** After a run stops: the cost changed, and the offline copy is brought up to date. */
    private fun refreshView() {
        val c = app.client
        App.io.execute {
            val r = runCatching { JSONObject(c.call("GET", "/api/sessions/$id")) }
            r.onSuccess { app.mirror.saveSession(id, it) }
            App.main.post { r.onSuccess { if (!closed) { rc.refresh(it); publish() } } }
        }
    }

    override fun actions(nav: Nav) = ChatActions(
        back = nav::back,
        send = { text, picks -> send(text, picks) },
        decide = { aid, ok, decision ->
            val c = app.client
            act.work({ c.call("POST", "/api/sessions/$id/approvals/$aid", JSONObject().put("approved", ok).put("decision", decisionJson(decision))) }, { })
        },
        pause = { val c = app.client; act.work({ c.call("POST", "/api/sessions/$id/pause") }, { act.toast(act.getString(R.string.paused_done)) }) },
        stop = { val c = app.client; act.work({ c.call("POST", "/api/sessions/$id/stop") }, { act.toast(act.getString(R.string.stopped_done)) }) },
        continueHere = { continueHere(nav) },
        retry = { load() },
        setPermissions = if (rc.canSetPermissions) ::pickPermissions else null,
        // The host refuses anyone but the owner; the banner shows only to the owner (the view says so only to them).
        trustFolder = { val c = app.client; act.work({ c.call("POST", "/api/sessions/$id/trust-folder") }, { act.toast(act.getString(R.string.chat_trusted)); load() }) },
        // The computer's working folder for this session (owner devices; the host refuses anyone else).
        changes = { nav.openChanges("h:$id") },
        undoAll = { act.confirmUndoAll("h:$id") { load() } },
        files = { nav.openFiles("h:$id") },
    )

    /** The four modes, said plainly. Enforced by the computer's engine; only the owner's devices may change it. */
    private fun pickPermissions() {
        val modes = listOf("ask", "risky", "auto", "bypass")
        val labels = listOf(R.string.perm_ask_long, R.string.perm_risky_long, R.string.perm_auto_long, R.string.perm_bypass_long).map(act::getString)
        act.showDialog(io.github.lahkiri.vara.mobile.ui.DialogSpec.Choice(act.getString(R.string.perm_title), labels, modes.indexOf(rc.permissions ?: "risky").coerceAtLeast(0), { i ->
            val mode = modes[i]
            val c = app.client
            act.work({ c.call("POST", "/api/sessions/$id/permissions", JSONObject().put("permissions", mode)) }, { rc.permissions = mode; publish() })
        }, act.getString(R.string.perm_body)))
    }

    private fun send(msg: String, picks: List<PickedFile> = emptyList()) {
        val c = app.client
        val box = app.outbox
        // The same text sent again after a failure keeps its id: the host delivers it once.
        val clientMsgId = unsent?.takeIf { it.first == msg }?.second ?: Protocol.clientMsgId()
        unsent = msg to clientMsgId
        rc.addOwn(msg, clientMsgId, queued = true)
        publish()
        App.io.execute {
            val outcome: String? = try {
                if (box.forSession(id).isNotEmpty()) app.flushOutbox(id)
                if (box.forSession(id).isNotEmpty()) throw java.io.IOException("still offline")
                val body = JSONObject().put("text", msg).put("clientMsgId", clientMsgId)
                if (picks.isNotEmpty()) {
                    val ids = JSONArray()
                    for (pick in picks) ids.put(c.upload(pick.name, AttachmentIO.read(act, pick)))
                    body.put("attachments", ids)
                }
                c.call("POST", "/api/sessions/$id/messages", body)
                null
            } catch (e: HttpError) {
                friendly(act, e)
            } catch (e: java.io.IOException) {
                // Attachments are not queued offline (the picker grant may not survive);
                // say so instead of pretending the message will go later.
                if (picks.isNotEmpty()) act.getString(R.string.attach_offline) else { box.add(Outbox.Item(id, msg, clientMsgId)); "queued" }
            }
            App.main.post {
                when (outcome) {
                    null -> { unsent = null; rc.addOwn(msg, clientMsgId, queued = false) }
                    "queued" -> unsent = null
                    else -> act.toast(outcome)
                }
                publish()
            }
        }
    }

    /** Spec §4.3, computer → phone: a new phone session from the words so far. The phone's limits apply from here. */
    private fun continueHere(nav: Nav) {
        if (!app.prefs.hasKey) {
            act.toast(act.getString(R.string.need_key))
            nav.openProvider()
            return
        }
        val title = rc.title
        val history = rc.history()
        act.work({ app.local.createFrom(title, history) }, { m -> nav.openChat("p:" + m.id) })
    }
}

/**
 * A session in the VARA inside this phone's Linux, shown in the native chat: the same stream, messages, approvals,
 * stop and files as a computer session, over 127.0.0.1 with the Linux owner token. Shell, npm and git calls arrive
 * as tool steps and open to their output. Keyed "l:<id>".
 */
class LinuxChat(private val act: MainActivity, private val model: AppModel, private val id: String) : ChatCtl("l:$id") {
    private val app = act.app
    private val link = app.linuxLink
    private val rc = RemoteTranscript({ ok, by -> act.getString(if (ok) R.string.approved_by else R.string.declined_by, by) }, id, Place.PHONE, checkLabel = { if (it != null) act.getString(R.string.checked_by, it) else act.getString(R.string.not_checked) }, proofLabel = { proofLines(act, it) }, proofDecisionLabel = { proofDecisionLine(act, it) })
    private var stream: EventStream? = null
    private var unsent: Pair<String, String>? = null
    @Volatile private var closed = false

    override fun start() = load()

    override fun close() {
        closed = true
        stream?.stop()
        stream = null
    }

    private fun publish() { state = rc.state(emptyList()) }

    private fun load() {
        stream?.stop()
        App.io.execute {
            val r = runCatching {
                val lastSeq = JSONObject(link.call("GET", "/api/sessions/$id/log?since=0&limit=1")).optLong("lastSeq", 0)
                lastSeq to JSONObject(link.call("GET", "/api/sessions/$id"))
            }
            val skills = if (r.isSuccess) runCatching { Slash.parse(JSONArray(link.call("GET", "/api/manage/skills"))) }.getOrDefault(emptyList()) else emptyList()
            App.main.post {
                if (closed) return@post
                r.onSuccess { (lastSeq, view) ->
                    rc.load(view)
                    rc.skills = skills
                    rc.conn = Conn.CONNECTING
                    publish()
                    openStream(lastSeq)
                }
                r.onFailure { e ->
                    rc.conn = Conn.OFFLINE
                    act.toast(friendly(act, e))
                    publish()
                }
            }
        }
    }

    private fun openStream(lastSeq: Long) {
        stream = EventStream(link, "/api/sessions/$id/events", lastSeq.toString(), { _, _, data ->
            App.main.post {
                if (closed) return@post
                val e = try { JSONObject(data) } catch (_: Exception) { return@post }
                if (e.optString("type") == "resync") return@post load()
                if (rc.event(e)) refreshView()
                publish()
            }
        }, { ok, _ ->
            App.main.post {
                if (closed) return@post
                rc.conn = if (ok) Conn.LIVE else Conn.OFFLINE
                publish()
            }
        }).start()
    }

    private fun refreshView() {
        App.io.execute {
            val r = runCatching { JSONObject(link.call("GET", "/api/sessions/$id")) }
            App.main.post { r.onSuccess { if (!closed) { rc.refresh(it); publish(); model.refreshLinux() } } }
        }
    }

    override fun actions(nav: Nav) = ChatActions(
        back = nav::back,
        send = { text, picks -> send(text, picks) },
        decide = { aid, ok, decision ->
            act.work({ link.call("POST", "/api/sessions/$id/approvals/$aid", JSONObject().put("approved", ok).put("decision", decisionJson(decision))) }, { model.refreshLinux() })
        },
        pause = { act.work({ link.call("POST", "/api/sessions/$id/pause") }, { act.toast(act.getString(R.string.paused_done)) }) },
        stop = { act.work({ link.call("POST", "/api/sessions/$id/stop") }, { act.toast(act.getString(R.string.stopped_done)) }) },
        changes = { nav.openChanges("l:$id") },
        undoAll = { act.confirmUndoAll("l:$id") { load() } },
        files = { nav.openFiles("l:$id") },
        retry = { load() },
        setPermissions = if (rc.canSetPermissions) ::pickPermissions else null,
        trustFolder = { act.work({ link.call("POST", "/api/sessions/$id/trust-folder") }, { act.toast(act.getString(R.string.chat_trusted)); load() }) },
    )

    /** The four modes, enforced by the Linux VARA; only the owner's device may change it. */
    private fun pickPermissions() {
        val modes = listOf("ask", "risky", "auto", "bypass")
        val labels = listOf(R.string.perm_ask_long, R.string.perm_risky_long, R.string.perm_auto_long, R.string.perm_bypass_long).map(act::getString)
        act.showDialog(io.github.lahkiri.vara.mobile.ui.DialogSpec.Choice(act.getString(R.string.perm_title), labels, modes.indexOf(rc.permissions ?: "risky").coerceAtLeast(0), { i ->
            val mode = modes[i]
            act.work({ link.call("POST", "/api/sessions/$id/permissions", JSONObject().put("permissions", mode)) }, { rc.permissions = mode; publish() })
        }, act.getString(R.string.perm_body)))
    }

    private fun send(msg: String, picks: List<PickedFile> = emptyList()) {
        val clientMsgId = unsent?.takeIf { it.first == msg }?.second ?: Protocol.clientMsgId()
        unsent = msg to clientMsgId
        rc.addOwn(msg, clientMsgId, queued = true)
        publish()
        App.io.execute {
            val failure: String? = try {
                val body = JSONObject().put("text", msg).put("clientMsgId", clientMsgId)
                if (picks.isNotEmpty()) {
                    val ids = JSONArray()
                    for (pick in picks) ids.put(link.upload(pick.name, AttachmentIO.read(act, pick)))
                    body.put("attachments", ids)
                }
                link.call("POST", "/api/sessions/$id/messages", body)
                null
            } catch (e: Exception) {
                friendly(act, e)
            }
            App.main.post {
                if (failure == null) { unsent = null; rc.addOwn(msg, clientMsgId, queued = false) } else act.toast(failure)
                publish()
            }
        }
    }
}
