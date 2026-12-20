package io.github.lahkiri.vara.mobile

import android.content.Context
import android.content.Intent
import io.github.lahkiri.vara.mobile.engine.AnthropicClient
import io.github.lahkiri.vara.mobile.engine.Approver
import io.github.lahkiri.vara.mobile.engine.Engine
import io.github.lahkiri.vara.mobile.engine.Json
import io.github.lahkiri.vara.mobile.engine.LocalStore
import io.github.lahkiri.vara.mobile.engine.Meta
import io.github.lahkiri.vara.mobile.engine.ModelClient
import io.github.lahkiri.vara.mobile.engine.Msg
import io.github.lahkiri.vara.mobile.engine.OpenAiClient
import io.github.lahkiri.vara.mobile.engine.Scrubber
import io.github.lahkiri.vara.mobile.ui.Approval
import io.github.lahkiri.vara.mobile.ui.ChatItem
import io.github.lahkiri.vara.mobile.ui.ChatState
import io.github.lahkiri.vara.mobile.ui.Place
import io.github.lahkiri.vara.mobile.ui.Question
import io.github.lahkiri.vara.mobile.ui.SessionItem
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
class LocalRuntime(private val ctx: Context, private val prefs: Prefs) {
    val store = LocalStore(File(ctx.filesDir, "phone"))
    private val answers = ConcurrentHashMap<String, LinkedBlockingQueue<Boolean>>()
    private val running = ConcurrentHashMap<String, AtomicBoolean>()
    private val listeners = CopyOnWriteArrayList<(String, JSONObject) -> Unit>()

    /** The key, read only when a model call is made; it is never kept in a field. */
    private fun key(): String = prefs.sealedKey?.let { SecretBox.open(it) } ?: throw IllegalStateException("no model key on this phone: add one in Settings")

    /**
     * Each turn uses the provider chosen now in Settings. The key goes only to the provider and address it was
     * saved for: if either changed without a new key, the call is refused here, before anything is sent.
     */
    private fun clientFor(m: Meta): ModelClient {
        val provider = prefs.provider
        val base = prefs.baseUrl?.trimEnd('/') ?: Validate.defaultBase(provider) ?: throw IllegalStateException("set the address of your OpenAI-compatible service")
        if (!base.startsWith("https://")) throw IllegalStateException("the model address must use https://")
        val forThis = { if (!Validate.keyMatches(prefs.keyFor, provider, base)) throw IllegalStateException("the saved key was for another provider or address: add the key again in Settings"); key() }
        return if (provider == "anthropic") AnthropicClient(m.model, forThis, base) else OpenAiClient(m.model, forThis, base, provider)
    }

    private val approver = object : Approver {
        override fun await(sessionId: String, approvalId: String, timeoutMs: Long, cancelled: () -> Boolean): Boolean? {
            val q = answers.getOrPut(approvalId) { LinkedBlockingQueue() }
            val end = System.currentTimeMillis() + timeoutMs
            try {
                while (System.currentTimeMillis() < end) {
                    if (cancelled()) return false
                    q.poll(1, TimeUnit.SECONDS)?.let { return it }
                }
                return null
            } finally {
                answers.remove(approvalId)
            }
        }
    }

    val engine = Engine(store, ::clientFor, approver, scrub = Scrubber { listOfNotNull(try { prefs.sealedKey?.let { SecretBox.open(it) } } catch (_: Exception) { null }) }, linuxAvailable = { linuxRunning() }, listener = { id, e ->
        for (l in listeners) l(id, e)
        if (e.optString("type") == "approval_request") Notify.message(ctx, "la:" + e.optString("id"), ctx.getString(R.string.n_approval), (store.meta(id)?.title ?: "").take(60) + " — " + e.optString("title"), "p:$id")
        if (e.optString("type") == "approval_resolved") Notify.cancel(ctx, "la:" + e.optString("id"))
    })

    /** True while the Linux VARA on this phone is running (the light agent must not deny it or say "computer"). */
    fun linuxRunning(): Boolean = (ctx.applicationContext as? App)?.linux?.status?.phase == io.github.lahkiri.vara.mobile.linux.LinuxEnv.Phase.RUNNING

    fun listen(l: (String, JSONObject) -> Unit): () -> Unit {
        listeners += l
        return { listeners -= l }
    }

