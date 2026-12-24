package io.github.lahkiri.vara.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import org.json.JSONObject

/**
 * Keeps one stream open to the host's inbox (`/api/inbox/events`) and turns what needs you into notifications.
 * No push service (no Google account, no third party): a direct connection, which is why it is a foreground
 * service with a quiet "connected" notification. Tapping a notification opens the session; risky decisions are
 * made in the app, where the full command is shown — never from a notification button.
 */
class InboxService : Service() {
    private var stream: EventStream? = null
    /** What the line last said of itself. The app starts this service again each time it is opened: the note must not go back to "Connecting". */
    @Volatile private var connected = false
    @Volatile private var over = false
    private val notes by lazy { InboxNotes(this, "h:") { stopSelf() } }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP || !app.prefs.paired) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (!standing()) {
            // Android does not let it start from the background: the app starts it again when it is opened.
            stopSelf()
            return START_NOT_STICKY
        }
        if (stream == null) {
            stream = EventStream(app.client, "/api/inbox/events", null, { event, _, data -> notes.handle(event, data) }, { ok, _ ->
                connected = ok
                App.main.post { if (!over && !standing()) getSystemService(NotificationManager::class.java).notify(Notify.ONGOING_ID, Notify.ongoing(this, app.prefs.hostName ?: app.prefs.localUrl ?: "", connected)) }
                // Back online: what was written offline goes now, in order.
                if (ok && app.outbox.items().isNotEmpty()) for (why in app.flushOutbox()) Notify.message(this, "outbox:$why", getString(R.string.outbox_refused), why, null)
            }).start()
        }
        return START_STICKY
    }

    /**
     * The standing note, as things are now. Always through startForeground: since Android 12 the system holds a service's
     * note back for ten seconds, drops every other update of it meanwhile, and then shows the one it was first given. A
     * line that was up within a second stayed "Connecting" for that reason.
     */
    private fun standing(): Boolean {
        val n = Notify.ongoing(this, app.prefs.hostName ?: app.prefs.localUrl ?: "", connected)
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(Notify.ONGOING_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
            else startForeground(Notify.ONGOING_ID, n)
            return true
        } catch (_: IllegalStateException) {
            return false
        }
    }

    override fun onDestroy() {
        over = true
        stream?.stop()
        stream = null
        super.onDestroy()
    }

    companion object {
        const val ACTION_STOP = "stop"

        /** Start it if the phone is paired and notifications are on. Never throws: a refused start is not a crash. */
        fun start(c: Context) {
            val prefs = Prefs(c)
            if (!prefs.paired || !prefs.notifications) return
            try {
                c.startForegroundService(Intent(c, InboxService::class.java))
            } catch (e: IllegalStateException) {
                // Android refuses a foreground service started from the background; the app starts it when opened.
            } catch (e: SecurityException) {
            }
        }

        fun stop(c: Context) {
            c.stopService(Intent(c, InboxService::class.java))
        }
    }
}

/** What a VARA says that waits for the person, as notifications. [prefix] names the place: "h:" the computer, "l:" this phone's Linux. */
class InboxNotes(private val c: Context, private val prefix: String, private val revoked: () -> Unit = {}) {
    private val shown = HashSet<String>()

    fun handle(event: String, data: String) {
        val j = try { JSONObject(data) } catch (_: Exception) { return }
        when (event) {
            "pending" -> {
                val items = j.optJSONArray("items") ?: return
                for (i in 0 until items.length()) item(items.getJSONObject(i))
            }
            "item" -> item(j)
            "revoked" -> {
                Notify.message(c, "revoked", c.getString(R.string.err_signed_out), "", null)
                revoked()
            }
        }
    }

