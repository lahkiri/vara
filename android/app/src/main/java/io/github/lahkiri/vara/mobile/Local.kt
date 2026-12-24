package io.github.lahkiri.vara.mobile

import android.content.Context
import android.content.Intent
import io.github.lahkiri.vara.mobile.engine.AnthropicClient
import io.github.lahkiri.vara.mobile.engine.Approver
import io.github.lahkiri.vara.mobile.engine.Engine
import io.github.lahkiri.vara.mobile.engine.Json
import io.github.lahkiri.vara.mobile.engine.LocalApprovalAnswer
import io.github.lahkiri.vara.mobile.engine.LocalApprovalDecision
import io.github.lahkiri.vara.mobile.engine.LocalStore
import io.github.lahkiri.vara.mobile.engine.Meta
import io.github.lahkiri.vara.mobile.engine.ModelClient
import io.github.lahkiri.vara.mobile.engine.Msg
import io.github.lahkiri.vara.mobile.engine.OpenAiClient
import io.github.lahkiri.vara.mobile.engine.Scrubber
import io.github.lahkiri.vara.mobile.ui.Approval
import io.github.lahkiri.vara.mobile.ui.ChatItem
import io.github.lahkiri.vara.mobile.ui.ApprovalDecision
import io.github.lahkiri.vara.mobile.ui.ChatState
import io.github.lahkiri.vara.mobile.ui.apart
import io.github.lahkiri.vara.mobile.ui.formatWait
import io.github.lahkiri.vara.mobile.ui.Place
import io.github.lahkiri.vara.mobile.ui.Question
import io.github.lahkiri.vara.mobile.ui.SessionItem
import io.github.lahkiri.vara.mobile.web.BrowserEngine
import io.github.lahkiri.vara.mobile.web.BrowserTool
import io.github.lahkiri.vara.mobile.web.PageSize
import io.github.lahkiri.vara.mobile.web.PhoneDesk
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * This phone's sessions: the engine, the approvals waiting for an answer, and who is listening. A turn runs on a
 * thread owned by [AgentService] (a foreground service, so the system does not stop it when the screen is off).
 */
class LocalRuntime(private val ctx: Context, private val prefs: Prefs, private val models: PhoneModels) {
    val store = LocalStore(File(ctx.filesDir, "phone"))
    private val answers = ConcurrentHashMap<String, LinkedBlockingQueue<LocalApprovalAnswer>>()
    private val running = ConcurrentHashMap<String, AtomicBoolean>()
    private val listeners = CopyOnWriteArrayList<(String, JSONObject) -> Unit>()

    /**
     * The model of one session: the one chosen for it, or the phone's default when its provider was removed. The key
     * is read only when a call is made, and goes only to the address it was saved for ([PhoneModels]).
     */
    private fun clientFor(m: Meta): ModelClient =
        models.client(models.find(m.provider, m.model) ?: models.active() ?: throw IllegalStateException("no model key on this phone: add one in Settings"))

    /** Choose the model one session goes on with. */
    fun setModel(id: String, c: PhoneModels.Choice) {
        val m = store.meta(id) ?: return
        m.provider = c.provider
        m.model = c.model
        store.save(m)
    }

    fun providerLabel(name: String): String? = models.find(name, "")?.label

    fun setMode(id: String, mode: String) {
        val m = store.meta(id) ?: return
        m.mode = mode
        store.save(m)
    }

    private val approver = object : Approver {
        override fun await(sessionId: String, approvalId: String, timeoutMs: Long, cancelled: () -> Boolean): LocalApprovalAnswer {
            val q = answers.getOrPut(approvalId) { LinkedBlockingQueue() }
            val end = System.currentTimeMillis() + timeoutMs
            try {
                while (System.currentTimeMillis() < end) {
                    if (cancelled()) return LocalApprovalAnswer(false)
                    q.poll(1, TimeUnit.SECONDS)?.let { return it }
                }
                return LocalApprovalAnswer(null)
            } finally {
                answers.remove(approvalId)
            }
        }
    }

