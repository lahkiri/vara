package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.remember
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.HostAgentSettings
import io.github.lahkiri.vara.mobile.HostBudget
import io.github.lahkiri.vara.mobile.HostConnector
import io.github.lahkiri.vara.mobile.HostGateway
import io.github.lahkiri.vara.mobile.HostGateways
import io.github.lahkiri.vara.mobile.HostMemory
import io.github.lahkiri.vara.mobile.HostMemoryFile
import io.github.lahkiri.vara.mobile.HostModel
import io.github.lahkiri.vara.mobile.HostPreset
import io.github.lahkiri.vara.mobile.NewProvider
import io.github.lahkiri.vara.mobile.HostProvider
import io.github.lahkiri.vara.mobile.HostProviders
import io.github.lahkiri.vara.mobile.HostTarget
import io.github.lahkiri.vara.mobile.Problem
import io.github.lahkiri.vara.mobile.Problems
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said

/** Which VARA a settings screen changes, and what to call it ("Studio-PC", or the phone's Linux). */
data class HostView(val target: HostTarget, val name: String)

@Composable
fun hostName(h: HostView): String = when (h.target) { HostTarget.LINUX -> stringResource(R.string.hs_linux_name); HostTarget.PHONE -> stringResource(R.string.place_phone); HostTarget.COMPUTER -> h.name }

/** Why a tool server or connector does not work, in the person's words. A host that names no kind still sends its message. */
@Composable
internal fun toolSaid(problem: String?, error: String): Said = Problems.say(androidx.compose.ui.platform.LocalContext.current, Problem(problem ?: "tool_down", error))

/** Busy line under the bar and the host's refusal, said plainly. Shared by every settings screen of a host. */
@Composable
internal fun HostStatus(busy: Boolean, error: Said?, retry: (() -> Unit)?) {
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (error != null) ErrorNote(error, retry = retry)
}

/* ---------------- the hub ---------------- */

data class HostHubState(val host: HostView, val defaultModel: String?, val busy: Boolean = false, val error: Said? = null, val proposals: Int = 0)

class HostHubActions(
    val back: () -> Unit,
    val models: () -> Unit,
    val agent: () -> Unit,
    val retry: () -> Unit,
    val workspaces: () -> Unit = {},
    val team: () -> Unit = {},
    val schedule: () -> Unit = {},
    val skills: () -> Unit = {},
    val mcp: () -> Unit = {},
    val memory: () -> Unit = {},
    val connectors: () -> Unit = {},
    val connections: () -> Unit = {},
    val activity: () -> Unit = {},
    val gateways: () -> Unit = {},
    val trust: () -> Unit = {},
    val permissions: () -> Unit = {},
    val agents: () -> Unit = {},
    val modes: () -> Unit = {},
    val limits: () -> Unit = {},
    val about: () -> Unit = {},
)

/**
 * Settings of the computer (or of the phone's Linux), drawn natively, in the same groups and under the same names as in
 * that VARA's browser page and terminal. Each change is made by that VARA, which checks it is the owner asking.
 */
@Composable
fun HostHubScreen(s: HostHubState, a: HostHubActions) {
    Scaffold(topBar = { VaraTopBar(hostName(s.host), onBack = a.back) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item { SectionLabel(stringResource(R.string.hs_agent)) }
            item {
                Group {
                    ListRow(stringResource(R.string.hs_models), subtitle = s.defaultModel?.let { stringResource(R.string.hs_models_sub, "\u2068$it\u2069") }, onClick = a.models)
                    ListRow(stringResource(R.string.hs_permissions), subtitle = stringResource(R.string.hs_permissions_sub), onClick = a.permissions)
                    ListRow(stringResource(R.string.hs_agent_settings), subtitle = stringResource(R.string.hs_agent_sub), onClick = a.agent)
                    ListRow(stringResource(R.string.hs_agents), subtitle = stringResource(R.string.hs_agents_sub), onClick = a.agents)
                    ListRow(stringResource(R.string.hs_modes), subtitle = stringResource(R.string.hs_modes_sub), onClick = a.modes)
                    ListRow(stringResource(R.string.hs_memory), subtitle = stringResource(R.string.hs_memory_sub), onClick = a.memory)
                    ListRow(
                        stringResource(R.string.hs_skills),
                        subtitle = if (s.proposals > 0) stringResource(R.string.hs_proposed, s.proposals) else stringResource(R.string.hs_skills_sub),
                        subtitleColor = if (s.proposals > 0) Vara.colors.waiting else null, onClick = a.skills,
                    )
                }
            }
            item { SectionLabel(stringResource(R.string.hs_connections)) }
            item {
                Group {
                    ListRow(stringResource(R.string.cx_title), subtitle = stringResource(R.string.hs_connections_sub), onClick = a.connections)
                    ListRow(stringResource(R.string.hs_mcp), subtitle = stringResource(R.string.hs_mcp_sub), onClick = a.mcp)
                    ListRow(stringResource(R.string.hs_connectors), subtitle = stringResource(R.string.hs_connectors_sub), onClick = a.connectors)
                    ListRow(stringResource(R.string.hs_gateways), subtitle = stringResource(R.string.hs_gateways_sub), onClick = a.gateways)
                    ListRow(stringResource(R.string.hs_team), subtitle = stringResource(R.string.hs_team_sub), onClick = a.team)
                    ListRow(stringResource(R.string.hs_workspaces), subtitle = stringResource(R.string.hs_workspaces_sub), onClick = a.workspaces)
                    ListRow(stringResource(R.string.ac_title), subtitle = stringResource(R.string.hs_activity_sub), onClick = a.activity)
                }
            }
            item { SectionLabel(stringResource(R.string.hs_usage)) }
            item {
                Group {
                    ListRow(stringResource(R.string.hs_limits), subtitle = stringResource(R.string.hs_limits_sub), onClick = a.limits)
                    ListRow(stringResource(R.string.hs_schedule), subtitle = stringResource(R.string.hs_schedule_sub), onClick = a.schedule)
                    ListRow(stringResource(R.string.hs_trust), subtitle = stringResource(R.string.hs_trust_sub), onClick = a.trust)
                    ListRow(stringResource(R.string.hs_about), subtitle = stringResource(R.string.hs_about_sub), onClick = a.about)
                }
            }
        }
    }
}

/* ---------------- permissions ---------------- */

/** What the agent may do without asking, kind by kind (src/security/kinds.ts on the host). */
val PERMISSION_KINDS = listOf("files", "commands", "risky", "install", "send", "publish", "private", "self")

data class HostPermissions(val rules: Map<String, String>, val preset: String)

data class HostPermissionsState(val host: HostView, val data: HostPermissions?, val busy: Boolean = false, val error: Said? = null)

class HostPermissionsActions(val back: () -> Unit, val preset: (String) -> Unit, val rule: (kind: String, rule: String) -> Unit, val retry: () -> Unit)

