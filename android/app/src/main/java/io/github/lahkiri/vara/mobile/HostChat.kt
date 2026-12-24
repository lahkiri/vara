package io.github.lahkiri.vara.mobile

import android.content.Context
import io.github.lahkiri.vara.mobile.ui.ApprovalDecision
import io.github.lahkiri.vara.mobile.ui.ChangedFile
import io.github.lahkiri.vara.mobile.ui.ChangesState
import io.github.lahkiri.vara.mobile.ui.ChatActions
import io.github.lahkiri.vara.mobile.ui.Conn
import io.github.lahkiri.vara.mobile.ui.DialogSpec
import io.github.lahkiri.vara.mobile.ui.GithubActions
import io.github.lahkiri.vara.mobile.ui.Place
import io.github.lahkiri.vara.mobile.ui.PreviewState
import io.github.lahkiri.vara.mobile.ui.SpendState
import io.github.lahkiri.vara.mobile.ui.WorkActions
import io.github.lahkiri.vara.mobile.ui.WorkState
import io.github.lahkiri.vara.mobile.ui.WorkTab
import io.github.lahkiri.vara.mobile.linux.LinuxEnv
import io.github.lahkiri.vara.mobile.ui.apart
import io.github.lahkiri.vara.mobile.ui.shortModel
import io.github.lahkiri.vara.mobile.web.HostDesk
import org.json.JSONArray
import org.json.JSONObject

/** Mode and thinking names outside a composable (the choice dialogs). */
fun modeWord(c: Context, mode: String): String = when (mode) {
    "plan" -> c.getString(R.string.mode_plan) + ": " + c.getString(R.string.mode_plan_help)
    "build" -> c.getString(R.string.mode_build) + ": " + c.getString(R.string.mode_build_help)
    else -> mode
}

fun thinkingWord(c: Context, level: String): String = when (level) {
    "off" -> c.getString(R.string.think_off)
    "low" -> c.getString(R.string.think_low)
    "medium" -> c.getString(R.string.think_medium)
    "high" -> c.getString(R.string.think_high)
    "xhigh" -> c.getString(R.string.think_xhigh)
    "max" -> c.getString(R.string.think_max)
    else -> level
}

/**
 * A session on a VARA, wherever it runs: its view, the live stream on top, and everything the person can do in it.
 * The computer ([RemoteChat]) and this phone's Linux ([LinuxChat]) are the same engine behind the same routes; they
 * differ only in how a request gets there and in what is kept for when the computer is away.
 */
abstract class HostChat(protected val act: MainActivity, protected val model: AppModel, protected val id: String, prefix: String, target: HostTarget) : ChatCtl("$prefix:$id") {
    protected val app = act.app
    protected val rc = RemoteTranscript(
        { ok, by -> act.getString(if (ok) R.string.approved_by else R.string.declined_by, by) }, id,
        if (target == HostTarget.LINUX) Place.PHONE else Place.COMPUTER,
        checkLabel = { if (it != null) act.getString(R.string.checked_by, it) else act.getString(R.string.not_checked) },
        proofLabel = { proofLines(act, it) }, proofDecisionLabel = { proofDecisionLine(act, it) },
    )
    private val api = ManageApi(target) { m, p, b -> call(m, p, b) }
    private var stream: EventStream? = null
    private var unsent: Pair<String, String>? = null
    private var providers: HostProviders? = null
    private var relay: PreviewRelay? = null
    @Volatile protected var closed = false
    private var desk: GithubDesk? = null
    private val browser by lazy { BrowserWatch(HostDesk(id, ::call, ::bytes), { Problems.of(act, it) }, act::copyPlain) { b -> work = work.copy(browser = b, tabs = WorkTab.entries) } }
    /** Which reading of the session is the newest: an older one that ends later opens no second stream. */
    private var reading = 0

