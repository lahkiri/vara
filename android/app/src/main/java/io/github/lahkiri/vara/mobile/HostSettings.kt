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
import io.github.lahkiri.vara.mobile.ui.HostHubActions
import io.github.lahkiri.vara.mobile.ui.HostHubState
import io.github.lahkiri.vara.mobile.ui.HostLoginActions
import io.github.lahkiri.vara.mobile.ui.HostLoginState
import io.github.lahkiri.vara.mobile.ui.HostMcpActions
import io.github.lahkiri.vara.mobile.ui.HostMcpServerActions
import io.github.lahkiri.vara.mobile.ui.HostMcpState
import io.github.lahkiri.vara.mobile.ui.HostProposalActions
import io.github.lahkiri.vara.mobile.ui.HostProviderActions
import io.github.lahkiri.vara.mobile.ui.HostProvidersActions
import io.github.lahkiri.vara.mobile.ui.HostProvidersState
import io.github.lahkiri.vara.mobile.ui.HostSkillActions
import io.github.lahkiri.vara.mobile.ui.HostSkillsActions
import io.github.lahkiri.vara.mobile.ui.HostSkillsState
import io.github.lahkiri.vara.mobile.ui.HostView

/** Where a host settings screen is: the hub, then one list, one thing, or adding one. */
sealed interface HostPage {
    data object Hub : HostPage
    data object Providers : HostPage
    data class Provider(val name: String) : HostPage
    data object AddProvider : HostPage
    data object Agent : HostPage
    data object Skills : HostPage
    data class Skill(val name: String) : HostPage
    data object AddSkill : HostPage
    data class Proposal(val id: String) : HostPage
    data object Mcp : HostPage
    data class McpServer(val name: String) : HostPage
    data object AddMcp : HostPage
    data class McpLogin(val name: String) : HostPage
}

/**
 * The native settings of one VARA host (the computer or the phone's Linux). Holds what the screens show and makes
 * every change through [ManageApi]; the host checks each one. Errors are said in the person's language
 * ([problemText]) and never lose the last good data.
 */
class HostSettings(private val act: MainActivity, val target: HostTarget, private val api: ManageApi, private val name: () -> String) {
    var providers by mutableStateOf<HostProviders?>(null)
        private set
    var cheap by mutableStateOf("")
        private set
    var agent by mutableStateOf<HostAgentSettings?>(null)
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
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    val view: HostView get() = HostView(target, name())
    private val shownName: String get() = if (target == HostTarget.LINUX) act.getString(R.string.hs_linux_name) else name()

    fun problemText(e: Throwable): String {
        val f = manageFailure(e)
        return when (f.problem) {
            ManageProblem.OFF -> act.getString(R.string.mg_off, shownName)
            ManageProblem.OLD_HOST -> act.getString(R.string.mg_old, shownName)
            ManageProblem.DENIED -> act.getString(R.string.mg_denied)
            ManageProblem.UNREACHABLE -> act.getString(if (target == HostTarget.LINUX) R.string.mg_linux_down else R.string.err_unreachable)
            ManageProblem.REFUSED -> f.message ?: act.getString(R.string.err_generic)
        }
    }

    /** One call to the host: busy while it runs, the error shown on the screen, [done] with the answer. */
    private fun <T> run(job: () -> T, done: (T) -> Unit = {}) {
        busy = true
        error = null
        App.io.execute {
            val r = runCatching(job)
            App.main.post {
                busy = false
                r.fold(done) { e -> error = problemText(e) }
            }
        }
    }

    private fun applying(job: () -> HostProviders, toast: ((HostProviders) -> String?)? = null) = run(job) { p ->
        providers = p
        toast?.invoke(p)?.let(act::toast)
    }

    fun load() {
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
    fun providersState() = HostProvidersState(view, providers, cheap, busy, error)

    fun hubActions(nav: (HostPage?) -> Unit) = HostHubActions(
        { nav(null) },
        { nav(HostPage.Providers) },
        { loadAgent(); nav(HostPage.Agent) },
        { loadSkills(); nav(HostPage.Skills) },
        { loadMcp(); nav(HostPage.Mcp) },
        ::load,
    )

    fun agentState() = HostAgentState(view, agent, busy, error)

    fun agentActions(nav: (HostPage?) -> Unit) = HostAgentActions({ nav(null) }, ::patchAgent, ::loadAgent)

    fun providersActions(nav: (HostPage?) -> Unit) = HostProvidersActions({ nav(null) }, { nav(HostPage.Provider(it)) }, { error = null; nav(HostPage.AddProvider) }, ::load)

    fun addActions(nav: (HostPage?) -> Unit) = HostAddActions(
        back = { nav(null) },
        preset = { p, key -> run({ api.addPreset(p.name, key) }) { providers = it; act.toast(act.getString(R.string.pr_added, p.label)); nav(null); nav(HostPage.Provider(p.name)) } },
        custom = { n, type, base, keyless, key -> run({ api.addCustom(n, type, base, keyless, key) }) { providers = it; act.toast(act.getString(R.string.pr_added, n)); nav(null); nav(HostPage.Provider(n)) } },
    )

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
        acts += if (isCheap) act.getString(R.string.pr_cheap_clear) to { chooseCheap("") } else act.getString(R.string.pr_use_cheap) to { chooseCheap(m.id) }
        acts += act.getString(R.string.pr_test) to { applying({ api.test(provider, m.id) }) { p -> p.providers.firstOrNull { it.name == provider }?.models?.firstOrNull { it.id == m.id }?.let { act.getString(if (it.status == "ok") R.string.pr_test_ok else R.string.pr_test_failed, m.id) } } }
        if (m.thinkingLevels.isNotEmpty()) acts += act.getString(R.string.pr_set_thinking) to { pickThinking(provider, m) }
        acts += act.getString(R.string.pr_set_context) to { editContext(provider, m) }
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
        val names = m.thinkingLevels.map { thinkingLabel(it) }
        act.showDialog(DialogSpec.Choice(act.getString(R.string.pr_set_thinking), names, m.thinkingLevels.indexOf(m.thinking ?: ""), { i ->
            applying({ api.thinking(provider, m.id, m.thinkingLevels[i]) }) { act.getString(R.string.saved) }
        }))
    }

    private fun thinkingLabel(level: String): String = when (level) {
        "off" -> act.getString(R.string.think_off)
        "low" -> act.getString(R.string.think_low)
        "medium" -> act.getString(R.string.think_medium)
        "high" -> act.getString(R.string.think_high)
        "xhigh" -> act.getString(R.string.think_xhigh)
        "max" -> act.getString(R.string.think_max)
        else -> level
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
                                error = st.error.ifBlank { act.getString(R.string.err_generic) }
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
}
