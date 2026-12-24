package io.github.lahkiri.vara.mobile

import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.lahkiri.vara.mobile.ui.DialogSpec
import io.github.lahkiri.vara.mobile.ui.Field
import io.github.lahkiri.vara.mobile.ui.HostAddActions
import io.github.lahkiri.vara.mobile.ui.HostAddMcpActions
import io.github.lahkiri.vara.mobile.ui.HostAddSkillActions
import io.github.lahkiri.vara.mobile.ui.HostAgentActions
import io.github.lahkiri.vara.mobile.ui.HostAgentState
import io.github.lahkiri.vara.mobile.ui.HostConnectorActions
import io.github.lahkiri.vara.mobile.ui.HostConnectorsActions
import io.github.lahkiri.vara.mobile.ui.HostConnectorsState
import io.github.lahkiri.vara.mobile.ui.HostGatewaysActions
import io.github.lahkiri.vara.mobile.ui.HostGatewaysState
import io.github.lahkiri.vara.mobile.ui.HostLoginUi
import io.github.lahkiri.vara.mobile.ui.HostMemoryActions
import io.github.lahkiri.vara.mobile.ui.HostMemoryState
import io.github.lahkiri.vara.mobile.ui.HostHubActions
import io.github.lahkiri.vara.mobile.ui.HostHubState
import io.github.lahkiri.vara.mobile.ui.HostAgentEditActions
import io.github.lahkiri.vara.mobile.ui.HostLimitsActions
import io.github.lahkiri.vara.mobile.ui.HostListActions
import io.github.lahkiri.vara.mobile.ui.HostModeEditActions
import io.github.lahkiri.vara.mobile.ui.HostOwnState
import io.github.lahkiri.vara.mobile.ui.HostPermissions
import io.github.lahkiri.vara.mobile.ui.HostPermissionsActions
import io.github.lahkiri.vara.mobile.ui.HostPermissionsState
import io.github.lahkiri.vara.mobile.ui.HostTrustActions
import io.github.lahkiri.vara.mobile.ui.HostTrustState
import io.github.lahkiri.vara.mobile.ui.HostLoginActions
import io.github.lahkiri.vara.mobile.ui.HostLoginState
import io.github.lahkiri.vara.mobile.ui.HostMcpActions
import io.github.lahkiri.vara.mobile.ui.HostMcpServerActions
import io.github.lahkiri.vara.mobile.ui.HostMcpState
import io.github.lahkiri.vara.mobile.ui.HostProposalActions
import io.github.lahkiri.vara.mobile.ui.HostProviderActions
import io.github.lahkiri.vara.mobile.ui.HostProvidersActions
import io.github.lahkiri.vara.mobile.ui.HostProvidersState
import io.github.lahkiri.vara.mobile.ui.HostGuestEditActions
import io.github.lahkiri.vara.mobile.ui.HostGuestEditState
import io.github.lahkiri.vara.mobile.ui.HostInviteActions
import io.github.lahkiri.vara.mobile.ui.HostInviteReadyActions
import io.github.lahkiri.vara.mobile.ui.HostInviteReadyState
import io.github.lahkiri.vara.mobile.ui.HostInviteState
import io.github.lahkiri.vara.mobile.ui.HostJobEditActions
import io.github.lahkiri.vara.mobile.ui.HostJobEditState
import io.github.lahkiri.vara.mobile.ui.HostJobLogActions
import io.github.lahkiri.vara.mobile.ui.HostJobLogState
import io.github.lahkiri.vara.mobile.ui.HostScheduleActions
import io.github.lahkiri.vara.mobile.ui.HostScheduleState
import io.github.lahkiri.vara.mobile.ui.HostTeamActions
import io.github.lahkiri.vara.mobile.ui.HostTeamState
import io.github.lahkiri.vara.mobile.ui.HostSkillActions
import io.github.lahkiri.vara.mobile.ui.HostSkillsActions
import io.github.lahkiri.vara.mobile.ui.HostSkillsState
import io.github.lahkiri.vara.mobile.ui.HostView
import io.github.lahkiri.vara.mobile.ui.ProviderRefusal
import io.github.lahkiri.vara.mobile.ui.HostWorkspaceEditActions
import io.github.lahkiri.vara.mobile.ui.HostWorkspaceEditState
import io.github.lahkiri.vara.mobile.ui.HostWorkspacesActions
import io.github.lahkiri.vara.mobile.ui.HostWorkspacesState

/** Where a host settings screen is: the hub, then one list, one thing, or adding one. */
sealed interface HostPage {
    data object Hub : HostPage
    data object Providers : HostPage
    data class Provider(val name: String) : HostPage
    data object AddProvider : HostPage
    data object Agent : HostPage
    data object Workspaces : HostPage
    data class WorkspaceEdit(val id: String?) : HostPage
    data object Team : HostPage
    data object InviteNew : HostPage
    data object Connections : HostPage
    data object Activity : HostPage
    data object InviteReady : HostPage
    data class GuestEdit(val id: String) : HostPage
    data object Schedule : HostPage
    data class JobEdit(val id: String?) : HostPage
    data class JobLog(val id: String) : HostPage
    data object Skills : HostPage
    data class Skill(val name: String) : HostPage
    data object AddSkill : HostPage
    data class Proposal(val id: String) : HostPage
    data object Mcp : HostPage
    data class McpServer(val name: String) : HostPage
    data object AddMcp : HostPage
    data class McpLogin(val name: String) : HostPage
    data object Memory : HostPage
    data object Connectors : HostPage
    data class Connector(val id: String) : HostPage
    data object Gateways : HostPage
    data object Trust : HostPage
    data object Permissions : HostPage
    data object Agents : HostPage
    data class AgentEdit(val name: String?) : HostPage
    data object Modes : HostPage
    data class ModeEdit(val name: String?) : HostPage
    data object Limits : HostPage
    data object About : HostPage
}

/** Kinds of refusal that come from the provider being added, not from the host. */
private val ASKED = setOf("key_refused", "wrong_provider", "wrong_address", "model_gone", "provider_down", "provider_silent", "declined", "unknown")

/**
 * The native settings of one VARA host (the computer or the phone's Linux). Holds what the screens show and makes
 * every change through [ManageApi]; the host checks each one. Errors are said in the person's language
 * ([problemOf]) and never lose the last good data.
 */