    protected abstract val source: StreamSource
    protected abstract fun call(method: String, path: String, body: JSONObject? = null): String
    protected abstract fun upload(up: Upload): String
    /** An answer that is no text: a picture of the browser. */
    protected abstract fun bytes(path: String): java.net.HttpURLConnection
    /** The page of a preview the host runs at [url], as an address this phone can open. */
    protected abstract fun relayed(url: String): PreviewRelay?
    /** Messages written while the computer is away; null where nothing is kept. */
    protected open val outbox: Outbox? = null
    /** The host answered with the whole session: keep a copy. */
    protected open fun keep(view: JSONObject) {}
    protected open fun kept(): Pair<JSONObject, String>? = null
    protected open fun flush(): List<String> = emptyList()

    protected fun s(path: String = "") = "/api/sessions/$id$path"

    override fun start() {
        // What was kept is there to read at once; the host's own answer replaces it.
        App.io.execute {
            val copy = kept()
            App.main.post {
                if (closed || state != null || copy == null) return@post
                rc.load(copy.first)
                rc.copyFrom = copy.second
                rc.conn = Conn.CONNECTING
                publish()
            }
        }
        load()
    }

    override fun close() {
        closed = true
        stream?.stop()
        stream = null
        relay?.close()
        desk?.close()
        browser.end()
        App.main.removeCallbacks(previewPoll)
    }

    /** The GitHub card's own state, from the moment one is up until it is answered. */
    private fun githubDesk(): GithubDesk = desk ?: GithubDesk({ m, p, b -> call(m, p, b) }, { Problems.of(act, it) }, { if (!closed) publish() }).also { desk = it }

    /** The provider this chat works with: its own, else the one new sessions start with. */
    private fun active(): HostProvider? = providers?.let { p -> rc.provider?.let { n -> p.providers.firstOrNull { it.name == n } } ?: p.providers.firstOrNull { it.active } ?: p.providers.firstOrNull { it.name == p.activeName } }
    private fun modelRow(): HostModel? = active()?.models?.firstOrNull { it.id == rc.model }

    protected open val starting: Boolean get() = false

    protected fun publish() {
        state = rc.state(outbox?.forSession(id) ?: emptyList()).copy(
            outsideHidden = app.prefs.noteHidden(key),
            linuxStarting = starting,
            provider = active()?.label,
            github = desk?.ui,
            thinking = modelRow()?.takeIf { it.thinkingLevels.isNotEmpty() }?.let { it.thinking ?: it.thinkingLevels.first() },
        )
    }

    protected fun load() {
        stream?.stop()
        val mine = ++reading
        App.io.execute {
            val r = runCatching {
                var view = JSONObject(call("GET", s()))
                // An older host does not number its view: take the number first, then the view, so nothing falls between.
                var from = 0L
                if (!view.has("seq")) {
                    from = JSONObject(call("GET", s("/log?since=0&limit=1"))).optLong("lastSeq", 0)
                    view = JSONObject(call("GET", s()))
                }
                view to from
            }
            r.onSuccess { (view, _) -> keep(view) }
            val skills = if (r.isSuccess) runCatching { Slash.parse(JSONArray(call("GET", "/api/manage/skills"))) }.getOrDefault(emptyList()) else emptyList()
            val known = if (r.isSuccess) runCatching { api.providers() }.getOrNull() else null
            App.main.post {
                if (closed || mine != reading) return@post
                r.onSuccess { (view, from) ->
                    rc.load(view)
                    rc.skills = skills
                    if (known != null) providers = known
                    rc.copyFrom = null
                    rc.conn = Conn.CONNECTING
                    publish()
                    openStream(rc.seq ?: from, known = rc.seq != null)
                    // An older VARA has no browser to show, and a guest is not shown one: the tab stays away.
                    browser.peek()
                    if (work.tab != WorkTab.TALK) loadTab(work.tab)
                }
                r.onFailure { e ->
                    val copy = kept()
                    if (copy != null) {
                        rc.load(copy.first)
                        rc.copyFrom = copy.second
                    } else {
                        if (state == null) rc.problem = null
                        act.toast(friendly(act, e))
                    }
                    rc.conn = Conn.OFFLINE
                    publish()
                }
            }
        }
    }