@Composable
private fun kindName(k: String): String = stringResource(
    when (k) {
        "files" -> R.string.pk_files
        "commands" -> R.string.pk_commands
        "risky" -> R.string.pk_risky
        "install" -> R.string.pk_install
        "send" -> R.string.pk_send
        "publish" -> R.string.pk_publish
        "private" -> R.string.pk_private
        else -> R.string.pk_self
    },
)

@Composable
private fun ruleName(r: String): String = stringResource(when (r) { "allow" -> R.string.pr_allow; "never" -> R.string.pr_never; else -> R.string.pr_ask })

@Composable
fun HostPermissionsScreen(s: HostPermissionsState, a: HostPermissionsActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_permissions), onBack = a.back) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            val d = s.data ?: return@LazyColumn
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                    Text(stringResource(R.string.pp_intro, hostName(s.host)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                    val cards = listOf(
                        Triple("careful", R.string.pp_careful, R.string.pp_careful_body), Triple("balanced", R.string.pp_balanced, R.string.pp_balanced_body),
                        Triple("handsoff", R.string.pp_handsoff, R.string.pp_handsoff_body), Triple("custom", R.string.pp_custom, R.string.pp_custom_body),
                    )
                    for (pair in cards.chunked(2)) Row(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        for ((id, name, body) in pair) PresetCard(stringResource(name), stringResource(body), d.preset == id, enabled = !s.busy && id != "custom", modifier = Modifier.weight(1f)) { a.preset(id) }
                    }
                }
            }
            item {
                Group {
                    for (k in PERMISSION_KINDS) {
                        val r = d.rules[k] ?: "ask"
                        var menu by remember(k) { mutableStateOf(false) }
                        Box {
                            ListRow(kindName(k), value = ruleName(r), valueColor = when (r) { "ask" -> Vara.colors.waiting; "never" -> Vara.colors.failed; else -> null }, onClick = if (s.busy) null else ({ menu = true }))
                            // Changes to VARA itself can be asked about or refused, never allowed ahead of time.
                            androidx.compose.material3.DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                for (x in if (k == "self") listOf("ask", "never") else listOf("allow", "ask", "never")) androidx.compose.material3.DropdownMenuItem(text = { Text(ruleName(x)) }, onClick = { menu = false; if (x != r) a.rule(k, x) })
                            }
                        }
                    }
                }
            }
            item { Text(stringResource(R.string.pp_note), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
        }
    }
}

@Composable
private fun PresetCard(name: String, body: String, chosen: Boolean, enabled: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.clip(MaterialTheme.shapes.small).border(if (chosen) 1.5.dp else 1.dp, if (chosen) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant, MaterialTheme.shapes.small)
            .clickable(enabled = enabled && !chosen, onClick = onClick).padding(horizontal = 14.dp, vertical = 11.dp),
    ) {
        Text(name, style = MaterialTheme.typography.titleSmall)
        Text(body, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
    }
}

/* ---------------- providers ---------------- */

/** The provider being added said no: the kind (core/problem.ts), the words, and whose key it was when the key says so. */
data class ProviderRefusal(val code: String, val said: Said, val owner: String? = null)

data class HostProvidersState(val host: HostView, val data: HostProviders?, val cheap: String, val busy: Boolean = false, val error: Said? = null, val refused: ProviderRefusal? = null)

class HostProvidersActions(val back: () -> Unit, val open: (String) -> Unit, val add: () -> Unit, val retry: () -> Unit)

@Composable
fun keyText(p: HostProvider): String = stringResource(
    when {
        p.keyless -> R.string.pr_keyless
        p.key == "vault" -> R.string.pr_key_vault
        p.key == "env" -> R.string.pr_key_env
        else -> R.string.pr_key_none
    },
)

@Composable
fun HostProvidersScreen(s: HostProvidersState, a: HostProvidersActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_models), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            val d = s.data
            if (d != null) {
                item { Text(stringResource(if (s.host.target == HostTarget.PHONE) R.string.pr_intro_phone else R.string.pr_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
                item {
                    Group {
                        ListRow(stringResource(R.string.pr_main), subtitle = "\u2068${d.activeModel.ifBlank { "—" }}\u2069, \u2068${d.providers.firstOrNull { it.active }?.label ?: d.activeName}\u2069", icon = VIcons.Chat)
                        if (s.host.target != HostTarget.PHONE) ListRow(stringResource(R.string.pr_cheap), subtitle = if (s.cheap.isBlank()) stringResource(R.string.pr_cheap_none) else "\u2068${s.cheap}\u2069", icon = VIcons.Coin)
                    }
                }
                if (d.activeModel.isBlank() && d.providers.any { it.key != "none" || it.keyless }) item { Banner(stringResource(R.string.pr_pick_first), "warn", VIcons.Warning) }
                item { SectionLabel(stringResource(R.string.pr_list)) }
                item {
                    Group {
                        for (p in d.providers) {
                            ListRow(
                                p.label,
                                subtitle = "${keyText(p)}, ${stringResource(R.string.pr_models_n, p.models.size)}",
                                icon = VIcons.Server,
                                iconTint = if (!p.keyless && p.key == "none") Vara.colors.waiting else if (p.models.any { it.status == "ok" }) Vara.colors.done else null,
                                onClick = { a.open(p.name) },
                                trailing = if (p.active) ({ Pill(stringResource(R.string.pr_default), MaterialTheme.colorScheme.primary) }) else null,
                            )
                        }
                    }
                }
                item {
                    OutlinedButton(onClick = a.add, modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp).heightIn(min = 48.dp)) { Text(stringResource(R.string.pr_add)) }
                }
            }
        }
    }
}

class HostProviderActions(
    val back: () -> Unit,
    val saveKey: (String) -> Unit,
    val removeKey: () -> Unit,
    val fetch: () -> Unit,
    val testAll: () -> Unit,
    val makeDefault: () -> Unit,
    val remove: () -> Unit,
    val model: (HostModel) -> Unit,
    val addModel: () -> Unit,
    val retry: () -> Unit,
)

