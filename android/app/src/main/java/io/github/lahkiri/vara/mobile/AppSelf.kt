package io.github.lahkiri.vara.mobile

import android.os.Build
import io.github.lahkiri.vara.mobile.engine.AgentSelf
import io.github.lahkiri.vara.mobile.engine.Budget
import io.github.lahkiri.vara.mobile.engine.Json
import io.github.lahkiri.vara.mobile.engine.SelfSetting
import io.github.lahkiri.vara.mobile.linux.LinuxEnv
import org.json.JSONObject
import java.util.Locale

/** The app as its agent sees it: what is there now, and what may be changed on a card. No key, token or address is in it. */
class AppSelf(private val app: App) : AgentSelf {
    private val prefs get() = app.prefs
    private fun s(id: Int, vararg a: Any): String = words().getString(id, *a)

    /** The app's own language, also where no screen is open. */
    private fun words(): android.content.Context {
        val lang = prefs.language.ifEmpty { return app }
        return app.createConfigurationContext(android.content.res.Configuration(app.resources.configuration).apply { setLocale(Locale(lang)) })
    }

    private fun oneOf(vararg v: String): (String) -> String? = { x -> x.lowercase(Locale.ROOT).takeIf { it in v } }
    private val yesNo: (String) -> String? = { x -> when (x.lowercase(Locale.ROOT)) { "true", "on", "yes" -> "on"; "false", "off", "no" -> "off"; else -> null } }
    private fun sayYesNo(v: String) = s(if (v == "on") R.string.se_on else R.string.se_off)
    private fun of(b: Boolean) = if (b) "on" else "off"

    /** Written on the caller's thread; what follows on the screen happens there. */
    private fun changed(key: String) { App.main.post { app.onSetting?.invoke(key) } }

    private fun switch(key: String, means: String, name: Int, get: () -> Boolean, shared: Boolean = true, set: (Boolean) -> Unit) =
        SelfSetting(key, "$means: on, off", { s(name) }, { of(get()) }, yesNo, { set(it == "on"); changed(key) }, ::sayYesNo, shared)

    override val settings: List<SelfSetting> = listOf(
        SelfSetting("app.language", "language of the app: system, ar, en", { s(R.string.s_language) }, { prefs.language.ifEmpty { "system" } }, oneOf("system", "ar", "en"),
            { prefs.language = if (it == "system") "" else it; changed("app.language") }, { s(when (it) { "ar" -> R.string.lang_ar; "en" -> R.string.lang_en; else -> R.string.lang_system }) }),
        SelfSetting("app.theme", "colours of the app: system, dark, light", { s(R.string.set_theme) }, { prefs.theme }, oneOf("system", "dark", "light"),
            { prefs.theme = it; changed("app.theme") }, { s(when (it) { "dark" -> R.string.theme_dark; "light" -> R.string.theme_light; else -> R.string.theme_system }) }),
        switch("app.notifications", "notes when something needs the person", R.string.se_notifications, { prefs.notifications }) { on ->
            prefs.notifications = on
            if (on) InboxService.start(app) else InboxService.stop(app)
        },
        SelfSetting("app.browserView", "how the phone's browser lays pages out: phone, computer", { s(R.string.se_browser_view) }, { prefs.browserView }, oneOf("phone", "computer"),
            { prefs.browserView = it; changed("app.browserView") }, { s(if (it == "phone") R.string.bw_view_phone else R.string.bw_view_computer) }),
        SelfSetting("app.updateMinutes", "minutes between looking for a new version, 0 = never: ${UpdateSchedule.CHOICES.joinToString()}", { s(R.string.up_interval) }, { prefs.updateIntervalMinutes.toString() },
            { x -> x.toIntOrNull()?.takeIf { it in UpdateSchedule.CHOICES }?.toString() }, { prefs.updateIntervalMinutes = it.toInt(); UpdateWatcher.schedule(app); changed("app.updateMinutes") }, { if (it == "0") s(R.string.se_off) else s(R.string.se_minutes, it) }),
        switch("app.downloadUpdates", "fetch a new version as soon as it is seen (installing still asks)", R.string.se_download, { prefs.autoDownloadUpdates }, shared = false) { prefs.autoDownloadUpdates = it },
        switch("app.updateLinuxAgent", "keep the VARA in the phone's Linux on the newest version", R.string.se_core, { prefs.autoUpdateCore }, shared = false) { prefs.autoUpdateCore = it },
        SelfSetting("app.updateChannel", "which versions are offered: stable, beta", { s(R.string.up_channel) }, { prefs.channel }, oneOf("stable", "beta"),
            { prefs.channel = it; prefs.updateReadyTag = null; prefs.updateReadyVersion = null; prefs.updateReadyFile = null; Notify.cancelUpdate(app); changed("app.updateChannel") }, { s(if (it == "beta") R.string.up_beta else R.string.up_stable) }, shared = false),
        SelfSetting("app.sessionLimitUsd", "spending limit of new light sessions in US dollars, or none: a number, none", { s(R.string.set_budget) }, { if (Budget.limited(prefs.budgetUsd)) String.format(Locale.US, "%.2f", prefs.budgetUsd) else "none" },
            { x -> if (x.lowercase(Locale.ROOT) == "none") "none" else x.removePrefix("$").toDoubleOrNull()?.takeIf { it in 0.01..1000.0 }?.let { String.format(Locale.US, "%.2f", it) } },
            { prefs.budgetUsd = if (it == "none") Budget.NONE else it.toDouble(); changed("app.sessionLimitUsd") }, { if (it == "none") s(R.string.se_none) else "$$it" }, shared = false),
        SelfSetting("app.terminalText", "size of the letters in the terminal: 8 to 30", { s(R.string.se_terminal) }, { size(prefs.terminalSp) },
            { x -> x.toFloatOrNull()?.takeIf { it in 8f..30f }?.let(::size) }, { prefs.terminalSp = it.toFloat(); changed("app.terminalText") }),
    )