    /** From the last event the view holds. A little before it when the host numbers its views: agents still at work say again where they are. */
    private fun openStream(lastSeq: Long, known: Boolean) {
        val from = if (known) maxOf(0, lastSeq - LOOK_BACK) else lastSeq
        stream?.stop()
        val mine = reading
        stream = EventStream(source, s("/events"), from.toString(), { _, eventId, data ->
            App.main.post {
                // What an older stream still had under way is not for this view any more.
                if (closed || mine != reading) return@post
                val e = try { JSONObject(data) } catch (_: Exception) { return@post }
                when (e.optString("type")) {
                    "revoked" -> {
                        act.toast(act.getString(R.string.pb_signed_out))
                        stream?.stop()
                        return@post
                    }
                    "resync" -> return@post load()
                    "browser" -> return@post browser.news(e)
                }
                val n = eventId?.toLongOrNull()
                if (n != null && n <= lastSeq) rc.past(e)
                else if (rc.live(n, e)) refresh()
                publish()
            }
        }, { ok, _ ->
            val refused = if (ok && outbox?.forSession(id)?.isNotEmpty() == true) flush() else emptyList()
            App.main.post {
                if (closed || mine != reading) return@post
                rc.conn = if (ok) Conn.LIVE else Conn.OFFLINE
                refused.forEach { act.toast(act.getString(R.string.outbox_refused) + " " + it) }
                publish()
            }
        }).start()
    }

    /** After a run stops: the cost changed, the offline copy is brought up to date, and so is the tab in front. */
    private fun refresh() {
        App.io.execute {
            val r = runCatching { JSONObject(call("GET", s())) }
            r.onSuccess(::keep)
            App.main.post {
                r.onSuccess {
                    if (closed) return@onSuccess
                    rc.refresh(it)
                    publish()
                    if (work.tab != WorkTab.TALK) loadTab(work.tab)
                    model.refresh()
                }
            }
        }
    }

    /** A request that changes the session; the screen reads it again when [reload] says so. */
    private fun post(path: String, body: JSONObject? = null, reload: Boolean = false, done: (String) -> Unit = {}) =
        act.work({ call("POST", s(path), body) }, { done(it); if (reload && !closed) load() })

    /** The answer to a card. When nobody waits for it any more (its time ran out, or the host was restarted) the card goes too. */
    private fun decide(aid: String, ok: Boolean, decision: ApprovalDecision) {
        val body = answerJson(ok, decision)
        act.work({
            try { call("POST", s("/approvals/$aid"), body); true } catch (e: HttpError) { if (e.status == 404 || e.status == 409 || e.status == 410) false else throw e }
        }, { counted ->
            if (!counted && !closed) {
                rc.drop(aid)
                publish()
                act.toast(act.getString(R.string.ap_over))
                refresh()
            }
            model.refresh()
        })
    }

    /** What only one of the two places can do ("continue on the phone"). */
    protected open fun more(nav: Nav, base: ChatActions): ChatActions = base