    fun isRunning(id: String) = running.containsKey(id)

    /** Starts a turn in the agent service. False if one is already running for this session. */
    fun send(id: String, text: String, clientMsgId: String? = null): Boolean {
        if (running.containsKey(id)) return false
        ctx.startForegroundService(Intent(ctx, AgentService::class.java).putExtra("session", id).putExtra("text", text).putExtra("clientMsgId", clientMsgId))
        return true
    }

    /** Called by the service on its worker thread. */
    fun runTurn(id: String, text: String, clientMsgId: String?) {
        val stop = AtomicBoolean(false)
        if (running.putIfAbsent(id, stop) != null) return
        try {
            // Each turn uses the model chosen now in Settings (the meta records it, so the chat shows it).
            store.meta(id)?.let { m ->
                if (m.provider != prefs.provider || m.model != prefs.model) {
                    m.provider = prefs.provider
                    m.model = prefs.model
                    store.save(m)
                }
            }
            engine.send(id, text, { stop.get() }, clientMsgId)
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
    fun decide(approvalId: String, approve: Boolean) {
        if (running.isEmpty()) return
        answers.getOrPut(approvalId) { LinkedBlockingQueue() }.offer(approve)
    }

    fun create(title: String, mode: String): Meta = engine.create(title, mode, prefs.provider, prefs.model, prefs.budgetUsd)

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
fun approvalTitle(c: Context, tool: String, fallback: String): String = when (tool) {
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

/** Phone sessions as the screens show them, rebuilt from the log. */
object LocalViews {
    fun item(m: Meta): SessionItem = SessionItem(
        "p:" + m.id, Place.PHONE, m.title, m.state, m.costUsd, m.costPartial, m.updatedAt,
        needsYou = m.state == "waiting_user",
        movedTo = if (m.movedTo != null) Place.COMPUTER else null,
    )

    fun chat(rt: LocalRuntime, id: String, streaming: String?, c: Context, linuxRunning: Boolean = false): ChatState? {
        val m = rt.store.meta(id) ?: return null
        val items = ArrayList<ChatItem>()
        val tools = HashMap<String, Int>()
        val requested = LinkedHashMap<String, Approval>()
        for (e in rt.store.events(id)) {
            val seq = e.optLong("seq").toString()
            when (e.optString("type")) {
                "user_message" -> items += ChatItem.User("u$seq", e.optString("text"))
                "text" -> items += ChatItem.Assistant("a$seq", e.optString("text"))
                "tool_start" -> {
                    tools[e.optString("id")] = items.size
                    items += ChatItem.Tool("t" + e.optString("id"), e.optString("name"), io.github.lahkiri.vara.mobile.ui.ToolRows.detail(e.optString("name"), e.optString("summary")), "running")
                }
                "tool_end" -> tools[e.optString("id")]?.let { i ->
                    val t = items[i] as ChatItem.Tool
                    items[i] = t.copy(status = e.optString("status"), output = e.optString("output"))
                }
                "approval_request" -> requested[e.getString("id")] = Approval(e.getString("id"), approvalTitle(c, e.optString("tool"), e.optString("title")), e.optString("detail"), e.optString("expiresAt").ifEmpty { null }, e.optString("tool"))
                "approval_resolved" -> {
                    requested.remove(e.optString("id"))
                    val text = c.getString(if (e.optBoolean("expired")) R.string.n_expired else if (e.optBoolean("approved")) R.string.approved_by else R.string.declined_by, c.getString(R.string.place_phone))
                    items += ChatItem.Notice("r$seq", text, if (e.optBoolean("approved")) "good" else "warn")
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
            mode = m.mode, model = m.model, costUsd = m.costUsd, costPartial = m.costPartial, budgetUsd = m.budgetUsd,
            items = items,
            // An approval is open only while its turn is alive; after a restart it was recorded as expired.
            approvals = if (running) requested.values.toList() else emptyList(),
            question = m.pendingQuestion?.let { Question("q", it) },
            canMoveToComputer = m.movedTo == null && !running,
            canContinueOnLinux = m.movedTo == null && !running && linuxRunning,
            movedTo = if (m.movedTo != null) Place.COMPUTER else null,
            running = running,
        )
    }
}