@Composable
fun thinkingName(level: String): String = when (level) {
    "off" -> stringResource(R.string.think_off)
    "low" -> stringResource(R.string.think_low)
    "medium" -> stringResource(R.string.think_medium)
    "high" -> stringResource(R.string.think_high)
    "xhigh" -> stringResource(R.string.think_xhigh)
    "max" -> stringResource(R.string.think_max)
    else -> level
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ModelLine(m: HostModel, cheap: Boolean, onClick: () -> Unit) {
    Line()
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 20.dp, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Dot(when (m.status) { "ok" -> Vara.colors.done; "failed" -> Vara.colors.failed; else -> Vara.colors.muted })
            Spacer(Modifier.width(10.dp))
            Text(m.id, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.weight(1f))
        }
        FlowRow(Modifier.padding(start = 18.dp, top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (m.active) Pill(stringResource(R.string.pr_main), MaterialTheme.colorScheme.primary)
            if (cheap) Pill(stringResource(R.string.pr_cheap), Vara.colors.done)
            Text(
                stringResource(if (!m.chat) R.string.pr_not_chat else when (m.status) { "ok" -> R.string.pr_status_ok; "failed" -> R.string.pr_status_failed; else -> R.string.pr_status_unknown }),
                style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted,
            )
            m.contextTokens?.let {
                val t = "\u2068${tokenCount(it)}\u2069"
                Text(stringResource(if (m.contextOrigin == "assumed") R.string.pr_ctx_guess else R.string.pr_ctx, t), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted)
                Text(m.price?.let { stringResource(R.string.pr_price, "\u2066$" + it.first.toString().removeSuffix(".0") + "\u2069", "\u2066$" + it.second.toString().removeSuffix(".0") + "\u2069") } ?: stringResource(R.string.pr_price_unknown), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted)
            }
            m.thinking?.let { Text(stringResource(R.string.pr_think, thinkingName(it)), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted) }
        }
        if (m.status == "failed" && m.statusDetail != null) Text(Problems.say(androidx.compose.ui.platform.LocalContext.current, Problem(m.problem ?: "unknown", m.statusDetail)).let { it.help?.takeIf { _ -> m.problem == null } ?: it.title }, style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, modifier = Modifier.padding(start = 18.dp, top = 2.dp))
    }
}

@Composable
fun HostProviderScreen(s: HostProvidersState, name: String, a: HostProviderActions) {
    val p = s.data?.providers?.firstOrNull { it.name == name }
    var key by rememberSaveable { mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf("") }
    Scaffold(topBar = { VaraTopBar(p?.label ?: name, onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (p == null) return@LazyColumn
            item {
                Text(p.baseUrl, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
            }
            if (!p.keyless) {
                item { SectionLabel(stringResource(R.string.pr_key)) }
                item {
                    Column(Modifier.padding(horizontal = 20.dp)) {
                        Text(keyText(p), style = MaterialTheme.typography.bodyMedium, color = if (p.key == "none") Vara.colors.waiting else Vara.colors.done)
                        OutlinedTextField(
                            key, { key = it.take(4000) }, singleLine = true,
                            placeholder = { Text(stringResource(if (p.key == "none") R.string.pr_key_paste else R.string.pr_key_replace)) },
                            visualTransformation = PasswordVisualTransformation(),
                            textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                        )
                        Text(stringResource(R.string.pr_key_help, hostName(s.host)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(vertical = 6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(enabled = key.isNotBlank() && !s.busy, onClick = { a.saveKey(key.trim()); key = "" }) { Text(stringResource(R.string.pr_key_save)) }
                            if (p.key == "vault") TextButton(enabled = !s.busy, onClick = a.removeKey) { Text(stringResource(R.string.pr_key_remove), color = Vara.colors.failed) }
                        }
                    }
                }
            }
            item {
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(Modifier.padding(horizontal = 20.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(enabled = !s.busy, onClick = a.fetch) { Text(stringResource(R.string.pr_fetch)) }
                    OutlinedButton(enabled = !s.busy && p.models.isNotEmpty(), onClick = a.testAll) { Text(stringResource(R.string.pr_test_all)) }
                    if (!p.active) Button(enabled = !s.busy && p.models.isNotEmpty(), onClick = a.makeDefault) { Text(stringResource(R.string.pr_make_default)) }
                }
            }
            item { SectionLabel(stringResource(R.string.pr_models)) }
            if (p.models.size > 6) item {
                OutlinedTextField(filter, { filter = it.take(80) }, singleLine = true, placeholder = { Text(stringResource(R.string.pr_filter)) }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp))
            }
            val shown = p.models.filter { it.id.contains(filter.trim(), ignoreCase = true) }
            if (p.models.isEmpty()) item { Text(stringResource(R.string.pr_no_models), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
            else item { Group { for (m in shown) ModelLine(m, s.cheap.isNotBlank() && s.cheap == m.id, onClick = { a.model(m) }) } }
            item { TextButton(onClick = a.addModel, enabled = !s.busy, modifier = Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.pr_add_model)) } }
            if (!p.active) item { TextButton(onClick = a.remove, enabled = !s.busy, modifier = Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.pr_remove), color = Vara.colors.failed) } }
        }
    }
}

/* ---------------- add a provider ---------------- */

class HostAddActions(
    val back: () -> Unit,
    /** Add it: asked first (true), or kept as it is typed. */
    val add: (NewProvider, check: Boolean) -> Unit,
    /** Something in the form changed: what was said about the last try is over. */
    val edited: () -> Unit = {},
)

/** A preset name is lowercase letters, digits, - or _: the host checks the same. */
fun providerNameValid(n: String): Boolean = Regex("^[a-z0-9][a-z0-9_-]{0,39}$").matches(n)

@Composable
fun HostAddProviderScreen(s: HostProvidersState, a: HostAddActions) {
    val presets = s.data?.presets?.filter { !it.added }.orEmpty()
    var pick by rememberSaveable { mutableStateOf(presets.firstOrNull()?.name ?: "custom") }
    var key by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    var type by rememberSaveable { mutableStateOf("openai") }
    var base by rememberSaveable { mutableStateOf("") }
    var keyless by rememberSaveable { mutableStateOf(false) }
    var model by rememberSaveable { mutableStateOf("") }
    val preset = presets.firstOrNull { it.name == pick }
    val needsKey = if (preset != null) !preset.keyless else !keyless
    fun form(to: HostPreset?): NewProvider {
        val k = key.trim().ifEmpty { null }?.takeIf { needsKey }
        return if (to != null) NewProvider(to.name, to.name, key = k) else NewProvider(null, name.trim(), type, base.trim(), keyless, k, model.trim().ifEmpty { null })
    }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.pr_add), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, null) }
            item { SectionLabel(stringResource(R.string.pr_presets)) }
            item {
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(Modifier.padding(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (p in presets) FilterChip(selected = pick == p.name, onClick = { pick = p.name; a.edited() }, label = { Text(p.label) })
                    FilterChip(selected = pick == "custom", onClick = { pick = "custom"; a.edited() }, label = { Text(stringResource(R.string.pr_custom)) })
                }
            }
            if (preset != null) {
                item {
                    Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        Text(preset.baseUrl, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted)
                        if (preset.note.isNotBlank()) Text(preset.note, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
                    }
                }
            } else {
                item {
                    Column(Modifier.padding(horizontal = 20.dp)) {
                        OutlinedTextField(name, { name = it.lowercase().take(40) }, singleLine = true, label = { Text(stringResource(R.string.pr_name)) }, isError = name.isNotBlank() && !providerNameValid(name), supportingText = { Text(stringResource(R.string.pr_name_help)) }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth())
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 6.dp)) {
                            FilterChip(selected = type == "openai", onClick = { type = "openai" }, label = { Text(stringResource(R.string.pr_type_openai)) })
                            FilterChip(selected = type == "anthropic", onClick = { type = "anthropic" }, label = { Text(stringResource(R.string.pr_type_anthropic)) })
                        }
                        OutlinedTextField(base, { base = it.take(300) }, singleLine = true, label = { Text(stringResource(R.string.pr_base)) }, placeholder = { Text("https://…/v1") }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth())
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 6.dp)) {
                            Text(stringResource(R.string.pr_keyless_q), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                            Switch(checked = keyless, onCheckedChange = { keyless = it })
                        }
                    }
                }
            }
            if (needsKey) item {
                OutlinedTextField(
                    key, { key = it.take(4000) }, singleLine = true, label = { Text(stringResource(R.string.pr_key)) },
                    placeholder = { Text(stringResource(R.string.pr_key_later)) },
                    visualTransformation = PasswordVisualTransformation(),
                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp),
                )
            }
            if (preset == null) item {
                OutlinedTextField(
                    model, { model = it.take(200) }, singleLine = true, label = { Text(stringResource(R.string.pr_model_optional)) },
                    supportingText = { Text(stringResource(R.string.pr_model_optional_h)) },
                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp),
                )
            }
            // What the provider answered, beside the button that asked it, with the way out one tap away.
            s.refused?.let { r ->
                item {
                    val owner = r.owner?.let { o -> presets.firstOrNull { it.name == o } }
                    // A ready-made provider that does not know the key: most often the key is another service's.
                    val foreign = r.code == "key_refused" && preset != null
                    val said = if (foreign) Said(stringResource(R.string.pr_unknown_key, preset!!.label), stringResource(R.string.pr_unknown_key_h), r.said.detail) else r.said
                    ErrorNote(said, action = {
                        @Composable fun way(text: String, go: () -> Unit) = TextButton(onClick = go, enabled = !s.busy) { Text(text) }
                        when {
                            foreign -> way(stringResource(R.string.pr_as_own)) { pick = "custom"; a.edited() }
                            r.code == "wrong_provider" && owner != null -> way(stringResource(R.string.pr_move_to, owner.label)) { pick = owner.name; a.add(form(owner), true) }
                            r.code == "wrong_provider" || r.code == "key_refused" -> Unit
                            else -> way(stringResource(R.string.pr_anyway)) { a.add(form(preset), false) }
                        }
                    })
                }
            }
            item {
                val ok = !s.busy && (preset != null || (providerNameValid(name) && base.trim().startsWith("http")))
                val asks = !needsKey || key.isNotBlank()
                Button(
                    enabled = ok,
                    onClick = { a.add(form(preset), asks) },
                    modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
                ) { Text(stringResource(if (s.busy) R.string.pr_asking else if (asks) R.string.pr_check_use else R.string.pr_add_go)) }
            }
        }
    }
}


