package io.github.lahkiri.vara.mobile.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import com.android.resources.NightMode
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

/**
 * Every screen rendered on the JVM, in Arabic (right to left) and English, dark and light, at the Redmi A5's
 * screen size (720×1640). The images under src/test/snapshots are the design review, re-recorded with
 * `recordPaparazziDebug` and checked by eye; CI renders every screen (a screen that crashes fails the build) but
 * does not compare pixels, since fonts render slightly differently from machine to machine.
 */
@RunWith(Parameterized::class)
class ScreenShots(private val lang: String, private val dark: Boolean) {
    companion object {
        @JvmStatic
        @Parameterized.Parameters(name = "{0}-{1}")
        fun cases() = listOf(arrayOf<Any>("ar", true), arrayOf<Any>("en", true), arrayOf<Any>("ar", false), arrayOf<Any>("en", false))

        /** Redmi A5: 6.88" 720×1640, ~260 dpi. */
        val REDMI_A5 = DeviceConfig(screenHeight = 1640, screenWidth = 720, xdpi = 260, ydpi = 260, density = com.android.resources.Density.create(260), size = com.android.resources.ScreenSize.NORMAL, ratio = com.android.resources.ScreenRatio.LONG, orientation = com.android.resources.ScreenOrientation.PORTRAIT, keyboard = com.android.resources.Keyboard.NOKEY, touchScreen = com.android.resources.TouchScreen.FINGER, keyboardState = com.android.resources.KeyboardState.SOFT, softButtons = true, navigation = com.android.resources.Navigation.NONAV, released = "2025")
    }

    @get:Rule
    val paparazzi = Paparazzi(
        deviceConfig = REDMI_A5.copy(locale = lang, nightMode = if (dark) NightMode.NIGHT else NightMode.NOTNIGHT),
        theme = "android:Theme.Material.NoActionBar",
        maxPercentDifference = 0.1,
    )

    private val ar get() = lang == "ar"

    private fun shot(content: @Composable () -> Unit) = paparazzi.snapshot {
        VaraTheme(if (dark) "dark" else "light") { Surface(color = MaterialTheme.colorScheme.background) { content() } }
    }

    @Test fun home() = shot {
        AppShell(Tab.SESSIONS, 2, {}) { HomeScreen(HomeState(Fixtures.sessions(ar), host = Fixtures.host, phoneReady = true, today = "2026-12-19"), {}, {}, {}, {}, {}) }
    }

    @Test fun homeEmpty() = shot {
        AppShell(Tab.SESSIONS, 0, {}) { HomeScreen(HomeState(emptyList()), {}, {}, {}, {}, {}) }
    }

    @Test fun chatComputer() = shot { ChatScreen(Fixtures.chat(ar), ChatActions({}, {}, { _, _ -> }, {}, {})) }

    @Test fun chatPhone() = shot { ChatScreen(Fixtures.phoneChat(ar), ChatActions({}, {}, { _, _ -> }, {}, {}, files = {})) }

    @Test fun chatOffline() = shot { ChatScreen(Fixtures.chat(ar).copy(conn = Conn.OFFLINE, copyFrom = "2026-12-19T13:40:00Z", approvals = emptyList(), items = Fixtures.chat(ar).items + ChatItem.User("q", if (ar) "شغّل الاختبارات كلها" else "Run all the tests", queued = true)), ChatActions({}, {}, { _, _ -> }, {}, {})) }

    @Test fun inbox() = shot { AppShell(Tab.INBOX, 3, {}) { InboxScreen(Fixtures.inbox(ar), {}, { _, _ -> }) } }

    @Test fun newSession() = shot { NewSessionScreen(NewSessionState(true, "claude-haiku-5-5", Fixtures.host), NewSessionActions({}, { _, _, _, _ -> }, {}, {})) }

    @Test fun devices() = shot { AppShell(Tab.DEVICES, 0, {}) { DevicesScreen(DevicesState(Fixtures.provider, Fixtures.host, Fixtures.devices), DevicesActions({}, {}, {}, {}, {}, {})) } }

    @Test fun devicesUnpaired() = shot { AppShell(Tab.DEVICES, 0, {}) { DevicesScreen(DevicesState(null, null), DevicesActions({}, {}, {}, {}, {}, {})) } }

    @Test fun settings() = shot { AppShell(Tab.SETTINGS, 0, {}) { SettingsScreen(SettingsState(lang, "system", true, Fixtures.provider, 0.5, 48_000, "0.7.0", 1), SettingsActions({}, {}, {}, {}, {}, {}, {}, {}, {})) } }

    @Test fun provider() = shot { ProviderScreen(Fixtures.provider, Fixtures.choices, ProviderActions({}, { _, _, _, _ -> }, {})) }

    @Test fun pair() = shot { PairScreen(PairState(PairForm(name = "Xiaomi 25028RN03A"), "waiting", if (ar) "اقبل هذا الهاتف على حاسوبك. يعرض مفتاح الهاتف:" else "Accept this phone on your computer. It shows this phone's key:", "Kp4QzR8sW2mN6vX1"), PairActions({}, {}, {}, {})) }

    @Test fun welcome() = shot { WelcomeScreen({}, {}, {}) }

    @Test fun cost() = shot { CostScreen(Fixtures.cost) {} }

    @Test fun chatMoved() = shot { ChatScreen(Fixtures.phoneChat(ar).let { c -> c.copy(state = "moved", movedTo = Place.COMPUTER, canMoveToComputer = false, approvals = emptyList(), running = false, items = c.items.map { if (it is ChatItem.Assistant) it.copy(streaming = false) else it }) }, ChatActions({}, {}, { _, _ -> }, {}, {}, files = {})) }

    @Test fun files() = shot {
        FilesScreen(if (ar) "خطة رحلة مسقط" else "Muscat trip plan", listOf(
            FileEntry("notes", 0, "2026-12-19T13:10:00Z", true),
            FileEntry("notes/hotels.md", 2_140, "2026-12-19T13:12:00Z", false),
            FileEntry("plan.md", 5_812, "2026-12-19T13:20:00Z", false),
        ), null, null, {}, {})
    }

    @Test fun audit() = shot {
        AuditScreen(listOf(
            // As AppModel.audit shows them: in the app's language.
            AuditEntry("2026-12-19T13:40:00Z", if (ar) "وافقت: كتابة ملف — plan.md" else "Approved: Write a file — plan.md", if (ar) "جلسة هاتف 1a2b3c4d" else "Phone session 1a2b3c4d"),
            AuditEntry("2026-12-19T12:05:00Z", if (ar) "رُبط مع ws-office" else "Paired with ws-office", if (ar) "مفتاح المضيف Kp4QzR8sW2mN6vX1" else "Host key Kp4QzR8sW2mN6vX1"),
            AuditEntry("2026-12-19T12:01:00Z", if (ar) "ضُبط النموذج: anthropic · claude-haiku-5-5 (مفتاح جديد)" else "Model set: anthropic · claude-haiku-5-5 (new key)", if (ar) "هذا الهاتف" else "This phone"),
        )) {}
    }
}
