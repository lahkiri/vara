package io.github.lahkiri.vara.mobile

import android.os.Bundle
import android.text.InputType
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * One session, live: the conversation, the agent's steps, approvals and questions, and a box to write.
 * The stream resumes from the last event it saw (Last-Event-ID), so a dropped connection loses nothing.
 */
class SessionActivity : BaseActivity() {
    private lateinit var id: String
    private lateinit var status: TextView
    private lateinit var asks: LinearLayout
    private lateinit var log: LinearLayout
    private lateinit var scroller: ScrollView
    private lateinit var input: android.widget.EditText
    private var stream: EventStream? = null
    private var live: TextView? = null
    private val tools = HashMap<String, TextView>()
    private val askCards = HashMap<String, View>()
    private var unsent: Pair<String, String>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        id = intent.getStringExtra("id") ?: return finish()
        title = getString(R.string.session)
        val root = column(0)
        status = text("", 13f, muted = true).apply { setPaddingRelative(dp(16), dp(8), dp(16), 0) }
        root.addView(status)
        asks = column(8)
        root.addView(asks, matchWidth())
        log = column(12)
        scroller = scroll(log)
        root.addView(scroller, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        val r = row().apply { setPaddingRelative(dp(8), 0, dp(8), dp(8)) }
        input = field(getString(R.string.message_hint), type = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE)
        r.addView(input, weight())
        r.addView(button(getString(R.string.send)) { send() })
        root.addView(r, matchWidth())
        setContentView(root)
        load()
    }

    override fun onDestroy() {
        stream?.stop()
        super.onDestroy()
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(0, 1, 0, R.string.pause)
        menu.add(0, 2, 0, R.string.stop)
        menu.add(0, 3, 0, R.string.refresh)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        val c = app.client
        when (item.itemId) {
            1 -> work({ c.call("POST", "/api/sessions/$id/pause") }, { toast(getString(R.string.paused_done)) })
            2 -> work({ c.call("POST", "/api/sessions/$id/stop") }, { toast(getString(R.string.stopped_done)) })
            3 -> load()
            else -> return super.onOptionsItemSelected(item)
        }
        return true
    }

    /** The session as it is, then the live stream from the log position read just before it. */
    private fun load() {
        stream?.stop()
        val c = app.client
        work({
            val lastSeq = JSONObject(c.call("GET", "/api/sessions/$id/log?since=0&limit=1")).optLong("lastSeq", 0)
            lastSeq to JSONObject(c.call("GET", "/api/sessions/$id"))
        }, { (lastSeq, s) ->
            render(s)
            val a = app
            stream = EventStream(c, "/api/sessions/$id/events", lastSeq.toString(), { _, _, data -> App.main.post { onEvent(data) } }, { ok, err ->
                // Connected again: messages written while offline go now, in order, each once.
                val refused = if (ok && a.outbox.forSession(id).isNotEmpty()) a.flushOutbox(id) else emptyList()
                App.main.post {
                    if (isFinishing) return@post
                    status.text = if (ok) stateLine(lastState) else getString(R.string.reconnecting, err ?: "")
                    refused.forEach { toast(getString(R.string.outbox_refused) + " " + it) }
                    if (ok) showQueued()
                }
            }).start()
            showQueued()
        })
    }

    private var lastState = ""
    private var cost = ""

    private fun stateLine(state: String): String = stateLabel(this, state) + (if (cost.isNotEmpty()) " · $cost" else "")

    private fun costOf(s: JSONObject) {
        val u = s.optJSONObject("usage") ?: return
        cost = costText(this, if (u.isNull("costUsd")) null else u.optDouble("costUsd"), u.optBoolean("costPartial"))
    }

    /** The cost changes after each model call: read it again when a run stops. */
    private fun refreshCost() {
        val c = app.client
        work({ JSONObject(c.call("GET", "/api/sessions/$id")) }, { costOf(it); status.text = stateLine(lastState) }, {})
    }

    private fun render(s: JSONObject) {
        title = s.optString("objective").take(60)
        lastState = s.optString("state")
        costOf(s)
        status.text = stateLine(lastState) + (s.optString("stateReason").takeIf { it.isNotEmpty() }?.let { " — $it" } ?: "")
        log.removeAllViews()
        tools.clear()
        live = null
        val t = s.optJSONArray("transcript") ?: JSONArray()
        for (i in 0 until t.length()) {
            val m = t.getJSONObject(i)
            when (m.optString("role")) {
                "user" -> bubble(m.optString("content"), user = true)
                "assistant" -> {
                    val content = m.optString("content")
                    if (content.isNotBlank()) bubble(content, user = false)
                    val calls = m.optJSONArray("toolCalls")
                    if (calls != null) for (k in 0 until calls.length()) step("▸ " + calls.getJSONObject(k).optString("name"))
                }
            }
        }
        asks.removeAllViews()
        askCards.clear()
        val pending = s.optJSONArray("pendingApprovals") ?: JSONArray()
        for (i in 0 until pending.length()) approvalCard(pending.getJSONObject(i))
        s.optJSONObject("pendingQuestion")?.let { questionCard(it) }
        scrollDown()
    }

