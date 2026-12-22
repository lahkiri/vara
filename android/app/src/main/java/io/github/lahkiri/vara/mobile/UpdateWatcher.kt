package io.github.lahkiri.vara.mobile

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import io.github.lahkiri.vara.mobile.linux.Updates
import java.io.File

/**
 * How often the app looks for a newer VARA, and what it does when it finds one.
 *
 * The interval is the person's choice (Settings → Updates), from every 15 minutes to once a day, or off.
 * 15 minutes is not our floor, it is Android's: a periodic background job may not run more often than that,
 * and Android may still defer it for battery saving (Doze, app standby), so "every 15 minutes" honestly means
 * "at the first chance Android gives, no sooner than 15 minutes apart". While the app is open the same interval
 * is kept by a foreground timer in MainActivity, which Android does not defer.
 *
 * When a newer build exists and auto-download is on, the APK is downloaded in the background and kept only if
 * its SHA-256 matches (AppUpdate), then a notification says it is ready. Installing is never automatic:
 * Android's installer always asks the person to confirm, and refuses an APK signed with another key.
 */
object UpdateSchedule {
    /** Minutes between checks; 0 = off. The first entry is Android's minimum period for background work. */
    val CHOICES = listOf(15, 30, 60, 180, 360, 720, 1440, 0)
    const val DEFAULT_MINUTES = 15
    const val MIN_BACKGROUND_MINUTES = 15

    /** A stored value we do not offer (older app, hand-edited) becomes the nearest offered one, never faster than Android allows. */
    fun normalize(minutes: Int): Int = when {
        minutes <= 0 -> 0
        minutes in CHOICES -> minutes
        else -> CHOICES.filter { it > 0 }.minByOrNull { kotlin.math.abs(it - minutes) } ?: DEFAULT_MINUTES
    }

    fun due(nowMs: Long, lastCheckedMs: Long, intervalMinutes: Int): Boolean {
        val interval = normalize(intervalMinutes)
        if (interval == 0) return false
        if (lastCheckedMs <= 0) return true
        return nowMs - lastCheckedMs >= interval * 60_000L
    }

    /** The period handed to JobScheduler: never below Android's 15-minute floor. */
    fun backgroundPeriodMs(intervalMinutes: Int): Long =
        maxOf(normalize(intervalMinutes), MIN_BACKGROUND_MINUTES) * 60_000L
}

object UpdateWatcher {
    private const val JOB_ID = 7301

    /**
     * (Re)arm the background job from the saved interval; off cancels it. Safe to call from anywhere, any time:
     * it runs in App.onCreate, so a phone that refuses the job loses background checks, never the app itself.
     * Returns false when it was refused.
     */
    fun schedule(c: Context): Boolean =
        armed({ e -> android.util.Log.w("vara", "the update job was refused: ${e.javaClass.simpleName}") }) { arm(c) }

    /** Runs [arm]; a refusal by the system goes to [refused] and is answered with false, never thrown on. */
    internal fun armed(refused: (RuntimeException) -> Unit, arm: () -> Unit): Boolean = try {
        arm()
        true
    } catch (e: RuntimeException) {
        refused(e)
        false
    }

    private fun arm(c: Context) {
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        val interval = UpdateSchedule.normalize(Prefs(c).updateIntervalMinutes)
        if (interval == 0) {
            js.cancel(JOB_ID)
            return
        }
        val period = UpdateSchedule.backgroundPeriodMs(interval)
        val job = JobInfo.Builder(JOB_ID, ComponentName(c, UpdateWatchService::class.java))
            .setPeriodic(period, minOf(period / 3, 15 * 60_000L))
            .setPersisted(true) // survives a restart (RECEIVE_BOOT_COMPLETED); BootReceiver also re-arms it
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .build()
        js.schedule(job)
    }

    /**
     * One check, on a background thread: ask the channel, remember when, and when something newer exists either
     * download it (auto-download on) and say it is ready, or say it is available. Each release is announced once.
     * Returns false when the check itself failed (no network, GitHub unreachable): nothing is announced and the
     * next scheduled run tries again.
     */
    fun check(c: Context, installedCode: Long, cancelled: () -> Boolean = { false }): Boolean {
        val prefs = Prefs(c)
        val m = try {
            Updates.latest(Updates.Channel.of(prefs.channel))
        } catch (_: Exception) {
            return false
        }
        prefs.updateCheckedAt = System.currentTimeMillis()
        prefs.newestTag = m.tag
        if (Updates.verdict(m, installedCode) != Updates.Verdict.NEWER) {
            // Nothing newer on this channel: a downloaded APK from before is stale (installed, or the channel moved).
            if (prefs.updateReadyTag != null) {
                prefs.updateReadyTag = null; prefs.updateReadyVersion = null; prefs.updateReadyFile = null
                Notify.cancelUpdate(c)
            }
            return true
        }
        if (!prefs.autoDownloadUpdates) {
            if (prefs.updateNotifiedTag != m.tag) {
                prefs.updateNotifiedTag = m.tag
                Notify.update(c, m.version, ready = false)
            }
            return true
        }
        val ready = prefs.updateReadyFile?.let { File(AppUpdate.dir(c), it) }
        if (prefs.updateReadyTag == m.tag && ready != null && ready.isFile) return true // already downloaded and announced
        val f = try {
            AppUpdate.download(c, m, { _, _ -> }, cancelled)
        } catch (_: Exception) {
            return false // a failed download is retried on the next run; the person is not nagged about it
        }
        prefs.updateReadyTag = m.tag
        prefs.updateReadyVersion = m.version
        prefs.updateReadyFile = f.name
        prefs.updateNotifiedTag = m.tag
        Notify.update(c, m.version, ready = true)
        return true
    }
}

/** The background half of the watcher: Android runs this when the period comes due and there is a network. */
class UpdateWatchService : JobService() {
    @Volatile private var stopped = false

    override fun onStartJob(params: JobParameters?): Boolean {
        stopped = false
        Thread({
            UpdateWatcher.check(this, BuildConfig.VERSION_CODE.toLong()) { stopped }
            jobFinished(params, false) // periodic: the next run is already scheduled, success or not
        }, "vara-update-watch").start()
        return true // work continues on the thread above
    }

    override fun onStopJob(params: JobParameters?): Boolean {
        stopped = true
        return false // do not retry at once; the next period is soon enough
    }
}