    private fun size(v: Float): String = if (v == v.toInt().toFloat()) v.toInt().toString() else v.toString()

    override val byHand: Map<String, String> = mapOf(
        "app.providers" to "models and their keys: Settings, AI model",
        "app.rules" to "answers that were remembered for cards: Settings, Remembered approvals",
        "app.pairing" to "pairing with a computer, and ending it: Settings, Computer",
        "app.linux" to "installing or removing the phone's Linux: Settings, Linux on this phone",
        "app.signIns" to "forgetting the browser's sign-ins: Settings",
        "app.permissions" to "Android's own permissions (notifications, battery): the phone's settings",
    )

    override fun card(s: SelfSetting, now: String, next: String): Pair<String, String> =
        s(R.string.se_card, s.name()) to s(R.string.se_card_detail, s.say(now), s.say(next), s.key)

    override fun app(): JSONObject {
        val linux = app.linux.status()
        val lacks = app.local.browser.lacks()
        return Json.obj(
            "version" to BuildConfig.VERSION_NAME,
            "android" to "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
            "browserOnThisPhone" to if (lacks == null) "there; pages laid out for a ${prefs.browserView}" else "cannot be used: $lacks",
            "fullAgentInLinux" to when {
                app.linux.installed() == null -> "not installed: Settings, Linux on this phone, installs it. It brings the shell, git, npm, tests, web search, skills, sub-agents, MCP servers and schedules"
                linux.phase == LinuxEnv.Phase.RUNNING -> "installed and running"
                else -> "installed, ${linux.phase.name.lowercase(Locale.ROOT)}"
            },
            "computer" to if (prefs.paired) "paired" else "no computer is paired: Settings, Computer",
            "screens" to "Sessions (list and search), a session with the tabs Session, Changes, Preview, Browser, Commands, Agents, Cost, Files, Settings, Updates, Cost, Terminal, Linux, Devices",
            "attachments" to "any file up to ${Attachments.MAX_BYTES / 1024 / 1024} MB, ${Attachments.MAX_COUNT} a message; pictures are shown to the model up to ${Attachments.MAX_IMAGE_BYTES / 1024 / 1024} MB and only if it sees pictures",
        )
    }
}
