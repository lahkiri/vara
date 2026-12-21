package io.github.lahkiri.vara.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Keeps a phone session's turn alive while the agent works: a foreground service with a visible notification,
 * started per message and stopped when no turn is running. Android may still stop it on phones with aggressive
 * battery rules; the session then reopens as "interrupted" (Engine.recover), never as finished.
 */
class AgentService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val rt = app.local
        val n = notification(getString(R.string.n_agent_working))
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(ID, n)
        val id = intent?.getStringExtra("session")
        val text = intent?.getStringExtra("text")
        if (id == null || text == null) {
            if (rt.runningCount() == 0) stopSelf()
            return START_NOT_STICKY
        }
        Thread({
            rt.runTurn(id, text, intent.getStringExtra("clientMsgId"), intent.getStringExtra("images"))
            App.main.post { if (rt.runningCount() == 0) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() } }
        }, "vara-agent-$id").start()
        // Not restarted by the system with a lost message: a killed turn is reported as interrupted instead.
        return START_NOT_STICKY
    }

    private fun notification(text: String): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, getString(R.string.ch_agent), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 7, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(text).setOngoing(true).setContentIntent(open).build()
    }

    companion object {
        const val ID = 2
        const val CH = "agent"
    }
}