class HostSettings(private val act: MainActivity, val target: HostTarget, private val api: ManageApi, private val name: () -> String) {
    var providers by mutableStateOf<HostProviders?>(null)
        private set
    var cheap by mutableStateOf("")
        private set
    var agent by mutableStateOf<HostAgentSettings?>(null)
        private set
    var workspaces by mutableStateOf<List<HostWorkspace>?>(null)
        private set
    var team by mutableStateOf<HostTeam?>(null)
        private set
    /** A temporary link is being opened for the invite: how far it is, for the screen to say. Null: nothing is being opened. */
    var opening by mutableStateOf<HostWay?>(null)
        private set
    var createdInvite by mutableStateOf<HostCreatedInvite?>(null)
        private set
    var schedule by mutableStateOf<HostSchedule?>(null)
        private set
    var jobLog by mutableStateOf<String?>(null)
        private set
    var skills by mutableStateOf<List<HostSkill>?>(null)
        private set
    var proposals by mutableStateOf<List<HostProposal>>(emptyList())
        private set
    /** The raw file of the skill being read, by name; null while it loads. */
    var skillSource by mutableStateOf<Pair<String, String>?>(null)
        private set
    var mcp by mutableStateOf<HostMcp?>(null)
        private set
    /** The browser sign-in in progress, if any: which server, where to approve, and how it ended. */
    var loginServer by mutableStateOf<String?>(null)
        private set
    var loginStart by mutableStateOf<HostLoginStart?>(null)
        private set
    var loginState by mutableStateOf("none")
        private set
    private var loginPoll: Runnable? = null
    var connectors by mutableStateOf<List<HostConnector>?>(null)
        private set
    var gateways by mutableStateOf<HostGateways?>(null)
        private set
    var memory by mutableStateOf<HostMemory?>(null)
        private set
    /** A browser sign-in waiting for approval (one at a time, as on the host). */
    var login by mutableStateOf<HostLoginUi?>(null)
        private set
    private var loginGen = 0
    var permissions by mutableStateOf<HostPermissions?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<Said?>(null)
        private set
    /** Why the provider being added was refused, and whose key it was when that is known. */
    var refused by mutableStateOf<ProviderRefusal?>(null)
        private set

    val view: HostView get() = HostView(target, name())
    private val shownName: String get() = when (target) { HostTarget.LINUX -> act.getString(R.string.hs_linux_name); HostTarget.PHONE -> act.getString(R.string.place_phone); HostTarget.COMPUTER -> name() }

    fun problemOf(e: Throwable): Said {
        if (e is ReachFailed) return Problems.say(act, Problem(e.code, e.message))
        val f = manageFailure(e)
        return when (f.problem) {
            ManageProblem.OFF -> Said(act.getString(R.string.mg_off, shownName))
            ManageProblem.OLD_HOST -> Said(act.getString(R.string.mg_old, shownName))
            ManageProblem.DENIED -> Said(act.getString(R.string.mg_denied))
            ManageProblem.UNREACHABLE -> Said(act.getString(if (target == HostTarget.LINUX) R.string.mg_linux_down else R.string.err_unreachable))
            ManageProblem.REFUSED -> Problems.of(act, e)
        }
    }

    /** Why a browser sign-in did not finish. */
    private fun signInProblem(st: HostLoginStatus, otherwise: Int): Said =
        if (st.error.isBlank()) Said(act.getString(otherwise)) else Problems.say(act, Problem(st.code ?: "signin_again", st.error))

    /** One call to the host: busy while it runs, the error shown on the screen, [done] with the answer. */
    private fun <T> run(job: () -> T, done: (T) -> Unit = {}) {
        busy = true
        error = null
        App.io.execute {
            val r = runCatching(job)
            App.main.post {
                busy = false
                r.fold({ done(it); if (it is HostProviders) act.modelsChanged() }) { e -> error = problemOf(e) }
            }
        }
    }

    private fun applying(job: () -> HostProviders, toast: ((HostProviders) -> String?)? = null) = run(job) { p ->
        providers = p
        toast?.invoke(p)?.let(act::toast)
    }

    fun load() {
        if (target == HostTarget.PHONE) return run({ api.providers() }) { providers = it }
        run({ Triple(api.providers(), runCatching { api.agentSettings() }.getOrNull(), runCatching { api.cheapModel() }.getOrDefault("")) }) { (p, a, c) ->
            providers = p
            if (a != null) agent = a
            cheap = a?.cheapModel ?: c
        }
        // The hub's "proposed" mark: quietly, so an older host without proposals never errors the hub.
        App.io.execute {
            val r = runCatching { api.proposals() }.getOrNull() ?: return@execute
            App.main.post { proposals = r }
        }
    }

    /** The agent screen alone, so opening it never waits for the provider list. */
    fun loadAgent() = run({ api.agentSettings() }) { a ->
        agent = a
        cheap = a.cheapModel
    }

    /** One settings change: the host answers the whole new state, or refuses with its own message. */
    fun patchAgent(body: org.json.JSONObject) = run({ api.patchAgentSettings(body) }) { a ->
        agent = a
        cheap = a.cheapModel
        act.toast(act.getString(R.string.saved))
    }

    fun hubState() = HostHubState(view, providers?.activeModel?.ifBlank { null }, busy, error, proposals.size)
    fun providersState() = HostProvidersState(view, providers, cheap, busy, error, refused)

    fun hubActions(nav: (HostPage?) -> Unit) = HostHubActions(
        back = { nav(null) },
        models = { nav(HostPage.Providers) },
        agent = { loadAgent(); nav(HostPage.Agent) },
        retry = ::load,
        workspaces = { loadWorkspaces(); nav(HostPage.Workspaces) },
        team = { loadTeam(); nav(HostPage.Team) },
        schedule = { loadSchedule(); nav(HostPage.Schedule) },
        skills = { loadSkills(); nav(HostPage.Skills) },
        mcp = { loadMcp(); nav(HostPage.Mcp) },
        memory = { loadMemory(); nav(HostPage.Memory) },
        connectors = { loadConnectors(); nav(HostPage.Connectors) },
        connections = { loadConnections(); nav(HostPage.Connections) },
        activity = { loadActivity(); nav(HostPage.Activity) },
        gateways = { loadGateways(); nav(HostPage.Gateways) },
        trust = { loadTrust(); nav(HostPage.Trust) },
        permissions = { loadPermissions(); nav(HostPage.Permissions) },
        agents = { loadAgents(); nav(HostPage.Agents) },
        modes = { loadModes(); nav(HostPage.Modes) },
        limits = { loadLimits(); nav(HostPage.Limits) },
        about = { loadHealth(); nav(HostPage.About) },
    )

