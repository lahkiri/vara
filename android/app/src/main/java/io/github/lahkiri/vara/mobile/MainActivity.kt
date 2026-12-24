package io.github.lahkiri.vara.mobile

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ClipDescription
import android.os.PersistableBundle
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.lahkiri.vara.mobile.ui.HomeActions
import io.github.lahkiri.vara.mobile.ui.HostPermissionsScreen
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.ui.Modifier
import io.github.lahkiri.vara.mobile.engine.Budget
import io.github.lahkiri.vara.mobile.ui.VaraDialog
import io.github.lahkiri.vara.mobile.ui.DialogSpec
import io.github.lahkiri.vara.mobile.ui.AuditScreen
import io.github.lahkiri.vara.mobile.ui.ChatScreen
import io.github.lahkiri.vara.mobile.ui.CostScreen
import io.github.lahkiri.vara.mobile.ui.CoreUpdate
import io.github.lahkiri.vara.mobile.ui.DeviceItem
import io.github.lahkiri.vara.mobile.ui.DevicesActions
import io.github.lahkiri.vara.mobile.ui.DevicesScreen
import io.github.lahkiri.vara.mobile.ui.DevicesState
import io.github.lahkiri.vara.mobile.ui.FileEntry
import io.github.lahkiri.vara.mobile.ui.FilesScreen
import io.github.lahkiri.vara.mobile.ui.FilesState
import io.github.lahkiri.vara.mobile.ui.FilesActions
import io.github.lahkiri.vara.mobile.ui.FilePreview
import io.github.lahkiri.vara.mobile.engine.FileTree
import androidx.compose.ui.graphics.asImageBitmap
import io.github.lahkiri.vara.mobile.ui.HomeScreen
import io.github.lahkiri.vara.mobile.ui.HomeState
import io.github.lahkiri.vara.mobile.ui.InboxScreen
import io.github.lahkiri.vara.mobile.ui.FolderBrowse
import io.github.lahkiri.vara.mobile.ui.FolderPick
import io.github.lahkiri.vara.mobile.ui.PhoneLinux
import io.github.lahkiri.vara.mobile.ui.VaraSheet
import io.github.lahkiri.vara.mobile.ui.PairActions
import io.github.lahkiri.vara.mobile.ui.PairForm
import io.github.lahkiri.vara.mobile.ui.PairScreen
import io.github.lahkiri.vara.mobile.ui.PairState
import io.github.lahkiri.vara.mobile.ui.Place
import io.github.lahkiri.vara.mobile.ui.HostAddMcpScreen
import io.github.lahkiri.vara.mobile.ui.HostAddProviderScreen
import io.github.lahkiri.vara.mobile.ui.HostAddSkillScreen
import io.github.lahkiri.vara.mobile.ui.HostAgentEditScreen
import io.github.lahkiri.vara.mobile.ui.HostAgentScreen
import io.github.lahkiri.vara.mobile.ui.HostAgentsScreen
import io.github.lahkiri.vara.mobile.ui.HostHealthScreen
import io.github.lahkiri.vara.mobile.ui.HostLimitsScreen
import io.github.lahkiri.vara.mobile.ui.HostModeEditScreen
import io.github.lahkiri.vara.mobile.ui.HostModesScreen
import io.github.lahkiri.vara.mobile.ui.HostConnectorScreen
import io.github.lahkiri.vara.mobile.ui.HostConnectorsScreen
import io.github.lahkiri.vara.mobile.ui.HostGatewaysScreen
import io.github.lahkiri.vara.mobile.ui.HostMemoryScreen
import io.github.lahkiri.vara.mobile.ui.HostHubScreen
import io.github.lahkiri.vara.mobile.ui.HostTrustScreen
import io.github.lahkiri.vara.mobile.ui.PhoneRulesScreen
import io.github.lahkiri.vara.mobile.ui.HostMcpLoginScreen
import io.github.lahkiri.vara.mobile.ui.HostMcpScreen
import io.github.lahkiri.vara.mobile.ui.HostMcpServerScreen
import io.github.lahkiri.vara.mobile.ui.HostProposalScreen
import io.github.lahkiri.vara.mobile.ui.HostProviderScreen
import io.github.lahkiri.vara.mobile.ui.HostProvidersScreen
import io.github.lahkiri.vara.mobile.ui.HostGuestEditScreen
import io.github.lahkiri.vara.mobile.ui.HostInviteReadyScreen
import io.github.lahkiri.vara.mobile.ui.HostInviteScreen
import io.github.lahkiri.vara.mobile.ui.HostConnectionsScreen
import io.github.lahkiri.vara.mobile.ui.HostActivityScreen
import io.github.lahkiri.vara.mobile.ui.HostJobEditScreen
import io.github.lahkiri.vara.mobile.ui.HostJobLogScreen
import io.github.lahkiri.vara.mobile.ui.HostScheduleScreen
import io.github.lahkiri.vara.mobile.ui.HostTeamScreen
import io.github.lahkiri.vara.mobile.ui.HostWorkspaceEditScreen
import io.github.lahkiri.vara.mobile.ui.HostWorkspacesScreen
import io.github.lahkiri.vara.mobile.ui.HostSkillScreen
import io.github.lahkiri.vara.mobile.ui.HostSkillsScreen
import io.github.lahkiri.vara.mobile.ui.SettingsActions
import io.github.lahkiri.vara.mobile.ui.SettingsScreen
import io.github.lahkiri.vara.mobile.ui.SettingsState
import io.github.lahkiri.vara.mobile.ui.StartChoice
import io.github.lahkiri.vara.mobile.ui.Tab
import io.github.lahkiri.vara.mobile.ui.VaraTheme
import io.github.lahkiri.vara.mobile.ui.WelcomeScreen
import io.github.lahkiri.vara.mobile.ui.ago
import io.github.lahkiri.vara.mobile.ui.apart
import io.github.lahkiri.vara.mobile.ui.money
import io.github.lahkiri.vara.mobile.ui.LinuxActions
import io.github.lahkiri.vara.mobile.ui.LicenceTextScreen
import io.github.lahkiri.vara.mobile.ui.LicencesScreen
import io.github.lahkiri.vara.mobile.ui.LinuxScreen
import io.github.lahkiri.vara.mobile.ui.LinuxState
import io.github.lahkiri.vara.mobile.ui.TerminalActions
import io.github.lahkiri.vara.mobile.ui.TerminalScreen
import io.github.lahkiri.vara.mobile.ui.UpdateOffer
import io.github.lahkiri.vara.mobile.ui.UpdatesActions
import io.github.lahkiri.vara.mobile.ui.UpdatesScreen
import io.github.lahkiri.vara.mobile.ui.UpdatesState
import io.github.lahkiri.vara.mobile.linux.Distro
import io.github.lahkiri.vara.mobile.linux.LinuxEnv
import io.github.lahkiri.vara.mobile.term.TermSession
import io.github.lahkiri.vara.mobile.linux.Updates
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

/** The screens the app can show. The stack is the app's own back history. */
sealed interface Screen {
    data class Tabs(val tab: Tab) : Screen
    data class Chat(val key: String) : Screen
    data object Pair : Screen
    data object Cost : Screen
    data object Audit : Screen
    data class Files(val sessionId: String) : Screen
    data object Welcome : Screen
    data object Linux : Screen
    data object Terminal : Screen
    data object Updates : Screen
    /** Approval choices kept on this phone. */
    data object Rules : Screen
    data object Licences : Screen
    data class LicenceText(val index: Int) : Screen
    /** The native settings of the computer or of the phone's Linux, at one page. */
    data class Host(val target: HostTarget, val page: HostPage) : Screen
}

/**
 * The whole app in one activity: sessions on this phone and on the computer, what needs you, the engines, and
 * settings. Each screen is a stateless composable in `ui/`; this class keeps the navigation and connects the
 * screens to [AppModel] and the chat controllers.
 */