/* ---------------- agent settings (B2) ---------------- */

data class HostAgentState(val host: HostView, val data: HostAgentSettings?, val busy: Boolean = false, val error: Said? = null)

class HostAgentActions(val back: () -> Unit, val patch: (org.json.JSONObject) -> Unit, val retry: () -> Unit)

private fun agentPatch(key: String, value: Any): org.json.JSONObject =
    org.json.JSONObject().put("agent", org.json.JSONObject().put(key, value))

@Composable
internal fun SettingRow(title: String, help: String, control: @Composable () -> Unit) {
    Line()
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
        Text(title, style = MaterialTheme.typography.titleSmall)
        Text(help, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 10.dp))
        control()
    }
}

@Composable
internal fun SwitchRow(title: String, help: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Line()
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(help, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
        }
        Spacer(Modifier.width(12.dp))
        Switch(checked = checked, onCheckedChange = onChange, enabled = enabled)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ChoiceRow(title: String, help: String, options: List<Pair<String, String>>, selected: String, enabled: Boolean, onPick: (String) -> Unit) {
    SettingRow(title, help) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((value, label) in options) FilterChip(selected = selected == value, onClick = { if (value != selected) onPick(value) }, enabled = enabled, label = { Text(label) })
        }
    }
}

/** A text or number value with its own Save, shown only once it differs — the phone's commit-on-blur. */
@Composable
internal fun CommitRow(title: String, help: String, value: String, placeholder: String, number: Boolean, enabled: Boolean, onSave: (String) -> Unit) {
    var text by rememberSaveable(value) { mutableStateOf(value) }
    SettingRow(title, help) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                text, { text = it.take(500) }, singleLine = true, enabled = enabled,
                placeholder = { Text(placeholder) },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = if (number) androidx.compose.ui.text.input.KeyboardType.Number else androidx.compose.ui.text.input.KeyboardType.Text),
                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                modifier = Modifier.weight(1f),
            )
            if (text != value) Button(enabled = enabled, onClick = { onSave(text.trim()) }) { Text(stringResource(R.string.save)) }
        }
    }
}

@Composable
private fun BudgetRows(kind: String, b: HostBudget, fallback: HostBudget, enabled: Boolean, patch: (org.json.JSONObject) -> Unit) {
    fun set(field: String, n: Int) = patch(org.json.JSONObject().put("budgets", org.json.JSONObject().put(kind, org.json.JSONObject().put(field, n))))
    @Composable
    fun limit(title: String, help: String, field: String, v: Int, fb: Int) {
        SettingRow(title, help) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Switch(checked = v > 0, onCheckedChange = { on -> set(field, if (on) fb else 0) }, enabled = enabled)
                Text(stringResource(R.string.ag_limit), style = MaterialTheme.typography.bodyMedium)
                if (v > 0) {
                    var text by rememberSaveable(v) { mutableStateOf(v.toString()) }
                    OutlinedTextField(
                        text, { text = it.filter { c -> c.isDigit() }.take(9) }, singleLine = true, enabled = enabled,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number),
                        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                        modifier = Modifier.weight(1f),
                    )
                    if (text != v.toString()) Button(enabled = enabled && text.isNotEmpty(), onClick = { text.toIntOrNull()?.let { set(field, it) } }) { Text(stringResource(R.string.save)) }
                } else Text(stringResource(R.string.ag_no_limit), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
            }
        }
    }
    limit(stringResource(R.string.ag_turns), stringResource(R.string.ag_turns_help), "maxTurns", b.maxTurns, fallback.maxTurns)
    limit(stringResource(R.string.ag_minutes), stringResource(R.string.ag_minutes_help), "maxMinutes", b.maxMinutes, fallback.maxMinutes)
    limit(stringResource(R.string.ag_calls), stringResource(R.string.ag_calls_help), "maxModelCalls", b.maxModelCalls, fallback.maxModelCalls)
    if (b.maxTurns <= 0 && b.maxMinutes <= 0 && b.maxModelCalls <= 0) {
        Banner(stringResource(R.string.ag_no_limit_warn), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp))
    }
}