    override fun actions(nav: Nav): ChatActions = more(nav, ChatActions(
        back = nav::back,
        send = { text, picks -> send(text, picks) },
        decide = ::decide,
        copy = act::copyPlain,
        share = act::shareText,
        expired = { aid -> rc.drop(aid); publish(); refresh() },
        pause = { post("/pause") { act.toast(act.getString(R.string.paused_done)) } },
        stop = { post("/stop") { act.toast(act.getString(R.string.stopped_done)) } },
        files = { nav.openFiles(key) },
        retry = { load() },
        setPermissions = if (rc.canSetPermissions) ::pickPermissions else null,
        setMode = if (rc.modes.size > 1) ::pickMode else null,
        pickModel = if (rc.canSetModel && providers != null) ({ pickModel(nav) }) else null,
        setThinking = if (modelRow()?.thinkingLevels?.isNotEmpty() == true) ::pickThinking else null,
        // The host refuses anyone but the owner; the banner shows only to the owner (the view says so only to them).
        trustFolder = { post("/trust-folder", reload = true) { act.toast(act.getString(R.string.chat_trusted)) } },
        pickFolder = if (rc.folder != null) ::pickFolder else null,
        otherChats = if (rc.canSetPermissions) ::pickOtherChats else null,
        undoAll = { act.confirmUndoAll { undo(JSONObject().put("all", true)) } },
        undoLast = { undo(JSONObject().put("count", 1)) },
        shorten = ::shorten,
        export = ::export,
        hideOutside = { app.prefs.hideNote(key, it); publish() },
        goOn = { send(act.getString(R.string.er_continue_say)) },
        models = { nav.openModels(key) },
        github = GithubActions(look = { githubDesk().look() }, signIn = { githubDesk().signIn() }, cancel = { githubDesk().cancel() }, key = { githubDesk().key(it) }, open = { r, x, done -> githubDesk().open(r, x, done) }),
        browser = browser.actions(null),
        work = WorkActions(
            tab = ::show,
            reloadChanges = ::loadChanges,
            undoFile = { f -> act.showDialog(DialogSpec.Confirm(act.getString(R.string.ch_undo_q, f.path.substringAfterLast('/')), act.getString(R.string.ch_undo_file), true) { undo(JSONObject().put("path", f.path)) }) },
            startPreview = ::startPreview,
            stopPreview = ::stopPreview,
            cancelAgents = { agent -> post("/agents/cancel", JSONObject().apply { if (agent != null) put("id", agent) }) },
            shorten = ::shorten,
        ),
    ))

    private fun pick(title: Int, values: List<String>, labels: List<String>, current: String?, body: Int? = null, go: (String) -> Unit) =
        act.showDialog(DialogSpec.Choice(act.getString(title), labels, values.indexOf(current ?: ""), { go(values[it]) }, body?.let(act::getString)))

    /** The four modes, said plainly. Enforced by the host's engine; only the owner's devices may change it. */
    private fun pickPermissions() {
        val modes = listOf("ask", "risky", "auto", "bypass")
        val labels = listOf(R.string.perm_ask_long, R.string.perm_risky_long, R.string.perm_auto_long, R.string.perm_bypass_long).map(act::getString)
        pick(R.string.perm_title, modes, labels, rc.permissions ?: "risky", R.string.perm_body) { m ->
            post("/permissions", JSONObject().put("permissions", m)) { rc.permissions = m; publish() }
        }
    }

    /** May the agent look into the other chats, and their files? One choice for every chat of this host. */
    private fun pickOtherChats() = act.work({ api.agentSettings() }, { now ->
        val at = when { now.otherChats == "off" -> 0; now.otherChats == "workspace" -> 1; now.otherFiles -> 3; else -> 2 }
        val labels = listOf(R.string.ag_chats_off, R.string.ag_chats_workspace, R.string.ag_chats_all, R.string.ag_chats_all_files).map(act::getString)
        act.showDialog(DialogSpec.Choice(act.getString(R.string.ag_chats), labels, at, { i ->
            val body = JSONObject().put("agent", JSONObject().put("otherChats", listOf("off", "workspace", "all", "all")[i]).put("otherFiles", i == 3))
            act.work({ api.patchAgentSettings(body) }, { act.toast(act.getString(R.string.ag_chats_saved, labels[i])) })
        }, act.getString(R.string.ag_chats_body)))
    })

    private fun pickMode() = pick(R.string.ns_mode, rc.modes, rc.modes.map { modeWord(act, it) }, rc.mode) { m ->
        post("/mode", JSONObject().put("mode", m)) { rc.mode = m; publish() }
    }

    private fun pickThinking() {
        val p = active() ?: return
        val m = modelRow() ?: return
        pick(R.string.pr_set_thinking, m.thinkingLevels, m.thinkingLevels.map { thinkingWord(act, it) }, m.thinking) { level ->
            act.work({ api.thinking(p.name, m.id, level) }, { providers = it; publish() })
        }
    }

