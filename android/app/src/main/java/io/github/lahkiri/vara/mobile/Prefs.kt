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