/**
 * Settings -> Agent of the computer (or phone Linux), drawn natively: behaviour, swarm, updates, work
 * budgets and context — every row the browser panel has, changed through the same PATCH route.
 */
@Composable
fun HostAgentScreen(s: HostAgentState, a: HostAgentActions) {
    val d = s.data
    val en = !s.busy
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_agent_settings), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (d == null) return@LazyColumn
            item { Text(stringResource(R.string.ag_intro, hostName(s.host)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }

            item { SectionLabel(stringResource(R.string.ag_behaviour)) }
            item {
                Group {
                    SwitchRow(stringResource(R.string.ag_auto), stringResource(R.string.ag_auto_help), d.autoIntent, en) { a.patch(agentPatch("autoIntent", it)) }
                    ChoiceRow(stringResource(R.string.ag_mode), stringResource(R.string.ag_mode_help),
                        listOf("plan" to stringResource(R.string.ag_mode_plan), "build" to stringResource(R.string.ag_mode_build)), d.defaultMode, en) { a.patch(agentPatch("defaultMode", it)) }
                    ChoiceRow(stringResource(R.string.ag_wait), stringResource(R.string.ag_wait_help),
                        listOf("5" to stringResource(R.string.ag_wait_5), "15" to stringResource(R.string.ag_wait_15), "60" to stringResource(R.string.ag_wait_60), "0" to stringResource(R.string.ag_wait_off)),
                        d.approvalTimeoutMin.toString(), en) { a.patch(agentPatch("approvalTimeoutMin", it.toInt())) }
                    ChoiceRow(stringResource(R.string.ag_chats), stringResource(R.string.ag_chats_help),
                        listOf("off" to stringResource(R.string.ag_chats_off), "workspace" to stringResource(R.string.ag_chats_workspace), "all" to stringResource(R.string.ag_chats_all)), d.otherChats, en) { a.patch(agentPatch("otherChats", it)) }
                    if (d.otherChats != "off") SwitchRow(stringResource(R.string.ag_chat_files), stringResource(R.string.ag_chat_files_help), d.otherFiles, en) { a.patch(agentPatch("otherFiles", it)) }
                    if (d.ownFolder != null) SwitchRow(stringResource(R.string.ag_own_folder), stringResource(R.string.ag_own_folder_help), d.ownFolder, en) { a.patch(agentPatch("ownFolder", it)) }
                    CommitRow(stringResource(R.string.ag_verify), stringResource(R.string.ag_verify_help), d.verifyCommand, "npm test", false, en) {
                        a.patch(org.json.JSONObject().put("defaultVerifyCommand", it))
                    }
                    CommitRow(stringResource(R.string.ag_cheap), stringResource(R.string.ag_cheap_help), d.cheapModel, stringResource(R.string.ag_none_ph), false, en) {
                        a.patch(agentPatch("cheapModel", it))
                    }
                    SwitchRow(stringResource(R.string.ag_browser), stringResource(R.string.ag_browser_help), d.browser, en) { a.patch(agentPatch("browser", it)) }
                    SwitchRow(stringResource(R.string.ag_web), stringResource(R.string.ag_web_help), d.webSearch, en) {
                        a.patch(org.json.JSONObject().put("agent", org.json.JSONObject().put("webSearch", org.json.JSONObject().put("enabled", it))))
                    }
                    SwitchRow(stringResource(R.string.ag_web_fetch), stringResource(R.string.ag_web_fetch_help), d.webFetch, en) {
                        a.patch(org.json.JSONObject().put("agent", org.json.JSONObject().put("webSearch", org.json.JSONObject().put("fetch", it))))
                    }
                    SwitchRow(stringResource(R.string.ag_desktop), stringResource(R.string.ag_desktop_help), d.desktop, en) { a.patch(agentPatch("desktop", it)) }
                }
            }

            item { SectionLabel(stringResource(R.string.ag_swarm)) }
            item {
                Group {
                    CommitRow(stringResource(R.string.ag_swarm_tasks), stringResource(R.string.ag_swarm_tasks_help, d.swarmMostTasks), d.swarmTasks.toString(), "1-${d.swarmMostTasks}", true, en) { v ->
                        v.toIntOrNull()?.let { a.patch(org.json.JSONObject().put("swarm", org.json.JSONObject().put("maxTasks", it))) }
                    }
                    CommitRow(stringResource(R.string.ag_swarm_parallel), stringResource(R.string.ag_swarm_parallel_help, d.swarmMostParallel), d.swarmParallel.toString(), "1-${d.swarmMostParallel}", true, en) { v ->
                        v.toIntOrNull()?.let { a.patch(org.json.JSONObject().put("swarm", org.json.JSONObject().put("maxParallel", it))) }
                    }
                    CommitRow(stringResource(R.string.ag_swarm_calls), stringResource(R.string.ag_swarm_calls_help), d.swarmCalls.toString(), "", true, en) { v ->
                        v.toIntOrNull()?.let { a.patch(org.json.JSONObject().put("swarm", org.json.JSONObject().put("maxModelCalls", it))) }
                    }
                    CommitRow(stringResource(R.string.ag_swarm_cost), stringResource(R.string.ag_swarm_cost_help), d.swarmCostUsd?.toString().orEmpty(), stringResource(R.string.ag_none_ph), true, en) { v ->
                        val n = v.toDoubleOrNull()
                        a.patch(org.json.JSONObject().put("swarm", org.json.JSONObject().put("maxCostUsd", if (v.isEmpty() || n == null) org.json.JSONObject.NULL else n)))
                    }
                }
            }

            item { SectionLabel(stringResource(R.string.ag_updates)) }
            item {
                Group {
                    SwitchRow(stringResource(R.string.ag_updates), stringResource(R.string.ag_updates_help), d.updatesCheck, en) {
                        a.patch(org.json.JSONObject().put("updates", org.json.JSONObject().put("check", it)))
                    }
                    ChoiceRow(stringResource(R.string.ag_channel), stringResource(R.string.ag_channel_help),
                        listOf("stable" to stringResource(R.string.ag_channel_stable), "beta" to stringResource(R.string.ag_channel_beta)), d.updatesChannel, en) {
                        a.patch(org.json.JSONObject().put("updates", org.json.JSONObject().put("channel", it)))
                    }
                    ChoiceRow(stringResource(R.string.ag_interval), stringResource(R.string.ag_interval_help),
                        listOf(
                            "5" to stringResource(R.string.ag_every_5), "15" to stringResource(R.string.up_every_15),
                            "30" to stringResource(R.string.up_every_30), "60" to stringResource(R.string.up_every_60),
                            "180" to stringResource(R.string.up_every_180), "360" to stringResource(R.string.up_every_360),
                            "720" to stringResource(R.string.up_every_720), "1440" to stringResource(R.string.up_every_1440),
                        ), d.updatesIntervalMinutes.toString(), en && d.updatesCheck) {
                        it.toIntOrNull()?.let { minutes -> a.patch(org.json.JSONObject().put("updates", org.json.JSONObject().put("intervalMinutes", minutes))) }
                    }
                }
            }

            item { SectionLabel(stringResource(R.string.ag_task_limits)) }
            item { Group { BudgetRows("task", d.task, HostBudget(60, 60, 300), en, a.patch) } }
            item { SectionLabel(stringResource(R.string.ag_goal_limits)) }
            item { Group { BudgetRows("goal", d.goal, HostBudget(400, 240, 1500), en, a.patch) } }

            item { SectionLabel(stringResource(R.string.ag_context)) }
            item {
                Group {
                    CommitRow(stringResource(R.string.ag_window), stringResource(R.string.ag_window_help), d.contextWindow?.toString().orEmpty(), stringResource(R.string.ag_auto_ph), true, en) { v ->
                        val n = v.replace(",", "").replace("_", "").toLongOrNull()
                        a.patch(org.json.JSONObject().put("context", org.json.JSONObject().put("windowTokens", if (v.isEmpty() || n == null) org.json.JSONObject.NULL else n)))
                    }
                    CommitRow(stringResource(R.string.ag_reserve), stringResource(R.string.ag_reserve_help), d.contextReserve.toString(), "", true, en) { v ->
                        v.replace(",", "").replace("_", "").toLongOrNull()?.let { a.patch(org.json.JSONObject().put("context", org.json.JSONObject().put("maxOutputTokens", it))) }
                    }
                }
            }
        }
    }
}