    /** Every model of every provider that has a key here, the default one first. The choice is this chat's alone; only an older VARA has to change its default for it. */
    private fun pickModel(nav: Nav) {
        val state = providers ?: return
        val on = active()
        val options = state.providers.filter { it.active || it.keyless || it.key != "none" }.sortedByDescending { it.active }
            .flatMap { p -> p.models.filter { it.status != "failed" && it.chat || it.id == rc.model }.map { p to it } }
        val many = options.map { it.first.name }.distinct().size > 1
        val labels = options.map { (p, m) -> apart(shortModel(m.id)) + if (many) ", " + apart(p.label) else "" } + act.getString(R.string.models_more)
        act.showDialog(DialogSpec.Choice(act.getString(R.string.pv_model), labels, options.indexOfFirst { (p, m) -> p.name == on?.name && m.id == rc.model }, { i ->
            val (p, m) = options.getOrNull(i) ?: return@Choice nav.openModels(key)
            val own = rc.provider != null
            act.work({
                val next = if (!own && p.name != on?.name) api.activate(p.name, m.id) else null
                call("POST", s("/model"), JSONObject().put("model", m.id).apply { if (own) put("provider", p.name) })
                next
            }, { next -> if (next != null) { providers = next; act.modelsChanged() }; rc.model = m.id; if (own) rc.provider = p.name; rc.problem = null; publish() })
        }, if (many && rc.provider == null) act.getString(R.string.models_switch) else null))
    }

    /** Another folder for this session. One that was refused goes on there by itself: that is what the person came for. */
    private fun pickFolder() = act.pickFolder(::call, rc.folder.takeIf { !rc.folderRefused }) { path ->
        val refused = rc.folderRefused
        post("/folder", JSONObject().put("path", path)) {
            rc.folder = path
            rc.folderRefused = false
            publish()
            if (refused) send(act.getString(R.string.chat_folder_say, path)) else act.toast(act.getString(R.string.chat_folder_done))
        }
    }

    private fun undo(body: JSONObject) = post("/undo", body) { answer ->
        val r = JSONObject(answer)
        val failed = r.optJSONArray("failed")?.length() ?: 0
        val none = failed == 0 && (r.optJSONArray("restored")?.length() ?: 0) == 0
        act.toast(act.getString(if (none) R.string.ch_undo_none else if (failed > 0) R.string.ch_undo_part else R.string.ch_undone, failed))
        if (!closed) load()
    }

    /** Old tool output is put away so the conversation takes less room and costs less from here on. */
    private fun shorten() = post("/compact", JSONObject()) { answer ->
        val r = runCatching { JSONObject(answer) }.getOrNull()
        act.toast(if (r == null) act.getString(R.string.compact_none) else act.getString(R.string.compact_done, io.github.lahkiri.vara.mobile.ui.tokenCount(r.optLong("savedTokens"))))
        if (work.tab == WorkTab.COST) loadTab(WorkTab.COST)
    }

    private fun export() = act.work({ JSONObject(call("GET", s("/export"))) }, { act.shareFile(it.optString("filename").ifBlank { "session.md" }, it.optString("markdown"), "text/markdown") })

    // ---- the work beside the conversation ----

    private fun show(t: WorkTab) {
        work = work.copy(tab = t)
        App.main.removeCallbacks(previewPoll)
        if (t != WorkTab.TALK) loadTab(t)
    }

    private fun loadTab(t: WorkTab) {
        when (t) {
            WorkTab.CHANGES -> loadChanges()
            WorkTab.PREVIEW -> { App.main.removeCallbacks(previewPoll); previewPoll.run() }
            WorkTab.COST -> act.work({ SpendState.of(JSONObject(call("GET", s("/insights")))) }, { work = work.copy(spend = it, spendError = null) }, { work = work.copy(spendError = it) })
            else -> Unit
        }
    }

    private fun loadChanges() {
        work = work.copy(changes = work.changes.copy(error = null, busy = true))
        act.work({ ChangedFile.list(JSONObject(call("GET", s("/changes")))) }, { work = work.copy(changes = ChangesState(it)) }, { work = work.copy(changes = work.changes.copy(error = it, busy = false)) })
    }

