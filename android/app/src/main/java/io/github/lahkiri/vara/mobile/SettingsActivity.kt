package io.github.lahkiri.vara.mobile

import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.Switch
import android.widget.TextView
import org.json.JSONObject

/** The paired computer, its devices, language, notifications, and unpairing. */
class SettingsActivity : BaseActivity() {
    private lateinit var hostInfo: TextView
    private lateinit var devices: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = getString(R.string.settings)
        val prefs = app.prefs
        val col = column()

        col.addView(title(getString(R.string.s_computer)))
        hostInfo = text(getString(R.string.loading), muted = true)
        col.addView(hostInfo)
        col.addView(text(getString(R.string.s_local, prefs.localUrl ?: "—")).apply { textDirection = android.view.View.TEXT_DIRECTION_LTR })
        val remote = field(getString(R.string.pair_remote), prefs.remoteUrl ?: "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI, ltr = true)
        col.addView(remote, matchWidth())
        col.addView(text(getString(R.string.s_remote_help), 12f, muted = true))
        col.addView(button(getString(R.string.save)) {
            val v = remote.text.toString().trim().trimEnd('/')
            if (v.isNotEmpty() && !Protocol.isHttpUrl(v)) toast(getString(R.string.pair_fill_all)) else {
                prefs.remoteUrl = v.ifEmpty { null }
                toast(getString(R.string.saved))
            }
        })

        col.addView(title(getString(R.string.s_devices)))
        devices = column(0)
        col.addView(devices, matchWidth())

        col.addView(title(getString(R.string.s_notifications)))
        val sw = Switch(this).apply {
            text = getString(R.string.s_notify_switch)
            isChecked = prefs.notifications
            setOnCheckedChangeListener { _, on ->
                prefs.notifications = on
                if (on) InboxService.start(this@SettingsActivity) else InboxService.stop(this@SettingsActivity)
            }
        }
        col.addView(sw, matchWidth())
        col.addView(text(getString(R.string.s_battery_help), 12f, muted = true))
        col.addView(button(getString(R.string.s_battery_open)) {
            try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: Exception) { startActivity(Intent(Settings.ACTION_SETTINGS)) }
        })

        col.addView(title(getString(R.string.s_language)))
        val group = RadioGroup(this)
        val choices = listOf("" to R.string.lang_system, "ar" to R.string.lang_ar, "en" to R.string.lang_en)
        for ((i, pair) in choices.withIndex()) {
            group.addView(RadioButton(this).apply {
                id = 100 + i
                text = getString(pair.second)
                isChecked = prefs.language == pair.first
            })
        }
        group.setOnCheckedChangeListener { _, checked ->
            val lang = choices[checked - 100].first
            if (lang != prefs.language) {
                prefs.language = lang
                // Restart the screens so every text and the direction follow the new language.
                startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
        col.addView(group)

        col.addView(title(getString(R.string.s_unpair)))
        col.addView(text(getString(R.string.s_unpair_help), 12f, muted = true))
        col.addView(button(getString(R.string.s_unpair_go)) { confirmUnpair() })

        col.addView(text(getString(R.string.s_version, BuildConfig.VERSION_NAME, Protocol.PROTOCOL_VERSION), 12f, muted = true))
        setContentView(scroll(col))
        load()
    }

    private fun load() {
        val c = app.client
        work({
            val host = JSONObject(c.call("GET", "/api/host"))
            val list = JSONObject(c.call("GET", "/api/devices"))
            host to list
        }, { (host, list) ->
            val proto = host.optInt("protocolVersion", 0)
            val warn = if (proto != Protocol.PROTOCOL_VERSION) "\n" + getString(R.string.s_protocol_mismatch, proto, Protocol.PROTOCOL_VERSION) else ""
            hostInfo.text = getString(R.string.s_host_line, host.optString("name", "—"), host.optString("version"), host.optString("fingerprint", "—")) + warn
            devices.removeAllViews()
            val arr = list.optJSONArray("devices")
            if (arr == null || arr.length() == 0) devices.addView(text(getString(R.string.s_no_devices), muted = true))
            if (arr != null) for (i in 0 until arr.length()) {
                val d = arr.getJSONObject(i)
                val card = card()
                val label = d.optString("name") + (if (d.optBoolean("current")) " · " + getString(R.string.s_this_phone) else "")
                card.addView(text(label, bold = true))
                card.addView(text(getString(if (d.optString("kind") == "paired") R.string.s_kind_paired else R.string.s_kind_browser), 12f, muted = true))
                if (!d.optBoolean("current")) card.addView(button(getString(R.string.s_sign_out)) { revoke(d.getString("id"), d.optString("name")) })
                devices.addView(card)
            }
        }, { hostInfo.text = it })
    }

    private fun revoke(id: String, name: String) {
        AlertDialog.Builder(this)
            .setMessage(getString(R.string.s_sign_out_confirm, name))
            .setPositiveButton(R.string.s_sign_out) { _, _ ->
                val c = app.client
                work({ c.call("DELETE", "/api/devices/$id") }, { load() })
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun confirmUnpair() {
        AlertDialog.Builder(this)
            .setMessage(R.string.s_unpair_confirm)
            .setPositiveButton(R.string.s_unpair_go) { _, _ ->
                val c = app.client
                val prefs = app.prefs
                val me = prefs.deviceId
                // Tell the host first if it can be reached; the key is deleted here either way.
                App.io.execute {
                    try { if (me != null) c.call("DELETE", "/api/devices/$me") } catch (_: Exception) {}
                    App.main.post {
                        InboxService.stop(this)
                        DeviceKey.delete()
                        prefs.forget()
                        c.forgetToken()
                        startActivity(Intent(this, PairActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }
}
