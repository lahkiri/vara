package io.github.lahkiri.vara.mobile

import android.content.Context
import android.content.SharedPreferences

/** The paired host and a few choices. No secrets here: the device key is in the Keystore, tokens only in memory. */
class Prefs(context: Context) : HostConfig {
    private val p: SharedPreferences = context.applicationContext.getSharedPreferences("vara", Context.MODE_PRIVATE)

    override var deviceId: String?
        get() = p.getString("deviceId", null)
        set(v) = p.edit().putString("deviceId", v).apply()
    var hostName: String?
        get() = p.getString("hostName", null)
        set(v) = p.edit().putString("hostName", v).apply()
    override var localUrl: String?
        get() = p.getString("localUrl", null)
        set(v) = p.edit().putString("localUrl", v).apply()
    override var remoteUrl: String?
        get() = p.getString("remoteUrl", null)
        set(v) = p.edit().putString("remoteUrl", v).apply()
    var hostFingerprint: String?
        get() = p.getString("hostFingerprint", null)
        set(v) = p.edit().putString("hostFingerprint", v).apply()

    /** "" = follow the phone, "ar" or "en". */
    var language: String
        get() = p.getString("language", "") ?: ""
        set(v) = p.edit().putString("language", v).apply()

    var notifications: Boolean
        get() = p.getBoolean("notifications", true)
        set(v) = p.edit().putBoolean("notifications", v).apply()

    /** The browser's pages as on a phone or as on a computer: the person's choice. */
    var browserView: String
        get() = p.getString("browserView", "phone") ?: "phone"
        set(v) { p.edit().putString("browserView", v).apply() }
    /** "system", "dark" or "light". */
    var theme: String
        get() = p.getString("theme", "system") ?: "system"
        set(v) = p.edit().putString("theme", v).apply()

    /** The first-run screen was answered (either way in, or "look around first"). */
    var onboarded: Boolean
        get() = p.getBoolean("onboarded", false)
        set(v) = p.edit().putBoolean("onboarded", v).apply()

    // The one provider of the phone's sessions up to 0.8.2, read once to bring it into the list (PhoneModels.adopt).
    val provider: String get() = p.getString("provider", null) ?: "anthropic"
    val model: String get() = p.getString("model", null) ?: "claude-opus-5-5"
    val baseUrl: String? get() = p.getString("baseUrl", null)
    val sealedKey: String? get() = p.getString("sealedKey", null)
    val keyFor: String? get() = p.getString("keyFor", null)
    val keyHint: String? get() = p.getString("keyHint", null)
    fun dropOldProvider() = p.edit().remove("provider").remove("model").remove("baseUrl").remove("sealedKey").remove("keyFor").remove("keyHint").apply()
    var budgetUsd: Double
        get() = p.getFloat("budgetUsd", 0.5f).toDouble()
        set(v) = p.edit().putFloat("budgetUsd", v.toFloat()).apply()

    /** Sessions whose outside-text note the person put away (the rule itself stays; a shield says so). */
    fun noteHidden(session: String): Boolean = session in (p.getStringSet("notesHidden", null) ?: emptySet())
    fun hideNote(session: String, hidden: Boolean) {
        val now = LinkedHashSet(p.getStringSet("notesHidden", null) ?: emptySet())
        if (hidden) now += session else now -= session
        p.edit().putStringSet("notesHidden", now.toList().takeLast(200).toSet()).apply()
    }