/* ---------------- connectors ---------------- */

/** A browser sign-in waiting on this screen: where to approve, and where the browser lands afterwards. */
data class HostLoginUi(val connectorId: String, val authUrl: String, val redirectUri: String, val error: Said? = null)

data class HostConnectorsState(
    val host: HostView,
    val data: List<HostConnector>?,
    val busy: Boolean = false,
    val error: Said? = null,
    val login: HostLoginUi? = null,
)

class HostConnectorsActions(val back: () -> Unit, val open: (String) -> Unit, val retry: () -> Unit)

class HostConnectorActions(
    val back: () -> Unit,
    /** Connect with the typed secrets (name to value; a stored one may be left empty). */
    val connect: (Map<String, String>) -> Unit,
    /** Replace the key(s); only the typed ones change. */
    val replaceKeys: (Map<String, String>) -> Unit,
    val setEnabled: (Boolean) -> Unit,
    val remove: () -> Unit,
    val signIn: () -> Unit,
    val openSignIn: () -> Unit,
    val submitPasted: (String) -> Unit,
    val cancelSignIn: () -> Unit,
    val signOut: () -> Unit,
    val retry: () -> Unit,
)

@Composable
private fun categoryName(category: String): String = stringResource(
    when (category) {
        "code" -> R.string.cn_cat_code
        "knowledge" -> R.string.cn_cat_knowledge
        "ops" -> R.string.cn_cat_ops
        "data" -> R.string.cn_cat_data
        "web" -> R.string.cn_cat_web
        "files" -> R.string.cn_cat_files
        else -> R.string.cn_cat_other
    },
)

/** One secret to type: masked, left to right, with where to get it (or that the vault already has it). */
@Composable
private fun SecretField(label: String, help: String, stored: Boolean, value: String, enabled: Boolean, onChange: (String) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp)) {
        OutlinedTextField(
            value, { onChange(it.take(4000)) }, singleLine = true, enabled = enabled,
            label = { Text(label) },
            placeholder = { Text(stringResource(if (stored) R.string.cn_replace_ph else R.string.cn_key_ph)) },
            visualTransformation = PasswordVisualTransformation(),
            textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            if (stored) stringResource(R.string.cn_stored) else help,
            style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted,
            modifier = Modifier.padding(top = 4.dp),
        )
    }
}

