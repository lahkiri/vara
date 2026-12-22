package io.github.lahkiri.vara.mobile

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import io.github.lahkiri.vara.mobile.linux.Fetch
import io.github.lahkiri.vara.mobile.linux.Source
import io.github.lahkiri.vara.mobile.linux.Updates
import java.io.File

/**
 * Updating the app from inside it: the APK named by the channel's update.json is downloaded over HTTPS, kept only
 * if its SHA-256 matches, then handed to Android's installer. Android always asks you to confirm, and refuses an
 * APK that is not signed with the same key as the installed app, so a tampered file cannot replace VARA.
 */
object AppUpdate {
    fun dir(c: Context) = File(c.cacheDir, "updates").apply { mkdirs() }

    /**
     * After an update was installed its file is still here and still noted as "ready": the app went on offering the
     * version it already was. What is not newer than [installed] is forgotten and deleted. Called when the app starts.
     */
    fun settle(c: Context, prefs: Prefs, installed: String = BuildConfig.VERSION_NAME) {
        val tag = prefs.updateReadyTag
        if (tag == null && prefs.updateReadyFile == null) return
        if (!done(tag, installed)) return
        prefs.updateReadyFile?.let { File(dir(c), it).delete() }
        prefs.updateReadyTag = null; prefs.updateReadyVersion = null; prefs.updateReadyFile = null
        Notify.cancelUpdate(c)
    }

    /** Whether the release [tag] is already installed, or older than what is. */
    internal fun done(tag: String?, installed: String): Boolean = tag == null || !Updates.behind("v$installed", tag)

    /** Background thread. Returns the verified file. Older downloads are removed. */
    fun download(c: Context, m: Updates.Manifest, progress: (Long, Long) -> Unit, cancelled: () -> Boolean): File {
        val apk = m.apk ?: throw IllegalStateException("this release has no app")
        val f = File(dir(c), apk.name)
        dir(c).listFiles()?.filter { it.name != f.name && it.name != f.name + ".part" }?.forEach { it.delete() }
        Fetch.file(Source(m.url(apk), apk.sha256), f, progress, cancelled)
        return f
    }

    /** Whether Android lets this app open the installer ("Install unknown apps" for VARA). */
    fun allowed(c: Context): Boolean = c.packageManager.canRequestPackageInstalls()

    fun askPermission(c: Context) {
        c.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${c.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Open the system installer on [f]; the person confirms there. */
    fun install(c: Context, f: File) {
        val uri = FileProvider.getUriForFile(c, "${c.packageName}.updates", f)
        @Suppress("DEPRECATION")
        val i = Intent(Intent.ACTION_INSTALL_PACKAGE).setData(uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(Intent.EXTRA_RETURN_RESULT, false)
        c.startActivity(i)
    }
}