    val engine = Engine(store, ::clientFor, approver, scrub = Scrubber { models.secrets() }, fullAgentHere = ::fullAgentHere, browserOf = { id -> BrowserTool({ desk(id) }, browser::lacks) }, listener = { id, e ->
        if (e.optString("tool") == BrowserTool.HAND_OVER) if (e.optString("type") == "approval_request") handOver[id] = e.optString("id") else handOver.remove(id)
        for (l in listeners) l(id, e)
        if (e.optString("type") == "approval_request") Notify.message(ctx, "la:" + e.optString("id"), ctx.getString(R.string.n_approval), (store.meta(id)?.title ?: "").take(60) + " — " + e.optString("title"), "p:$id")
        if (e.optString("type") == "approval_resolved") Notify.cancel(ctx, "la:" + e.optString("id"))
    })

    // ---- the browser of this phone's sessions ----

    val browser by lazy { BrowserEngine(ctx) }
    private val desks = ConcurrentHashMap<String, PhoneDesk>()
    /** The open "your turn" card of a session: taking the browser is its answer. */
    private val handOver = ConcurrentHashMap<String, String>()
    private val clock by lazy { java.util.concurrent.Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "vara-browser-clock").apply { isDaemon = true } } }

    /** Run [job] every half minute while the app lives. */
    fun tick(job: () -> Unit) { clock.scheduleWithFixedDelay({ runCatching(job) }, 30, 30, TimeUnit.SECONDS) }

    /** A session's own browser: made when it is first asked for, nothing runs until a page is opened. */
    fun desk(id: String): PhoneDesk = synchronized(desks) {
        desks.getOrPut(id) {
            if (desks.isEmpty()) tick { for (d in desks.values) d.sweep() }
            val c = ctx.resources.configuration
            val density = ctx.resources.displayMetrics.density.toDouble()
            PhoneDesk(
                browser, { ctx.assets.open("browser/reader.js").bufferedReader().use { it.readText() } },
                PageSize(minOf(c.screenWidthDp, c.screenHeightDp).coerceIn(320, 600), (maxOf(c.screenWidthDp, c.screenHeightDp) - 120).coerceIn(480, 1000), density.coerceIn(1.0, 2.0)),
                chosen = { prefs.browserView }, choose = { prefs.browserView = it },
                news = { e -> for (l in listeners) l(id, e) },
            ).also { it.taken = { handOver[id]?.let { aid -> decide(aid, true) } } }
        }
    }

    fun closeBrowser(id: String) { desks[id]?.let { d -> Thread({ runCatching { d.close() } }, "vara-browser-close").start() } }

    /** Forget every sign-in of the phone's browser. Waits. */
    fun forgetSignIns() {
        for (d in desks.values) d.close()
        browser.forget()
        store.auditAdd("Forgot the sign-ins of the phone's browser", "this phone", "browser_forgot")
    }

    /** The full agent is on this phone: sessions go to it, and the light one only answers what it is still working on. */
    fun fullAgentHere(): Boolean = (ctx.applicationContext as? App)?.linux?.installed() != null

    fun listen(l: (String, JSONObject) -> Unit): () -> Unit {
        listeners += l
        return { listeners -= l }
    }

    fun isRunning(id: String) = running.containsKey(id)

    /**
     * Starts a turn in the agent service. False if one is already running for this session.
     * Attachments are read and stored in the session folder first (background thread);
     * a file that cannot be read is reported, never silently dropped.
     */
    fun send(id: String, text: String, clientMsgId: String? = null, picks: List<PickedFile> = emptyList()): Boolean {
        if (running.containsKey(id)) return false
        if (picks.isEmpty()) {
            ctx.startForegroundService(Intent(ctx, AgentService::class.java).putExtra("session", id).putExtra("text", text).putExtra("clientMsgId", clientMsgId))
            return true
        }
        Thread({
            try {
                val (full, images) = prepare(id, text, picks)
                val extra = org.json.JSONArray().apply { for (i in images) put(org.json.JSONObject().put("path", i.path).put("mime", i.mime).put("name", i.name)) }.toString()
                ctx.startForegroundService(Intent(ctx, AgentService::class.java).putExtra("session", id).putExtra("text", full).putExtra("clientMsgId", clientMsgId).putExtra("images", extra))
            } catch (e: Exception) {
                App.main.post { (ctx as? MainActivity)?.toast(ctx.getString(R.string.attach_failed, e.message ?: "")) }
                store.append(id, "error", Json.obj("message" to ctx.getString(R.string.attach_failed, e.message ?: "")))
                for (l in listeners) l(id, Json.obj("type" to "turn_end"))
            }
        }, "vara-attach-$id").start()
        return true
    }

    /** Read and store picked files in this session's folder; returns the message text with honest notes, plus image refs. */
    fun prepare(id: String, text: String, picks: List<PickedFile>): Pair<String, List<io.github.lahkiri.vara.mobile.engine.ImageRef>> {
        val ws = store.workspace(id).root
        val notes = ArrayList<String>()
        val images = ArrayList<io.github.lahkiri.vara.mobile.engine.ImageRef>()
        for (pick in picks.take(Attachments.MAX_COUNT)) {
            val (stored, note) = LightAttachments.store(ws, AttachmentIO.open(ctx, pick))
            notes += note
            if (stored.image) images += io.github.lahkiri.vara.mobile.engine.ImageRef(stored.relPath, stored.mime, stored.name)
        }
        val full = listOf(text.trim()).filter { it.isNotEmpty() }.plus(notes).joinToString("\n\n")
        return full to images
    }

    /** Called by the service on its worker thread. */
    fun runTurn(id: String, text: String, clientMsgId: String?, imagesJson: String? = null) {
        val stop = AtomicBoolean(false)
        if (running.putIfAbsent(id, stop) != null) return
        try {
            // Its provider may be gone since the last turn: the session goes on with the default, and says so by showing it.
            store.meta(id)?.let { m -> if (models.find(m.provider, m.model) == null) models.active()?.let { setModel(id, it) } }
            val images = try {
                val a = org.json.JSONArray(imagesJson ?: "[]")
                (0 until a.length()).map { val o = a.getJSONObject(it); io.github.lahkiri.vara.mobile.engine.ImageRef(o.optString("path"), o.optString("mime"), o.optString("name")) }
            } catch (_: Exception) { emptyList() }
            engine.send(id, text, { stop.get() }, clientMsgId, images)
        } catch (e: Exception) {
            store.append(id, "error", Json.obj("message" to (e.message ?: "error")))
        } finally {
            running.remove(id)
            for (l in listeners) l(id, Json.obj("type" to "turn_end"))
        }
    }

    fun runningCount() = running.size

    fun stop(id: String) {
        running[id]?.set(true)
    }

    /** Only an approval that a running turn asked for can be answered; anything else is ignored. */
    fun decide(approvalId: String, approve: Boolean, decision: ApprovalDecision = ApprovalDecision()) {
        if (running.isEmpty()) return
        answers.getOrPut(approvalId) { LinkedBlockingQueue() }.offer(
            LocalApprovalAnswer(approve, LocalApprovalDecision(decision.scope, decision.duration, decision.ruleKind, decision.rulePattern, decision.editedDetail)),
        )
    }

    fun create(title: String, mode: String, chosen: PhoneModels.Choice? = null): Meta {
        val c = chosen ?: models.active()
        return engine.create(title, mode, c?.provider ?: "", c?.model ?: "", prefs.budgetUsd)
    }

    /** A session brought from the computer: its words become this session's history, then it goes on here. */
    fun createFrom(title: String, history: List<Pair<String, String>>): Meta {
        val m = create(title, "build")
        for ((role, text) in history) {
            val msg = if (role == "user") Msg.User(text) else Msg.Assistant(text, emptyList())
            store.append(m.id, "msg", Json.obj("msg" to LocalStore.msgJson(msg)))
            store.append(m.id, if (role == "user") "user_message" else "text", Json.obj("text" to text))
        }
        store.append(m.id, "notice", Json.obj("text" to ctx.getString(R.string.continued_here), "tone" to "info"))
        store.auditAdd("Continued “${title.take(80)}” on this phone", "from the computer", "continued", title.take(80))
        return m
    }
}

