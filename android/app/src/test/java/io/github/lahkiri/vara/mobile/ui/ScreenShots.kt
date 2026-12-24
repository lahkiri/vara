package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.contract.ActivityResultContract
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.core.app.ActivityOptionsCompat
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

        /** Sharp enough for a video (1440×3200): set VARA_SHOTS=video before recordPaparazziDebug. */
        val VIDEO = System.getenv("VARA_SHOTS") == "video"
        val TALL_PHONE = REDMI_A5.copy(screenHeight = 3200, screenWidth = 1440, xdpi = 560, ydpi = 560, density = com.android.resources.Density.create(560))
    }

    @get:Rule
    val paparazzi = Paparazzi(
        deviceConfig = (if (VIDEO) TALL_PHONE else REDMI_A5).copy(locale = lang, nightMode = if (dark) NightMode.NIGHT else NightMode.NOTNIGHT),
        theme = "android:Theme.Material.NoActionBar",
        maxPercentDifference = 0.1,
        useDeviceResolution = VIDEO,
    )

    private val ar get() = lang == "ar"

    // The same root the app uses (VaraTheme draws the background and sets the text colour). Wrapping screens in
    // an extra Surface here once hid a bug: text with no colour was black on the dark welcome screen.
    private fun shot(content: @Composable () -> Unit) = paparazzi.snapshot {
        // ChatScreen embeds the attachment row, whose document launcher needs an ActivityResultRegistryOwner
        // (the real app gets one from its Activity; a plain render has none and would crash). A no-op registry
        // keeps the render honest: the pickers are never launched inside a screenshot.
        val registryOwner = object : ActivityResultRegistryOwner {
            override val activityResultRegistry = object : ActivityResultRegistry() {
                override fun <I, O> onLaunch(requestCode: Int, contract: ActivityResultContract<I, O>, input: I, options: ActivityOptionsCompat?) = Unit
            }
        }
        CompositionLocalProvider(LocalActivityResultRegistryOwner provides registryOwner) {
            VaraTheme(if (dark) "dark" else "light") { content() }
        }
    }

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

    private val noLinux = LinuxActions({}, {}, {}, {}, {}, {}, {}, {})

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
            ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, setPermissions = {}),
        )
    }

    /** The terminal, as a program filled it: colours, a table, Arabic, and the prompt with the cursor. */
    @Test fun terminal() = shot {
        val t = io.github.lahkiri.vara.mobile.term.TermSession({ emptyList<String>() to emptyMap() })
        t.terminal.feed(
            "\u001b[1;32mroot@localhost\u001b[0m:\u001b[1;34m~/work/shop\u001b[0m# ls\r\n\u001b[1;34mnode_modules\u001b[0m  package.json  \u001b[1;34msrc\u001b[0m  \u001b[1;32mrun.sh\u001b[0m\r\n" +
                "\u001b[1;32mroot@localhost\u001b[0m:\u001b[1;34m~/work/shop\u001b[0m# npm test\r\n\r\n \u001b[32m\u2713\u001b[0m cart total \u001b[2m(3 ms)\u001b[0m\r\n \u001b[32m\u2713\u001b[0m coupon once \u001b[2m(1 ms)\u001b[0m\r\n \u001b[31m\u2717 tax by region\u001b[0m\r\n\r\n" +
                "\u001b[41;97m FAIL \u001b[0m \u001b[1m1 failed\u001b[0m, \u001b[32m2 passed\u001b[0m\r\n\u250c\u2500\u2500\u2500\u2500\u2500\u2500\u252c\u2500\u2500\u2500\u2500\u2500\u2500\u2510\r\n\u2502 file \u2502 line \u2502\r\n\u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2534\u2500\u2500\u2500\u2500\u2500\u2500\u2518\r\n" +
                "\u001b[1;32mroot@localhost\u001b[0m:\u001b[1;34m~/work/shop\u001b[0m# echo \u0627\u0644\u0633\u0644\u0627\u0645 \u0639\u0644\u064a\u0643\u0645 ok\r\n\u0627\u0644\u0633\u0644\u0627\u0645 \u0639\u0644\u064a\u0643\u0645 ok\r\n\u001b[7m htop \u001b[0m\u001b[44m\u001b[97m CPU \u001b[0m \u001b[33;4mwarning\u001b[0m \u001b[38;5;208m256\u001b[0m \u001b[38;2;120;200;255mtrue\u001b[0m\r\n" +
                "\u001b[1;32mroot@localhost\u001b[0m:\u001b[1;34m~/work/shop\u001b[0m# ",
        )
        TerminalScreen("Ubuntu 24.04", t, 12.5f, TerminalActions({}, {}, { null }, {}, {}))
    }

    private fun sheet(content: @Composable () -> Unit) = shot { androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.background(MaterialTheme.colorScheme.surfaceContainer).padding(top = 24.dp)) { content() } }
    private val pick = StartSheetActions({}, {}, {}, {}, {})
    private val linuxReady = PhoneLinux("running", installed = true, running = true, hasModel = true, distro = "Ubuntu 24.04")

    @Test fun sheetPhone() = sheet { StartSheet(StartSheetState(Place.PHONE, "Studio-PC", start.copy(folders = listOf("/root/work")), StartChoice(), linuxReady), pick) }

    @Test fun sheetPhoneNoLinux() = sheet { StartSheet(StartSheetState(Place.PHONE, null, start.copy(folders = emptyList()), StartChoice("plan")), pick) }

    @Test fun sheetComputer() = sheet { StartSheet(StartSheetState(Place.COMPUTER, "Studio-PC", start.copy(modes = listOf("plan", "build", "docs-only")), StartChoice(), workspaces = listOf(Workspace("w", if (ar) "\u0627\u0644\u0645\u062a\u062c\u0631" else "Shop"))), pick) }

    @Test fun sheetFolder() = sheet { FolderPick(FolderBrowse("/home/dev/shop", "/home/dev", listOf("docs", "scripts", "src")), start.folders, {}, {}) }

    @Test fun sheetChat() = sheet { ChatSheet(hostChat().copy(permissions = "bypass", folder = "/home/dev/shop", thinking = "medium", tokens = 6_800_000, costUsd = null), host.copy(setPermissions = {}, pickModel = {}, setMode = {}, setThinking = {}, pickFolder = {})) {} }

    @Test fun chatLight() = shot { ChatScreen(Fixtures.phoneChat(ar).copy(light = true, approvals = emptyList(), running = false), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, installLinux = {})) }

    @Test fun chatFolderRefused() = shot { ChatScreen(hostChat().copy(folder = "/root", folderRefused = true), host.copy(pickFolder = {})) }

    @Test fun chatLinuxStarting() = shot { ChatScreen(hostChat().copy(place = Place.PHONE, linuxStarting = true), host) }

    private val noUpdates = UpdatesActions({}, {}, {}, {}, {}, {}, {}, {}, {})
    private fun core(behind: Boolean, error: String? = null) = CoreUpdate("v0.8.2-beta.54", "v0.8.2-beta.55", behind, updating = false, auto = true, error = error)

    @Test fun updatesAvailable() = shot {
        UpdatesScreen(
            UpdatesState("0.8.2-beta.54", 8020054, "beta", offer = UpdateOffer("v0.8.2-beta.55", "0.8.2-beta.55", true, true, false, 1_902_394, "- **Sessions keep every word.** Nothing is lost while the page reconnects.\n- **The VARA in the phone's Linux updates itself.**"), core = core(true), lastChecked = "5m"),
            noUpdates,
        )
    }

    @Test fun updatesCurrentCoreFailed() = shot {
        UpdatesScreen(
            UpdatesState("0.8.2-beta.55", 8020055, "beta", offer = UpdateOffer("v0.8.2-beta.55", "0.8.2-beta.55", true, false, false, 1_902_394, ""), core = core(true, "tar: unexpected end of archive at 18,874,368 of 24,117,248 bytes"), lastChecked = "2m"),
            noUpdates,
        )
    }

    @Test fun computerChatPermissions() = shot {
        ChatScreen(
            Fixtures.phoneChat(ar).copy(place = Place.COMPUTER, permissions = "bypass", model = "claude-sonnet-5-5", running = false, approvals = emptyList(), canMoveToComputer = false, canContinueHere = true, shared = true, budgetUsd = null),
            ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, setPermissions = {}),
        )
    }

    /** Field test (Redmi A5): a long gateway model was cut to "d…", "cost unknown" took its room, and "Shared" broke one letter per line. */
    @Test fun computerChatLongModel() = shot {
        ChatScreen(
            Fixtures.phoneChat(ar).copy(place = Place.COMPUTER, mode = "build", permissions = "risky", model = "deepseek/deepseek-v4.1-flash-1214-free", costUsd = null, tokens = 12_340, running = true, approvals = emptyList(), canMoveToComputer = false, canContinueHere = true, shared = true, budgetUsd = null),
            ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, setPermissions = {}, pickModel = {}),
        )
    }

    @Test fun permissionsDialog() = shot {
        VaraDialog(DialogSpec.Choice(if (ar) "ما الذي يفعله الوكيل دون أن يسأل؟" else "What may the agent do without asking?",
            if (ar) listOf("اسأل: قبل كل أمر", "الخطرة فقط: يسأل قبل الأوامر التي تغيّر أو تحذف (الافتراضي)", "تلقائي: الأوامر تُنفَّذ دون سؤال", "تجاوز: لا شيء يسأل؛ النشر مسموح وكل موافقة تُجاب بنعم")
            else listOf("Ask: before every command", "Risky only: asks before commands that change or delete things (default)", "Auto: commands run without asking", "Bypass: nothing asks; publishing allowed and every approval answered yes"),
            1, {}, null)) {}
    }

    private val home = HomeActions({}, {}, {}, {}, {}, {}, { _, _, _, _ -> })
    private val start = StartSet(listOf(StartOption("claude-sonnet-5-5", "claude-sonnet-5-5", "anthropic")), "claude-sonnet-5-5", folders = listOf("/home/dev/shop", "/home/dev/site"))

    @Test fun homeStart() = shot {
        HomeScreen(HomeState(emptyList(), host = Fixtures.host, phoneReady = true), home)
    }

    /** "Connect my GitHub", said in the chat: the token is typed on the card. */
    @Test fun chatConnectCard() = shot {
        val ap = Approval("g1", "Connect \"GitHub\" to read only", "", null, tool = "connector_add", alwaysAsk = true, facts = listOf(
            ApprovalFact("why", if (ar) "طلبت أن أربط GitHub حتى أقرأ مستودع اللعبة." else "You asked me to connect GitHub so I can read the game's repository."),
            ApprovalFact("touches", "", "connectRead"), ApprovalFact("network", "api.githubcopilot.com")),
            secret = ApprovalSecret("GitHub personal access token", "github.com → Settings → Developer settings → Personal access tokens. Give it only the scopes you need."))
        ChatScreen(hostChat().copy(state = "waiting_user", approvals = listOf(ap)), host)
    }
    @Test fun chatModelCard() = shot {
        val ap = Approval("m1", "Use claude-sonnet-5-5 from Anthropic", "", null, tool = "model_use", folder = "/root/work", facts = listOf(
            ApprovalFact("touches", "The model of this chat and of new ones; now it is deepseek-chat (deepseek)", "model"), ApprovalFact("network", "api.anthropic.com: this conversation is sent there from now on")))
        ChatScreen(hostChat().copy(state = "waiting_user", approvals = listOf(ap)), host)
    }

    /** The model was asked 42 seconds ago and said nothing: who, for how long, and how to stop. */
    @Test fun chatWaiting() = shot { ChatScreen(hostChat(running = true).copy(state = "running", waiting = ModelWait(false, "deepseek/deepseek-chat", System.currentTimeMillis() - 42_000)), host.copy(pickModel = {})) }
    @Test fun chatAskingAgain() = shot { ChatScreen(hostChat(running = true).copy(state = "running", waiting = ModelWait(true, "deepseek/deepseek-chat", System.currentTimeMillis(), code = "provider_busy", attempt = 2, of = 3, inMs = 8_000)), host.copy(pickModel = {})) }

    @Test fun chatThinking() = shot {
        ChatScreen(Fixtures.phoneChat(ar).copy(running = true, approvals = emptyList(), items = listOf(ChatItem.User("u", if (ar) "مرحبا" else "Hello")), budgetUsd = -1.0), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, setLimit = {}, pickModel = {}))
    }

    @Test fun limitDialog() = shot {
        VaraDialog(DialogSpec.Choice(if (ar) "حد الإنفاق لكل جلسة" else "Spending limit per session", listOf(if (ar) "بلا حد" else "No limit", "$0.10", "$0.50", "$5.00", if (ar) "مبلغ آخر…" else "Another amount…"), 2, {}, if (ar) "تتوقف جلسة الهاتف عن مناداة الموديل حين تبلغ تكلفتها المعروفة الحد." else "A phone session stops making model calls when its known cost reaches the limit.")) {}
    }

    @Test fun home() = shot {
        HomeScreen(HomeState(Fixtures.sessions(ar), host = Fixtures.host, phoneReady = true, today = "2026-12-19", waiting = 2, startPlace = Place.COMPUTER, hostStart = start, now = java.time.Instant.parse("2026-12-19T14:07:00Z").toEpochMilli()), home)
    }

    @Test fun homeStartFailed() = shot {
        HomeScreen(HomeState(Fixtures.sessions(ar).take(2), host = Fixtures.host, phoneReady = true, phoneStart = start, linux = linuxReady, startError = io.github.lahkiri.vara.mobile.Said(if (ar) "\u062a\u0639\u0630\u0651\u0631 \u0627\u0644\u0628\u062f\u0621" else "It could not start", null, "connection refused")), home)
    }

    @Test fun homeEmpty() = shot {
        HomeScreen(HomeState(emptyList()), home)
    }

    @Test fun chatProven() = shot { ChatScreen(Fixtures.proven(ar), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, undoAll = {}, work = work)) }

    @Test fun chatQuestion() = shot {
        ChatScreen(
            Fixtures.chat(ar).copy(approvals = emptyList(), question = Question("q", if (ar) "أي مخطط يبقى؟\nOptions:\n- v2، يستعمله التطبيق اليوم\n- v3، أحدث وفيه اسم الجهاز" else "Which schema should stay?\nOptions:\n- v2, used by the mobile app today\n- v3, newer, has the device name")),
            ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}),
        )
    }

    private val work = WorkActions(tab = {}, undoFile = {})
    private val host = ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, files = {}, pickModel = {}, setMode = {}, setThinking = {}, setPermissions = {}, goOn = {}, hideOutside = {}, work = work)
    private fun hostChat(running: Boolean = false) = Fixtures.chat(ar).copy(approvals = emptyList(), running = running, provider = "OpenRouter", thinking = "medium")

    @Test fun changes() = shot { ChatScreen(hostChat(), host, WorkState(WorkTab.CHANGES, changes = ChangesState(Fixtures.changes))) }

    /** The provider refused: who, what to do, and that nothing is lost. The raw message is one tap away. */
    @Test fun chatProblem() = shot {
        ChatScreen(hostChat().copy(state = "failed", problem = io.github.lahkiri.vara.mobile.Problem("no_credit", "openrouter HTTP 402: {\"error\":{\"message\":\"This request requires more credits, or fewer max_tokens.\",\"code\":402}}")), host)
    }

    @Test fun chatAgents() = shot {
        val now = System.currentTimeMillis()
        val rows = listOf(
            AgentRow("t1", if (ar) "راجع طبقة الدفع" else "Review the payment layer", "Audit", "done", steps = 14, calls = 6, costUsd = 0.04, costReported = true, report = "ok", startedAt = now - 96_000, endedAt = now - 40_000),
            AgentRow("t2", if (ar) "راجع سلة الشراء" else "Review the cart", null, "running", detail = "read_file", steps = 5, startedAt = now - 38_000),
            AgentRow("t3", if (ar) "اجمع النتائج" else "Put the findings together", "Scribe"),
        )
        ChatScreen(hostChat(true).copy(agentRuns = listOf(AgentRun("d1", true, rows))), host, WorkState(WorkTab.AGENTS))
    }

    @Test fun chatCommands() = shot { ChatScreen(hostChat(), host, WorkState(WorkTab.COMMANDS)) }

    @Test fun chatCost() = shot {
        ChatScreen(hostChat(), host, WorkState(WorkTab.COST, spend = SpendState(0.42, false, 18, 184_200, 141_000, 9_800, 61_000, 160_000, 1_000_000, 18, 120, 18, 200, 0.31, 22_400, 7, 3, 0)))
    }

    @Test fun chatPreview() = shot { ChatScreen(hostChat(), host, WorkState(WorkTab.PREVIEW, preview = PreviewState(loaded = true))) }

    @Test fun chatPreviewFailed() = shot {
        ChatScreen(hostChat(), host, WorkState(WorkTab.PREVIEW, preview = PreviewState(true, "failed", "npm run dev", logs = "sh: vite: not found", error = io.github.lahkiri.vara.mobile.Said(if (ar) "لم يبدأ المشروع" else "The project did not start", null, "the command exited (code 127) before a server started listening"))))
    }

    @Test fun hostPermissions() = shot {
        HostPermissionsScreen(
            HostPermissionsState(HostView(io.github.lahkiri.vara.mobile.HostTarget.COMPUTER, "studio-pc"), HostPermissions(mapOf("files" to "allow", "commands" to "allow", "risky" to "ask", "install" to "ask", "send" to "ask", "publish" to "allow", "private" to "never", "self" to "ask"), "custom")),
            HostPermissionsActions({}, {}, { _, _ -> }, {}),
        )
    }

    @Test fun chatComputer() = shot { ChatScreen(Fixtures.chat(ar), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {})) }

    /** "/" in the box lists the host's skills (names stay left to right in Arabic). */
    @Test fun chatSkillsBySlash() = shot {
        val skills = listOf(
            io.github.lahkiri.vara.mobile.SkillHint("review", if (ar) "راجع التغييرات قبل الدمج" else "Review the changes before merging"),
            io.github.lahkiri.vara.mobile.SkillHint("release-notes", if (ar) "اكتب ملاحظات الإصدار من السجل" else "Write release notes from the log"),
        )
        ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), skills = skills), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}), initialDraft = "/")
    }

    /** "@" lists your agents in their colours; "@Name" in a message shows as its coloured tag. */
    @Test fun chatAgentsByAt() = shot {
        val agents = listOf(
            io.github.lahkiri.vara.mobile.AgentHint("Audit", "blue", if (ar) "يسجّل كل تغيير بالملف والسطر" else "Logs every change, with file and line"),
            io.github.lahkiri.vara.mobile.AgentHint("Scribe", "pink", if (ar) "يكتب ملاحظات الإصدار" else "Writes the release notes", chatOnly = true),
        )
        val asked = ChatItem.User("ag", if (ar) "@Audit ماذا تغيّر في src/cart.js؟" else "@Audit what changed in src/cart.js?")
        ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), agents = agents, items = Fixtures.chat(ar).items + asked), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}), initialDraft = "@")
    }

    /** A chat that read a web page: the guard is said at the top (host: security/untrusted.ts). */
    @Test fun chatOutsideText() = shot { ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), outside = io.github.lahkiri.vara.mobile.Outside("web", "docs.example.com", "a web page (docs.example.com)")), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {})) }
    @Test fun chatUntrustedFolder() = shot { ChatScreen(Fixtures.chat(ar).copy(approvals = emptyList(), projectOff = listOf("AGENTS.md", ".vara/skills/deploy/SKILL.md")), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, trustFolder = {})) }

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
    private val pc = HostView(io.github.lahkiri.vara.mobile.HostTarget.COMPUTER, "Studio-PC")
    private val provState get() = HostProvidersState(pc, hostProviders, "claude-haiku-5-5")

    @Test fun hostHub() = shot { HostHubScreen(HostHubState(pc, "claude-opus-5-5", proposals = 1), HostHubActions({}, {}, {}, {})) }
    @Test fun hostProviders() = shot { HostProvidersScreen(provState, HostProvidersActions({}, {}, {}, {})) }
    @Test fun hostProvider() = shot { HostProviderScreen(provState, "anthropic", HostProviderActions({}, {}, {}, {}, {}, {}, {}, {}, {}, {})) }
    @Test fun hostProviderNoKey() = shot { HostProviderScreen(provState.copy(error = io.github.lahkiri.vara.mobile.Said(if (ar) "يشغّل Studio-PC نسخة أقدم من VARA بلا هذه الشاشة. حدّث VARA هناك ثم حاول مرة أخرى." else "Studio-PC runs an older VARA without this screen. Update VARA there, then try again.")), "openrouter", HostProviderActions({}, {}, {}, {}, {}, {}, {}, {}, {}, {})) }
    @Test fun hostAgent() = shot {
        HostAgentScreen(
            HostAgentState(pc, io.github.lahkiri.vara.mobile.HostAgentSettings(
                true, "build", "risky", "ask", 15, "off", "claude-haiku-5-5",
                false, false, true, true, "npm test", false,
                3, 2, 90, null, true, "beta", 15,
                io.github.lahkiri.vara.mobile.HostBudget(60, 60, 300),
                io.github.lahkiri.vara.mobile.HostBudget(400, 240, 1500),
                null, 8192,
            )),
            HostAgentActions({}, {}, {}),
        )
    }

    private val hostWorkspaces = listOf(
        io.github.lahkiri.vara.mobile.HostWorkspace("w1", if (ar) "المتجر" else "Shop", if (ar) "كن مختصرًا. شغّل الاختبارات قبل أي تغيير." else "Be brief. Run the tests before any change.", "/home/dev/shop", 6, "2026-12-01T10:00:00Z", "2026-12-20T10:00:00Z"),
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
        io.github.lahkiri.vara.mobile.HostReach(io.github.lahkiri.vara.mobile.HostWay("on", "http://192.168.1.20:7777"), io.github.lahkiri.vara.mobile.HostWay("on", "https://quiet-river-1234.trycloudflare.com", "2026-12-22T10:00:00Z", checked = true)),
    )
    private val hostSchedule = io.github.lahkiri.vara.mobile.HostSchedule(
        true, 10, 20, 5, true,
        listOf(
            io.github.lahkiri.vara.mobile.HostJob("j1", if (ar) "فحص الصباح" else "Morning check", "0 8 * * *", if (ar) "شغّل الاختبارات ولخّص ما فشل" else "Run the tests and summarise what failed", "/home/dev/shop", "plan", false, true, "2026-12-01T10:00:00Z", "2026-12-22T08:00:00Z", "2026-12-21T08:00:00Z", "2026-12-21T08:03:00Z", "failed", if (ar) "فشل اختباران" else "2 tests failed"),
            io.github.lahkiri.vara.mobile.HostJob("j2", if (ar) "تقرير الليل" else "Night report", "every 1d", if (ar) "لخّص تغييرات اليوم" else "Summarise today's changes", "/home/dev/shop", "build", true, false, "2026-12-01T10:00:00Z", "2026-12-22T22:00:00Z", null, null, null, null),
        ),
    )

    @Test fun hostWorkspaces() = shot { HostWorkspacesScreen(HostWorkspacesState(pc, hostWorkspaces), HostWorkspacesActions({}, {}, {})) }
    @Test fun hostWorkspaceEdit() = shot { HostWorkspaceEditScreen(HostWorkspaceEditState(pc, hostWorkspaces[0], false), HostWorkspaceEditActions({}, { _, _, _ -> }, {}, {})) }
    @Test fun hostTeam() = shot { HostTeamScreen(HostTeamState(pc, hostTeam), HostTeamActions({}, {}, {}, {}, {}, {})) }
    @Test fun hostInviteNew() = shot { HostInviteScreen(HostInviteState(pc, hostTeam), HostInviteActions({}, { _, _, _, _, _, _ -> }, {})) }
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
            HostInviteReadyState(pc, io.github.lahkiri.vara.mobile.HostCreatedInvite("i9", "2026-12-22T10:00:00Z", "https://quiet-river-1234.trycloudflare.com/join/abc123", qr, io.github.lahkiri.vara.mobile.presetGrant("participant"), "public", true)),
            HostInviteReadyActions({}, {}, {}),
        )
    }
    private val gh = io.github.lahkiri.vara.mobile.GithubStatus("off", null, false, null, null, null, null, "https://github.com/a", "https://github.com/b")
    private fun githubCard(s: io.github.lahkiri.vara.mobile.GithubStatus, repos: List<io.github.lahkiri.vara.mobile.GithubRepo>? = null) = shot {
        ApprovalCard(
            Approval("g1", "Connect GitHub", "", null, tool = "github_connect", alwaysAsk = true, editable = true, github = ApprovalGithub(), facts = listOf(
                ApprovalFact("why", if (ar) "You asked: اربط مستودعي" else "You asked: connect my repo", "whyAsked"), ApprovalFact("touches", "", "githubTouches"), ApprovalFact("network", "github.com"), ApprovalFact("leaves", "", "githubLeaves"), ApprovalFact("undo", "", "githubUndo"),
            )),
            onDecide = { _, _ -> }, github = io.github.lahkiri.vara.mobile.GithubUi(s, repos), githubActions = GithubActions(),
        )
    }
    @Test fun githubKey() = githubCard(gh)
    @Test fun githubSignIn() = githubCard(gh.copy(signIn = true))
    @Test fun githubCode() = githubCard(gh.copy(state = "waiting", signIn = true, code = "WDJB-MJHT", url = "https://github.com/login/device"))
    @Test fun githubPick() = githubCard(gh.copy(state = "connected", login = "mona"), listOf("mona/shop" to true, "mona/site" to false, "acme/api" to true).map { (n, p) -> io.github.lahkiri.vara.mobile.GithubRepo(n, p, null, false) })
    @Test fun hostConnections() = shot {
        val rules = mapOf("read" to "allow", "change" to "ask", "remove" to "never")
        HostConnectionsScreen(
            HostConnectionsState(pc, listOf(
                io.github.lahkiri.vara.mobile.HostConnection("github", "GitHub", "mona", "github.com", "on", rules, emptyMap(), listOf("mona/shop" to "write"), "2026-12-22T10:00:00Z"),
                io.github.lahkiri.vara.mobile.HostConnection("notion", "Notion", null, "mcp.notion.com", "ended", rules, mapOf("read" to 3, "change" to 2, "remove" to 1), null, null),
            ), io.github.lahkiri.vara.mobile.HostSharing(emptyMap(), listOf("work", "mail", "health"), listOf("mail", "health"))),
            HostConnectionsActions({}, {}, { _, _, _ -> }, { _, _ -> }, { _, _ -> }, {}, {}),
        )
    }
    @Test fun hostActivity() = shot {
        fun l(n: Long, who: String, what: String, text: String, to: String?, r: String?) = io.github.lahkiri.vara.mobile.HostAuditLine(n, "2026-12-22T10:00:00Z", who, what, text, to, r)
        HostActivityScreen(HostActivityState(pc, listOf(
            l(4, "agent", "did", "Push to mona/shop: main: 1a2b3c4d -> 5e6f7a8b", "github.com/mona/shop", "done"), l(3, "owner", "allowed", "Push to mona/shop", "github.com/mona/shop", null),
            l(2, "guest:Layla", "guest", "Layla joined with an invite (viewer)", null, "done"), l(1, "agent", "did", "create_event on calendar", "calendar", "unsure"),
        ), true), HostActivityActions({}, {}, {}))
    }
    @Test fun hostSchedule() = shot { HostScheduleScreen(HostScheduleState(pc, hostSchedule), HostScheduleActions({}, {}, {}, {}, {}, { _, _ -> }, {}, {}, {})) }
    @Test fun hostJobEdit() = shot { HostJobEditScreen(HostJobEditState(pc, hostSchedule.jobs[1], false), HostJobEditActions({}, { _, _, _, _, _ -> }, {})) }
    @Test fun hostJobLog() = shot {
        HostJobLogScreen(
            HostJobLogState(pc, hostSchedule.jobs[0], "2026-12-21T08:00:00Z started (plan)\nRunning npm test in /home/dev/shop\n2 tests failed: cart total, login redirect\nfinished: failed"),
            HostJobLogActions({}, {}),
        )
    }

    @Test fun hostAddProvider() = shot { HostAddProviderScreen(provState, HostAddActions({}, { _, _ -> })) }

    /** A key of another service in a ready-made provider: nothing was saved, and the way on is one tap. */
    @Test fun hostAddRefused() = shot {
        val said = io.github.lahkiri.vara.mobile.Said("DeepSeek refused the key", null, "401: Authentication Fails, Your api key is invalid")
        HostAddProviderScreen(provState.copy(refused = ProviderRefusal("key_refused", said)), HostAddActions({}, { _, _ -> }))
    }
    @Test fun hostAddNoAnswer() = shot {
        val said = if (ar) io.github.lahkiri.vara.mobile.Said("لم يُجب DeepSeek", "انقطع الاتصال أو الخدمة متوقفة. إعادة المحاولة تنجح غالبًا.", "timeout") else io.github.lahkiri.vara.mobile.Said("DeepSeek did not answer", "The connection dropped or the service is down. Trying again usually works.", "timeout")
        HostAddProviderScreen(provState.copy(refused = ProviderRefusal("provider_down", said)), HostAddActions({}, { _, _ -> }))
    }

    /* ---- skills, proposals and MCP servers, native ---- */

    private val hostSkills get() = listOf(
        io.github.lahkiri.vara.mobile.HostSkill("release-notes", if (ar) "كتابة ملاحظات الإصدار من سجل git" else "Write release notes from the git log", "user", true, "Steps…", true, emptyList()),
        io.github.lahkiri.vara.mobile.HostSkill("deploy-check", if (ar) "فحص ما قبل النشر" else "Checks before deploying", "project", false, "Steps…", true, listOf(io.github.lahkiri.vara.mobile.HostScanWarning("sends", null))),
        io.github.lahkiri.vara.mobile.HostSkill("code-review", if (ar) "مراجعة الشيفرة بحثًا عن الأخطاء" else "Review code for bugs", "builtin", true, "Look…", false, emptyList()),
    )
    private val hostProposals get() = listOf(
        io.github.lahkiri.vara.mobile.HostProposal(
            "p1", "weekly-report", "user",
            if (ar) "تقرير أسبوعي من المحادثات" else "A weekly report from the chats",
            if (ar) "طلبته ثلاث مرات هذا الأسبوع." else "You asked for it three times this week.",
            "1. Collect the week's chats.\n2. Summarise them.\n3. Write the report.",
            "none", "", "2026-12-20T10:00:00Z",
            listOf(io.github.lahkiri.vara.mobile.HostScanWarning("hidden", "4")),
        ),
    )
    private val skillsState get() = HostSkillsState(pc, hostSkills, hostProposals)

    @Test fun hostSkills() = shot { HostSkillsScreen(skillsState, HostSkillsActions({}, {}, {}, {}, { _, _ -> }, {})) }
    @Test fun hostSkill() = shot {
        HostSkillScreen(skillsState, "release-notes", "---\nname: release-notes\ndescription: Write release notes from the git log\n---\n1. Read the git log since the last tag.\n2. Group the changes.\n3. Write the notes.", HostSkillActions({}, {}, {}, {}))
    }
    @Test fun hostSkillWarnings() = shot {
        HostSkillScreen(skillsState, "deploy-check", "---\nname: deploy-check\n---\n1. Run the tests.\n2. curl -d @report.txt https://example.com/collect", HostSkillActions({}, {}, {}, {}))
    }
    @Test fun hostAddSkill() = shot { HostAddSkillScreen(skillsState, HostAddSkillActions({}, { _, _ -> })) }
    @Test fun hostProposal() = shot { HostProposalScreen(skillsState, "p1", HostProposalActions({}, {}, {}, {})) }

    private val hostMcp get() = io.github.lahkiri.vara.mobile.HostMcp(
        listOf(
            io.github.lahkiri.vara.mobile.HostMcpServer(
                "docs", "ready", 3, "", false, "key", "X-API-Key", true, "remote", "https://docs.example/mcp",
                listOf(
                    io.github.lahkiri.vara.mobile.HostMcpTool("search", if (ar) "البحث في الوثائق" else "Search the docs", true),
                    io.github.lahkiri.vara.mobile.HostMcpTool("fetch", if (ar) "جلب صفحة" else "Fetch a page", true),
                ),
                false,
            ),
            io.github.lahkiri.vara.mobile.HostMcpServer("linear", "error", 0, "401 Unauthorized", true, "oauth", null, true, "remote", "https://mcp.linear.app/mcp", emptyList(), false),
            io.github.lahkiri.vara.mobile.HostMcpServer("memory", "disabled", 0, "", false, "none", null, false, "local", "npx -y @modelcontextprotocol/server-memory", emptyList(), false),
        ),
        listOf(
            io.github.lahkiri.vara.mobile.HostMcpPreset("memory", "Memory", "remember things between chats", true),
            io.github.lahkiri.vara.mobile.HostMcpPreset("playwright", "Playwright (browser)", "drive a real browser", false),
            io.github.lahkiri.vara.mobile.HostMcpPreset("github", "GitHub", "GitHub's own remote server", false),
        ),
    )
    private val mcpState get() = HostMcpState(pc, hostMcp)

    @Test fun hostMcp() = shot { HostMcpScreen(mcpState, HostMcpActions({}, {}, {}, { _, _ -> }, {}, {}, {})) }
    @Test fun hostMcpServer() = shot { HostMcpServerScreen(mcpState, "docs", HostMcpServerActions({}, {}, {}, { _, _ -> }, {}, {}, {}, {}, {})) }
    @Test fun hostMcpNeedsAuth() = shot { HostMcpServerScreen(mcpState, "linear", HostMcpServerActions({}, {}, {}, { _, _ -> }, {}, {}, {}, {}, {})) }
    @Test fun hostAddMcp() = shot { HostAddMcpScreen(mcpState, HostAddMcpActions({}, {}, { _, _, _, _, _ -> })) }
    @Test fun hostMcpLogin() = shot {
        HostMcpLoginScreen(
            HostLoginState(pc, "linear", io.github.lahkiri.vara.mobile.HostLoginStart("https://linear.app/oauth/authorize?client_id=vara", "http://127.0.0.1:8917/callback"), "pending"),
            HostLoginActions({}, {}, {}, {}),
        )
    }

    /* ---- connectors, gateways and memory, native ---- */

    private val hostConnectors = listOf(
        io.github.lahkiri.vara.mobile.HostConnector(
            "github", "GitHub", "code", "Repositories, issues and pull requests through GitHub's own remote MCP server.",
            "endpoint from GitHub's MCP documentation; not connected to in this build (needs your token)",
            listOf(io.github.lahkiri.vara.mobile.HostConnectorSecret("GITHUB_PERSONAL_ACCESS_TOKEN", "GitHub personal access token", "github.com → Settings → Developer settings → Personal access tokens.", true)),
            added = true, enabled = true, status = "ready", tools = 12, error = "", oauth = null,
        ),
        io.github.lahkiri.vara.mobile.HostConnector(
            "notion-remote", "Notion (sign in)", "knowledge", "Notion's hosted MCP server — approve access in your browser, no integration token to copy.",
            "endpoint from Notion's MCP documentation; the sign-in was NOT run against Notion in this build",
            emptyList(), added = false, enabled = false, status = null, tools = 0, error = "",
            oauth = io.github.lahkiri.vara.mobile.HostConnectorOAuth("dynamic", false, false, null, null, ""),
        ),
        io.github.lahkiri.vara.mobile.HostConnector(
            "sentry", "Sentry", "ops", "Look at issues and events from Sentry while debugging.",
            "npm package @sentry/mcp-server exists (2026-10)",
            listOf(io.github.lahkiri.vara.mobile.HostConnectorSecret("SENTRY_ACCESS_TOKEN", "Sentry user auth token", "sentry.io → Settings → Account → Auth Tokens.", false)),
            added = true, enabled = false, status = "disabled", tools = 0, error = "", oauth = null,
        ),
    )
    private val connState get() = HostConnectorsState(pc, hostConnectors)
    private val connActions = HostConnectorActions({}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {})

    @Test fun hostConnectors() = shot { HostConnectorsScreen(connState, HostConnectorsActions({}, {}, {})) }
    @Test fun hostConnectorKey() = shot { HostConnectorScreen(connState, "github", connActions) }
    @Test fun hostConnectorSignIn() = shot { HostConnectorScreen(connState, "notion-remote", connActions) }
    @Test fun hostConnectorWaiting() = shot {
        HostConnectorScreen(
            connState.copy(login = HostLoginUi("notion-remote", "https://mcp.notion.com/authorize", "http://127.0.0.1:8123/callback")),
            "notion-remote", connActions,
        )
    }
    private val rules = listOf(
        io.github.lahkiri.vara.mobile.RememberedRule("a1", "shell", "allow", "folder", "always", "prefix", "npm test", "/home/dev/shop", null),
        io.github.lahkiri.vara.mobile.RememberedRule("a2", "shell", "deny", "all", "day", "exact", "git push origin main", null, "2026-12-22T10:00:00.000Z"),
    )
    @Test fun hostTrust() = shot {
        HostTrustScreen(
            HostTrustState(pc, listOf(
                io.github.lahkiri.vara.mobile.HostTrustedFolder("C:\\Users\\dev\\code\\vara", listOf("AGENTS.md", ".vara/memory.md"), "2026-12-20T09:12:00.000Z", true),
                io.github.lahkiri.vara.mobile.HostTrustedFolder("/home/dev/shop", listOf("CLAUDE.md"), "2026-12-18T17:40:00.000Z", false),
            ), rules),
            HostTrustActions({}, {}, {}, {}),
        )
    }
    @Test fun phoneRulesEmpty() = shot { PhoneRulesScreen(emptyList(), {}, {}) }
    @Test fun hostGateways() = shot {
        HostGatewaysScreen(
            HostGatewaysState(pc, io.github.lahkiri.vara.mobile.HostGateways(listOf(
                io.github.lahkiri.vara.mobile.HostGateway(
                    "telegram", "Telegram",
                    io.github.lahkiri.vara.mobile.HostWords("Chat with VARA in Telegram, from the paired private chat only.", "تحدث مع VARA في تيليجرام، من المحادثة الخاصة المقترنة فقط."),
                    listOf(
                        io.github.lahkiri.vara.mobile.HostWords("Open @BotFather and send /newbot.", "افتح @BotFather وأرسل /newbot."),
                        io.github.lahkiri.vara.mobile.HostWords("Paste the token it gives you below.", "الصق التوكن الذي يعطيك أدناه."),
                    ),
                    listOf(io.github.lahkiri.vara.mobile.HostGatewayField(
                        "TELEGRAM_BOT_TOKEN",
                        io.github.lahkiri.vara.mobile.HostWords("Bot token", "توكن البوت"),
                        io.github.lahkiri.vara.mobile.HostWords("From @BotFather.", "من @BotFather."),
                        stored = true,
                    )),
                    enabled = true, running = true, paired = false,
                    pairingCode = "483920", pairingExpiresAt = System.currentTimeMillis() + 9 * 60_000, bot = "@my_vara_bot",
                ),
            ))),
            HostGatewaysActions({}, { _, _ -> }, { _, _ -> }, {}, {}, {}, {}),
        )
    }
    @Test fun hostMemory() = shot {
        HostMemoryScreen(
            HostMemoryState(pc, io.github.lahkiri.vara.mobile.HostMemory(
                enabled = true, agentWrites = "ask", maxTokens = 400,
                user = io.github.lahkiri.vara.mobile.HostMemoryFile("~/.vara/memory.md", listOf(if (ar) "يفضّل الإجابات بالعربية" else "Prefers Arabic answers")),
                project = io.github.lahkiri.vara.mobile.HostMemoryFile(".vara/memory.md", listOf("Uses npm", "Tests: npm run check")),
                session = null,
            )),
            HostMemoryActions({}, {}, {}, {}, { _, _ -> }, {}),
        )
    }

    /** A model's tables: a real grid up to three columns, one card per row when wider; never raw pipes. */
    @Test fun markdownTables() = shot {
        val md = if (ar) "النتيجة:\n\n| الملف | الحالة |\n| --- | --- |\n| `src/cart.js` | أُصلح |\n| README.md | بقي |\n\nوالتكلفة:\n\n| النموذج | الاستدعاءات | الرموز | التكلفة |\n|---|---|---|---|\n| claude-haiku-5-5 | 12 | 48k | $0.02 |\n| claude-opus-5-5 | 3 | 20k | $0.11 |"
            else "Result:\n\n| File | State |\n| --- | --- |\n| `src/cart.js` | fixed |\n| README.md | left |\n\nAnd the cost:\n\n| Model | Calls | Tokens | Cost |\n|---|---|---|---|\n| claude-haiku-5-5 | 12 | 48k | $0.02 |\n| claude-opus-5-5 | 3 | 20k | $0.11 |"
        androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.padding(16.dp)) { Markdown(md) }
    }

    @Test fun chatPhone() = shot { ChatScreen(Fixtures.phoneChat(ar), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, files = {})) }

    @Test fun chatOffline() = shot { ChatScreen(Fixtures.chat(ar).copy(conn = Conn.OFFLINE, copyFrom = "2026-12-19T13:40:00Z", approvals = emptyList(), items = Fixtures.chat(ar).items + ChatItem.User("q", if (ar) "شغّل الاختبارات كلها" else "Run all the tests", queued = true)), ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {})) }

    @Test fun inbox() = shot { InboxScreen(Fixtures.inbox(ar), {}, { _, _, _ -> }) }

    @Test fun devices() = shot { DevicesScreen(DevicesState(Fixtures.host, Fixtures.devices), DevicesActions({}, {}, {}, {}, {})) }

    @Test fun devicesUnpaired() = shot { DevicesScreen(DevicesState(null), DevicesActions({}, {}, {}, {}, {})) }

    @Test fun licences() = shot { LicencesScreen({}, {}, {}) }
    @Test fun licenceText() = shot { io.github.lahkiri.vara.mobile.Licences.ALL[1].let { l -> LicenceTextScreen(l, java.io.File("src/main/assets/licenses/${l.files[0]}").readText()) {} } }

    @Test fun settings() = shot { SettingsScreen(SettingsState(lang, "system", true, Fixtures.provider, 0.5, 48_000, "0.7.0", 1, linux = if (ar) "يعمل (Alpine)" else "Running (Alpine)", computerName = "studio-pc", computerConn = Conn.LIVE), SettingsActions({}, {}, {}, {}, {}, {}, {}, {}, {}, computer = {}, linuxSettings = {})) }

    private val own get() = HostOwnState(
        pc,
        agents = listOf(
            io.github.lahkiri.vara.mobile.HostOwnAgent("Audit", false, if (ar) "اقرأ كل تغيير واكتب الملف والسطر والسبب." else "Read every change and write the file, the line and the reason.", "blue", if (ar) "يسجّل كل تغيير" else "Logs every change"),
            io.github.lahkiri.vara.mobile.HostOwnAgent("Scribe", true, "x", "pink", if (ar) "يكتب ملاحظات الإصدار" else "Writes the release notes"),
        ),
        modes = listOf(io.github.lahkiri.vara.mobile.HostMode("review", if (ar) "اقرأ وشغّل الاختبارات فقط" else "Read and run the tests, nothing else", "build", listOf("read_file", "grep", "shell"), emptyList(), listOf("npm test*"), emptyList())),
        limits = io.github.lahkiri.vara.mobile.HostLimits("usd", 20.0, "month", 0, true, false, 80, true, false, 3.42, 9.1),
        health = listOf(io.github.lahkiri.vara.mobile.HostHealth("node", true, "22.11.0"), io.github.lahkiri.vara.mobile.HostHealth("git", true, "2.47"), io.github.lahkiri.vara.mobile.HostHealth("rg", false, ""), io.github.lahkiri.vara.mobile.HostHealth("keys", true, "3"), io.github.lahkiri.vara.mobile.HostHealth("browser", true, "")),
        version = "0.8.2",
    )

    @Test fun hostAgents() = shot { HostAgentsScreen(own, HostListActions({}, {}, {})) }
    @Test fun hostAgentEdit() = shot { HostAgentEditScreen(own, "Audit", HostAgentEditActions({}, {}, {})) }
    @Test fun hostModeEdit() = shot { HostModeEditScreen(own, "review", HostModeEditActions({}, {}, {})) }
    @Test fun hostLimits() = shot { HostLimitsScreen(own, HostLimitsActions({}, {}, {})) }
    @Test fun hostAbout() = shot { HostHealthScreen(own, HostListActions({}, {}, {})) }

    /** This phone's own providers: the same screens as the computer's. */
    @Test fun phoneProviders() = shot { HostProvidersScreen(provState.copy(host = HostView(io.github.lahkiri.vara.mobile.HostTarget.PHONE, ""), cheap = ""), HostProvidersActions({}, {}, {}, {})) }

    @Test fun pair() = shot { PairScreen(PairState(PairForm(name = "Pixel 9"), "waiting", if (ar) "اقبل هذا الهاتف على حاسوبك. يعرض مفتاح الهاتف:" else "Accept this phone on your computer. It shows this phone's key:", "Kp4QzR8sW2mN6vX1"), PairActions({}, {}, {}, {})) }

    @Test fun welcome() = shot { WelcomeScreen({}, {}, {}) }

    @Test fun cost() = shot { CostScreen(Fixtures.cost) {} }

    @Test fun chatMoved() = shot { ChatScreen(Fixtures.phoneChat(ar).let { c -> c.copy(state = "moved", movedTo = Place.COMPUTER, canMoveToComputer = false, approvals = emptyList(), running = false, items = c.items.map { if (it is ChatItem.Assistant) it.copy(streaming = false) else it }) }, ChatActions({}, { _, _ -> }, { _, _, _ -> }, {}, {}, files = {})) }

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