    /** The phone's Linux VARA: its owner token, sealed (SecretBox.LINUX); never shown, never sent off the phone. */
    var linuxToken: String?
        get() = p.getString("linuxToken", null)
        set(v) = p.edit().putString("linuxToken", v).apply()
    /** Where the phone's Linux finds the app's web engine: "port secret", sealed like the token. The same after a restart, since a VARA in there can outlive the app. */
    var browserDoor: String?
        get() = p.getString("browserDoor", null)
        set(v) = p.edit().putString("browserDoor", v).apply()
    var updateCheckedAt: Long
        get() = p.getLong("updateCheckedAt", 0)
        set(v) = p.edit().putLong("updateCheckedAt", v).apply()
    /** Minutes between update checks (UpdateSchedule.CHOICES; 0 = off). Replaces the old fixed once-a-day check. */
    var updateIntervalMinutes: Int
        get() = UpdateSchedule.normalize(p.getInt("updateIntervalMinutes", UpdateSchedule.DEFAULT_MINUTES))
        set(v) = p.edit().putInt("updateIntervalMinutes", UpdateSchedule.normalize(v)).apply()
    /** Download a newer APK as soon as a check finds one (verified by SHA-256; installing still asks). */
    var autoDownloadUpdates: Boolean
        get() = p.getBoolean("autoDownloadUpdates", true)
        set(v) = p.edit().putBoolean("autoDownloadUpdates", v).apply()

    /** Keep the VARA in the phone's Linux on the newest release of the channel, without asking (Settings → Updates). */
    var autoUpdateCore: Boolean
        get() = p.getBoolean("autoUpdateCore", true)
        set(v) = p.edit().putBoolean("autoUpdateCore", v).apply()

    /** The newest release the last check saw, so starting Linux knows whether to update first without waiting for the network. */
    var newestTag: String?
        get() = p.getString("newestTag", null)
        set(v) = p.edit().putString("newestTag", v).apply()
    /** The newer release already downloaded and verified, waiting for the person to install it. */
    var updateReadyTag: String?
        get() = p.getString("updateReadyTag", null)
        set(v) = p.edit().putString("updateReadyTag", v).apply()
    var updateReadyVersion: String?
        get() = p.getString("updateReadyVersion", null)
        set(v) = p.edit().putString("updateReadyVersion", v).apply()
    /** File name inside AppUpdate.dir. */
    var updateReadyFile: String?
        get() = p.getString("updateReadyFile", null)
        set(v) = p.edit().putString("updateReadyFile", v).apply()
    /** The last release a notification announced, so each one is announced once, not every check. */
    var updateNotifiedTag: String?
        get() = p.getString("updateNotifiedTag", null)
        set(v) = p.edit().putString("updateNotifiedTag", v).apply()
    /** The person wants the phone's Linux on: it starts again by itself after an update, a restart or a kill. Off after Stop. */
    var linuxOn: Boolean
        get() = p.getBoolean("linuxOn", true)
        set(v) = p.edit().putBoolean("linuxOn", v).apply()

    /** A model was chosen on this phone while its Linux was off (or could not be told): it gets it at its next start. */
    var linuxModelDue: Boolean
        get() = p.getBoolean("linuxModelDue", false)
        set(v) = p.edit().putBoolean("linuxModelDue", v).apply()

    /** The size of the letters in the terminal. */
    var terminalSp: Float
        get() = p.getFloat("terminalSp", 12.5f)
        set(v) = p.edit().putFloat("terminalSp", v).apply()

    /**
     * "stable" or "beta": where the app and the Linux agent look for updates. Until the person chooses, a test build
     * follows the test builds: installed by hand it used to fetch the last official agent, older than itself, which knew
     * nothing of the browser and the other things this app shows.
     */
    var channel: String
        get() = p.getString("channel", null) ?: io.github.lahkiri.vara.mobile.linux.Updates.channelOf(BuildConfig.VERSION_NAME)
        set(v) = p.edit().putString("channel", v).apply()

    val paired: Boolean get() = deviceId != null && (localUrl != null || remoteUrl != null)

    /** For the outbox: messages written offline (text the user typed, no secrets of the app). */
    val textStore: TextStore = object : TextStore {
        override fun get(key: String): String? = p.getString(key, null)
        override fun put(key: String, value: String) = p.edit().putString(key, value).apply()
    }

    fun forget() {
        p.edit().remove("deviceId").remove("hostName").remove("localUrl").remove("remoteUrl").remove("hostFingerprint").remove("outbox").apply()
    }
}
