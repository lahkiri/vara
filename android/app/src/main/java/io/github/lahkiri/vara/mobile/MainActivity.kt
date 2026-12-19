package io.github.lahkiri.vara.mobile

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Menu
import android.view.MenuItem
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/** Home: what needs you across sessions, the session list, and a box to start a new task. */
class MainActivity : BaseActivity() {
    private lateinit var header: TextView
    private lateinit var needs: LinearLayout
    private lateinit var list: LinearLayout
    private lateinit var input: android.widget.EditText
    private val refresher = Runnable { refresh(); schedule() }
    private var unsent: Pair<String, String>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!app.prefs.paired) {
            startActivity(Intent(this, PairActivity::class.java))
            finish()
            return
        }
        title = getString(R.string.app_name)
        val col = column()
        header = text("", muted = true)
        col.addView(header)
        input = field(getString(R.string.new_task_hint), type = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE)
        val r = row()
        r.addView(input, weight())
        r.addView(button(getString(R.string.new_task_go)) { create() })
        col.addView(r, matchWidth())
        col.addView(title(getString(R.string.needs_you)))
        needs = column(0)
        col.addView(needs, matchWidth())
        col.addView(title(getString(R.string.sessions)))
        list = column(0)
        col.addView(list, matchWidth())
        setContentView(scroll(col))
        askNotificationPermission()
    }

    override fun onResume() {
        super.onResume()
        if (!app.prefs.paired) return
        InboxService.start(this)
        refresh()
        schedule()
    }

    override fun onPause() {
        App.main.removeCallbacks(refresher)
        super.onPause()
    }

    private fun schedule() {
        App.main.removeCallbacks(refresher)
        App.main.postDelayed(refresher, 15_000)
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(0, 1, 0, R.string.refresh)
        menu.add(0, 2, 0, R.string.settings)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        when (item.itemId) {
            1 -> refresh()
            2 -> startActivity(Intent(this, SettingsActivity::class.java))
        }
        return true
    }

    private fun refresh() {
        val c = app.client
        val host = app.prefs.hostName ?: app.prefs.localUrl ?: app.prefs.remoteUrl ?: ""
        val a = app
        work({
            val refused = if (a.outbox.items().isNotEmpty()) a.flushOutbox() else emptyList()
            refused.forEach { App.main.post { toast(getString(R.string.outbox_refused) + " " + it) } }
            val pending = JSONArray(c.call("GET", "/api/approvals"))
            val sessions = JSONArray(c.call("GET", "/api/sessions"))
            Triple(pending, sessions, c.base)
        }, { (pending, sessions, base) ->
            header.text = getString(R.string.connected_to, host, if (base == app.prefs.remoteUrl) getString(R.string.via_public) else getString(R.string.via_local))
            renderNeeds(pending)
            renderSessions(sessions)
        }, { err ->
            header.text = getString(R.string.not_connected, host, err)
        })
    }

    private fun renderNeeds(items: JSONArray) {
        needs.removeAllViews()
        if (items.length() == 0) {
            needs.addView(text(getString(R.string.needs_nothing), muted = true))
            return
        }
        for (i in 0 until items.length()) {
            val it = items.getJSONObject(i)
            val e = it.getJSONObject("event")
            val card = card(COLOR_WARN)
            card.addView(text(it.optString("title"), bold = true))
            when (e.optString("type")) {
                "approval_request" -> card.addView(text(getString(R.string.approval_wait, e.getJSONObject("request").optString("title"))))
                "question" -> card.addView(text(getString(R.string.question_wait, e.getJSONObject("question").optString("text"))))
            }
            val id = it.getString("sessionId")
            card.setOnClickListener { open(id) }
            needs.addView(card)
        }
    }

    private fun renderSessions(items: JSONArray) {
        list.removeAllViews()
        if (items.length() == 0) list.addView(text(getString(R.string.no_sessions), muted = true))
        for (i in 0 until minOf(items.length(), 50)) {
            val s = items.getJSONObject(i)
            val card = card()
            card.addView(text(s.optString("objective").take(160), bold = true))
            val cost = if (s.isNull("costUsd")) null else s.optDouble("costUsd")
            card.addView(text("${stateLabel(this, s.optString("state"))} · ${costText(this, cost, s.optInt("unpricedCalls") > 0)} · ${s.optString("updatedAt").take(16).replace('T', ' ')}", 13f, muted = true))
            val id = s.getString("id")
            card.setOnClickListener { open(id) }
            list.addView(card)
        }
    }

    private fun open(id: String) {
        startActivity(Intent(this, SessionActivity::class.java).putExtra("id", id))
    }

    private fun create() {
        val msg = input.text.toString().trim()
        if (msg.isEmpty()) return
        val c = app.client
        // A retry of the same text after a failure keeps its id: one session, even if the first try arrived.
        val clientMsgId = unsent?.takeIf { it.first == msg }?.second ?: Protocol.clientMsgId()
        unsent = msg to clientMsgId
        work({ JSONObject(c.call("POST", "/api/sessions", JSONObject().put("message", msg).put("clientMsgId", clientMsgId))) }, {
            unsent = null
            input.setText("")
            open(it.getString("id"))
        })
    }

    private fun askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }
}

fun stateLabel(c: android.content.Context, state: String): String = when (state) {
    "running" -> c.getString(R.string.st_running)
    "waiting_user" -> c.getString(R.string.st_waiting)
    "paused" -> c.getString(R.string.st_paused)
    "interrupted" -> c.getString(R.string.st_interrupted)
    "ready" -> c.getString(R.string.st_ready)
    "completed" -> c.getString(R.string.st_completed)
    "failed" -> c.getString(R.string.st_failed)
    "stopped" -> c.getString(R.string.st_stopped)
    else -> state
}