    private fun onEvent(data: String) {
        if (isFinishing) return
        val e = try { JSONObject(data) } catch (_: Exception) { return }
        when (e.optString("type")) {
            "text" -> {
                val tv = live ?: bubble("", user = false).also { live = it }
                tv.append(e.optString("delta"))
            }
            "message" -> {
                live = null
                val a = e.optJSONObject("author")
                bubble((if (a != null && !a.optBoolean("owner")) "${a.optString("name")}: " else "") + e.optString("text"), user = true)
            }
            "tool_start" -> {
                live = null
                tools[e.optString("id")] = step("▸ " + e.optString("name"))
            }
            "tool_end" -> tools[e.optString("id")]?.let { it.text = (if (e.optBoolean("ok")) "✓ " else "✗ ") + e.optString("name") }
            "state" -> {
                lastState = e.optString("state")
                status.text = stateLine(lastState) + (e.optString("reason").takeIf { it.isNotEmpty() }?.let { " — $it" } ?: "")
                if (lastState != "running") {
                    live = null
                    refreshCost()
                }
            }
            "approval_request" -> approvalCard(e.getJSONObject("request"))
            "approval_resolved" -> {
                askCards.remove(e.optString("id"))?.let { asks.removeView(it) }
                val by = e.optString("by")
                step(getString(if (e.optBoolean("approved")) R.string.approved_by else R.string.declined_by, if (by.isEmpty()) "—" else by))
            }
            "question" -> questionCard(e.getJSONObject("question"))
            "question_answered" -> askCards.remove("q:" + e.optString("id"))?.let { asks.removeView(it) }
            "completed" -> bubble(e.optString("summary"), user = false)
            "error" -> step("⚠ " + e.optString("message"))
            "resync" -> return load()
            "revoked" -> {
                toast(getString(R.string.err_signed_out))
                stream?.stop()
            }
        }
        scrollDown()
    }

    private fun bubble(s: String, user: Boolean): TextView {
        val tv = text(s)
        tv.setTextIsSelectable(true)
        val c = card(if (user) COLOR_USER else 0x10808080)
        c.addView(tv)
        log.addView(c)
        return tv
    }

    private fun step(s: String): TextView = text(s, 13f, muted = true).also { log.addView(it) }

    private fun approvalCard(r: JSONObject) {
        val aid = r.getString("id")
        if (askCards.containsKey(aid)) return
        val c = card(COLOR_WARN)
        c.addView(text(getString(R.string.approval_title), bold = true))
        c.addView(text(r.optString("title")))
        // The exact thing that would happen, so the decision is made on what will run, not a summary.
        c.addView(text(r.optString("detail").take(3000), 13f).apply {
            textDirection = View.TEXT_DIRECTION_LTR
            setTextIsSelectable(true)
        })
        r.optString("expiresAt").takeIf { it.isNotEmpty() }?.let { c.addView(text(getString(R.string.approval_expires, it.take(16).replace('T', ' ')), 12f, muted = true)) }
        val b = row()
        b.addView(button(getString(R.string.approve)) { decide(aid, true) }, weight())
        b.addView(button(getString(R.string.decline)) { decide(aid, false) }, weight())
        c.addView(b, matchWidth())
        askCards[aid] = c
        asks.addView(c)
    }

    private fun questionCard(q: JSONObject) {
        val key = "q:" + q.getString("id")
        if (askCards.containsKey(key)) return
        val c = card(COLOR_WARN)
        c.addView(text(getString(R.string.question_title), bold = true))
        c.addView(text(q.optString("text")))
        c.addView(text(getString(R.string.question_how), 12f, muted = true))
        askCards[key] = c
        asks.addView(c)
    }

    private fun decide(aid: String, approve: Boolean) {
        val c = app.client
        work({ c.call("POST", "/api/sessions/$id/approvals/$aid", JSONObject().put("approved", approve)) }, {
            askCards.remove(aid)?.let { asks.removeView(it) }
        })
    }

    private fun send() {
        val msg = input.text.toString().trim()
        if (msg.isEmpty()) return
        val c = app.client
        val box = app.outbox
        // Sending the same text again after a failure reuses its id: the host delivers it once even if the
        // first try did arrive and only the answer was lost.
        val clientMsgId = unsent?.takeIf { it.first == msg }?.second ?: Protocol.clientMsgId()
        unsent = msg to clientMsgId
        input.setText("")
        App.io.execute {
            val outcome: String? = try {
                // Anything already waiting goes first, so the order holds.
                if (box.forSession(id).isNotEmpty()) app.flushOutbox(id)
                if (box.forSession(id).isNotEmpty()) throw java.io.IOException("still offline")
                c.call("POST", "/api/sessions/$id/messages", JSONObject().put("text", msg).put("clientMsgId", clientMsgId))
                null
            } catch (e: HttpError) {
                friendly(this, e)
            } catch (e: java.io.IOException) {
                // The computer cannot be reached: keep it, with its id, and send it when the connection is back.
                box.add(Outbox.Item(id, msg, clientMsgId))
                "queued"
            }
            App.main.post {
                if (isFinishing) return@post
                when (outcome) {
                    null -> unsent = null
                    "queued" -> {
                        unsent = null
                        showQueued()
                    }
                    else -> {
                        input.setText(msg)
                        toast(outcome)
                    }
                }
            }
        }
    }

    private var queuedView: TextView? = null

    /** What waits in the outbox for this session, shown under the conversation until it is sent. */
    private fun showQueued() {
        val waiting = app.outbox.forSession(id)
        queuedView?.let { log.removeView(it) }
        queuedView = null
        if (waiting.isEmpty()) return
        queuedView = text(getString(R.string.outbox_waiting, waiting.size) + "\n" + waiting.joinToString("\n") { "• " + it.text.take(80) }, 13f, muted = true).also { log.addView(it) }
        scrollDown()
    }

    private fun scrollDown() {
        scroller.post { scroller.fullScroll(View.FOCUS_DOWN) }
    }
}