    private val previewPoll = object : Runnable {
        override fun run() {
            if (closed || work.tab != WorkTab.PREVIEW) return
            App.io.execute {
                val r = runCatching { JSONObject(call("GET", s("/preview"))) }
                App.main.post {
                    if (closed || work.tab != WorkTab.PREVIEW) return@post
                    r.onSuccess(::preview).onFailure { work = work.copy(preview = work.preview.copy(loaded = true, error = Problems.of(act, it))) }
                    App.main.removeCallbacks(this)
                    App.main.postDelayed(this, 2500)
                }
            }
        }
    }

    private fun preview(o: JSONObject) {
        val p = o.optJSONObject("preview")
        val running = p?.optString("state") == "running"
        val url = p?.optString("url")?.ifBlank { null }
        if (!running) { relay?.close(); relay = null } else if (url != null && relay == null) relay = relayed(url)
        work = work.copy(preview = PreviewState(
            loaded = true, state = p?.optString("state"), command = p?.optString("command"), logs = o.optString("logs"),
            url = if (running) relay?.url ?: url else null,
            error = p?.optString("error")?.ifBlank { null }?.let { Said(act.getString(R.string.pw_failed), null, it) },
        ))
    }

    private fun startPreview(command: String) {
        work = work.copy(preview = work.preview.copy(busy = true, error = null, command = command))
        act.work({ JSONObject(call("POST", s("/preview"), JSONObject().put("command", command))) }, ::preview, { work = work.copy(preview = work.preview.copy(busy = false, error = it)) })
    }

    private fun stopPreview() = act.work({ call("DELETE", s("/preview")) }, { relay?.close(); relay = null; work = work.copy(preview = PreviewState(loaded = true)) })

    // ---- sending ----

    protected fun send(msg: String, picks: List<PickedFile> = emptyList(), keepSecrets: Boolean = false) {
        // The same text sent again after a failure keeps its id: the host delivers it once.
        val clientMsgId = unsent?.takeIf { it.first == msg }?.second ?: Protocol.clientMsgId()
        unsent = msg to clientMsgId
        rc.problem = null
        val shown = Attachments.withNames(msg, picks.map { it.name })
        rc.addOwn(shown, clientMsgId, queued = true)
        if (work.tab != WorkTab.TALK) show(WorkTab.TALK)
        publish()
        App.io.execute {
            val box = outbox
            val outcome: String? = try {
                if (box != null) {
                    if (box.forSession(id).isNotEmpty()) flush()
                    if (box.forSession(id).isNotEmpty()) throw java.io.IOException("still offline")
                }
                val body = JSONObject().put("text", msg).put("clientMsgId", clientMsgId).apply { if (keepSecrets) put("keepSecrets", true) }
                if (picks.isNotEmpty()) {
                    val ids = JSONArray()
                    for (pick in picks) ids.put(upload(AttachmentIO.open(act, pick)))
                    body.put("attachments", ids)
                }
                call("POST", s("/messages"), body)
                null
            } catch (e: Exception) {
                val answered = e is HttpError || e is io.github.lahkiri.vara.mobile.linux.LinuxLink.Refused
                when {
                    codeOf(e) == "secret_in_chat" -> SECRET
                    answered || box == null || e !is java.io.IOException -> friendly(act, e)
                    // Attachments are not queued offline (the picker grant may not survive);
                    // say so instead of pretending the message will go later.
                    picks.isNotEmpty() -> act.getString(R.string.attach_offline)
                    else -> { box.add(Outbox.Item(id, msg, clientMsgId)); QUEUED }
                }
            }
            App.main.post {
                when (outcome) {
                    null -> { unsent = null; rc.addOwn(shown, clientMsgId, queued = false) }
                    QUEUED -> unsent = null
                    // Nothing was sent. The vault may keep it, and the message then holds only its name.
                    SECRET -> { rc.dropOwn(clientMsgId); unsent = null; act.askAboutSecret { send(msg, picks, keepSecrets = true) } }
                    else -> act.toast(outcome)
                }
                publish()
            }
        }
    }