/**
 * Settings -> Connectors of the computer (or phone Linux), drawn natively: ready-made MCP servers with guided
 * secrets. Tap one to connect it, replace its key, sign in or out, switch it off, or remove it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostConnectorsScreen(s: HostConnectorsState, a: HostConnectorsActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_connectors), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            val rows = s.data
            if (rows != null) {
                item { Text(stringResource(R.string.cn_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
                item {
                    Group {
                        for (c in rows) {
                            Line()
                            Column(
                                Modifier.fillMaxWidth().clickable { a.open(c.id) }.padding(horizontal = 20.dp, vertical = 10.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    if (c.added) {
                                        Dot(
                                            when (c.status) {
                                                "ready" -> Vara.colors.done
                                                "error" -> Vara.colors.failed
                                                else -> Vara.colors.muted
                                            },
                                        )
                                        Spacer(Modifier.width(10.dp))
                                    }
                                    Text(c.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                                    Pill(categoryName(c.category), Vara.colors.muted)
                                }
                                FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    if (c.oauth != null) {
                                        Pill(
                                            stringResource(if (c.oauth.signedIn) R.string.cn_signedin else R.string.cn_signin_needed),
                                            if (c.oauth.signedIn) Vara.colors.done else Vara.colors.muted,
                                        )
                                    }
                                    if (c.added && !c.enabled) Pill(stringResource(R.string.cn_off), Vara.colors.muted)
                                    if (c.added && c.status == "ready") {
                                        Text(stringResource(R.string.cn_tools, c.tools), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted)
                                    }
                                    if (c.added && c.status == "connecting") {
                                        Text(stringResource(R.string.cn_connecting), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted)
                                    }
                                }
                                Text(c.description, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp))
                                if (c.added && c.status == "error" && c.error.isNotBlank()) {
                                    Text(toolSaid(c.problem, c.error).title, style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, modifier = Modifier.padding(top = 2.dp))
                                }
                            }
                        }
                    }
                }
                item { Text(stringResource(R.string.cn_note), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) }
            }
        }
    }
}

/** One connector: connect it (key or browser sign-in), replace its key, switch it off, sign out, remove it. */
@Composable
fun HostConnectorScreen(s: HostConnectorsState, id: String, a: HostConnectorActions) {
    val c = s.data?.firstOrNull { it.id == id }
    var values by rememberSaveable(id) { mutableStateOf<List<String>>(emptyList()) }
    if (c != null && values.size != c.secrets.size) values = List(c.secrets.size) { values.getOrElse(it) { "" } }
    var pasted by rememberSaveable(id) { mutableStateOf("") }
    val login = s.login?.takeIf { it.connectorId == id }
    Scaffold(topBar = { VaraTopBar(c?.name ?: id, onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (c == null) return@LazyColumn
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) {
                    Text(c.description, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                    Text(categoryName(c.category), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                    if (c.added) {
                        val line = when {
                            !c.enabled -> stringResource(R.string.cn_off)
                            c.status == "ready" -> stringResource(R.string.cn_ready, c.tools)
                            c.status == "connecting" -> stringResource(R.string.cn_connecting)
                            c.status == "error" -> stringResource(R.string.cn_failed)
                            else -> stringResource(R.string.cn_added)
                        }
                        Text(line, style = MaterialTheme.typography.bodyMedium, color = if (c.status == "error" && c.enabled) Vara.colors.failed else Vara.colors.done, modifier = Modifier.padding(top = 6.dp))
                    }
                    if (c.added && c.enabled && c.status == "error" && c.error.isNotBlank()) ErrorNote(toolSaid(c.problem, c.error), Modifier.padding(top = 6.dp))
                    if (c.checked.isNotBlank()) {
                        Text(c.checked, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                    }
                }
            }
            if (c.added) {
                item {
                    Group {
                        SwitchRow(stringResource(R.string.cn_enabled), stringResource(R.string.cn_enabled_help), c.enabled, !s.busy) { a.setEnabled(it) }
                    }
                }
            }
            if (c.oauth != null) {
                item { SectionLabel(stringResource(R.string.cn_signin_section)) }
                item {
                    Column(Modifier.padding(horizontal = 20.dp)) {
                        if (c.oauth.client == "registered") {
                            Text(stringResource(R.string.cn_oauth_registered), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 8.dp))
                        }
                        when {
                            login != null -> {
                                Text(stringResource(R.string.cn_signin_wait), style = MaterialTheme.typography.bodyMedium)
                                TextButton(onClick = a.openSignIn, enabled = !s.busy) { Text(stringResource(R.string.cn_signin_again)) }
                                OutlinedTextField(
                                    pasted, { pasted = it.take(4000) }, singleLine = true, enabled = !s.busy,
                                    label = { Text(stringResource(R.string.cn_signin_paste)) },
                                    placeholder = { Text(login.redirectUri) },
                                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                                )
                                Text(stringResource(R.string.cn_signin_paste_help, login.redirectUri), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(vertical = 6.dp))
                                if (login.error != null) {
                                    ErrorNote(login.error)
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(enabled = pasted.isNotBlank() && !s.busy, onClick = { a.submitPasted(pasted); pasted = "" }) { Text(stringResource(R.string.cn_signin_submit)) }
                                    TextButton(enabled = !s.busy, onClick = a.cancelSignIn) { Text(stringResource(R.string.cancel)) }
                                }
                            }
                            c.oauth.signedIn -> {
                                Text(stringResource(R.string.cn_signedin_help, hostName(s.host)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.done, modifier = Modifier.padding(bottom = 8.dp))
                                OutlinedButton(enabled = !s.busy, onClick = a.signOut) { Text(stringResource(R.string.cn_signout)) }
                            }
                            else -> {
                                Button(enabled = !s.busy, onClick = a.signIn, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text(stringResource(R.string.cn_signin_open)) }
                                Text(stringResource(R.string.cn_signin_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                            }
                        }
                    }
                }
            } else if (c.secrets.isEmpty() && !c.added) {
                item {
                    Column(Modifier.padding(horizontal = 20.dp)) {
                        Text(stringResource(R.string.cn_nosecret), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(bottom = 8.dp))
                        Button(enabled = !s.busy, onClick = { a.connect(emptyMap()) }, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text(stringResource(R.string.cn_connect)) }
                    }
                }
            } else if (c.secrets.isNotEmpty()) {
                item { SectionLabel(stringResource(if (c.added) R.string.cn_change_key else R.string.cn_connect)) }
                for ((i, secret) in c.secrets.withIndex()) {
                    item(key = secret.name) {
                        SecretField(secret.label, secret.help, secret.stored, values.getOrElse(i) { "" }, !s.busy) { v ->
                            values = values.mapIndexed { j, old -> if (j == i) v else old }
                        }
                    }
                }
                item {
                    val typed = c.secrets.mapIndexed { i, secret -> secret.name to values.getOrElse(i) { "" } }.toMap()
                    val missing = if (c.added) typed.values.none { it.isNotBlank() } else c.secrets.any { !it.stored && typed[it.name].isNullOrBlank() }
                    Button(
                        enabled = !missing && !s.busy,
                        onClick = { if (c.added) a.replaceKeys(typed) else a.connect(typed); values = List(c.secrets.size) { "" } },
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp).heightIn(min = 52.dp),
                    ) { Text(stringResource(if (c.added) R.string.save else R.string.cn_connect)) }
                }
            }
            if (c.added) {
                item {
                    TextButton(onClick = a.remove, enabled = !s.busy, modifier = Modifier.padding(horizontal = 8.dp)) {
                        Text(stringResource(R.string.cn_remove), color = Vara.colors.failed)
                    }
                }
            }
        }
    }
}

/* ---------------- messaging gateways ---------------- */

data class HostGatewaysState(val host: HostView, val data: HostGateways?, val busy: Boolean = false, val error: Said? = null)

class HostGatewaysActions(
    val back: () -> Unit,
    val saveSecrets: (String, Map<String, String>) -> Unit,
    val setEnabled: (String, Boolean) -> Unit,
    val pair: (String) -> Unit,
    val unpair: (String) -> Unit,
    val remove: (HostGateway) -> Unit,
    val retry: () -> Unit,
)

/** One platform: its steps, its tokens, pairing one private chat, on/off, and removing the setup. */
@Composable
private fun GatewayCard(g: HostGateway, busy: Boolean, now: Long, a: HostGatewaysActions) {
    val ar = LocalConfiguration.current.locales[0].language == "ar"
    var values by rememberSaveable(g.id) { mutableStateOf(List(g.fields.size) { "" }) }
    if (values.size != g.fields.size) values = List(g.fields.size) { values.getOrElse(it) { "" } }
    val hasSecrets = g.fields.all { it.stored }
    val ready = g.fields.withIndex().all { (i, f) -> f.stored || values.getOrElse(i) { "" }.isNotBlank() }
    val setUp = g.fields.any { it.stored } || g.paired
    val left = g.pairingExpiresAt?.let { maxOf(0L, (it - now) / 1000) } ?: 0L
    Group(Modifier.padding(vertical = 6.dp)) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(g.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Pill(stringResource(if (g.running) R.string.gw_running else R.string.gw_stopped), if (g.running) Vara.colors.done else Vara.colors.muted)
                if (g.paired) Pill(stringResource(R.string.gw_paired), Vara.colors.done)
            }
            if (g.bot != null) {
                Text(stringResource(R.string.gw_bot, g.bot), style = MaterialTheme.typography.bodySmall, color = Vara.colors.done, modifier = Modifier.padding(top = 4.dp))
            }
            Text(g.intro.pick(ar), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
            for ((i, step) in g.steps.withIndex()) {
                Text("${i + 1}. ${step.pick(ar)}", style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
            }
        }
        for ((i, f) in g.fields.withIndex()) {
            SecretField(f.label.pick(ar), f.help.pick(ar), f.stored, values.getOrElse(i) { "" }, !busy) { v ->
                values = values.mapIndexed { j, old -> if (j == i) v else old }
            }
        }
        Button(
            enabled = ready && values.any { it.isNotBlank() } && !busy,
            onClick = {
                a.saveSecrets(g.id, g.fields.mapIndexed { i, f -> f.name to values.getOrElse(i) { "" } }.toMap())
                values = List(g.fields.size) { "" }
            },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp).heightIn(min = 52.dp),
        ) { Text(stringResource(R.string.gw_save)) }
        Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
            Text(stringResource(R.string.gw_pair_title), style = MaterialTheme.typography.bodyLarge)
            if (g.paired) {
                Text(stringResource(R.string.gw_paired_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp, bottom = 8.dp))
                OutlinedButton(enabled = !busy, onClick = { a.unpair(g.id) }) { Text(stringResource(R.string.gw_unpair)) }
            } else {
                if (g.pairingCode != null && left > 0) {
                    Text("pair ${g.pairingCode}", style = MaterialTheme.typography.titleLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.padding(top = 6.dp))
                    Text(
                        stringResource(R.string.gw_expires, "${left / 60}:${(left % 60).toString().padStart(2, '0')}"),
                        style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp, bottom = 8.dp),
                    )
                } else {
                    Text(stringResource(R.string.gw_pair_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp, bottom = 8.dp))
                }
                OutlinedButton(enabled = hasSecrets && !busy, onClick = { a.pair(g.id) }) {
                    Text(stringResource(if (g.pairingCode != null && left > 0) R.string.gw_new_code else R.string.gw_make_code))
                }
                if (!hasSecrets) {
                    Text(stringResource(R.string.gw_pair_needs_token), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                }
            }
        }
        SwitchRow(stringResource(R.string.gw_enable, g.name), stringResource(R.string.gw_enable_help), g.enabled, hasSecrets && !busy) { a.setEnabled(g.id, it) }
        if (setUp) {
            TextButton(onClick = { a.remove(g) }, enabled = !busy, modifier = Modifier.padding(horizontal = 8.dp)) {
                Text(stringResource(R.string.gw_remove), color = Vara.colors.failed)
            }
        }
    }
}

/**
 * Settings -> Gateways of the computer (or phone Linux), drawn natively: every messaging platform VARA can be
 * reached from; the person sets up the ones they use. Only the paired private chat can talk to VARA.
 */
@Composable
fun HostGatewaysScreen(s: HostGatewaysState, a: HostGatewaysActions) {
    var now by rememberSaveable { mutableLongStateOf(System.currentTimeMillis()) }
    androidx.compose.runtime.DisposableEffect(Unit) {
        val handler = android.os.Handler(android.os.Looper.getMainLooper())
        val tick = object : Runnable {
            override fun run() {
                now = System.currentTimeMillis()
                handler.postDelayed(this, 1000)
            }
        }
        handler.postDelayed(tick, 1000)
        onDispose { handler.removeCallbacks(tick) }
    }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_gateways), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            val d = s.data
            if (d != null) {
                item { Text(stringResource(R.string.gw_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
                if (d.providers.isEmpty()) {
                    item { Banner(stringResource(R.string.gw_none, hostName(s.host)), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) }
                }
                for (g in d.providers) {
                    item(key = g.id) { GatewayCard(g, s.busy, now, a) }
                }
                item { Text(stringResource(R.string.gw_safety), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) }
            }
        }
    }
}

/* ---------------- memory ---------------- */

data class HostMemoryState(val host: HostView, val data: HostMemory?, val busy: Boolean = false, val error: Said? = null)

class HostMemoryActions(
    val back: () -> Unit,
    val setEnabled: (Boolean) -> Unit,
    val setAgentWrites: (String) -> Unit,
    val setMaxTokens: (Int) -> Unit,
    /** Replace one file's notes whole: scope user | project. */
    val saveNotes: (String, List<String>) -> Unit,
    val retry: () -> Unit,
)

/** One file of notes as one editable box (one note per line); saved whole, checked by the host. */
@Composable
private fun NotesBox(title: String, file: HostMemoryFile, enabled: Boolean, onSave: (List<String>) -> Unit) {
    val original = file.notes.joinToString("\n")
    var text by rememberSaveable(original) { mutableStateOf(original) }
    SectionLabel(title)
    Column(Modifier.padding(horizontal = 20.dp)) {
        if (file.file.isNotBlank()) {
            Text(file.file, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted, modifier = Modifier.padding(bottom = 6.dp))
        }
        OutlinedTextField(
            text, { text = it.take(20000) }, enabled = enabled,
            placeholder = { Text(stringResource(R.string.mem_placeholder)) },
            minLines = 5,
            modifier = Modifier.fillMaxWidth(),
        )
        if (text != original) {
            Button(
                enabled = enabled,
                onClick = { onSave(text.split("\n").map { it.replace(Regex("^\\s*[-*]\\s+"), "").trim() }.filter { it.isNotEmpty() }) },
                modifier = Modifier.padding(top = 8.dp),
            ) { Text(stringResource(R.string.save)) }
        }
    }
}

/**
 * Settings -> Memory of the computer (or phone Linux), drawn natively: the notes that survive between sessions,
 * exactly as they are on disk there. Secrets are refused by the host.
 */
@Composable
fun HostMemoryScreen(s: HostMemoryState, a: HostMemoryActions) {
    val d = s.data
    val en = !s.busy
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_memory), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (d == null) return@LazyColumn
            item { Text(stringResource(R.string.mem_intro, d.maxTokens), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
            item {
                Group {
                    SwitchRow(stringResource(R.string.mem_enable), stringResource(R.string.mem_enable_help), d.enabled, en) { a.setEnabled(it) }
                    ChoiceRow(
                        stringResource(R.string.mem_writes), stringResource(R.string.mem_writes_help),
                        listOf(
                            "ask" to stringResource(R.string.mem_w_ask),
                            "auto" to stringResource(R.string.mem_w_auto),
                            "off" to stringResource(R.string.mem_w_off),
                        ),
                        d.agentWrites, en,
                    ) { a.setAgentWrites(it) }
                    CommitRow(stringResource(R.string.mem_budget), stringResource(R.string.mem_budget_help), d.maxTokens.toString(), "50-2000", true, en) { v ->
                        v.toIntOrNull()?.takeIf { it in 50..2000 }?.let(a.setMaxTokens)
                    }
                }
            }
            item { NotesBox(stringResource(R.string.mem_project), d.project, en) { a.saveNotes("project", it) } }
            item { NotesBox(stringResource(R.string.mem_user), d.user, en) { a.saveNotes("user", it) } }
        }
    }
}
