package io.github.lahkiri.vara.mobile

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.lahkiri.vara.mobile.ui.DialogSpec
import io.github.lahkiri.vara.mobile.ui.Field
import io.github.lahkiri.vara.mobile.ui.HostAddActions
import io.github.lahkiri.vara.mobile.ui.HostAgentActions
import io.github.lahkiri.vara.mobile.ui.HostAgentState
import io.github.lahkiri.vara.mobile.ui.HostHubActions
import io.github.lahkiri.vara.mobile.ui.HostHubState
import io.github.lahkiri.vara.mobile.ui.HostProviderActions
import io.github.lahkiri.vara.mobile.ui.HostProvidersActions
import io.github.lahkiri.vara.mobile.ui.HostProvidersState
import io.github.lahkiri.vara.mobile.ui.HostView

/** Where a host settings screen is: the hub, the provider list, one provider, or adding one. */
sealed interface HostPage {
    data object Hub : HostPage
    data object Providers : HostPage
    data class Provider(val name: String) : HostPage
    data object AddProvider : HostPage
    data object Agent : HostPage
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

    fun load() = run({ Triple(api.providers(), runCatching { api.agentSettings() }.getOrNull(), runCatching { api.cheapModel() }.getOrDefault("")) }) { (p, a, c) ->
        providers = p
        if (a != null) agent = a
        cheap = a?.cheapModel ?: c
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

    fun hubState() = HostHubState(view, providers?.activeModel?.ifBlank { null }, busy, error)
    fun providersState() = HostProvidersState(view, providers, cheap, busy, error)

    fun hubActions(nav: (HostPage?) -> Unit) = HostHubActions({ nav(null) }, { nav(HostPage.Providers) }, { loadAgent(); nav(HostPage.Agent) }, ::load)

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
}