/** What a phone approval asks, in the app's language. */
fun approvalTitle(c: Context, tool: String, fallback: String, match: String = ""): String = when (tool) {
    BrowserTool.SITE -> if (match.isEmpty()) c.getString(R.string.ap_site_any) else c.getString(R.string.ap_site, apart(match))
    BrowserTool.CLICK -> if (match.isEmpty()) c.getString(R.string.ap_press_any) else c.getString(R.string.ap_press, match)
    BrowserTool.SUBMIT -> c.getString(R.string.ap_enter)
    BrowserTool.HAND_OVER -> c.getString(R.string.bw_your_turn)
    "write_file" -> c.getString(R.string.ap_write)
    "edit_file" -> c.getString(R.string.ap_edit)
    "delete_file" -> c.getString(R.string.ap_delete)
    "web_fetch" -> c.getString(R.string.ap_fetch)
    else -> fallback
}

/** An engine notice in the app's language (the log keeps the English text too). */
fun noticeText(c: Context, e: JSONObject): String {
    val arg = if (e.isNull("arg")) "" else e.optString("arg")
    return when (e.optString("code")) {
        "budget" -> c.getString(R.string.nt_budget, arg)
        "steps" -> c.getString(R.string.nt_steps, arg)
        "refusal" -> c.getString(R.string.nt_refusal) + (if (arg.isNotEmpty()) " ($arg)" else "")
        "max_tokens" -> c.getString(R.string.nt_max_tokens)
        else -> e.optString("text")
    }
}

