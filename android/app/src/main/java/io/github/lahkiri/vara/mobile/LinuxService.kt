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

/**
 * Keeps the phone's Linux VARA running while the app is in the background (Android stops background processes
 * otherwise), with a notification that says so and a Stop button. Also kept for installs, which take minutes.
 * Stopping the service stops VARA inside. Android may still stop it on phones with strict battery rules.
 */
class LinuxService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val env = app.linux
        if (intent?.action == STOP) {
            Thread({ env.stop(); App.main.post { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() } }, "vara-linux-stop").start()
            return START_NOT_STICKY
        }
        val n = notification()
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(ID, n)
        if (!env.running) Thread({
            env.start()
            if (!env.running) App.main.post { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
        }, "vara-linux-start").start()
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        val env = app.linux
        if (env.running) Thread({ env.stop() }, "vara-linux-stop").start()
        super.onDestroy()
    }

    private fun notification(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, getString(R.string.ch_linux), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 8, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 9, Intent(this, LinuxService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(getString(R.string.n_linux_running)).setOngoing(true).setContentIntent(open)
            .addAction(Notification.Action.Builder(null, getString(R.string.lx_stop), stop).build()).build()
    }

    companion object {
        const val ID = 3
        const val CH = "linux"
        const val STOP = "io.github.lahkiri.vara.mobile.LINUX_STOP"

        fun start(c: Context) = c.startForegroundService(Intent(c, LinuxService::class.java))
        fun stop(c: Context) = c.startService(Intent(c, LinuxService::class.java).setAction(STOP))
    }
}