class MainActivity : ComponentActivity(), Nav {
    private lateinit var model: AppModel
    private val stack = mutableStateListOf<Screen>()
    private var chat by mutableStateOf<ChatCtl?>(null)
    private var pair by mutableStateOf(PairState(PairForm()))
    private var newBusy by mutableStateOf(false)
    private var newError by mutableStateOf<Said?>(null)
    private var openFile by mutableStateOf<FileEntry?>(null)
    private var filePreview by mutableStateOf<FilePreview?>(null)
    private var filesDir by mutableStateOf("")
    private var filesQuery by mutableStateOf("")
    private var filesEntries by mutableStateOf<List<FileEntry>?>(null)
    private var filesResults by mutableStateOf<List<FileEntry>?>(null)
    private var filesError by mutableStateOf<Said?>(null)
    private var filesSeq = 0
    /** The file waiting for the person to choose where to save it (the system's own save dialog). */
    private var pendingSave: java.io.File? = null
    private val saveTo = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.CreateDocument("*/*")) { uri ->
        val f = pendingSave ?: return@registerForActivityResult
        pendingSave = null
        if (uri == null) return@registerForActivityResult
        work({ contentResolver.openOutputStream(uri)?.use { out -> f.inputStream().use { it.copyTo(out) } } ?: throw java.io.IOException(getString(R.string.err_generic)) }, { toast(getString(R.string.files_saved, f.name)) })
    }
    private var dialog by mutableStateOf<DialogSpec?>(null)
    @Volatile private var polling = false
    private var linuxState by mutableStateOf(LinuxState(LinuxEnv.Phase.NONE, null))
    private var linuxSize = 0L
    /** Choosing a folder for an open session: what is shown of it, and what to do with the choice. */
    private var folders by mutableStateOf<FolderAsk?>(null)
    private var startFolders by mutableStateOf(FolderBrowse())
    private var updates by mutableStateOf(UpdatesState(BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE.toLong(), "stable"))
    private var offer: Updates.Manifest? = null
    private var apkFile: java.io.File? = null
    @Volatile private var cancelDownload = false
    /** A release whose automatic download the person cancelled: do not restart it until a newer one appears. */
    private var autoSuppressedTag: String? = null
    private val onLinux: (LinuxEnv.Status) -> Unit = { st ->
        App.main.post {
            val was = linuxState.phase
            linuxState = linuxView()
            if (was != st.phase) {
                if (st.phase == LinuxEnv.Phase.RUNNING) model.startsChanged()
                if (st.phase == LinuxEnv.Phase.RUNNING || was == LinuxEnv.Phase.RUNNING) model.refresh()
                (chat as? LinuxChat)?.linuxChanged()
                if (was == LinuxEnv.Phase.INSTALLING) measureLinux()
            }
        }
    }
    private val refresher = Runnable { model.refresh(); schedule() }
    /** The foreground half of the update watcher: while the app is open, check at the chosen interval. */
    private val updateTicker = Runnable {
        if (UpdateSchedule.due(System.currentTimeMillis(), app.prefs.updateCheckedAt, app.prefs.updateIntervalMinutes)) checkUpdates(true)
        scheduleUpdateTicker()
    }

    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(withLanguage(base))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        model = AppModel(this)
        app.onModels = ::modelsChanged
        app.onSetting = ::settingChanged
        val prefs = app.prefs
        stack += Screen.Tabs(Tab.SESSIONS)
        if (!prefs.onboarded && !prefs.paired && app.local.store.list().isEmpty()) stack += Screen.Welcome
        pair = PairState(PairForm(name = "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(60)))
        // An update downloaded in the background before this process started is ready to install.
        app.prefs.updateReadyFile?.let { name ->
            val f = java.io.File(AppUpdate.dir(this), name)
            // One that is already installed was forgotten when the app started (AppUpdate.settle).
            if (f.isFile) { apkFile = f; updates = updates.copy(ready = true) }
        }
        app.linux.listen(onLinux)
        linuxState = linuxView()
        handle(intent)
        setContent { Root() }
        applySystemBars()
        askNotificationPermission()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applySystemBars()
    }

    override fun onResume() {
        super.onResume()
        front = true
        looking()
        lastCrash = crashLine()
        InboxService.start(this)
        app.keepLinux()
        model.refresh()
        // The update watcher, foreground half: quietly, at the interval chosen in Settings → Updates (the
        // background half is UpdateWatchService). A newer build is downloaded at once when auto-download is on.
        UpdateWatcher.schedule(this)
        if (UpdateSchedule.due(System.currentTimeMillis(), app.prefs.updateCheckedAt, app.prefs.updateIntervalMinutes)) checkUpdates(true)
        schedule()
        scheduleUpdateTicker()
    }

    private var front = false

    /** The session on screen, for the notifications: what is in front of the person is not announced over it. */
    private fun looking() {
        app.watching = if (front) chat?.key?.substringAfterLast(':') else null
        app.watching?.let { Notify.cancel(this, "s:$it") }
    }

    override fun onPause() {
        App.main.removeCallbacks(refresher)
        App.main.removeCallbacks(updateTicker)
        front = false
        looking()
        super.onPause()
    }

    override fun onDestroy() {
        polling = false
        app.linux.unlisten(onLinux)
        chat?.close()
        super.onDestroy()
    }

    private fun schedule() {
        App.main.removeCallbacks(refresher)
        App.main.postDelayed(refresher, 15_000)
    }

    private fun scheduleUpdateTicker() {
        App.main.removeCallbacks(updateTicker)
        val minutes = app.prefs.updateIntervalMinutes
        if (minutes > 0) App.main.postDelayed(updateTicker, minutes * 60_000L)
    }

    /** A `vara://pair` link (from the QR) or a notification that names a session. */
    private fun handle(i: Intent?) {
        i ?: return
        i.data?.toString()?.takeIf { it.startsWith("vara://") }?.let { link ->
            onboard()
            push(Screen.Pair)
            fillPair(link)
        }
        if (i.getBooleanExtra(EXTRA_UPDATES, false)) {
            i.removeExtra(EXTRA_UPDATES)
            onboard()
            if (top != Screen.Updates) openUpdates()
        }
        i.getStringExtra(EXTRA_OPEN)?.let { key ->
            i.removeExtra(EXTRA_OPEN)
            onboard()
            openChat(if (key.getOrNull(1) == ':') key else "h:$key")
        }
    }

    // ---- navigation ----

    private val top: Screen get() = stack.last()

    private fun push(s: Screen) {
        if (top != s) stack += s
    }

    override fun back() {
        if (stack.size <= 1) {
            finish()
            return
        }
        val gone = stack.removeAt(stack.lastIndex)
        // Leaving a sign-in by the system back cancels it on the host and stops the polling.
        if (gone is Screen.Host && gone.page is HostPage.McpLogin) hostSettings(gone.target).leaveLogin(gone.page.name)
        if (gone is Screen.Chat) closeChat()
        if (gone is Screen.Pair) polling = false
        if (gone is Screen.Files) closeFiles()
        (top as? Screen.Chat)?.let { if (chat == null) startChat(it.key) }
        model.refresh()
    }

    override fun openChat(key: String) {
        // One chat at a time: opening another replaces the open one in the stack. Linux sessions ("l:") are
        // native chats like phone and computer sessions; the web interface is never a session screen.
        while (stack.size > 1 && (top is Screen.Chat || top is Screen.Files)) stack.removeAt(stack.lastIndex)
        closeChat()
        push(Screen.Chat(key))
        startChat(key)
    }

    private fun startChat(key: String) {
        closeChat()
        val id = key.substring(2)
        val c = when {
            key.startsWith("p:") -> LocalChat(this, model, id)
            key.startsWith("l:") -> LinuxChat(this, model, id)
            else -> RemoteChat(this, model, id)
        }
        chat = c
        looking()
        c.start()
    }

    private fun closeChat() {
        chat?.close()
        chat = null
        looking()
    }

    override fun openFiles(sessionId: String) {
        closeFiles()
        push(Screen.Files(sessionId))
        loadFiles(sessionId)
    }

    /** A key or a password was in the message. It went nowhere; [keep] sends it again with the key in the host's vault. */
    fun askAboutSecret(keep: () -> Unit) = showDialog(DialogSpec.Confirm(getString(R.string.pb_secret_in_chat) + "\n\n" + getString(R.string.pb_secret_in_chat_h), getString(R.string.sk_keep), false, keep))

    private fun <T> orAskAboutSecret(again: () -> Unit, post: () -> T): T = try { post() } catch (e: Exception) {
        if (codeOf(e) == "secret_in_chat") App.main.post { askAboutSecret(again) }
        throw e
    }

    /** Undoing is asked once, with what it means. */
    fun confirmUndoAll(go: () -> Unit) = showDialog(DialogSpec.Confirm(getString(R.string.ch_undo_all_q), getString(R.string.ch_undo_all), true, go))

    override fun openModels(key: String) = when {
        key.startsWith("h:") -> openHost(HostTarget.COMPUTER, HostPage.Providers)
        key.startsWith("l:") -> openHost(HostTarget.LINUX, HostPage.Providers)
        else -> openProvider()
    }

    /** This phone's own providers; straight to adding one while there is none. */
    override fun openProvider() {
        openHost(HostTarget.PHONE, HostPage.Providers)
        if (app.models.choices().isEmpty()) push(Screen.Host(HostTarget.PHONE, HostPage.AddProvider))
    }

    /** A provider, key or model changed somewhere: the screens and new sessions follow now, not after a restart. */
    fun modelsChanged() {
        model.startsChanged()
        model.touch()
    }

    /** Settings, what waits and the connection open over the sessions; Back returns to where you were. */
    private fun open(t: Tab) = push(Screen.Tabs(t))

    // ---- composition ----

    @Composable
    private fun Root() {
        model.version // read, so a changed setting redraws the screens
        VaraTheme(app.prefs.theme) {
            BackHandler(enabled = stack.size > 1) { back() }
            when (val s = top) {
                is Screen.Tabs -> Tabs(s.tab)
                is Screen.Chat -> chat?.let { c -> c.state?.let { st -> ChatScreen(st, c.actions(this), c.work) } }
                Screen.Pair -> PairScreen(pair, PairActions(if (stack.size > 1) ::back else null, { pair = pair.copy(form = it) }, ::pastePair, ::doPair))
                Screen.Cost -> CostScreen(model.costSummary(), ::back)
                Screen.Audit -> AuditScreen(model.audit(), ::back)
                is Screen.Files -> FilesScreen(filesState(s.sessionId), filesActions(s.sessionId))
                Screen.Welcome -> WelcomeScreen(
                    onPhone = { onboard(); openProvider() },
                    onComputer = { onboard(); push(Screen.Pair) },
                    onSkip = { onboard() },
                    onLanguage = ::switchLanguage,
                    linux = linuxCard(),
                )
                Screen.Linux -> LinuxScreen(linuxState, LinuxActions(::back, ::installLinux, { app.linux.cancelInstall() }, { LinuxService.start(this) }, { LinuxService.stop(this) }, ::openTerminal, ::openUpdates, ::removeLinux))
                Screen.Terminal -> app.terminal?.let { t ->
                    TerminalScreen(app.linux.installed()?.first?.label ?: "Linux", t, app.prefs.terminalSp, TerminalActions(
                        back = ::back, copy = ::copyPlain, clipboard = ::clipboard, textSize = { app.prefs.terminalSp = it },
                        end = { t.close(); app.terminal = null; back() },
                    ))
                }
                Screen.Rules -> PhoneRulesScreen(phoneRules, ::back) { r -> if (app.local.store.forgetApprovalRule(r.id)) toast(getString(R.string.rr_forgotten)); phoneRules = readPhoneRules() }
                Screen.Licences -> LicencesScreen(::back, { push(Screen.LicenceText(Licences.ALL.indexOf(it))) }, {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(Licences.source(BuildConfig.VERSION_NAME)))) }
                })
                is Screen.LicenceText -> Licences.ALL[s.index].let { l -> LicenceTextScreen(l, androidx.compose.runtime.remember(s.index) { l.files.joinToString("\n\n\n") { f -> assets.open("licenses/$f").bufferedReader().use { it.readText() } } }, ::back) }
                Screen.Updates -> UpdatesScreen(
                    updates.copy(channel = app.prefs.channel, intervalMinutes = app.prefs.updateIntervalMinutes, autoDownload = app.prefs.autoDownloadUpdates,
                        lastChecked = app.prefs.updateCheckedAt.takeIf { it > 0 }?.let { ago(java.time.Instant.ofEpochMilli(it).toString()) },
                        core = app.linux.installed()?.let { (_, tag) -> CoreUpdate(tag, app.prefs.newestTag, app.prefs.newestTag?.let { n -> Updates.behind(tag, n) } == true, linuxState.phase == LinuxEnv.Phase.INSTALLING, app.prefs.autoUpdateCore, linuxState.error) }),
                    UpdatesActions(::back, ::pickChannel, { checkUpdates(false) }, ::downloadUpdate, ::cancelUpdateDownload, ::installUpdate, ::updateCore, ::pickUpdateInterval, ::setAutoDownload) { on -> app.prefs.autoUpdateCore = on; model.touch(); if (on) keepCoreNew(Updates.Channel.of(app.prefs.channel)) },
                )
                is Screen.Host -> {
                    val h = hostSettings(s.target)
                    val nav: (HostPage?) -> Unit = { p -> if (p == null) back() else push(Screen.Host(s.target, p)) }
                    when (val pg = s.page) {
                        HostPage.Agents -> HostAgentsScreen(h.ownState(), h.agentsActions(nav))
                        is HostPage.AgentEdit -> HostAgentEditScreen(h.ownState(), pg.name, h.agentEditActions(nav))
                        HostPage.Modes -> HostModesScreen(h.ownState(), h.modesActions(nav))
                        is HostPage.ModeEdit -> HostModeEditScreen(h.ownState(), pg.name, h.modeEditActions(nav))
                        HostPage.Limits -> HostLimitsScreen(h.ownState(), h.limitsActions(nav))
                        HostPage.About -> HostHealthScreen(h.ownState(), h.aboutActions(nav))
                        HostPage.Hub -> HostHubScreen(h.hubState(), h.hubActions(nav))
                        HostPage.Providers -> HostProvidersScreen(h.providersState(), h.providersActions(nav))
                        is HostPage.Provider -> HostProviderScreen(h.providersState(), pg.name, h.providerActions(pg.name, nav))
                        HostPage.AddProvider -> HostAddProviderScreen(h.providersState(), h.addActions(nav))
                        HostPage.Agent -> HostAgentScreen(h.agentState(), h.agentActions(nav))
                        HostPage.Workspaces -> HostWorkspacesScreen(h.workspacesState(), h.workspacesActions(nav))
                        is HostPage.WorkspaceEdit -> HostWorkspaceEditScreen(h.workspaceEditState(pg.id), h.workspaceEditActions(pg.id, nav))
                        HostPage.Team -> {
                            HostTeamScreen(h.teamState(), h.teamActions(nav))
                            LaunchedEffect(h) {
                                while (true) {
                                    kotlinx.coroutines.delay(5_000)
                                    if (lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) h.refreshTeam()
                                }
                            }
                        }
                        HostPage.InviteNew -> HostInviteScreen(h.inviteState(), h.inviteActions(nav))
                        HostPage.InviteReady -> HostInviteReadyScreen(h.inviteReadyState(), h.inviteReadyActions(nav))
                        is HostPage.GuestEdit -> HostGuestEditScreen(h.guestEditState(pg.id), h.guestEditActions(pg.id, nav))
                        HostPage.Schedule -> HostScheduleScreen(h.scheduleState(), h.scheduleActions(nav))
                        is HostPage.JobEdit -> HostJobEditScreen(h.jobEditState(pg.id), h.jobEditActions(pg.id, nav))
                        is HostPage.JobLog -> HostJobLogScreen(h.jobLogState(pg.id), h.jobLogActions(pg.id, nav))
                        HostPage.Skills -> HostSkillsScreen(h.skillsState(), h.skillsActions(nav))
                        is HostPage.Skill -> HostSkillScreen(h.skillsState(), pg.name, h.skillSource?.takeIf { it.first == pg.name }?.second, h.skillActions(pg.name, nav))
                        HostPage.AddSkill -> HostAddSkillScreen(h.skillsState(), h.addSkillActions(nav))
                        is HostPage.Proposal -> HostProposalScreen(h.skillsState(), pg.id, h.proposalActions(pg.id, nav))
                        HostPage.Mcp -> HostMcpScreen(h.mcpState(), h.mcpActions(nav))
                        is HostPage.McpServer -> HostMcpServerScreen(h.mcpState(), pg.name, h.mcpServerActions(pg.name, nav))
                        HostPage.AddMcp -> HostAddMcpScreen(h.mcpState(), h.addMcpActions(nav))
                        is HostPage.McpLogin -> HostMcpLoginScreen(h.loginState(pg.name), h.loginActions(pg.name, nav))
                        HostPage.Memory -> HostMemoryScreen(h.memoryState(), h.memoryActions(nav))
                        HostPage.Connections -> HostConnectionsScreen(h.connectionsState(), h.connectionsActions(nav))
                        HostPage.Activity -> HostActivityScreen(h.activityState(), h.activityActions(nav))
                        HostPage.Connectors -> HostConnectorsScreen(h.connectorsState(), h.connectorsActions(nav))
                        is HostPage.Connector -> HostConnectorScreen(h.connectorsState(), pg.id, h.connectorActions(pg.id, nav))
                        HostPage.Permissions -> HostPermissionsScreen(h.permissionsState(), h.permissionsActions(nav))
                        HostPage.Trust -> HostTrustScreen(h.trustState(), h.trustActions(nav))
                        HostPage.Gateways -> HostGatewaysScreen(h.gatewaysState(), h.gatewaysActions(nav))
                    }
                }
            }
            dialog?.let { d -> VaraDialog(d) { dialog = null } }
            folders?.let { f -> VaraSheet({ folders = null }) { FolderPick(f.browse, f.recent, { browse(it) }) { path -> folders = null; f.choose(path) } } }
        }
    }

    private fun onboard() {
        app.prefs.onboarded = true
        stack.removeAll { it == Screen.Welcome }
    }

    @Composable
    private fun Tabs(t: Tab) {
        Box(Modifier.fillMaxSize().systemBarsPadding()) {
            when (t) {
                Tab.SESSIONS -> HomeScreen(
                    HomeState(
                        model.sessions, model.host, model.phoneReady || (app.linux.running && model.linuxHasModel), LocalDate.now().toString(), model.loading,
                        startPlace = if (model.host == null) Place.PHONE else Place.COMPUTER, waiting = model.inbox.size,
                        phoneStart = model.phoneStart, hostStart = model.hostStart, linux = linuxCard(), workspaces = model.workspaces, browse = startFolders, starting = newBusy, startError = newError,
                    ),
                    HomeActions(
                        open = { openChat(it.key) }, refresh = { model.refresh() }, settings = { open(Tab.SETTINGS) }, inbox = { open(Tab.INBOX) },
                        connect = { push(Screen.Pair) }, addKey = ::openProvider, start = { place, c, text, picks -> startSession(place, c.mode, text, c.workspace, picks, c) }, models = { openModels(if (it == Place.COMPUTER) "h:" else if (app.linux.running) "l:" else "p:") },
                        installLinux = { installLinux(Distro.ALPINE) }, choosing = { model.loadWorkspaces() }, dismissError = { newError = null },
                        browse = { place, path -> readFolder(if (place == Place.COMPUTER) app.client::call else { m, p, b -> app.needLinux(); app.linuxLink.call(m, p, b) }, path) { startFolders = it } },
                    ),
                )
                Tab.INBOX -> InboxScreen(model.inbox, { openChat(it.sessionKey) }, model::decide, ::back)
                Tab.DEVICES -> {
                    LaunchedEffect(Unit) { model.loadDevices() }
                    DevicesScreen(
                        DevicesState(model.host, model.devices),
                        DevicesActions({ push(Screen.Pair) }, ::saveRemote, ::signOut, ::confirmUnpair, { model.refresh(); model.loadDevices() }, ::back),
                    )
                }
                Tab.SETTINGS -> {
                    LaunchedEffect(Unit) { work({ app.local.browser.kept() }, { signIns = it }, {}) }
                    SettingsScreen(
                    SettingsState(app.prefs.language, app.prefs.theme, app.prefs.notifications, model.provider, app.prefs.budgetUsd, model.mirror.bytes(), BuildConfig.VERSION_NAME, Protocol.PROTOCOL_VERSION, linuxSummary(), updatesSummary(), computerName = if (app.prefs.paired) computerName() else null, computerConn = model.host?.conn ?: io.github.lahkiri.vara.mobile.ui.Conn.CONNECTING, lastCrash = lastCrash, signIns = signIns),
                    SettingsActions(
                        ::pickLanguage, ::pickTheme, ::setNotifications, ::openBattery, ::openProvider, ::pickBudget, { model.loadMonth(); push(Screen.Cost) }, { push(Screen.Audit) }, ::clearOffline, ::openLinux, ::openUpdates,
                        computer = if (app.prefs.paired) ({ openHost(HostTarget.COMPUTER) }) else null,
                        linuxSettings = if (app.linux.installed() != null) ({ openHost(HostTarget.LINUX) }) else null,
                        rules = { phoneRules = readPhoneRules(); push(Screen.Rules) },
                        crash = ::showCrash,
                        back = ::back, devices = { open(Tab.DEVICES) }, pair = { push(Screen.Pair) },
                        licences = { push(Screen.Licences) },
                        forgetSignIns = { showDialog(DialogSpec.Confirm(getString(R.string.set_signins_q), getString(R.string.set_signins_go), true) { work({ app.local.forgetSignIns(); app.local.browser.kept() }, { signIns = it; toast(getString(R.string.set_signins_done)) }) }) },
                    ),
                )
                }
            }
        }
    }

    // ---- what this phone remembers, and why it last closed ----

    private var phoneRules by mutableStateOf<List<RememberedRule>>(emptyList())
    private var lastCrash by mutableStateOf<String?>(null)

    /** What the agent's browser keeps on this phone, counted when the settings open. */
    private var signIns by mutableStateOf<Long?>(null)

    /** The phone's web engine is a part of Android the store updates by itself, or now. */
    fun updateWebEngine() {
        val id = app.local.browser.enginePackage() ?: "com.google.android.webview"
        for (at in listOf("market://details?id=$id", "https://play.google.com/store/apps/details?id=$id"))
            if (runCatching { startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(at))) }.isSuccess) return
    }

    private fun readPhoneRules(): List<RememberedRule> = app.local.store.activeApprovalRules().map(ManageParse::rule)

    /** The newest crash: read it first (it can name a file or an address), then share or delete it. Nothing is sent by itself. */
    private fun showCrash() {
        val text = Crash.all().firstOrNull()?.second ?: return
        showDialog(DialogSpec.Choice(
            getString(R.string.set_last_crash) + (Crash.older(BuildConfig.VERSION_NAME)?.let { getString(R.string.comma) + getString(R.string.crash_older, apart(it)) } ?: ""), listOf(getString(R.string.crash_share), getString(R.string.crash_delete)), -1,
            { i -> if (i == 0) shareText(text) else { Crash.clear(); lastCrash = null } },
            getString(R.string.crash_body), text.take(1500),
        ))
    }

    /** A report from before an update says so: it is not about the app that is installed now. */
    private fun crashLine(): String? = Crash.summary()?.let { line -> Crash.older(BuildConfig.VERSION_NAME)?.let { getString(R.string.crash_older, it) + getString(R.string.comma) + line } ?: line }

    // ---- folders ----

    private class FolderAsk(val browse: FolderBrowse, val recent: List<String>, val call: (String, String, JSONObject?) -> String, val choose: (String) -> Unit)

    /** Choose a folder of the machine behind [call], starting at [from]. */
    fun pickFolder(call: (String, String, JSONObject?) -> String, from: String?, choose: (String) -> Unit) {
        folders = FolderAsk(FolderBrowse(loading = true), emptyList(), call, choose)
        work({
            val f = JSONObject(call("GET", "/api/folder", null))
            listOfNotNull(f.optString("current").ifBlank { null }) + (f.optJSONArray("recent")?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList())
        }, { recent -> folders = folders?.let { FolderAsk(it.browse, recent, call, choose) } }, {})
        browse(from ?: "")
    }

    private fun browse(path: String) {
        val f = folders ?: return
        readFolder(f.call, path) { b -> folders = folders?.let { FolderAsk(b, it.recent, it.call, it.choose) } }
    }

    private fun readFolder(call: (String, String, JSONObject?) -> String, path: String, show: (FolderBrowse) -> Unit) {
        show(FolderBrowse(path, loading = true))
        work({ JSONObject(call("GET", "/api/folder/browse?path=" + java.net.URLEncoder.encode(path, "UTF-8"), null)) }, { o ->
            show(FolderBrowse(o.optString("path"), if (o.isNull("parent")) null else o.optString("parent"), o.optJSONArray("dirs")?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList()))
        }, { show(FolderBrowse(path, error = it)) })
    }

    // ---- new session ----

    private fun startSession(place: Place, mode: String, text: String, workspaceId: String?, picks: List<PickedFile> = emptyList(), choice: StartChoice = StartChoice()) {
        if (text.isBlank() && picks.isEmpty()) return
        newError = null
        val message = text.ifBlank { "(see the attached files)" }
        // The full agent is on this phone: it takes every session, started first when it is off.
        if (place == Place.PHONE && app.linux.installed() != null) return startOnLinux(mode, message, picks, choice)
        if (place == Place.PHONE) {
            if (app.models.active() == null) {
                toast(getString(R.string.need_key))
                return openProvider()
            }
            val title = text.lineSequence().firstOrNull { it.isNotBlank() }?.take(80) ?: picks.firstOrNull()?.name ?: message
            val own = choice.model?.split('\n')?.takeIf { it.size == 2 }?.let { (p, id) -> app.models.find(p, id) }
            val m = app.local.create(title, mode, own)
            app.local.send(m.id, text, Protocol.clientMsgId(), picks)
            openChat("p:" + m.id)
            (chat as? LocalChat)?.expect(text.ifBlank { getString(R.string.attach_sending) })
            return
        }
        val c = app.client
        newBusy = true
        val body = JSONObject().put("message", message).put("clientMsgId", Protocol.clientMsgId()).put("mode", mode)
        if (workspaceId != null) body.put("workspaceId", workspaceId)
        if (choice.model != null) body.put("model", choice.model)
        if (choice.keepSecrets) body.put("keepSecrets", true)
        work({
            choice.folder?.let { c.call("POST", "/api/folder", JSONObject().put("path", it)) }
            if (picks.isNotEmpty()) {
                val ids = JSONArray()
                for (pick in picks) ids.put(c.upload(AttachmentIO.open(this, pick)))
                body.put("attachments", ids)
            }
            orAskAboutSecret({ startSession(place, mode, text, workspaceId, picks, choice.copy(keepSecrets = true)) }) { JSONObject(c.call("POST", "/api/sessions", body)) }
        }, {
            newBusy = false
            openChat("h:" + it.getString("id"))
        }, {
            newBusy = false
            newError = it
        })
    }

    // ---- updates: official or beta channel, checked by SHA-256, installed by Android's installer ----

    private fun updatesSummary(): String {
        val o = updates.offer
        val ch = getString(if (app.prefs.channel == "beta") R.string.up_beta else R.string.up_stable)
        val readyVersion = app.prefs.updateReadyVersion
        return when {
            readyVersion != null && updates.ready -> getString(R.string.set_updates_ready, readyVersion)
            o != null && o.newer -> getString(R.string.set_updates_available, o.version)
            else -> "$ch, ${BuildConfig.VERSION_NAME}"
        }
    }

    private fun openUpdates() {
        push(Screen.Updates)
        if (updates.offer == null && !updates.checking) checkUpdates(false)
    }

    /** [quiet]: a watcher check (resume, foreground timer), which never shows errors. Either way, a newer build
     *  is downloaded at once when auto-download is on, unless the person cancelled that release's download. */
    private fun checkUpdates(quiet: Boolean) {
        val ch = Updates.Channel.of(app.prefs.channel)
        if (!quiet) updates = updates.copy(checking = true, error = null)
        App.io.execute {
            val r = runCatching { Updates.latest(ch) }
            App.main.post {
                app.prefs.updateCheckedAt = System.currentTimeMillis()
                r.onSuccess { m ->
                    offer = m
                    app.prefs.newestTag = m.tag
                    keepCoreNew(ch)
                    val v = Updates.verdict(m, BuildConfig.VERSION_CODE.toLong())
                    // The background watcher may have downloaded it while this screen was away.
                    if (app.prefs.updateReadyTag == m.tag) app.prefs.updateReadyFile?.let { name ->
                        val f = java.io.File(AppUpdate.dir(this), name)
                        if (f.isFile) apkFile = f
                    }
                    val alreadyReady = v == Updates.Verdict.NEWER && app.prefs.updateReadyTag == m.tag && apkFile?.isFile == true
                    updates = updates.copy(checking = false, error = null, ready = alreadyReady,
                        offer = UpdateOffer(m.tag, m.version, m.prerelease, v == Updates.Verdict.NEWER, v == Updates.Verdict.OLDER, m.apk?.size ?: 0, m.notes))
                    model.touch()
                    if (v == Updates.Verdict.NEWER && !alreadyReady && app.prefs.autoDownloadUpdates &&
                        autoSuppressedTag != m.tag && !updates.downloading) downloadUpdate()
                }.onFailure { e -> updates = updates.copy(checking = false, error = if (quiet) updates.error else Problems.of(this, e)) }
            }
        }
    }

    private fun downloadUpdate() {
        if (updates.downloading) return
        val m = offer ?: return
        cancelDownload = false
        updates = updates.copy(downloading = true, done = 0, total = m.apk?.size ?: -1, error = null)
        Thread({
            val r = runCatching { AppUpdate.download(this, m, { d, t -> App.main.post { updates = updates.copy(done = d, total = t) } }, { cancelDownload }) }
            App.main.post {
                r.onSuccess { f ->
                    apkFile = f
                    app.prefs.updateReadyTag = m.tag; app.prefs.updateReadyVersion = m.version; app.prefs.updateReadyFile = f.name
                    updates = updates.copy(downloading = false, ready = true)
                }
                    .onFailure { e -> updates = updates.copy(downloading = false, error = if (e is io.github.lahkiri.vara.mobile.linux.Fetch.BadHash) Said(getString(R.string.up_bad_file)) else if (cancelDownload) null else Problems.of(this, e)) }
            }
        }, "vara-update").start()
    }

    private fun installUpdate() {
        val f = apkFile ?: return
        if (!AppUpdate.allowed(this)) {
            toast(getString(R.string.up_need_permission))
            return AppUpdate.askPermission(this)
        }
        runCatching { AppUpdate.install(this, f) }.onFailure { updates = updates.copy(error = Problems.of(this, it)) }
    }

    private fun cancelUpdateDownload() {
        cancelDownload = true
        autoSuppressedTag = offer?.tag
    }

    private fun pickUpdateInterval() {
        val choices = UpdateSchedule.CHOICES
        showDialog(DialogSpec.Choice(
            getString(R.string.up_interval), choices.map { updateIntervalLabelText(it) }, choices.indexOf(app.prefs.updateIntervalMinutes).coerceAtLeast(0),
            { i ->
                app.prefs.updateIntervalMinutes = choices[i]
                UpdateWatcher.schedule(this)
                scheduleUpdateTicker()
                model.touch()
                if (UpdateSchedule.due(System.currentTimeMillis(), app.prefs.updateCheckedAt, choices[i])) checkUpdates(true)
            }, getString(R.string.up_watcher_note),
        ))
    }

    /** updateIntervalLabel is a composable; the dialog needs the same words outside composition. */
    private fun updateIntervalLabelText(minutes: Int): String = getString(
        when (minutes) {
            0 -> R.string.up_off
            15 -> R.string.up_every_15
            30 -> R.string.up_every_30
            60 -> R.string.up_every_60
            180 -> R.string.up_every_180
            360 -> R.string.up_every_360
            720 -> R.string.up_every_720
            else -> R.string.up_every_1440
        },
    )

    private fun setAutoDownload(on: Boolean) {
        app.prefs.autoDownloadUpdates = on
        model.touch()
        if (on) {
            autoSuppressedTag = null
            val o = updates.offer
            if (o != null && o.newer && !updates.ready && !updates.downloading) downloadUpdate()
            else if (o == null) checkUpdates(true)
        }
    }

    // ---- Linux on this phone ----

    private fun linuxView(): LinuxState {
        val env = app.linux
        val st = env.status
        return LinuxState(st.phase, st.distro, st.step, st.done, st.total, st.error, st.coreTag, app.prefs.channel, env.abis, env.abiSupported, linuxSize, env.log(), env.bundled)
    }

    // ---- the computer's and the phone Linux's own settings, native ----

    private val hosts = mutableMapOf<HostTarget, HostSettings>()

    private fun computerName(): String = model.host?.name?.ifBlank { null } ?: getString(R.string.hs_computer_name)

    private fun hostSettings(t: HostTarget): HostSettings = hosts.getOrPut(t) {
        val call: (String, String, JSONObject?) -> String = when (t) {
            HostTarget.COMPUTER -> { m, p, b -> app.client.call(m, p, b) }
            HostTarget.LINUX -> { m, p, b -> app.linuxLink.call(m, p, b) }
            HostTarget.PHONE -> { m, p, b ->
                val was = app.models.inUse()
                app.models.call(m, p, b).also {
                    logModels(m, p, b)
                    // The full agent on this phone has its own list: what is chosen here is chosen there too.
                    if (m != "GET" && app.models.inUse() != was) app.passModelToLinux()
                }
            }
        }
        HostSettings(this, t, ManageApi(t, call), ::computerName)
    }

    /** The activity log says when a key or the model of new sessions changed on this phone; never the key. */
    private fun logModels(method: String, path: String, body: JSONObject?) {
        val name = path.substringAfter("/providers/", "").substringBefore('/')
        val log = app.local.store
        when {
            path.endsWith("/activate") -> "${body?.optString("name")}, ${body?.optString("model")}".let { log.auditAdd("Model set: $it", "this phone", "model", it) }
            path.endsWith("/key") && method == "DELETE" -> log.auditAdd("Model key removed", "this phone", "key_removed")
            path.endsWith("/key") || body?.optString("apiKey")?.isNotEmpty() == true -> name.ifEmpty { body?.optString("preset").orEmpty() }.let { log.auditAdd("Model key saved: $it", "this phone", "model_key", it) }
        }
    }

    private fun openHost(t: HostTarget, page: HostPage = HostPage.Hub) {
        push(Screen.Host(t, page))
        hostSettings(t).load()
    }

    private fun linuxCard(): PhoneLinux = PhoneLinux(
        phase = when (linuxState.phase) { LinuxEnv.Phase.NONE -> "none"; LinuxEnv.Phase.INSTALLING -> "installing"; LinuxEnv.Phase.READY -> "ready"; LinuxEnv.Phase.STARTING -> "starting"; LinuxEnv.Phase.RUNNING -> "running"; LinuxEnv.Phase.FAILED -> "failed" },
        installed = app.linux.installed() != null,
        running = linuxState.phase == LinuxEnv.Phase.RUNNING,
        hasModel = model.linuxHasModel,
        distro = linuxState.distro?.label,
        step = linuxState.step,
        error = linuxState.error,
        done = linuxState.done,
        total = linuxState.total,
    )

    private fun linuxSummary(): String = when (linuxState.phase) {
        LinuxEnv.Phase.RUNNING -> getString(R.string.lx_running, linuxState.distro?.label ?: "")
        LinuxEnv.Phase.READY, LinuxEnv.Phase.STARTING -> getString(R.string.lx_stopped, linuxState.distro?.label ?: "")
        LinuxEnv.Phase.INSTALLING -> linuxState.step
        LinuxEnv.Phase.FAILED -> getString(R.string.lx_failed)
        LinuxEnv.Phase.NONE -> getString(R.string.lx_none)
    }

    private fun openLinux() {
        push(Screen.Linux)
        measureLinux()
    }

    private fun measureLinux() = Thread({ linuxSize = app.linux.bytes(); App.main.post { linuxState = linuxView() } }, "vara-linux-size").start()

    override fun installLinux() {
        if (app.linux.status.phase != LinuxEnv.Phase.INSTALLING) installLinux(Distro.ALPINE)
        openLinux()
    }

    private fun installLinux(d: Distro) {
        val ch = Updates.Channel.of(app.prefs.channel)
        LinuxService.install(this, d, ch)
    }

    private fun updateCore() {
        val ch = Updates.Channel.of(app.prefs.channel)
        LinuxService.updateCore(this, ch)
    }

    /** The phone's VARA follows the channel by itself, but never while one of its sessions is working. */
    private fun keepCoreNew(ch: Updates.Channel) {
        val (_, tag) = app.linux.installed() ?: return
        val newest = app.prefs.newestTag ?: return
        val phase = app.linux.status.phase
        if (!app.prefs.autoUpdateCore || !Updates.behind(tag, newest) || model.linuxWorking) return
        if (phase == LinuxEnv.Phase.INSTALLING || phase == LinuxEnv.Phase.STARTING) return
        // Android refuses a service start from an app that just went to the background: the next check tries again.
        runCatching { LinuxService.updateCore(this, ch, quiet = true) }
    }

    private fun pickChannel() = showDialog(DialogSpec.Choice(
        getString(R.string.up_channel), listOf(getString(R.string.up_stable), getString(R.string.up_beta)), if (app.prefs.channel == "beta") 1 else 0,
        { i ->
            app.prefs.channel = if (i == 1) "beta" else "stable"
            model.touch(); linuxState = linuxView()
            offer = null; apkFile = null; autoSuppressedTag = null
            app.prefs.updateReadyTag = null; app.prefs.updateReadyVersion = null; app.prefs.updateReadyFile = null
            Notify.cancelUpdate(this)
            updates = updates.copy(offer = null, ready = false, error = null)
            if (top == Screen.Updates) checkUpdates(false)
        }, getString(R.string.up_channel_body),
    ))

    private fun removeLinux() = showDialog(DialogSpec.Confirm(getString(R.string.lx_remove_confirm), getString(R.string.lx_remove), true) {
        app.terminal?.close(); app.terminal = null
        app.linuxMirror.clear()
        Thread({ app.linux.remove(); linuxSize = 0; App.main.post { linuxState = linuxView() } }, "vara-linux-remove").start()
    })

    private fun openTerminal() {
        val d = app.linux.installed()?.first ?: return
        val t = app.terminal ?: TermSession({ app.linux.terminal(d) }) { code -> "\r\n[" + getString(R.string.tm_ended, code) + "]\r\n" }.also { app.terminal = it }
        push(Screen.Terminal)
        Thread({ t.open() }, "vara-term-open").start()
    }

    /** A session in the phone's Linux VARA (the full agent), then its page. The owner token goes to 127.0.0.1 only. */
    private fun startOnLinux(mode: String, text: String, picks: List<PickedFile> = emptyList(), choice: StartChoice = StartChoice()) {
        newBusy = true
        val body = JSONObject().put("message", text).put("clientMsgId", Protocol.clientMsgId()).put("mode", mode)
        choice.model?.takeIf { '\n' !in it }?.let { body.put("model", it) }
        if (choice.keepSecrets) body.put("keepSecrets", true)
        work({
            app.needLinux()
            val link = app.linuxLink
            // A name with a line break is one of this phone's own models, chosen before Linux started: it is given that model first.
            choice.model?.split('\n')?.takeIf { it.size == 2 }?.let { (p, id) -> app.models.find(p, id) }?.let { c -> app.models.key(c.provider)?.let { key -> link.useThisPhonesModel(c, key); body.put("model", c.model) } }
            choice.folder?.let { link.call("POST", "/api/folder", JSONObject().put("path", it)) }
            // No model in the Linux VARA yet: give it this phone's, or send the person to its model settings.
            if (!link.hasModel() && !app.shareModelWithLinux()) null
            else {
                if (picks.isNotEmpty()) {
                    val ids = JSONArray()
                    for (pick in picks) ids.put(link.upload(AttachmentIO.open(this, pick)))
                    body.put("attachments", ids)
                }
                orAskAboutSecret({ startOnLinux(mode, text, picks, choice.copy(keepSecrets = true)) }) { JSONObject(link.call("POST", "/api/sessions", body)).getString("id") }
            }
        }, { id ->
            newBusy = false
            if (id == null) {
                newError = Said(getString(R.string.lx_need_model))
                openProvider()
            } else openChat("l:$id")
        }, {
            newBusy = false
            newError = it
        })
    }

    // ---- files (a real browser: folders, search, preview, share, save) ----

    private fun closeFiles() {
        openFile = null; filePreview = null; filesDir = ""; filesQuery = ""; filesEntries = null; filesResults = null; filesError = null
    }

    /** Load the folder shown (or the search) off the main thread; a later request wins over an earlier one. */
    private fun loadFiles(id: String) {
        val src = model.fileSource(id)
        val dir = filesDir
        val q = filesQuery.trim()
        val seq = ++filesSeq
        if (src == null) { filesEntries = emptyList(); return }
        work({ if (q.isEmpty()) src.list(dir) to null else null to src.search(q) }, { (list, found) ->
            if (seq != filesSeq) return@work
            filesError = null
            if (list != null) { filesEntries = list; filesResults = null } else filesResults = found
        }, { err -> if (seq == filesSeq) { filesError = err; if (filesEntries == null) filesEntries = emptyList() } })
    }

    private fun filesState(id: String): FilesState {
        val title = when {
            id.startsWith("l:") || id.startsWith("h:") -> model.sessions.firstOrNull { it.key == id }?.title
            else -> app.local.store.meta(id)?.title
        } ?: getString(R.string.files_title)
        val where = getString(when {
            id.startsWith("l:") -> R.string.files_where_linux
            id.startsWith("h:") -> R.string.files_where_computer
            else -> R.string.files_where
        })
        return FilesState(
            title, where, filesDir,
            filesEntries ?: emptyList(),
            filesQuery,
            if (filesQuery.isBlank()) null else filesResults ?: emptyList(),
            openFile, filePreview,
            loading = filesEntries == null,
            error = filesError,
        )
    }

    private fun filesActions(id: String) = FilesActions(
        back = ::back,
        openDir = { d -> filesQuery = ""; filesResults = null; filesDir = d; openFile = null; filePreview = null; filesEntries = null; loadFiles(id) },
        openFile = { f -> openFile = f; filePreview = null; loadPreview(id, f) },
        closeFile = { openFile = null; filePreview = null },
        search = { q ->
            filesQuery = q
            // Wait for a pause in typing before asking (the computer is over the network).
            val at = ++filesSeq
            App.main.postDelayed({ if (at == filesSeq && !isDestroyed) loadFiles(id) }, if (q.isBlank()) 0L else 250L)
        },
        share = { f -> sendFile(id, f, Intent.ACTION_SEND) },
        openWith = { f -> sendFile(id, f, Intent.ACTION_VIEW) },
        save = { f ->
            val src = model.fileSource(id)
            if (src != null) work({ src.file(f.path, java.io.File(cacheDir, "save")) ?: throw java.io.IOException(getString(R.string.err_generic)) }, { file ->
                pendingSave = file
                saveTo.launch(f.name)
            })
        },
    )

    /** Text and pictures open inside the app; a picture is read at a size the screen needs, never in full. */
    private fun loadPreview(id: String, f: FileEntry) {
        val src = model.fileSource(id) ?: return
        work({
            when (FileTree.kind(f.name)) {
                "image" -> src.file(f.path, java.io.File(cacheDir, "preview"))?.let { file ->
                    val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    android.graphics.BitmapFactory.decodeFile(file.path, o)
                    var sample = 1
                    while (maxOf(o.outWidth, o.outHeight) / sample > 2048) sample *= 2
                    android.graphics.BitmapFactory.decodeFile(file.path, android.graphics.BitmapFactory.Options().apply { inSampleSize = sample })
                }?.let { FilePreview.Picture(it.asImageBitmap()) } ?: FilePreview.None("image")
                "text" -> src.text(f.path)?.let { FilePreview.Text(it.text, it.truncated) } ?: FilePreview.None("binary")
                else -> FilePreview.None(FileTree.kind(f.name))
            }
        }, { p -> if (openFile?.path == f.path) filePreview = p }, { filePreview = FilePreview.None("binary") })
    }

    /**
     * Share a file or open it in another app. A copy goes to the app's cache (shared/), and only that copy is
     * offered, read-only, to the app the person picks: the session folder itself is never exposed.
     */
    private fun sendFile(id: String, f: FileEntry, action: String) {
        val src = model.fileSource(id) ?: return
        if (f.size > RemoteFiles.MAX_BYTES) return toast(getString(R.string.files_too_big))
        work({
            val file = src.file(f.path, java.io.File(cacheDir, "fetch")) ?: throw java.io.IOException(getString(R.string.err_generic))
            val dir = java.io.File(cacheDir, "shared").apply { deleteRecursively(); mkdirs() }
            val copy = java.io.File(dir, f.name.replace('/', '_').replace('\\', '_'))
            file.copyTo(copy, overwrite = true)
            copy
        }, { copy ->
            val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.updates", copy)
            val type = contentResolver.getType(uri) ?: android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(copy.extension.lowercase()) ?: "application/octet-stream"
            val i = Intent(action).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (action == Intent.ACTION_SEND) i.setType(type).putExtra(Intent.EXTRA_STREAM, uri) else i.setDataAndType(uri, type)
            try { startActivity(Intent.createChooser(i, f.name)) } catch (_: Exception) { toast(getString(R.string.files_no_app)) }
        })
    }

    // ---- pairing (docs/MOBILE.md §1) ----

    private fun fillPair(link: String) {
        val p = Protocol.parsePairLink(link)
        pair = if (p == null) pair.copy(status = "error", message = getString(R.string.pair_bad_link))
        else pair.copy(form = pair.form.copy(address = p.address, code = p.code, fingerprint = p.fingerprint, remote = p.remote ?: ""), status = null, message = getString(R.string.pair_from_link))
    }

    private fun pastePair() {
        val clip = (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip
        fillPair(clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString() ?: "")
    }

    private fun doPair() {
        if (pair.status == "contacting" || pair.status == "waiting") return
        val f = pair.form
        val code = Protocol.normCode(f.code)
        val fp = f.fingerprint.filter { !it.isWhitespace() }
        val remote = f.remote.takeIf { it.isNotBlank() }?.let { Protocol.normAddress(it) }
        val name = f.name.trim().ifEmpty { Build.MODEL }
        val tries = Protocol.pairCandidates(f.address, remote)
        if (tries.isEmpty() || code.length != 10 || fp.length != 16 || (f.remote.isNotBlank() && remote == null)) {
            pair = pair.copy(status = "error", message = getString(R.string.pair_fill_all))
            return
        }
        pair = pair.copy(status = "contacting", message = getString(R.string.pair_contacting))
        val client = app.client
        work({
            DeviceKey.ensure()
            val problems = mutableListOf<String>()
            var done: Pair<String, Pairing.Request>? = null
            for (addr in tries) {
                try {
                    done = addr to Pairing.request(client, addr, code, fp, name, DeviceKey.publicKey())
                    break
                } catch (e: Pairing.Untrusted) {
                    throw SecurityException(getString(if (e.reason == "host-key") R.string.pair_wrong_host else R.string.pair_bad_signature))
                } catch (e: HttpError) {
                    // 404/421: this address answers but is not this VARA; try the next one. Anything else is the host's answer.
                    if (e.status == 404 || e.status == 421 || e.status == 502 || e.status == 530) { problems += "$addr: " + getString(R.string.pair_err_not_vara, e.status); continue }
                    throw java.io.IOException(pairHttpProblem(e))
                } catch (e: Exception) {
                    problems += "$addr: " + getString(when (Protocol.reachProblem(e)) {
                        "dns" -> R.string.pair_err_dns
                        "tls" -> R.string.pair_err_tls
                        "timeout" -> R.string.pair_err_timeout
                        "refused" -> R.string.pair_err_refused
                        else -> R.string.pair_err_network
                    })
                }
            }
            done ?: throw java.io.IOException(getString(R.string.pair_err_none) + "\n" + problems.joinToString("\n"))
        }, { (addr, req) ->
            pair = pair.copy(status = "waiting", message = getString(R.string.pair_accept_on_computer), ourKey = req.ourFingerprint)
            waitForOwner(addr, remote, fp, req)
        }, { err -> pair = pair.copy(status = "error", message = listOfNotNull(err.title, err.help).joinToString("\n")) })
    }

    private fun pairHttpProblem(e: HttpError): String = when {
        e.status == 400 && (e.message ?: "").contains("code") -> getString(R.string.pair_err_code)
        e.status == 429 -> getString(R.string.pair_err_busy)
        e.status == 403 -> getString(R.string.pair_err_forbidden)
        else -> getString(R.string.pair_err_host, e.status, e.message ?: "")
    }

    private fun waitForOwner(addr: String, remote: String?, fp: String, req: Pairing.Request) {
        polling = true
        val client = app.client
        val prefs = app.prefs
        App.io.execute {
            val end = System.currentTimeMillis() + 10 * 60_000
            var result = "timeout"
            var deviceId: String? = null
            while (polling && System.currentTimeMillis() < end) {
                try {
                    val st = Pairing.status(client, addr, req)
                    if (st.startsWith("accepted:")) { deviceId = st.removePrefix("accepted:"); result = "accepted"; break }
                    if (st == "rejected" || st == "unknown") { result = st; break }
                } catch (_: Exception) {
                }
                Thread.sleep(2000)
            }
            if (deviceId != null) {
                prefs.deviceId = deviceId
                prefs.localUrl = addr
                prefs.remoteUrl = remote
                prefs.hostFingerprint = fp
                client.forgetToken()
                try { prefs.hostName = JSONObject(client.call("GET", "/api/host")).optString("name").ifEmpty { null } } catch (_: Exception) {}
                app.local.store.auditAdd("Paired with ${prefs.hostName ?: addr}", "host key $fp", "paired", prefs.hostName ?: addr, JSONObject().put("hostKey", fp))
            }
            App.main.post {
                if (isDestroyed) return@post
                when (result) {
                    "accepted" -> {
                        pair = PairState(PairForm(name = pair.form.name))
                        InboxService.start(this)
                        toast(getString(R.string.paired_done, prefs.hostName ?: addr))
                        stack.removeAll { it == Screen.Pair || it == Screen.Welcome }
                        model.refresh()
                    }
                    "rejected" -> pair = pair.copy(status = "error", message = getString(R.string.pair_rejected))
                    else -> pair = pair.copy(status = "error", message = getString(R.string.pair_timeout))
                }
            }
        }
    }

    // ---- devices ----

    private fun saveRemote(v: String) {
        val url = v.trim().trimEnd('/')
        if (url.isNotEmpty() && !Protocol.isHttpUrl(url)) return toast(getString(R.string.pair_fill_all))
        app.prefs.remoteUrl = url.ifEmpty { null }
        toast(getString(R.string.saved))
        model.refresh()
    }

    private fun signOut(d: DeviceItem) {
        dialog = DialogSpec.Confirm(getString(R.string.s_sign_out_confirm, d.name), getString(R.string.s_sign_out), danger = true) {
            val c = app.client
            work({ c.call("DELETE", "/api/devices/${d.id}") }, {
                app.local.store.auditAdd("Signed out ${d.name}", "the computer", "signed_out", d.name)
                model.loadDevices()
            })
        }
    }

    private fun confirmUnpair() {
        dialog = DialogSpec.Confirm(getString(R.string.s_unpair_confirm), getString(R.string.s_unpair_go), danger = true) {
                val c = app.client
                val prefs = app.prefs
                val me = prefs.deviceId
                val name = prefs.hostName ?: prefs.localUrl ?: ""
                App.io.execute {
                    // Tell the host first if it can be reached; the key is deleted here either way.
                    try { if (me != null) c.call("DELETE", "/api/devices/$me") } catch (_: Exception) {}
                    App.main.post {
                        InboxService.stop(this)
                        DeviceKey.delete()
                        prefs.forget()
                        c.forgetToken()
                        app.mirror.clear()
                        app.local.store.auditAdd("Unpaired from $name", "this phone", "unpaired", name)
                        model.refresh()
                    }
                }
        }
    }

    // ---- settings ----

    private fun choose(title: Int, labels: List<String>, current: Int, pick: (Int) -> Unit) {
        dialog = DialogSpec.Choice(getString(title), labels, current, pick)
    }

    fun showDialog(d: DialogSpec) {
        dialog = d
    }

    /** Copy a secret-bearing link (an invite): marked sensitive so it is not previewed where Android allows. */
    fun copyText(text: String) {
        val clip = ClipData.newPlainText("VARA", text)
        if (Build.VERSION.SDK_INT >= 33) {
            clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
        }
        (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(clip)
    }

    /** Hand a text file to another app: a copy in the cache's own folder, read-only for the app the person picks. */
    fun shareFile(name: String, text: String, type: String) = work({
        val dir = java.io.File(cacheDir, "shared").apply { deleteRecursively(); mkdirs() }
        java.io.File(dir, name.replace('/', '_').replace('\\', '_')).apply { writeText(text) }
    }, { f ->
        val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.updates", f)
        val i = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try { startActivity(Intent.createChooser(i, name)) } catch (_: Exception) { toast(getString(R.string.files_no_app)) }
    })

    fun copyPlain(text: String) {
        if (text.isEmpty()) return
        (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("VARA", text))
        if (Build.VERSION.SDK_INT < 33) toast(getString(R.string.copied)) // newer phones say it themselves
    }

    private fun clipboard(): String? = (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()?.takeIf { it.isNotEmpty() }

    fun shareText(text: String) {
        val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        try { startActivity(Intent.createChooser(i, null)) } catch (_: Exception) { toast(getString(R.string.files_no_app)) }
    }

    /** From the welcome screen: Arabic ⇄ English in one tap (Settings has the full choice, including the phone's). */
    private fun switchLanguage() {
        val shown = resources.configuration.locales[0].language
        app.prefs.language = if (shown == "ar") "en" else "ar"
        recreate()
    }

    /**
     * The limit choices: no limit, a few amounts, or any amount typed. [current] is a dollar amount, or a negative
     * number for no limit. Used for the default (Settings) and for one session (the chat's cost label).
     */
    fun pickLimit(title: Int, current: Double, set: (Double) -> Unit) {
        val values = listOf(Budget.NONE, 0.1, 0.25, 0.5, 1.0, 2.0, 5.0, 10.0)
        val labels = values.map { if (it < 0) getString(R.string.no_limit) else "$" + money(it) } + getString(R.string.budget_custom)
        val at = values.indexOfFirst { if (it < 0) current < 0 else it == current }.let { if (it >= 0) it else values.size }
        dialog = DialogSpec.Choice(getString(title), labels, at, { i ->
            if (i < values.size) set(values[i])
            else dialog = DialogSpec.Amount(getString(title), current.takeIf { it > 0 }) { set(it) }
        }, getString(R.string.budget_explain))
    }

    /** The agent changed a setting after a yes: the screen follows, as if it had been done by hand. */
    private fun settingChanged(key: String) {
        if (isFinishing || isDestroyed) return
        when (key) {
            "app.language" -> return recreate()
            "app.theme" -> applySystemBars()
            "app.updateMinutes" -> scheduleUpdateTicker()
            "app.updateChannel" -> { offer = null; apkFile = null; autoSuppressedTag = null; updates = updates.copy(offer = null, ready = false, error = null) }
        }
        model.touch()
    }

    private fun pickLanguage() {
        val codes = listOf("", "ar", "en")
        choose(R.string.s_language, listOf(getString(R.string.lang_system), getString(R.string.lang_ar), getString(R.string.lang_en)), codes.indexOf(app.prefs.language)) { i ->
            if (codes[i] != app.prefs.language) {
                app.prefs.language = codes[i]
                // Every text and the direction follow the new language.
                recreate()
            }
        }
    }

    private fun pickTheme() {
        val codes = listOf("system", "dark", "light")
        choose(R.string.set_theme, listOf(getString(R.string.theme_system), getString(R.string.theme_dark), getString(R.string.theme_light)), codes.indexOf(app.prefs.theme)) { i ->
            app.prefs.theme = codes[i]
            model.touch()
            applySystemBars()
        }
    }

    private fun pickBudget() {
        pickLimit(R.string.set_budget, app.prefs.budgetUsd) {
            app.prefs.budgetUsd = it
            model.touch()
        }
    }

    private fun setNotifications(on: Boolean) {
        app.prefs.notifications = on
        if (on) InboxService.start(this) else InboxService.stop(this)
        model.touch()
    }

    private fun openBattery() {
        try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: Exception) { startActivity(Intent(Settings.ACTION_SETTINGS)) }
    }

    private fun clearOffline() {
        model.mirror.clear()
        model.touch()
        model.refresh()
    }

    /** The status and navigation bars follow the app's theme, not only the phone's. */
    @Suppress("DEPRECATION")
    private fun applySystemBars() {
        val dark = when (app.prefs.theme) {
            "dark" -> true
            "light" -> false
            else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        }
        val bg = if (dark) 0xFF151617.toInt() else 0xFFFFFFFF.toInt()
        window.statusBarColor = bg
        window.navigationBarColor = bg
        if (Build.VERSION.SDK_INT >= 30) {
            val light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        } else {
            window.decorView.systemUiVisibility = if (dark) 0 else (android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR)
        }
    }

    private fun askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    companion object {
        const val EXTRA_OPEN = "open"
        const val EXTRA_UPDATES = "updates"
    }
}