    private fun item(it: JSONObject) {
        val sid = it.optString("sessionId")
        val title = it.optString("title").take(80)
        val e = it.optJSONObject("event") ?: return
        // The person is looking at this session: the screen says it already, and a note would cover it.
        val seen = c.app.watching == sid
        when (e.optString("type")) {
            "approval_request" -> {
                val r = e.getJSONObject("request")
                val key = "a:" + r.getString("id")
                if (!seen && shown.add(key)) Notify.message(c, key, c.getString(R.string.n_approval), "$title — ${r.optString("title")}", prefix + sid)
            }
            "approval_resolved" -> Notify.cancel(c, "a:" + e.optString("id"))
            "question" -> {
                val q = e.getJSONObject("question")
                val key = "q:" + q.getString("id")
                if (!seen && shown.add(key)) Notify.message(c, key, c.getString(R.string.n_question), "$title — ${q.optString("text")}", prefix + sid)
            }
            "question_answered" -> Notify.cancel(c, "q:" + e.optString("id"))
            "state" -> {
                if (seen) return
                val st = e.optString("state")
                val text = when (st) {
                    "completed", "ready" -> c.getString(R.string.n_done)
                    "failed" -> c.getString(R.string.n_failed)
                    "waiting_user" -> c.getString(R.string.n_waiting)
                    else -> null
                } ?: return
                Notify.message(c, "s:$sid", text, title, prefix + sid)
            }
        }
    }
}

object Notify {
    const val ONGOING_ID = 1
    private const val CH_ONGOING = "connection"
    private const val CH_NEEDS = "needs-you"
    const val UPDATE_ID = 7302
    private const val CH_UPDATES = "updates"

    fun channels(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_ONGOING, c.getString(R.string.ch_connection), NotificationManager.IMPORTANCE_MIN))
        nm.createNotificationChannel(NotificationChannel(CH_NEEDS, c.getString(R.string.ch_needs), NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CH_UPDATES, c.getString(R.string.ch_updates), NotificationManager.IMPORTANCE_DEFAULT))
    }

    private fun openApp(c: Context, sessionId: String?, req: Int): PendingIntent {
        // "p:" and "l:" are sessions of this phone, "h:" of the computer.
        val i = Intent(c, MainActivity::class.java)
        if (sessionId != null) i.putExtra(MainActivity.EXTRA_OPEN, if (sessionId.getOrNull(1) == ':') sessionId else "h:$sessionId")
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun ongoing(c: Context, host: String, connected: Boolean = false): Notification =
        Notification.Builder(c, CH_ONGOING)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(c.getString(if (connected) R.string.n_connected else R.string.n_connecting, host))
            .setOngoing(true)
            .setContentIntent(openApp(c, null, 0))
            .build()

    fun message(c: Context, key: String, title: String, body: String, sessionId: String?) {
        val id = key.hashCode()
        val n = Notification.Builder(c, CH_NEEDS)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(openApp(c, sessionId, id))
            .build()
        try {
            c.getSystemService(NotificationManager::class.java).notify(id, n)
        } catch (_: SecurityException) {
            // Notifications not allowed: the app still shows everything when opened.
        }
    }

    /** A newer VARA exists; [ready] when it is already downloaded and verified, waiting only for the install tap. */
    fun update(c: Context, version: String, ready: Boolean) {
        val i = Intent(c, MainActivity::class.java).putExtra(MainActivity.EXTRA_UPDATES, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val n = Notification.Builder(c, CH_UPDATES)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(c.getString(if (ready) R.string.n_update_ready else R.string.n_update_available, version))
            .setContentText(c.getString(if (ready) R.string.n_update_ready_body else R.string.n_update_available_body))
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, UPDATE_ID, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .build()
        try {
            c.getSystemService(NotificationManager::class.java).notify(UPDATE_ID, n)
        } catch (_: SecurityException) {
            // Notifications not allowed: Settings still says a newer version exists.
        }
    }

    fun cancelUpdate(c: Context) {
        c.getSystemService(NotificationManager::class.java).cancel(UPDATE_ID)
    }

    fun cancel(c: Context, key: String) {
        c.getSystemService(NotificationManager::class.java).cancel(key.hashCode())
    }
}