/** Scope/duration/rule words in the app's language, for the proof receipt. */
fun scopeWord(c: Context, scope: String): String = c.getString(
    when (scope) { "session" -> R.string.ap_scope_session; "folder" -> R.string.ap_scope_folder; "all" -> R.string.ap_scope_all; else -> R.string.ap_scope_action },
)
fun durationWord(c: Context, duration: String): String = c.getString(
    when (duration) { "hour" -> R.string.ap_duration_hour; "day" -> R.string.ap_duration_day; "always" -> R.string.ap_duration_always; else -> R.string.ap_duration_once },
)
fun ruleWord(c: Context, kind: String): String = c.getString(
    when (kind) { "prefix" -> R.string.ap_rule_prefix; "action" -> R.string.ap_rule_action; else -> R.string.ap_rule_exact },
)

/** Phone sessions as the screens show them, rebuilt from the log. */
object LocalViews {
    fun item(m: Meta): SessionItem = SessionItem(
        "p:" + m.id, Place.PHONE, m.title, m.state, m.costUsd, m.costPartial, m.updatedAt,
        needsYou = m.state == "waiting_user",
        movedTo = if (m.movedTo != null) Place.COMPUTER else null,
    )

    fun chat(rt: LocalRuntime, id: String, streaming: String?, c: Context, fullAgentHere: Boolean = false): ChatState? {
        val m = rt.store.meta(id) ?: return null
        val items = ArrayList<ChatItem>()
        val tools = HashMap<String, Int>()
        val requested = LinkedHashMap<String, Approval>()
        for (e in rt.store.events(id)) {
            val seq = e.optLong("seq").toString()
            when (e.optString("type")) {
                "user_message" -> items += ChatItem.User("u$seq", Attachments.displayText(e.optString("text")))
                "text" -> items += ChatItem.Assistant("a$seq", e.optString("text"))
                "tool_start" -> {
                    tools[e.optString("id")] = items.size
                    items += ChatItem.Tool("t" + e.optString("id"), e.optString("name"), io.github.lahkiri.vara.mobile.ui.ToolRows.detail(e.optString("name"), e.optString("summary")), "running", startedAt = runCatching { java.time.Instant.parse(e.optString("at")).toEpochMilli() }.getOrNull())
                }
                "tool_end" -> tools[e.optString("id")]?.let { i ->
                    val t = items[i] as ChatItem.Tool
                    items[i] = t.copy(status = e.optString("status"), output = e.optString("output"), ms = t.startedAt?.let { from -> runCatching { java.time.Instant.parse(e.optString("at")).toEpochMilli() - from }.getOrNull()?.coerceAtLeast(0) })
                }
                "approval_request" -> if (e.optString("id").isNotEmpty()) requested[e.getString("id")] = Approval(
                    id = e.getString("id"),
                    title = approvalTitle(c, e.optString("tool"), e.optString("title"), e.optString("rulePattern")),
                    detail = e.optString("detail"),
                    expiresAt = e.optString("expiresAt").ifEmpty { null },
                    tool = e.optString("tool"),
                    at = e.optString("at").ifEmpty { null },
                    editable = e.optBoolean("editable"),
                    editLabel = e.optString("editLabel").ifEmpty { null },
                    editValue = if (e.has("editValue") && !e.isNull("editValue")) e.optString("editValue") else null,
                    ruleKind = e.optString("ruleKind").ifEmpty { "exact" },
                    rulePattern = e.optString("rulePattern").ifEmpty { e.optString("detail") },
                    alwaysAsk = e.optBoolean("alwaysAsk"),
                    browser = e.optJSONObject("browser")?.optString("reason"),
                )
                "approval_resolved" -> {
                    val asked = requested.remove(e.optString("id"))
                    val d = e.optJSONObject("decision")
                    if (d != null || e.optBoolean("autoRule")) {
                        val who = when {
                            e.optBoolean("expired") -> c.getString(R.string.n_expired, c.getString(R.string.place_phone))
                            e.optBoolean("autoRule") -> c.getString(R.string.ap_by_rule)
                            e.optBoolean("approved") -> c.getString(R.string.approved_by, c.getString(R.string.place_phone))
                            else -> c.getString(R.string.declined_by, c.getString(R.string.place_phone))
                        }
                        val title = asked?.title ?: approvalTitle(c, e.optString("tool"), e.optString("title"), e.optJSONObject("decision")?.optString("rulePattern") ?: "")
                        val line = c.getString(
                            R.string.pf_decision, "$title — $who", formatWait(e.optLong("waitedMs")),
                            scopeWord(c, d?.optString("scope") ?: "action"), durationWord(c, d?.optString("duration") ?: "once"),
                            ruleWord(c, d?.optString("ruleKind") ?: "exact") + ": " + e.optString("editedDetail").ifEmpty { d?.optString("rulePattern") ?: "" },
                        ) + if (e.optString("editedDetail").isNotEmpty()) ", " + c.getString(R.string.ap_edited) else ""
                        items += ChatItem.Proof("r$seq", listOf(line), e.optBoolean("approved"))
                    } else {
                        val text = c.getString(if (e.optBoolean("expired")) R.string.n_expired else if (e.optBoolean("approved")) R.string.approved_by else R.string.declined_by, c.getString(R.string.place_phone))
                        items += ChatItem.Notice("r$seq", text, if (e.optBoolean("approved")) "good" else "warn")
                    }
                }
                "notice" -> items += ChatItem.Notice("n$seq", noticeText(c, e), e.optString("tone", "info"))
                "error" -> items += ChatItem.Notice("e$seq", e.optString("message"), "bad")
                "session_migrated" -> items += ChatItem.Notice("m$seq", c.getString(R.string.moved_to, c.getString(R.string.place_computer)), "info")
            }
        }
        if (!streaming.isNullOrEmpty()) items += ChatItem.Assistant("live", streaming, streaming = true)
        val running = rt.isRunning(id)
        return ChatState(
            title = m.title, place = Place.PHONE, state = if (m.movedTo != null) "moved" else m.state, stateReason = m.stateReason,
            mode = m.mode, model = m.model, provider = rt.providerLabel(m.provider), costUsd = m.costUsd, costPartial = m.costPartial, budgetUsd = m.budgetUsd,
            items = items,
            // An approval is open only while its turn is alive; after a restart it was recorded as expired.
            approvals = if (running) requested.values.toList() else emptyList(),
            question = m.pendingQuestion?.let { Question("q", it) },
            problem = if (running || m.state != "failed" && m.state != "interrupted") null else Problem(m.problem ?: if (m.state == "interrupted") "provider_down" else "unknown", m.stateReason),
            canMoveToComputer = m.movedTo == null && !running,
            light = m.movedTo == null && !fullAgentHere,
            linuxStarting = m.movedTo == null && !running && fullAgentHere,
            movedTo = if (m.movedTo == null) null else if (m.movedTo == "linux") Place.PHONE else Place.COMPUTER,
            running = running,
        )
    }
}