    // ---- your agents, your modes, the limit, the computer ----

    private var own by mutableStateOf(HostOwnState(view))
    fun ownState(): HostOwnState = own.copy(host = view, busy = busy, error = error)

    private fun loadAgents() = run({ api.agents() }) { own = own.copy(agents = it) }
    private fun loadModes() = run({ api.modes() }) { own = own.copy(modes = it) }
    private fun loadLimits() = run({ api.limits() }) { own = own.copy(limits = it) }
    private fun loadHealth() = run({ api.version() to api.health() }) { (v, h) -> own = own.copy(version = v, health = h) }

    fun agentsActions(nav: (HostPage?) -> Unit) = HostListActions({ nav(null) }, { error = null; nav(HostPage.AgentEdit(it)) }, ::loadAgents)
    fun agentEditActions(nav: (HostPage?) -> Unit) = HostAgentEditActions(
        { nav(null) }, { x -> run({ api.saveAgent(x) }) { own = own.copy(agents = it); act.toast(act.getString(R.string.saved)); nav(null) } },
        { n -> act.showDialog(DialogSpec.Confirm(act.getString(R.string.oa_delete_q, n), act.getString(R.string.oa_delete), true) { run({ api.deleteAgent(n) }) { own = own.copy(agents = it); nav(null) } }) },
    )
    fun modesActions(nav: (HostPage?) -> Unit) = HostListActions({ nav(null) }, { error = null; nav(HostPage.ModeEdit(it)) }, ::loadModes)
    fun modeEditActions(nav: (HostPage?) -> Unit) = HostModeEditActions(
        { nav(null) }, { m -> run({ api.saveMode(m) }) { own = own.copy(modes = it); act.toast(act.getString(R.string.saved)); nav(null) } },
        { n -> act.showDialog(DialogSpec.Confirm(act.getString(R.string.om_delete_q, n), act.getString(R.string.om_delete), true) { run({ api.deleteMode(n) }) { own = own.copy(modes = it); nav(null) } }) },
    )
    fun limitsActions(nav: (HostPage?) -> Unit) = HostLimitsActions({ nav(null) }, { b -> run({ api.patchCost(b) }) { own = own.copy(limits = it) } }, ::loadLimits)
    fun aboutActions(nav: (HostPage?) -> Unit) = HostListActions({ nav(null) }, {}, ::loadHealth)

    private fun loadPermissions() = run({ api.permissions() }) { permissions = it }

    fun permissionsState() = HostPermissionsState(view, permissions, busy, error)

    fun permissionsActions(nav: (HostPage?) -> Unit) = HostPermissionsActions(
        back = { nav(null) },
        preset = { p -> run({ api.setPreset(p) }) { permissions = it } },
        rule = { k, r -> run({ api.setRule(k, r) }) { permissions = it } },
        retry = ::loadPermissions,
    )

    fun agentState() = HostAgentState(view, agent, busy, error)

    fun agentActions(nav: (HostPage?) -> Unit) = HostAgentActions({ nav(null) }, ::patchAgent, ::loadAgent)

    fun providersActions(nav: (HostPage?) -> Unit) = HostProvidersActions({ nav(null) }, { nav(HostPage.Provider(it)) }, { error = null; refused = null; nav(HostPage.AddProvider) }, ::load)

    fun addActions(nav: (HostPage?) -> Unit) = HostAddActions(
        back = { nav(null) },
        add = { p, check -> addProvider(p, check, nav) },
        edited = { refused = null; error = null },
    )

    /** The provider is asked before it is kept ([check]); what works is in use at once, and the screen says with which model. */
    private fun addProvider(p: NewProvider, check: Boolean, nav: (HostPage?) -> Unit) {
        busy = true
        error = null
        refused = null
        App.io.execute {
            val r = runCatching { api.add(p, check) }
            App.main.post {
                busy = false
                r.onSuccess { now ->
                    providers = now
                    act.modelsChanged()
                    val label = now.providers.firstOrNull { it.name == p.name }?.label ?: p.name
                    val works = now.proven
                    act.toast(when {
                        works?.note != null -> Problems.say(act, Problem(works.note), label).title
                        works?.model != null -> act.getString(R.string.pr_works, label, works.model)
                        works != null -> act.getString(R.string.pr_works_pick, label)
                        else -> act.getString(R.string.pr_added, label)
                    })
                    nav(null)
                    nav(HostPage.Provider(p.name))
                }.onFailure { e ->
                    val (code, owner) = when (e) {
                        is HttpError -> e.code to e.provider
                        is io.github.lahkiri.vara.mobile.linux.LinuxLink.Refused -> e.code to e.provider
                        else -> null to null
                    }
                    val label = p.preset?.let { n -> providers?.presets?.firstOrNull { it.name == n }?.label } ?: p.name
                    if (code in ASKED) refused = ProviderRefusal(code!!, Problems.say(act, Problem(code, e.message), label), owner) else error = problemOf(e)
                }
            }
        }
    }

    fun providerActions(name: String, nav: (HostPage?) -> Unit): HostProviderActions {
        val label = providers?.providers?.firstOrNull { it.name == name }?.label ?: name
        return HostProviderActions(
            back = { nav(null) },
            saveKey = { k -> applying({ api.setKey(name, k) }) { act.getString(R.string.pr_key_saved, shownName) } },
            removeKey = {
                act.showDialog(DialogSpec.Confirm(act.getString(R.string.pr_key_remove_q, label, shownName), act.getString(R.string.pr_key_remove), true) {
                    applying({ api.deleteKey(name) }) { act.getString(R.string.pr_key_removed) }
                })
            },
            fetch = { applying({ api.refresh(name) }) { act.getString(R.string.pr_fetched, it.found ?: 0) } },
            testAll = { applying({ api.test(name, null) }) { act.getString(R.string.pr_tested) } },
            makeDefault = { applying({ api.activate(name, null) }) { act.getString(R.string.pr_now_default, it.activeModel) } },
            remove = {
                act.showDialog(DialogSpec.Confirm(act.getString(R.string.pr_remove_q, label, shownName), act.getString(R.string.pr_remove), true) {
                    run({ api.removeProvider(name) }) { providers = it; nav(null) }
                })
            },
            model = { m -> modelMenu(name, m) },
            addModel = {
                act.showDialog(DialogSpec.Fields(act.getString(R.string.pr_add_model), listOf(Field(act.getString(R.string.pr_model_id), placeholder = "vendor/model-name")), act.getString(R.string.pr_add_go), { v ->
                    applying({ api.addModel(name, v[0]) })
                }))
            },
            retry = ::load,
        )
    }