    companion object {
        private const val QUEUED = "queued"
        private const val SECRET = "secret"
        /** Events read again before the view's own number (the browser uses the same). */
        private const val LOOK_BACK = 400L
    }
}

/** A session on the computer: kept as an offline copy after each change, with messages waiting while it is away. */
class RemoteChat(act: MainActivity, model: AppModel, id: String) : HostChat(act, model, id, "h", HostTarget.COMPUTER) {
    override val source: StreamSource get() = app.client
    override fun call(method: String, path: String, body: JSONObject?): String = app.client.call(method, path, body)
    override fun upload(up: Upload): String = app.client.upload(up)
    override fun bytes(path: String) = app.client.page("GET", path, emptyMap(), ByteArray(0))
    override fun relayed(url: String): PreviewRelay = PreviewRelay { method, path, headers, body -> app.client.page(method, s("/preview/page") + path, headers, body) }.start()
    override val outbox: Outbox get() = app.outbox
    override fun keep(view: JSONObject) { app.mirror.saveSession(id, view) }
    override fun kept(): Pair<JSONObject, String>? = app.mirror.session(id)
    override fun flush(): List<String> = app.flushOutbox(id)
    override fun more(nav: Nav, base: ChatActions) = base.copy(continueHere = { continueHere(nav) })

    /** Spec §4.3, computer → phone: a new phone session from the words so far. The phone's limits apply from here. */
    private fun continueHere(nav: Nav) {
        if (app.linux.installed() != null) {
            val words = JSONArray().apply { for ((role, text) in rc.history()) put(JSONObject().put("role", role).put("content", text)) }
            val bundle = JSONObject().put("uid", java.util.UUID.randomUUID().toString()).put("title", rc.title).put("mode", "build").put("history", words)
            act.work({
                app.needLinux()
                if (!app.linuxLink.hasModel() && !app.shareModelWithLinux()) throw java.io.IOException(act.getString(R.string.lx_need_model))
                JSONObject(app.linuxLink.call("POST", "/api/sessions/import", bundle)).getString("id")
            }, { nav.openChat("l:$it") })
            return
        }
        if (app.models.active() == null) {
            act.toast(act.getString(R.string.need_key))
            nav.openProvider()
            return
        }
        val title = rc.title
        val history = rc.history()
        act.work({ app.local.createFrom(title, history) }, { m -> nav.openChat("p:" + m.id) })
    }
}

/** A session in the VARA inside this phone's Linux, over 127.0.0.1 with its owner token. Keyed "l:<id>". */
class LinuxChat(act: MainActivity, model: AppModel, id: String) : HostChat(act, model, id, "l", HostTarget.LINUX) {
    override val source: StreamSource get() = app.linuxLink
    /** Linux is started when it is off: the person opened a session, not a machine. */
    override fun call(method: String, path: String, body: JSONObject?): String { app.needLinux(); return app.linuxLink.call(method, path, body) }
    override fun upload(up: Upload): String { app.needLinux(); return app.linuxLink.upload(up) }
    override fun bytes(path: String) = app.linuxLink.get(path)
    override fun keep(view: JSONObject) { app.linuxMirror.saveSession(id, view) }
    override fun kept(): Pair<JSONObject, String>? = app.linuxMirror.session(id)
    override val starting: Boolean get() = !app.linux.running && app.linux.status.phase != LinuxEnv.Phase.FAILED
    /** Linux came up or went away: read the session again, or say that it is starting. */
    fun linuxChanged() { if (closed) return; if (app.linux.running && rc.conn != Conn.LIVE) load() else if (state != null) publish() }
    /** The preview runs on this phone: its own address opens as it is. */
    override fun relayed(url: String): PreviewRelay? = null
}

/** The kind the host gave a refusal (core/problem.ts), from either of the two ways to reach one. */
fun codeOf(e: Throwable): String? = when (e) { is HttpError -> e.code; is io.github.lahkiri.vara.mobile.linux.LinuxLink.Refused -> e.code; else -> null }
