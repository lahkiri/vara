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
import android.os.PowerManager
import io.github.lahkiri.vara.mobile.linux.Distro
import io.github.lahkiri.vara.mobile.linux.Updates

/**
 * Keeps the phone's Linux VARA running while the app is in the background (Android stops background processes
 * otherwise), with a notification that says so and a Stop button. Also kept for installs, which take minutes.
 * Stopping the service stops VARA inside. Android may still stop it on phones with strict battery rules.
 *
 * While a session there is at work the processor is kept awake, so the work goes on with the screen off; and what waits
 * for the person arrives as a notification, like it does from the computer.
 */
class LinuxService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    private var stream: EventStream? = null
    private var awake: PowerManager.WakeLock? = null
    private val notes by lazy { InboxNotes(this, "l:") }
    @Volatile private var over = false

    /** Listen for what waits, and look now and then whether something is at work. Until the service ends. */
    private fun watch() {
        if (stream != null) return
        if (app.prefs.notifications) stream = EventStream(app.linuxLink, "/api/inbox/events", null, { event, _, data -> notes.handle(event, data) }, { _, _ -> }).start()
        else stream = null
        if (awake != null) return
        val lock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "vara:linux").apply { setReferenceCounted(false) }
        awake = lock
        Thread({
            while (!over) {
                val busy = app.linux.running && runCatching { app.linuxLink.sessions().let { a -> (0 until a.length()).any { a.getJSONObject(it).optString("state") == "running" } } }.getOrDefault(false)
                // It ends by itself after a while, should this thread be stopped: a forgotten lock would empty the battery.
                if (busy) lock.acquire(3 * 60_000L) else if (lock.isHeld) lock.release()
                var left = 10
                while (left-- > 0 && !over) Thread.sleep(1000)
            }
            if (lock.isHeld) lock.release()
        }, "vara-linux-busy").apply { isDaemon = true }.start()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val env = app.linux
        if (intent?.action == STOP) {
            app.prefs.linuxOn = false
            env.cancelInstall()
            Thread({ env.stop(); App.main.post { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() } }, "vara-linux-stop").start()
            return START_NOT_STICKY
        }
        val n = notification()
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(ID, n)
        } catch (_: IllegalStateException) {
            // Android brought the service back while the app was away and does not let it go on: the app starts it when opened.
            stopSelf()
            return START_NOT_STICKY
        }
        val ch = Updates.Channel.of(intent?.getStringExtra("channel"))
        // Installs and core updates take minutes: they run under this service so Android does not stop them midway.
        if (intent?.action == INSTALL || intent?.action == CORE) {
            val distro = Distro.of(intent.getStringExtra("distro"))
            Thread({
                if (intent.action == INSTALL && distro != null) env.install(distro, ch) else env.updateCore(ch, intent.getBooleanExtra("quiet", false))
                // Just installed: it is there to be used, not to be found and started.
                if (intent.action == INSTALL && env.installed() != null && !env.running) { app.prefs.linuxOn = true; env.start() }
                App.main.post { if (!env.running) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() } else { refreshNotification(); watch() } }
            }, "vara-linux-install").start()
            return START_NOT_STICKY
        }
        if (!env.running) Thread({
            // One that outlived the app is used as it is: it may be in the middle of something.
            env.find()
            // The moment nobody is working in it: change to the newer VARA first. A failed update starts the one that is there.
            if (!env.running && app.prefs.autoUpdateCore && app.prefs.newestTag?.let { Updates.behind(env.installed()?.second, it) } == true)
                env.updateCore(Updates.Channel.of(app.prefs.channel), quiet = true)
            env.start()
            App.main.post { if (!env.running) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() } else watch() }
        }, "vara-linux-start").start() else watch()
        // Wanted on: Android starts it again when it had to end it for memory.
        return START_STICKY
    }

    override fun onDestroy() {
        over = true
        stream?.stop()
        stream = null
        val env = app.linux
        if (env.running) Thread({ env.stop() }, "vara-linux-stop").start()
        super.onDestroy()
    }

    /** Through startForeground, or Android keeps showing the first one (InboxService.standing). */
    private fun refreshNotification() {
        val n = notification()
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(ID, n)
        } catch (_: IllegalStateException) {
            // Not allowed from the background just now: the note stays as it was until the app is opened.
        }
    }

    private fun notification(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, getString(R.string.ch_linux), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 8, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 9, Intent(this, LinuxService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val title = if (app.linux.status.phase == io.github.lahkiri.vara.mobile.linux.LinuxEnv.Phase.INSTALLING || app.linux.installed() == null) R.string.n_linux_installing else R.string.n_linux_running
        return Notification.Builder(this, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(getString(title)).setOngoing(true).setContentIntent(open)
            .addAction(Notification.Action.Builder(null, getString(R.string.lx_stop), stop).build()).build()
    }

    companion object {
        const val ID = 3
        const val CH = "linux"
        const val STOP = "io.github.lahkiri.vara.mobile.LINUX_STOP"
        const val INSTALL = "io.github.lahkiri.vara.mobile.LINUX_INSTALL"
        const val CORE = "io.github.lahkiri.vara.mobile.LINUX_CORE"

        fun start(c: Context) = c.startForegroundService(Intent(c, LinuxService::class.java))
        fun stop(c: Context) = c.startService(Intent(c, LinuxService::class.java).setAction(STOP))
        fun install(c: Context, d: Distro, ch: Updates.Channel) = c.startForegroundService(Intent(c, LinuxService::class.java).setAction(INSTALL).putExtra("distro", d.id).putExtra("channel", ch.id))
        fun updateCore(c: Context, ch: Updates.Channel, quiet: Boolean = false) = c.startForegroundService(Intent(c, LinuxService::class.java).setAction(CORE).putExtra("channel", ch.id).putExtra("quiet", quiet))
    }
}