    /** Everything one model allows, in one list: the same actions as the browser's model row. */
    private fun modelMenu(provider: String, m: HostModel) {
        val isCheap = cheap.isNotBlank() && cheap == m.id
        val acts = mutableListOf<Pair<String, () -> Unit>>()
        if (!m.active) acts += act.getString(R.string.pr_use_main) to { applying({ api.activate(provider, m.id) }) { act.getString(R.string.pr_now_default, m.id) } }
        // The phone's light engine has one model per session; the cheaper one is for the full VARA.
        if (target != HostTarget.PHONE) acts += if (isCheap) act.getString(R.string.pr_cheap_clear) to { chooseCheap("") } else act.getString(R.string.pr_use_cheap) to { chooseCheap(m.id) }
        acts += act.getString(R.string.pr_test) to { applying({ api.test(provider, m.id) }) { p -> p.providers.firstOrNull { it.name == provider }?.models?.firstOrNull { it.id == m.id }?.let { act.getString(if (it.status == "ok") R.string.pr_test_ok else R.string.pr_test_failed, m.id) } } }
        if (m.thinkingLevels.isNotEmpty()) acts += act.getString(R.string.pr_set_thinking) to { pickThinking(provider, m) }
        acts += act.getString(R.string.pr_set_context) to { editContext(provider, m) }
        acts += act.getString(R.string.pr_set_price) to { editPrice(provider, m) }
        acts += act.getString(R.string.pr_remove_model) to {
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.pr_remove_model_q, m.id), act.getString(R.string.pr_remove_model), true) { applying({ api.removeModel(provider, m.id) }) })
        }
        act.showDialog(DialogSpec.Choice(m.id, acts.map { it.first }, -1, { i -> acts[i].second() }))
    }

    private fun chooseCheap(id: String) = run({ api.setCheapModel(id) }) { c ->
        cheap = c
        act.toast(if (c.isBlank()) act.getString(R.string.pr_cheap_cleared) else act.getString(R.string.pr_cheap_set, c))
    }

    private fun pickThinking(provider: String, m: HostModel) {
        val names = m.thinkingLevels.map { thinkingWord(act, it) }
        act.showDialog(DialogSpec.Choice(act.getString(R.string.pr_set_thinking), names, m.thinkingLevels.indexOf(m.thinking ?: ""), { i ->
            applying({ api.thinking(provider, m.id, m.thinkingLevels[i]) }) { act.getString(R.string.saved) }
        }))
    }

    /** Dollars per million tokens. Both empty: forgotten, and the cost is unknown again. */
    private fun editPrice(provider: String, m: HostModel) {
        fun word(v: Double?) = v?.let { java.math.BigDecimal.valueOf(it).stripTrailingZeros().toPlainString() }.orEmpty()
        act.showDialog(DialogSpec.Fields(
            act.getString(R.string.pr_set_price),
            listOf(
                Field(act.getString(R.string.pr_price_in), initial = word(m.price?.first), required = false, decimal = true),
                Field(act.getString(R.string.pr_price_out), initial = word(m.price?.second), required = false, decimal = true),
            ),
            act.getString(R.string.save),
            { v ->
                val (a, b) = v.map { it.trim().replace(',', '.').toDoubleOrNull() }
                if ((a == null) != (b == null)) act.toast(act.getString(R.string.pr_price_both))
                else applying({ api.price(provider, m.id, if (a == null || b == null) null else a to b) }) { act.getString(R.string.saved) }
            },
            body = act.getString(R.string.pr_price_help),
        ))
    }

    private fun editContext(provider: String, m: HostModel) {
        val manual = m.contextOrigin == "manual"
        act.showDialog(DialogSpec.Fields(
            act.getString(R.string.pr_set_context),
            listOf(
                Field(act.getString(R.string.pr_ctx_window), initial = if (manual) m.contextTokens?.toString().orEmpty() else "", required = false, number = true, placeholder = m.contextTokens?.toString()),
                Field(act.getString(R.string.pr_ctx_out), initial = m.maxOutputTokens?.toString().orEmpty(), required = false, number = true),
            ),
            act.getString(R.string.save),
            { v -> applying({ api.context(provider, m.id, v[0].toLongOrNull(), v[1].toLongOrNull()) }) { act.getString(R.string.saved) } },
            body = act.getString(R.string.pr_ctx_help),
        ))
    }

    /* ---------------- workspaces ---------------- */

    fun loadWorkspaces() = run({ api.workspaces() }) { workspaces = it }

    fun workspacesState() = HostWorkspacesState(view, workspaces, busy, error)
    fun workspacesActions(nav: (HostPage?) -> Unit) = HostWorkspacesActions(
        { nav(null) }, { id -> error = null; nav(HostPage.WorkspaceEdit(id)) }, ::loadWorkspaces,
    )

    fun workspaceEditState(id: String?) = HostWorkspaceEditState(
        view, workspaces?.firstOrNull { it.id == id }, id == null, busy, error,
    )

    fun workspaceEditActions(id: String?, nav: (HostPage?) -> Unit) = HostWorkspaceEditActions(
        back = { nav(null) },
        save = { n, ins, folder ->
            run({ if (id == null) api.createWorkspace(n, ins, folder) else api.updateWorkspace(id, n, ins, folder); api.workspaces() }) {
                workspaces = it; act.toast(act.getString(R.string.ws_saved)); nav(null)
            }
        },
        delete = {
            val w = workspaces?.firstOrNull { it.id == id }
            if (id != null && w != null) act.showDialog(DialogSpec.Confirm(act.getString(R.string.ws_delete_q, w.name), act.getString(R.string.ws_delete), true) {
                run({ api.deleteWorkspace(id); api.workspaces() }) { workspaces = it; act.toast(act.getString(R.string.ws_deleted)); nav(null) }
            })
        },
        retry = ::loadWorkspaces,
    )

    /* ---------------- connections, standing rules, and the record ---------------- */

    private var connections by mutableStateOf<List<HostConnection>?>(null)
    private var sharing by mutableStateOf<HostSharing?>(null)
    private var audit by mutableStateOf<List<HostAuditLine>?>(null)
    private var auditWhole by mutableStateOf<Boolean?>(null)

    fun loadConnections() = run({ api.connections() to runCatching { api.sharing() }.getOrNull() }) { (c, r) -> connections = c; sharing = r }
    fun connectionsState() = io.github.lahkiri.vara.mobile.ui.HostConnectionsState(view, connections, sharing, busy, error)
    fun connectionsActions(nav: (HostPage?) -> Unit) = io.github.lahkiri.vara.mobile.ui.HostConnectionsActions(
        back = { nav(null) }, retry = ::loadConnections,
        rule = { id, verb, answer -> run({ api.connectionRule(id, verb, answer) }) { connections = it } },
        place = { repo, access -> run({ api.githubOpen(repo, access); api.connections() }) { connections = it } },
        matter = { m, answer -> run({ api.sharingMatter(m, answer) }) { sharing = it } },
        cut = { c ->
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.cx_cut_q, c.name) + "\n\n" + act.getString(if (c.id == "github") R.string.cx_cut_github else R.string.cx_cut_help), act.getString(R.string.cx_cut), true) {
                run({ api.disconnect(c.id) }) { (ended, rows) -> connections = rows; act.toast(act.getString(if (ended == "unsure") R.string.cx_cut_unsure else R.string.cx_cut_done, c.name)) }
            })
        },
        tools = { loadConnectors(); nav(HostPage.Connectors) },
    )

    fun loadActivity() = run({ api.audit(null) to runCatching { api.auditWhole() }.getOrNull() }) { (l, w) -> audit = l; auditWhole = w }
    fun activityState() = io.github.lahkiri.vara.mobile.ui.HostActivityState(view, audit, auditWhole, busy, error)
    fun activityActions(nav: (HostPage?) -> Unit) = io.github.lahkiri.vara.mobile.ui.HostActivityActions(
        back = { nav(null) }, retry = ::loadActivity, older = { run({ api.audit(audit?.lastOrNull()?.seq) }) { audit = audit.orEmpty() + it } },
    )

    /* ---------------- team and guests ---------------- */

    fun loadTeam() = run({ api.team() }) { team = it }

    /** The same, unseen: someone who joins appears without a tap, and a missed answer changes nothing on the screen. */
    fun refreshTeam() {
        if (busy) return
        App.io.execute {
            val t = runCatching { api.team() }.getOrNull() ?: return@execute
            App.main.post { if (!busy) team = t }
        }
    }

    fun teamState() = HostTeamState(view, team, busy, error)
    fun teamActions(nav: (HostPage?) -> Unit) = HostTeamActions(
        back = { nav(null) },
        create = { error = null; nav(HostPage.InviteNew) },
        edit = { g -> error = null; nav(HostPage.GuestEdit(g.id)) },
        revokeGuest = { g ->
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.tm_revoke_guest_q, g.name), act.getString(R.string.tm_revoke), true) {
                run({ api.revokeGuest(g.id); api.team() }) { team = it; act.toast(act.getString(R.string.tm_revoked)) }
            })
        },
        closeWay = { w -> run({ api.closeReach(w); api.team() }) { team = it } },
        revokeInvite = { i ->
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.tm_revoke_invite_q), act.getString(R.string.tm_revoke), true) {
                run({ api.revokeInvite(i.id); api.team() }) { team = it; act.toast(act.getString(R.string.tm_invite_revoked)) }
            })
        },
        retry = ::loadTeam,
    )

    fun inviteState() = HostInviteState(view, team, busy, error, opening)
    fun inviteActions(nav: (HostPage?) -> Unit) = HostInviteActions(
        back = { nav(null) },
        create = { preset, label, hours, uses, grant, where ->
            // The way in first, then the invite: a link is never handed out for an address that does not answer.
            opening = if (where == "public" && team?.reach?.anywhere?.on != true) HostWay("opening") else null
            run({
                try {
                    val address = if (where == "lan" && target == HostTarget.LINUX) LanAddress.now() ?: throw ReachFailed("", "no_network") else null
                    val open = where?.let { api.openReach(it, hours * 60, address, { step -> App.main.post { opening = step.anywhere } }) }
                    api.createInvite(preset, label, hours * 60, uses, grantOverrides(presetGrant(preset), grant), where)
                        .copy(checked = open?.anywhere?.let { it.checked || it.fixed } == true, slow = open?.anywhere?.slow == true)
                } finally {
                    App.main.post { opening = null }
                }
            }) { created ->
                createdInvite = created
                nav(HostPage.InviteReady)
                // The new invite joins the open list behind this screen; the link itself stays here.
                run({ api.team() }) { team = it }
            }
        },
        retry = ::loadTeam,
    )

    fun inviteReadyState() = HostInviteReadyState(view, createdInvite, busy, error)
    fun inviteReadyActions(nav: (HostPage?) -> Unit) = HostInviteReadyActions(
        // Back past the form as well: the invite is made, there is nothing to redo there.
        back = { nav(null); nav(null) },
        copy = { link -> act.copyText(link); act.toast(act.getString(R.string.tm_copied)) },
        share = { link -> act.shareText(link) },
    )

    fun guestEditState(id: String) = HostGuestEditState(
        view, team?.guests?.firstOrNull { it.id == id }, team?.models.orEmpty(), team?.currentModel.orEmpty(), busy, error,
    )

    fun guestEditActions(id: String, nav: (HostPage?) -> Unit) = HostGuestEditActions(
        back = { nav(null) },
        save = { grant ->
            run({ api.updateGuest(id, grant); api.team() }) { team = it; act.toast(act.getString(R.string.tm_guest_saved)); nav(null) }
        },
        retry = ::loadTeam,
    )

    /* ---------------- scheduling ---------------- */

    fun loadSchedule() = run({ api.schedule() }) { schedule = it }

    fun scheduleState() = HostScheduleState(view, schedule, busy, error)
    fun scheduleActions(nav: (HostPage?) -> Unit) = HostScheduleActions(
        back = { nav(null) },
        patch = { body -> run({ api.patchSchedule(body) }) { schedule = it; act.toast(act.getString(R.string.saved)) } },
        add = { error = null; nav(HostPage.JobEdit(null)) },
        edit = { j -> error = null; nav(HostPage.JobEdit(j.id)) },
        run = { j ->
            val go = { run({ api.runJob(j.id) }) { schedule = it; act.toast(act.getString(R.string.sc_run_started)) } }
            if (j.mode == "build") act.showDialog(DialogSpec.Confirm(act.getString(R.string.sc_run_build_q, j.name, shownName), act.getString(R.string.sc_run_now), true) { go() })
            else go()
        },
        pause = { j, paused ->
            run({ api.updateJob(j.id, org.json.JSONObject().put("paused", paused)) }) { schedule = it }
        },
        log = { j -> jobLog = null; error = null; loadJobLog(j.id); nav(HostPage.JobLog(j.id)) },
        remove = { j ->
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.sc_remove_q, j.name), act.getString(R.string.sc_remove), true) {
                run({ api.removeJob(j.id) }) { schedule = it; act.toast(act.getString(R.string.sc_removed)) }
            })
        },
        retry = ::loadSchedule,
    )

    fun jobEditState(id: String?) = HostJobEditState(
        view, schedule?.jobs?.firstOrNull { it.id == id }, id == null, busy, error,
    )

    fun jobEditActions(id: String?, nav: (HostPage?) -> Unit) = HostJobEditActions(
        back = { nav(null) },
        save = { n, spec, prompt, cwd, mode ->
            val job: () -> HostSchedule = if (id == null) {
                { api.addJob(n, spec, prompt, cwd, mode) }
            } else {
                {
                    api.updateJob(
                        id,
                        org.json.JSONObject().put("name", n).put("spec", spec).put("prompt", prompt).put("cwd", cwd).put("mode", mode),
                    )
                }
            }
            run(job) { schedule = it; act.toast(act.getString(R.string.sc_saved)); nav(null) }
        },
        retry = ::loadSchedule,
    )

    fun loadJobLog(id: String) = run({ api.jobLog(id) }) { jobLog = it }

    fun jobLogState(id: String) = HostJobLogState(
        view, schedule?.jobs?.firstOrNull { it.id == id }, jobLog, busy, error,
    )

    fun jobLogActions(id: String, nav: (HostPage?) -> Unit) = HostJobLogActions({ nav(null) }, { loadJobLog(id) })
    /* ---------------- skills and proposals ---------------- */

    fun skillsState() = HostSkillsState(view, skills, proposals, busy, error)

    /** The skills and what the agent proposed, together: one screen shows both. */
    fun loadSkills() = run({ api.skills() to runCatching { api.proposals() }.getOrNull() }) { (s, p) ->
        skills = s
        if (p != null) proposals = p
    }

    private fun applyingSkills(job: () -> List<HostSkill>, toast: (() -> String?)? = null) = run(job) { s ->
        skills = s
        toast?.invoke()?.let(act::toast)
    }

    fun skillsActions(nav: (HostPage?) -> Unit) = HostSkillsActions(
        back = { nav(null) },
        open = { openSkill(it); nav(HostPage.Skill(it)) },
        openProposal = { nav(HostPage.Proposal(it)) },
        add = { error = null; nav(HostPage.AddSkill) },
        setEnabled = { name, on -> applyingSkills({ api.setSkillEnabled(name, on) }) },
        retry = ::loadSkills,
    )

    /** The raw file for the editor. If the host cannot give it, the error shows and Retry asks again — the body alone is never offered for saving, since it has no front matter. */
    private fun openSkill(name: String) {
        skillSource = null
        run({ api.skillSource(name) }) { skillSource = name to it }
    }

    fun skillActions(name: String, nav: (HostPage?) -> Unit) = HostSkillActions(
        back = { nav(null) },
        save = { content ->
            applyingSkills({ api.saveSkill(name, content) }) { act.getString(R.string.sk_saved) }
            // The editor compares against the file as saved, so a second save is not offered for the same text.
            skillSource = name to content
        },
        setEnabled = { on -> applyingSkills({ api.setSkillEnabled(name, on) }) },
        retry = { loadSkills(); openSkill(name) },
    )

    fun addSkillActions(nav: (HostPage?) -> Unit) = HostAddSkillActions(
        back = { nav(null) },
        create = { name, scope ->
            run({ api.createSkill(name, scope) }) { s ->
                skills = s
                act.toast(act.getString(R.string.sk_created))
                nav(null)
                openSkill(name)
                nav(HostPage.Skill(name))
            }
        },
    )

    fun proposalActions(id: String, nav: (HostPage?) -> Unit): HostProposalActions {
        val p = proposals.firstOrNull { it.id == id }
        val name = p?.name ?: id
        return HostProposalActions(
            back = { nav(null) },
            approve = {
                val q = if (p != null && p.replaces != "none") {
                    act.getString(R.string.sk_install_replaces_q, name, shownName, sourceName(p.replaces))
                } else {
                    act.getString(R.string.sk_install_q, name, shownName)
                }
                act.showDialog(DialogSpec.Confirm(q, act.getString(R.string.sk_approve), false) {
                    run({ api.approveProposal(id) }) { rest ->
                        proposals = rest
                        act.toast(act.getString(R.string.sk_installed))
                        nav(null)
                        loadSkills()
                    }
                })
            },
            reject = {
                act.showDialog(DialogSpec.Confirm(act.getString(R.string.sk_reject_q, name), act.getString(R.string.sk_reject), true) {
                    run({ api.rejectProposal(id) }) { rest ->
                        proposals = rest
                        act.toast(act.getString(R.string.sk_rejected))
                        nav(null)
                    }
                })
            },
            retry = ::loadSkills,
        )
    }

    private fun sourceName(source: String): String = act.getString(
        when (source) {
            "builtin" -> R.string.sk_src_builtin
            "project" -> R.string.sk_src_project
            else -> R.string.sk_src_user
        },
    )

    /* ---------------- MCP servers ---------------- */

    fun mcpState() = HostMcpState(view, mcp, busy, error)

    fun loadMcp() = run({ api.mcp() }) { mcp = it }

    private fun applyingMcp(job: () -> HostMcp, toast: (() -> String?)? = null) = run(job) { m ->
        mcp = m
        toast?.invoke()?.let(act::toast)
    }

    fun mcpActions(nav: (HostPage?) -> Unit) = HostMcpActions(
        back = { nav(null) },
        open = { nav(HostPage.McpServer(it)) },
        add = { error = null; nav(HostPage.AddMcp) },
        setEnabled = { name, on -> applyingMcp({ api.setMcpEnabled(name, on) }) },
        enterKey = { srv -> nav(HostPage.McpServer(srv.name)) },
        signIn = { name -> beginLogin(name); nav(HostPage.McpLogin(name)) },
        retry = ::loadMcp,
    )

    fun mcpServerActions(name: String, nav: (HostPage?) -> Unit) = HostMcpServerActions(
        back = { nav(null) },
        setEnabled = { on -> applyingMcp({ api.setMcpEnabled(name, on) }) },
        edit = { input -> applyingMcp({ api.editMcp(name, input) }) { act.getString(R.string.mc_edited) } },
        saveKey = { header, key -> applyingMcp({ api.putMcpKey(name, header, key) }) { act.getString(R.string.mc_key_saved) } },
        signIn = { beginLogin(name); nav(HostPage.McpLogin(name)) },
        signOut = { applyingMcp({ api.logoutMcp(name) }) { act.getString(R.string.mc_signed_out) } },
        reconnect = { applyingMcp({ api.reconnectMcp(name) }) },
        remove = {
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.mc_remove_q, name, shownName), act.getString(R.string.mc_remove), true) {
                run({ api.removeMcp(name) }) { m ->
                    mcp = m
                    act.toast(act.getString(R.string.mc_removed, name))
                    nav(null)
                }
            })
        },
        retry = ::loadMcp,
    )

    fun addMcpActions(nav: (HostPage?) -> Unit) = HostAddMcpActions(
        back = { nav(null) },
        preset = { p ->
            run({ api.addMcpPreset(p.name) }) { m ->
                mcp = m
                act.toast(act.getString(R.string.mc_added))
                nav(null)
                nav(HostPage.McpServer(p.name))
            }
        },
        custom = { name, input, auth, header, key ->
            run({ api.addMcp(name, input, auth, header, key) }) { m ->
                mcp = m
                act.toast(act.getString(R.string.mc_added))
                nav(null)
                if (auth == "oauth") {
                    beginLogin(name)
                    nav(HostPage.McpLogin(name))
                } else {
                    nav(HostPage.McpServer(name))
                }
            }
        },
    )

    /* ---------------- browser sign-in ---------------- */

    /** A fresh sign-in screen for [name]: nothing started yet, the button starts it. */
    private fun beginLogin(name: String) {
        stopLoginPoll()
        loginServer = name
        loginStart = null
        loginState = "none"
        error = null
    }

    fun loginState(name: String) = HostLoginState(view, name, if (loginServer == name) loginStart else null, loginState, busy, error)

    fun loginActions(name: String, nav: (HostPage?) -> Unit) = HostLoginActions(
        back = { cancelLogin(name); nav(null) },
        start = { startLogin(name, nav) },
        submitCode = { pasted ->
            run({ api.submitMcpLoginCode(name, pasted) }) { st ->
                loginState = st.state
                if (st.state == "done") finishLogin(name, nav) else pollLogin(name, nav)
            }
        },
        cancel = { cancelLogin(name); nav(null) },
    )

    private fun startLogin(name: String, nav: (HostPage?) -> Unit) {
        run({ api.startMcpLogin(name) }) { start ->
            loginServer = name
            loginStart = start
            loginState = "pending"
            // The service's own page, in this phone's browser; the host waits for the answer.
            runCatching { act.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(start.authUrl))) }
                .onFailure { act.toast(act.getString(R.string.mc_no_browser)) }
            pollLogin(name, nav)
        }
    }

    /** Ask the host how the sign-in is going, every 1.5 s, until it is done or failed; [nav] leaves the screen. */
    private fun pollLogin(name: String, nav: ((HostPage?) -> Unit)?) {
        stopLoginPoll()
        val again = object : Runnable {
            override fun run() {
                if (loginServer != name || loginState != "pending") return
                App.io.execute {
                    val st = runCatching { api.mcpLoginStatus(name) }.getOrNull()
                    App.main.post {
                        if (loginServer != name || loginState != "pending") return@post
                        when (st?.state) {
                            "done" -> finishLogin(name, nav)
                            "error" -> {
                                loginState = "error"
                                error = signInProblem(st, R.string.err_generic)
                            }
                            else -> {
                                loginPoll = this
                                App.main.postDelayed(this, 1500)
                            }
                        }
                    }
                }
            }
        }
        loginPoll = again
        App.main.postDelayed(again, 1500)
    }

    private fun finishLogin(name: String, nav: ((HostPage?) -> Unit)?) {
        stopLoginPoll()
        loginState = "done"
        loginStart = null
        act.toast(act.getString(R.string.mc_signin_done, name))
        loadMcp()
        nav?.invoke(null)
    }

    /** Leaving the sign-in screen any other way (the system back): stop asking, and tell the host to forget it. */
    fun leaveLogin(name: String) = cancelLogin(name)

    private fun cancelLogin(name: String) {
        stopLoginPoll()
        if (loginState == "pending") {
            App.io.execute { runCatching { api.cancelMcpLogin(name) } }
        }
        loginState = "none"
        loginStart = null
    }

    private fun stopLoginPoll() {
        loginPoll?.let { App.main.removeCallbacks(it) }
        loginPoll = null
    }
    /* ---------------- connectors ---------------- */

    fun loadConnectors() = run({ api.connectors() }) { connectors = it }

    fun connectorsState() = HostConnectorsState(view, connectors, busy, error, login)

    fun connectorsActions(nav: (HostPage?) -> Unit) = HostConnectorsActions({ nav(null) }, { nav(HostPage.Connector(it)) }, ::loadConnectors)

    private fun applyingConnectors(job: () -> List<HostConnector>, toast: Int? = null) = run(job) { rows ->
        connectors = rows
        toast?.let { act.toast(act.getString(it)) }
    }

    fun connectorActions(id: String, nav: (HostPage?) -> Unit): HostConnectorActions {
        val name = connectors?.firstOrNull { it.id == id }?.name ?: id
        return HostConnectorActions(
            back = { if (login?.connectorId == id) cancelConnectorLogin(id); nav(null) },
            connect = { secrets -> applyingConnectors({ api.addConnector(id, secrets) }, R.string.cn_connected) },
            replaceKeys = { secrets -> applyingConnectors({ api.connectorSecrets(id, secrets) }, R.string.cn_key_saved) },
            setEnabled = { on -> applyingConnectors({ api.setConnectorEnabled(id, on) }) },
            remove = {
                act.showDialog(DialogSpec.Confirm(act.getString(R.string.cn_remove_q, name, shownName), act.getString(R.string.cn_remove), true) {
                    run({ api.removeConnector(id) }) { connectors = it; nav(null) }
                })
            },
            signIn = { startLogin(id) },
            openSignIn = { login?.let { openInBrowser(it.authUrl) } },
            submitPasted = { pasted -> submitLoginCode(id, pasted) },
            cancelSignIn = { cancelConnectorLogin(id) },
            signOut = {
                act.showDialog(DialogSpec.Confirm(act.getString(R.string.cn_signout_q), act.getString(R.string.cn_signout), false) {
                    applyingConnectors({ api.logoutConnector(id) }, R.string.cn_signedout)
                })
            },
            retry = ::loadConnectors,
        )
    }

    private fun openInBrowser(url: String) {
        try {
            act.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            act.toast(act.getString(R.string.cn_no_browser))
        }
    }

    /**
     * Browser sign-in (OAuth), the same flow as the browser page: the host starts it, this phone opens the
     * service's page, and the screen waits — polling the host, or finishing from the address the person pastes
     * when the browser landed somewhere the host cannot see. No token ever reaches the app.
     */
    private fun startLogin(id: String) = run({ api.startLogin(id) }) { start ->
        login = HostLoginUi(id, start.authUrl, start.redirectUri)
        openInBrowser(start.authUrl)
        pollLogin(id, ++loginGen)
    }

    private fun pollLogin(id: String, gen: Int) {
        App.main.postDelayed({
            if (gen != loginGen || login?.connectorId != id) return@postDelayed
            App.io.execute {
                val r = runCatching { api.loginStatus(id) }
                App.main.post {
                    if (gen != loginGen || login?.connectorId != id) return@post
                    val st = r.getOrNull()
                    when (st?.state) {
                        "done" -> finishLogin()
                        "error" -> login = login?.copy(error = signInProblem(st, R.string.cn_signin_failed))
                        "none" -> login = null
                        else -> pollLogin(id, gen)
                    }
                }
            }
        }, 1500)
    }

    private fun finishLogin() {
        loginGen++
        login = null
        applyingConnectors({ api.connectors() }, R.string.cn_signedin_done)
    }

    private fun submitLoginCode(id: String, pasted: String) = run({ api.loginCode(id, pasted) }) { st ->
        // "pending": the host is still finishing; the poll above notices "done".
        if (st.state == "error") login = login?.copy(error = signInProblem(st, R.string.cn_signin_failed))
        else if (st.state == "done") finishLogin()
    }

    private fun cancelConnectorLogin(id: String) {
        loginGen++
        login = null
        App.io.execute { runCatching { api.cancelLogin(id) } }
    }

    /* ---------------- messaging gateways ---------------- */

    fun loadGateways() = run({ api.gateways() }) { gateways = it }

    fun gatewaysState() = HostGatewaysState(view, gateways, busy, error)

    private fun applyingGateways(job: () -> HostGateways, toast: Int? = null) = run(job) { g ->
        gateways = g
        toast?.let { act.toast(act.getString(it)) }
    }

    fun gatewaysActions(nav: (HostPage?) -> Unit) = HostGatewaysActions(
        back = { nav(null) },
        saveSecrets = { id, secrets -> applyingGateways({ api.gatewaySecrets(id, secrets) }, R.string.gw_saved) },
        setEnabled = { id, on -> applyingGateways({ api.gatewayEnable(id, on) }) },
        pair = { id -> applyingGateways({ api.gatewayPair(id) }) },
        unpair = { id -> applyingGateways({ api.gatewayUnpair(id) }, R.string.gw_unpaired) },
        remove = { g ->
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.gw_remove_q, g.name), act.getString(R.string.gw_remove), true) {
                applyingGateways({ api.gatewayForget(g.id) }, R.string.gw_removed)
            })
        },
        retry = ::loadGateways,
    )

    /* ---------------- memory ---------------- */

    fun loadMemory() = run({ api.memory() }) { memory = it }

    fun memoryState() = HostMemoryState(view, memory, busy, error)

    private fun applyingMemory(job: () -> HostMemory, toast: Boolean = true) = run(job) { m ->
        memory = m
        if (toast) act.toast(act.getString(R.string.saved))
    }

    fun memoryActions(nav: (HostPage?) -> Unit) = HostMemoryActions(
        back = { nav(null) },
        setEnabled = { on -> applyingMemory({ api.setMemoryEnabled(on) }) },
        setAgentWrites = { v -> applyingMemory({ api.setMemoryAgentWrites(v) }) },
        setMaxTokens = { n -> applyingMemory({ api.setMemoryMaxTokens(n) }) },
        saveNotes = { scope, notes -> applyingMemory({ api.saveMemoryNotes(scope, notes) }) },
        retry = ::loadMemory,
    )

    /* ---------------- what the owner allowed for good ---------------- */

    var folders by mutableStateOf<List<HostTrustedFolder>?>(null)
        private set
    /** null: not read yet, or a host too old to list them. */
    var rules by mutableStateOf<List<RememberedRule>?>(null)
        private set

    fun loadTrust() = run({ api.trustedFolders() to runCatching { api.approvalRules() }.getOrNull() }) { (f, r) -> folders = f; rules = r }
    fun trustState() = HostTrustState(view, folders, rules, busy, error)

    fun trustActions(nav: (HostPage?) -> Unit) = HostTrustActions(
        back = { nav(null) },
        retry = ::loadTrust,
        forgetFolder = { f ->
            act.showDialog(DialogSpec.Confirm(act.getString(R.string.tf_forget_q, f.path), act.getString(R.string.tf_forget), true) {
                run({ api.forgetFolder(f.path) }) { folders = it; act.toast(act.getString(R.string.tf_forgotten)) }
            })
        },
        forgetRule = { r -> run({ api.forgetRule(r.id) }) { rules = it; act.toast(act.getString(R.string.rr_forgotten)) } },
    )
}
