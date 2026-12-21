package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.unit.dp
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

    // The same root the app uses (VaraTheme draws the background and sets the text colour). Wrapping screens in
    // an extra Surface here once hid a bug: text with no colour was black on the dark welcome screen.
    private fun shot(content: @Composable () -> Unit) = paparazzi.snapshot { VaraTheme(if (dark) "dark" else "light") { content() } }

    @Test fun textWithNoColourIsReadableOnTheBackground() {
        var seen: androidx.compose.ui.graphics.Color? = null
        var expected: androidx.compose.ui.graphics.Color? = null
        paparazzi.snapshot {
            VaraTheme(if (dark) "dark" else "light") {
                seen = androidx.compose.material3.LocalContentColor.current
                expected = MaterialTheme.colorScheme.onBackground
            }
        }
        org.junit.Assert.assertEquals(expected, seen)
    }

    private val noLinux = LinuxActions({}, {}, {}, {}, {}, {}, {}, {}, {}, {})

    @Test fun linuxChoose() = shot { LinuxScreen(LinuxState(io.github.lahkiri.vara.mobile.linux.LinuxEnv.Phase.NONE, null, abis = listOf("arm64-v8a")), noLinux) }

    @Test fun linuxInstalling() = shot {
        LinuxScreen(LinuxState(io.github.lahkiri.vara.mobile.linux.LinuxEnv.Phase.INSTALLING, io.github.lahkiri.vara.mobile.linux.Distro.ALPINE, "Downloading Alpine Linux", 2_400_000, 4_048_131, log = listOf("download https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/aarch64/alpine-minirootfs-3.25.1-aarch64.tar.gz", "sha256 ec3045bc27d4fdb0a6f4405f7f8a71058477832225c03f853f062e949d442964")), noLinux)
    }

    @Test fun linuxRunning() = shot {
        LinuxScreen(LinuxState(io.github.lahkiri.vara.mobile.linux.LinuxEnv.Phase.RUNNING, io.github.lahkiri.vara.mobile.linux.Distro.UBUNTU, coreTag = "v0.8.0", channel = "beta", abis = listOf("arm64-v8a", "armeabi-v7a"), sizeBytes = 412_000_000), noLinux)
    }

    @Test fun linuxChatNative() = shot {
        ChatScreen(
            Fixtures.phoneChat(ar).copy(
                title = if (ar) "بناء التطبيق" else "Build the app",
                place = Place.PHONE, running = false, approvals = emptyList(), permissions = "risky", model = "claude-sonnet-5-5", costUsd = 0.04, budgetUsd = null,
                items = listOf(
                    ChatItem.User("u1", if (ar) "شغّل الاختبارات ثم اعرض حالة git" else "Run the tests, then show git status"),
                    ChatItem.Assistant("a1", if (ar) "شغّلت الأمرين." else "I ran both."),
                    ChatItem.Tool("t1", "shell", "npm test", "ok", "12 passing"),
                    ChatItem.Tool("t2", "git", "git status --short", "failed", "not a git repository"),
                ),
            ),
            ChatActions({}, {}, { _, _ -> }, {}, {}, setPermissions = {}),
        )
    }

    @Test fun newSessionLinuxRunning() = shot {
        NewSessionScreen(
            NewSessionState(true, "claude-sonnet-5-5", Fixtures.host, preferred = Place.PHONE, linux = NewSessionLinux("running", installed = true, running = true, hasModel = true, distro = "Alpine")),
            NewSessionActions({}, { _, _, _, _ -> }, {}, {}),
        )
    }

    @Test fun devicesLinuxRunning() = shot {
        AppShell(Tab.DEVICES, 0, {}) {
            DevicesScreen(
                DevicesState(Fixtures.provider, Fixtures.host, Fixtures.devices, linux = NewSessionLinux("running", installed = true, running = true, hasModel = true, distro = "Alpine")),
                DevicesActions({}, {}, {}, {}, {}, {}),
            )
        }
    }

    @Test fun terminal() = shot {
        TerminalScreen("Terminal · Alpine Linux", listOf("$ node --version", "v24.11.1", "$ npm i -g typescript", "added 1 package in 3s", "$ tsc --version", "Version 5.9.3"), TerminalActions({}, {}, {}, {}))
    }

    @Test fun updatesAvailable() = shot {
        UpdatesScreen(
            UpdatesState("0.7.1-beta.1", 7010001, "beta", offer = UpdateOffer("v0.8.0-beta.4", "0.8.0-beta.4", true, true, false, 1_402_394, "- **Linux on the phone.** The full VARA, shell and npm.\n- **Updates inside the app.**"), coreTag = "v0.7.1-beta.1"),
            UpdatesActions({}, {}, {}, {}, {}, {}, {}),
        )
    }

    @Test fun computerChatPermissions() = shot {
        ChatScreen(
            Fixtures.phoneChat(ar).copy(place = Place.COMPUTER, permissions = "bypass", model = "claude-sonnet-5-5", running = false, approvals = emptyList(), canMoveToComputer = false, canContinueHere = true, shared = true, budgetUsd = null),
            ChatActions({}, {}, { _, _ -> }, {}, {}, setPermissions = {}),
        )
    }

    /** Field test (Redmi A5): a long gateway model was cut to "d…", "cost unknown" took its room, and "Shared" broke one letter per line. */
    @Test fun computerChatLongModel() = shot {
        ChatScreen(
            Fixtures.phoneChat(ar).copy(place = Place.COMPUTER, mode = "build", permissions = "risky", model = "deepseek/deepseek-v4.1-flash-1214-free", costUsd = null, tokens = 12_340, running = true, approvals = emptyList(), canMoveToComputer = false, canContinueHere = true, shared = true, budgetUsd = null),
            ChatActions({}, {}, { _, _ -> }, {}, {}, setPermissions = {}, pickModel = {}),
        )
    }

    @Test fun permissionsDialog() = shot {
        VaraDialog(DialogSpec.Choice(if (ar) "ما الذي يفعله الوكيل دون أن يسأل؟" else "What may the agent do without asking?",
            if (ar) listOf("اسأل: قبل كل أمر", "الخطرة فقط: يسأل قبل الأوامر التي تغيّر أو تحذف (الافتراضي)", "تلقائي: الأوامر تُنفَّذ دون سؤال", "تجاوز: لا شيء يسأل؛ النشر مسموح وكل موافقة تُجاب بنعم")
            else listOf("Ask: before every command", "Risky only: asks before commands that change or delete things (default)", "Auto: commands run without asking", "Bypass: nothing asks; publishing allowed and every approval answered yes"),
            1, {}, null)) {}
    }

    @Test fun homeStart() = shot {
        AppShell(Tab.SESSIONS, 0, {}) { HomeScreen(HomeState(emptyList(), host = Fixtures.host, phoneReady = true), {}, {}, {}, {}, {}) }
    }

    @Test fun chatThinking() = shot {
        ChatScreen(Fixtures.phoneChat(ar).copy(running = true, approvals = emptyList(), items = listOf(ChatItem.User("u", if (ar) "مرحبا" else "Hello")), budgetUsd = -1.0), ChatActions({}, {}, { _, _ -> }, {}, {}, setLimit = {}, pickModel = {}))
    }

    @Test fun limitDialog() = shot {
        VaraDialog(DialogSpec.Choice(if (ar) "حد الإنفاق لكل جلسة" else "Spending limit per session", listOf(if (ar) "بلا حد" else "No limit", "$0.10", "$0.50", "$5.00", if (ar) "مبلغ آخر…" else "Another amount…"), 2, {}, if (ar) "تتوقف جلسة الهاتف عن مناداة الموديل حين تبلغ تكلفتها المعروفة الحد." else "A phone session stops making model calls when its known cost reaches the limit.")) {}
    }

    @Test fun home() = shot {
        AppShell(Tab.SESSIONS, 2, {}) { HomeScreen(HomeState(Fixtures.sessions(ar), host = Fixtures.host, phoneReady = true, today = "2026-12-19"), {}, {}, {}, {}, {}) }
    }

    @Test fun homeEmpty() = shot {
        AppShell(Tab.SESSIONS, 0, {}) { HomeScreen(HomeState(emptyList()), {}, {}, {}, {}, {}) }
    }

    @Test fun chatComputer() = shot { ChatScreen(Fixtures.chat(ar), ChatActions({}, {}, { _, _ -> }, {}, {})) }

    /** "/" in the box lists the host's skills (names stay left to right in Arabic). */
    @Test fun chatSkillsBySlash() = shot {
        val skills = listOf(
            io.github.lahkiri.vara.mobile.SkillHint("review", if (ar) "راجع التغييرات قبل الدمج" else "Review the changes before merging"),
            io.github.lahkiri.vara.mobile.SkillHint("release-notes", if (ar) "اكتب ملاحظات الإصدار من السجل" else "Write release notes from the log"),
        )
        ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), skills = skills), ChatActions({}, {}, { _, _ -> }, {}, {}), initialDraft = "/")
    }

    /** "@" lists your agents in their colours; "@Name" in a message shows as its coloured tag. */
    @Test fun chatAgentsByAt() = shot {
        val agents = listOf(
            io.github.lahkiri.vara.mobile.AgentHint("Audit", "blue", if (ar) "يسجّل كل تغيير بالملف والسطر" else "Logs every change, with file and line"),
            io.github.lahkiri.vara.mobile.AgentHint("Scribe", "pink", if (ar) "يكتب ملاحظات الإصدار" else "Writes the release notes", chatOnly = true),
        )
        val asked = ChatItem.User("ag", if (ar) "@Audit ماذا تغيّر في src/cart.js؟" else "@Audit what changed in src/cart.js?")
        ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), agents = agents, items = Fixtures.chat(ar).items + asked), ChatActions({}, {}, { _, _ -> }, {}, {}), initialDraft = "@")
    }

    /** A chat that read a web page: the guard is said at the top (host: security/untrusted.ts). */
    @Test fun chatOutsideText() = shot { ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), outside = io.github.lahkiri.vara.mobile.Outside("web", "docs.example.com", "a web page (docs.example.com)")), ChatActions({}, {}, { _, _ -> }, {}, {})) }
    @Test fun chatUntrustedFolder() = shot { ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), projectOff = listOf("AGENTS.md", ".vara/skills/deploy/SKILL.md")), ChatActions({}, {}, { _, _ -> }, {}, {}, trustFolder = {})) }

    /* ---- the computer's own settings, native (B1: models and providers) ---- */

    private val hostProviders = io.github.lahkiri.vara.mobile.HostProviders(
        "anthropic", "claude-opus-5-5",
        listOf(
            io.github.lahkiri.vara.mobile.HostProvider("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", false, "vault", true, listOf(
                io.github.lahkiri.vara.mobile.HostModel("claude-opus-5-5", "ok", null, true, 1_000_000, "known", 128_000, listOf("low", "medium", "high", "xhigh", "max"), "medium"),
                io.github.lahkiri.vara.mobile.HostModel("claude-haiku-5-5", "ok", null, false, 1_000_000, "known", null, listOf("low", "medium", "high"), "low"),
                io.github.lahkiri.vara.mobile.HostModel("claude-sonnet-5-5", "unknown", null, false, 1_000_000, "known", null, emptyList(), null),
            )),
            io.github.lahkiri.vara.mobile.HostProvider("openrouter", "OpenRouter", "openai", "https://openrouter.ai/api/v1", false, "none", false, listOf(
                io.github.lahkiri.vara.mobile.HostModel("deepseek/deepseek-chat", "failed", "401: no key", false, 64_000, "assumed", null, emptyList(), null),
            )),
            io.github.lahkiri.vara.mobile.HostProvider("ollama", "Ollama", "openai", "http://192.168.1.20:11434/v1", true, "none", false, emptyList()),
        ),
        listOf(
            io.github.lahkiri.vara.mobile.HostPreset("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", false, "console.anthropic.com/settings/keys", true),
            io.github.lahkiri.vara.mobile.HostPreset("openai", "OpenAI", "openai", "https://api.openai.com/v1", false, "platform.openai.com/api-keys", false),
            io.github.lahkiri.vara.mobile.HostPreset("groq", "Groq", "openai", "https://api.groq.com/openai/v1", false, "console.groq.com/keys", false),
        ),
        null,
    )
    private val pc = HostView(io.github.lahkiri.vara.mobile.HostTarget.COMPUTER, "Wissem-PC")
    private val provState get() = HostProvidersState(pc, hostProviders, "claude-haiku-5-5")

    @Test fun hostHub() = shot { HostHubScreen(HostHubState(pc, "claude-opus-5-5"), HostHubActions({}, {}, {}, {}, {}, {}, {})) }
    @Test fun hostProviders() = shot { HostProvidersScreen(provState, HostProvidersActions({}, {}, {}, {})) }
    @Test fun hostProvider() = shot { HostProviderScreen(provState, "anthropic", HostProviderActions({}, {}, {}, {}, {}, {}, {}, {}, {}, {})) }
    @Test fun hostProviderNoKey() = shot { HostProviderScreen(provState.copy(error = if (ar) "يشغّل Wissem-PC نسخة أقدم من VARA بلا هذه الشاشة. حدّث VARA هناك ثم حاول مرة أخرى." else "Wissem-PC runs an older VARA without this screen. Update VARA there, then try again."), "openrouter", HostProviderActions({}, {}, {}, {}, {}, {}, {}, {}, {}, {})) }
    @Test fun hostAgent() = shot {
        HostAgentScreen(
            HostAgentState(pc, io.github.lahkiri.vara.mobile.HostAgentSettings(
                true, "build", "risky", "ask", 15, "off", "claude-haiku-5-5",
                false, false, true, true, "npm test", false,
                3, 2, 90, null, true, "beta",
                io.github.lahkiri.vara.mobile.HostBudget(60, 60, 300),
                io.github.lahkiri.vara.mobile.HostBudget(400, 240, 1500),
                null, 8192,
            )),
            HostAgentActions({}, {}, {}),
        )
    }

    private val hostWorkspaces = listOf(
        io.github.lahkiri.vara.mobile.HostWorkspace("w1", if (ar) "متجر وسام" else "Wissem shop", if (ar) "كن مختصرًا. شغّل الاختبارات قبل أي تغيير." else "Be brief. Run the tests before any change.", "/home/wissem/shop", 6, "2026-12-01T10:00:00Z", "2026-12-20T10:00:00Z"),
        io.github.lahkiri.vara.mobile.HostWorkspace("w2", if (ar) "دروس الرياضيات" else "Maths lessons", if (ar) "اشرح خطوة بخطوة" else "Explain step by step", "", 12, "2026-12-01T10:00:00Z", "2026-12-20T10:00:00Z"),
    )
    private val guestGrant = io.github.lahkiri.vara.mobile.HostGrant(
        "custom", true, true, true, "list", listOf("claude-haiku-5-5"), "build", true, false, 200, 5.0, null,
    )
    private val hostTeam = io.github.lahkiri.vara.mobile.HostTeam(
        listOf(
            io.github.lahkiri.vara.mobile.HostGuest("g1", if (ar) "سارة" else "Sara", guestGrant, "2026-12-01T10:00:00Z", "2026-12-20T18:40:00Z", 4, 1, 25, 0.42),
            io.github.lahkiri.vara.mobile.HostGuest("g2", if (ar) "عمر" else "Omar", io.github.lahkiri.vara.mobile.presetGrant("viewer"), "2026-12-01T10:00:00Z", "2026-12-19T09:15:00Z", 1, 0, 3, null),
        ),
        listOf(io.github.lahkiri.vara.mobile.HostInvite("i1", if (ar) "دعوة ليلى" else "For Layla", io.github.lahkiri.vara.mobile.presetGrant("participant"), "2026-12-22T10:00:00Z", 0, 1)),
        "claude-opus-5-5", listOf("claude-opus-5-5", "claude-haiku-5-5", "claude-sonnet-5-5"),
    )
    private val hostSchedule = io.github.lahkiri.vara.mobile.HostSchedule(
        true, 10, 20, 5, true,
        listOf(
            io.github.lahkiri.vara.mobile.HostJob("j1", if (ar) "فحص الصباح" else "Morning check", "0 8 * * *", if (ar) "شغّل الاختبارات ولخّص ما فشل" else "Run the tests and summarise what failed", "/home/wissem/shop", "plan", false, true, "2026-12-01T10:00:00Z", "2026-12-22T08:00:00Z", "2026-12-21T08:00:00Z", "2026-12-21T08:03:00Z", "failed", if (ar) "فشل اختباران" else "2 tests failed"),
            io.github.lahkiri.vara.mobile.HostJob("j2", if (ar) "تقرير الليل" else "Night report", "every 1d", if (ar) "لخّص تغييرات اليوم" else "Summarise today's changes", "/home/wissem/shop", "build", true, false, "2026-12-01T10:00:00Z", "2026-12-22T22:00:00Z", null, null, null, null),
        ),
    )

    @Test fun hostWorkspaces() = shot { HostWorkspacesScreen(HostWorkspacesState(pc, hostWorkspaces), HostWorkspacesActions({}, {}, {})) }
    @Test fun hostWorkspaceEdit() = shot { HostWorkspaceEditScreen(HostWorkspaceEditState(pc, hostWorkspaces[0], false), HostWorkspaceEditActions({}, { _, _, _ -> }, {}, {})) }
    @Test fun hostTeam() = shot { HostTeamScreen(HostTeamState(pc, hostTeam), HostTeamActions({}, {}, {}, {}, {}, {})) }
    @Test fun hostInviteNew() = shot { HostInviteScreen(HostInviteState(pc, hostTeam), HostInviteActions({}, { _, _, _, _, _ -> }, {})) }
    @Test fun hostGuestEdit() = shot { HostGuestEditScreen(HostGuestEditState(pc, hostTeam.guests[0], hostTeam.models, hostTeam.currentModel), HostGuestEditActions({}, {}, {})) }
    @Test fun hostInviteReady() = shot {
        val qr = listOf(
            "1111111010101111111", "1000001001011000001", "1011101001001011101", "1011101001011011101",
            "1011101000101011101", "1000001001011000001", "1111111010101111111", "0000000001000000000",
            "1010101100110101010", "0101010011001010101", "1100110101010011001", "0011001010101100110",
            "0000000010100000000", "1111111001011111111", "1000001000101000001", "1011101011001011101",
            "1011101001011011101", "1000001001001000001", "1111111010101111111",
        )
        HostInviteReadyScreen(
            HostInviteReadyState(pc, io.github.lahkiri.vara.mobile.HostCreatedInvite("i9", "2026-12-22T10:00:00Z", "http://192.168.1.20:7777/#join=abc123", qr, io.github.lahkiri.vara.mobile.presetGrant("participant"))),
            HostInviteReadyActions({}, {}, {}),
        )
    }
    @Test fun hostSchedule() = shot { HostScheduleScreen(HostScheduleState(pc, hostSchedule), HostScheduleActions({}, {}, {}, {}, {}, { _, _ -> }, {}, {}, {})) }
    @Test fun hostJobEdit() = shot { HostJobEditScreen(HostJobEditState(pc, hostSchedule.jobs[1], false), HostJobEditActions({}, { _, _, _, _, _ -> }, {})) }
    @Test fun hostJobLog() = shot {
        HostJobLogScreen(
            HostJobLogState(pc, hostSchedule.jobs[0], "2026-12-21T08:00:00Z started (plan)\nRunning npm test in /home/wissem/shop\n2 tests failed: cart total, login redirect\nfinished: failed"),
            HostJobLogActions({}, {}),
        )
    }

    @Test fun hostAddProvider() = shot { HostAddProviderScreen(provState, HostAddActions({}, { _, _ -> }, { _, _, _, _, _ -> })) }

    /** A model's tables: a real grid up to three columns, one card per row when wider; never raw pipes. */
    @Test fun markdownTables() = shot {
        val md = if (ar) "النتيجة:\n\n| الملف | الحالة |\n| --- | --- |\n| `src/cart.js` | أُصلح |\n| README.md | بقي |\n\nوالتكلفة:\n\n| النموذج | الاستدعاءات | الرموز | التكلفة |\n|---|---|---|---|\n| claude-haiku-5-5 | 12 | 48k | $0.02 |\n| claude-opus-5-5 | 3 | 20k | $0.11 |"
            else "Result:\n\n| File | State |\n| --- | --- |\n| `src/cart.js` | fixed |\n| README.md | left |\n\nAnd the cost:\n\n| Model | Calls | Tokens | Cost |\n|---|---|---|---|\n| claude-haiku-5-5 | 12 | 48k | $0.02 |\n| claude-opus-5-5 | 3 | 20k | $0.11 |"
        androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.padding(16.dp)) { Markdown(md) }
    }

    @Test fun chatPhone() = shot { ChatScreen(Fixtures.phoneChat(ar), ChatActions({}, {}, { _, _ -> }, {}, {}, files = {})) }

    @Test fun chatOffline() = shot { ChatScreen(Fixtures.chat(ar).copy(conn = Conn.OFFLINE, copyFrom = "2026-12-19T13:40:00Z", approvals = emptyList(), items = Fixtures.chat(ar).items + ChatItem.User("q", if (ar) "شغّل الاختبارات كلها" else "Run all the tests", queued = true)), ChatActions({}, {}, { _, _ -> }, {}, {})) }

    @Test fun inbox() = shot { AppShell(Tab.INBOX, 3, {}) { InboxScreen(Fixtures.inbox(ar), {}, { _, _ -> }) } }

    @Test fun newSession() = shot { NewSessionScreen(NewSessionState(true, "claude-haiku-5-5", Fixtures.host), NewSessionActions({}, { _, _, _, _ -> }, {}, {})) }

    @Test fun devices() = shot { AppShell(Tab.DEVICES, 0, {}) { DevicesScreen(DevicesState(Fixtures.provider, Fixtures.host, Fixtures.devices), DevicesActions({}, {}, {}, {}, {}, {})) } }

    @Test fun devicesUnpaired() = shot { AppShell(Tab.DEVICES, 0, {}) { DevicesScreen(DevicesState(null, null), DevicesActions({}, {}, {}, {}, {}, {})) } }

    @Test fun settings() = shot { AppShell(Tab.SETTINGS, 0, {}) { SettingsScreen(SettingsState(lang, "system", true, Fixtures.provider, 0.5, 48_000, "0.7.0", 1, linux = if (ar) "يعمل (Alpine)" else "Running (Alpine)", computerName = "Wissem-PC"), SettingsActions({}, {}, {}, {}, {}, {}, {}, {}, {}, computer = {}, linuxSettings = {})) } }

    @Test fun provider() = shot { ProviderScreen(Fixtures.provider, Fixtures.choices, ProviderActions({}, { _, _, _, _ -> }, {})) }

    @Test fun pair() = shot { PairScreen(PairState(PairForm(name = "Xiaomi 25028RN03A"), "waiting", if (ar) "اقبل هذا الهاتف على حاسوبك. يعرض مفتاح الهاتف:" else "Accept this phone on your computer. It shows this phone's key:", "Kp4QzR8sW2mN6vX1"), PairActions({}, {}, {}, {})) }

    @Test fun welcome() = shot { WelcomeScreen({}, {}, {}) }

    @Test fun cost() = shot { CostScreen(Fixtures.cost) {} }

    @Test fun chatMoved() = shot { ChatScreen(Fixtures.phoneChat(ar).let { c -> c.copy(state = "moved", movedTo = Place.COMPUTER, canMoveToComputer = false, approvals = emptyList(), running = false, items = c.items.map { if (it is ChatItem.Assistant) it.copy(streaming = false) else it }) }, ChatActions({}, {}, { _, _ -> }, {}, {}, files = {})) }

    private val tripFiles = listOf(
        FileEntry("notes", 0, "2026-12-19T13:10:00Z", true, 3),
        FileEntry("photos", 0, "2026-12-19T13:11:00Z", true, 12),
        FileEntry("budget.csv", 1_204, "2026-12-19T13:14:00Z", false),
        FileEntry("plan.md", 5_812, "2026-12-19T13:20:00Z", false),
        FileEntry("route-map.png", 284_330, "2026-12-19T13:22:00Z", false),
    )
    private fun filesTitle() = if (ar) "خطة رحلة مسقط" else "Muscat trip plan"
    private fun filesWhere() = if (ar) "مجلد التطبيق الخاص بهذه الجلسة." else "The app's own folder for this session."
    private val noFileActions = FilesActions({}, {}, {}, {}, {}, {}, {}, {})

    @Test fun files() = shot { FilesScreen(FilesState(filesTitle(), filesWhere(), "", tripFiles), noFileActions) }

    @Test fun filesInFolder() = shot {
        FilesScreen(FilesState(filesTitle(), filesWhere(), "notes/days", listOf(
            FileEntry("notes/days/day-1-muttrah.md", 2_140, "2026-12-19T13:12:00Z", false),
            FileEntry("notes/days/day-2-nizwa.md", 1_830, "2026-12-19T13:13:00Z", false),
        )), noFileActions)
    }

    @Test fun filesSearch() = shot {
        FilesScreen(FilesState(filesTitle(), filesWhere(), "", tripFiles, "day", listOf(
            FileEntry("notes/days", 0, "2026-12-19T13:12:00Z", true, 2),
            FileEntry("notes/days/day-1-muttrah.md", 2_140, "2026-12-19T13:12:00Z", false),
            FileEntry("notes/days/day-2-nizwa.md", 1_830, "2026-12-19T13:13:00Z", false),
        )), noFileActions)
    }

    @Test fun filesPreview() = shot {
        val f = FileEntry("plan.md", 5_812, "2026-12-19T13:20:00Z", false)
        FilesScreen(FilesState(filesTitle(), filesWhere(), "", tripFiles, open = f, preview = FilePreview.Text("# Muscat, 3 days\n\n- Day 1: Muttrah souq, corniche\n- Day 2: Nizwa fort\n- Day 3: Wadi Shab\n", false)), noFileActions)
    }

    @Test fun filesNoPreview() = shot {
        val f = FileEntry("tickets.pdf", 92_400, "2026-12-19T13:30:00Z", false)
        FilesScreen(FilesState(filesTitle(), filesWhere(), "", tripFiles, open = f, preview = FilePreview.None("binary")), noFileActions)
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
