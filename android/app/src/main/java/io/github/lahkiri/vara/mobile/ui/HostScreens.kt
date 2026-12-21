package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.clickable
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
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.HostAgentSettings
import io.github.lahkiri.vara.mobile.HostBudget
import io.github.lahkiri.vara.mobile.HostModel
import io.github.lahkiri.vara.mobile.HostPreset
import io.github.lahkiri.vara.mobile.HostProvider
import io.github.lahkiri.vara.mobile.HostProviders
import io.github.lahkiri.vara.mobile.HostTarget
import io.github.lahkiri.vara.mobile.R

/** Which VARA a settings screen changes, and what to call it ("Wissem-PC", or the phone's Linux). */
data class HostView(val target: HostTarget, val name: String)

@Composable
fun hostName(h: HostView): String = if (h.target == HostTarget.LINUX) stringResource(R.string.hs_linux_name) else h.name

/** Busy line under the bar and the host's refusal, said plainly. Shared by every settings screen of a host. */
@Composable
internal fun HostStatus(busy: Boolean, error: String?, retry: (() -> Unit)?) {
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (error != null) Banner(error, "bad", VIcons.Warning, action = retry?.let { r -> { TextButton(onClick = r) { Text(stringResource(R.string.retry)) } } })
}

/* ---------------- the hub ---------------- */

data class HostHubState(val host: HostView, val defaultModel: String?, val busy: Boolean = false, val error: String? = null)

class HostHubActions(val back: () -> Unit, val models: () -> Unit, val agent: () -> Unit, val workspaces: () -> Unit, val team: () -> Unit, val schedule: () -> Unit, val retry: () -> Unit)

/**
 * Settings of the computer (or of the phone's Linux), drawn natively. The same settings as that VARA's browser
 * page; each change is made by that VARA, which checks it is the owner asking.
 */
@Composable
fun HostHubScreen(s: HostHubState, a: HostHubActions) {
    val name = hostName(s.host)
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_title, name), onBack = a.back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item { Text(stringResource(R.string.hs_intro, name), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
            item { SectionLabel(stringResource(R.string.hs_agent)) }
            item {
                Group {
                    ListRow(
                        stringResource(R.string.hs_models),
                        subtitle = s.defaultModel?.let { stringResource(R.string.hs_models_sub, "\u2068$it\u2069") },
                        icon = VIcons.Key, onClick = a.models,
                    )
                    ListRow(
                        stringResource(R.string.hs_agent_settings),
                        subtitle = stringResource(R.string.hs_agent_sub),
                        icon = VIcons.Tune, onClick = a.agent,
                    )
                }
            }
            item { SectionLabel(stringResource(R.string.hs_people)) }
            item {
                Group {
                    ListRow(
                        stringResource(R.string.hs_workspaces),
                        subtitle = stringResource(R.string.hs_workspaces_sub),
                        icon = VIcons.Folder, onClick = a.workspaces,
                    )
                    ListRow(
                        stringResource(R.string.hs_team),
                        subtitle = stringResource(R.string.hs_team_sub),
                        icon = VIcons.People, onClick = a.team,
                    )
                    ListRow(
                        stringResource(R.string.hs_schedule),
                        subtitle = stringResource(R.string.hs_schedule_sub),
                        icon = VIcons.History, onClick = a.schedule,
                    )
                }
            }
        }
    }
}

/* ---------------- providers ---------------- */

data class HostProvidersState(val host: HostView, val data: HostProviders?, val cheap: String, val busy: Boolean = false, val error: String? = null)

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
                item { Text(stringResource(R.string.pr_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
                item {
                    Group {
                        ListRow(stringResource(R.string.pr_main), subtitle = "\u2068${d.activeModel.ifBlank { "—" }}\u2069 · ${d.providers.firstOrNull { it.active }?.label ?: d.activeName}", icon = VIcons.Chat)
                        ListRow(stringResource(R.string.pr_cheap), subtitle = if (s.cheap.isBlank()) stringResource(R.string.pr_cheap_none) else "\u2068${s.cheap}\u2069", icon = VIcons.Coin)
                    }
                }
                item { SectionLabel(stringResource(R.string.pr_list)) }
                item {
                    Group {
                        for (p in d.providers) {
                            ListRow(
                                p.label,
                                subtitle = "${keyText(p)} · ${stringResource(R.string.pr_models_n, p.models.size)}",
                                icon = VIcons.Server,
                                iconTint = if (!p.keyless && p.key == "none") Vara.colors.failed else if (p.models.any { it.status == "ok" }) Vara.colors.done else null,
                                onClick = { a.open(p.name) },
                                trailing = if (p.active) ({ Pill(stringResource(R.string.pr_default), MaterialTheme.colorScheme.primary) }) else null,
                            )
                        }
                    }
                }
                item {
                    OutlinedButton(onClick = a.add, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).heightIn(min = 48.dp)) { Text(stringResource(R.string.pr_add)) }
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
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 20.dp, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Dot(when (m.status) { "ok" -> Vara.colors.done; "failed" -> Vara.colors.failed; else -> Vara.colors.muted })
            Spacer(Modifier.width(10.dp))
            Text(m.id, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.weight(1f))
        }
        FlowRow(Modifier.padding(start = 18.dp, top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (m.active) Pill(stringResource(R.string.pr_main), MaterialTheme.colorScheme.primary)
            if (cheap) Pill(stringResource(R.string.pr_cheap), Vara.colors.done)
            Text(
                stringResource(when (m.status) { "ok" -> R.string.pr_status_ok; "failed" -> R.string.pr_status_failed; else -> R.string.pr_status_unknown }),
                style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted,
            )
            m.contextTokens?.let {
                val t = "\u2068${tokenCount(it)}\u2069"
                Text(stringResource(if (m.contextOrigin == "assumed") R.string.pr_ctx_guess else R.string.pr_ctx, t), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted)
            }
            m.thinking?.let { Text(stringResource(R.string.pr_think, thinkingName(it)), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted) }
        }
        if (m.status == "failed" && m.statusDetail != null) Text(m.statusDetail, style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, maxLines = 3, modifier = Modifier.padding(start = 18.dp, top = 2.dp))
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
                    Column(Modifier.padding(horizontal = 16.dp)) {
                        Text(keyText(p), style = MaterialTheme.typography.bodyMedium, color = if (p.key == "none") Vara.colors.failed else Vara.colors.done)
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
                FlowRow(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(enabled = !s.busy, onClick = a.fetch) { Text(stringResource(R.string.pr_fetch)) }
                    OutlinedButton(enabled = !s.busy && p.models.isNotEmpty(), onClick = a.testAll) { Text(stringResource(R.string.pr_test_all)) }
                    if (!p.active) Button(enabled = !s.busy && p.models.isNotEmpty(), onClick = a.makeDefault) { Text(stringResource(R.string.pr_make_default)) }
                }
            }
            item { SectionLabel(stringResource(R.string.pr_models)) }
            if (p.models.size > 6) item {
                OutlinedTextField(filter, { filter = it.take(80) }, singleLine = true, placeholder = { Text(stringResource(R.string.pr_filter)) }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp))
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

class HostAddActions(val back: () -> Unit, val preset: (HostPreset, String?) -> Unit, val custom: (name: String, type: String, baseUrl: String, keyless: Boolean, key: String?) -> Unit)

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
    val preset = presets.firstOrNull { it.name == pick }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.pr_add), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, null) }
            item { SectionLabel(stringResource(R.string.pr_presets)) }
            item {
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (p in presets) FilterChip(selected = pick == p.name, onClick = { pick = p.name }, label = { Text(p.label) })
                    FilterChip(selected = pick == "custom", onClick = { pick = "custom" }, label = { Text(stringResource(R.string.pr_custom)) })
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
                    Column(Modifier.padding(horizontal = 16.dp)) {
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
            val needsKey = if (preset != null) !preset.keyless else !keyless
            if (needsKey) item {
                OutlinedTextField(
                    key, { key = it.take(4000) }, singleLine = true, label = { Text(stringResource(R.string.pr_key)) },
                    placeholder = { Text(stringResource(R.string.pr_key_later)) },
                    visualTransformation = PasswordVisualTransformation(),
                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                )
            }
            item {
                val ok = !s.busy && (preset != null || (providerNameValid(name) && base.trim().startsWith("http")))
                Button(
                    enabled = ok,
                    onClick = {
                        val k = key.trim().ifEmpty { null }?.takeIf { needsKey }
                        if (preset != null) a.preset(preset, k) else a.custom(name, type, base.trim(), keyless, k)
                    },
                    modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
                ) { Text(stringResource(R.string.pr_add_go)) }
            }
        }
    }
}


/* ---------------- agent settings (B2) ---------------- */

data class HostAgentState(val host: HostView, val data: HostAgentSettings?, val busy: Boolean = false, val error: String? = null)

class HostAgentActions(val back: () -> Unit, val patch: (org.json.JSONObject) -> Unit, val retry: () -> Unit)

private fun agentPatch(key: String, value: Any): org.json.JSONObject =
    org.json.JSONObject().put("agent", org.json.JSONObject().put(key, value))

@Composable
internal fun SettingRow(title: String, help: String, control: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp)) {
        Text(title, style = MaterialTheme.typography.bodyLarge)
        Text(help, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp, bottom = 8.dp))
        control()
    }
}

@Composable
internal fun SwitchRow(title: String, help: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(help, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp))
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
                    ChoiceRow(stringResource(R.string.ag_ask), stringResource(R.string.ag_ask_help),
                        listOf("risky" to stringResource(R.string.ag_ask_risky), "all" to stringResource(R.string.ag_ask_all), "off" to stringResource(R.string.ag_ask_off)), d.shellApproval, en) { a.patch(agentPatch("shellApproval", it)) }
                    ChoiceRow(stringResource(R.string.ag_privacy), stringResource(R.string.ag_privacy_help),
                        listOf("ask" to stringResource(R.string.ag_privacy_ask), "block" to stringResource(R.string.ag_privacy_block), "open" to stringResource(R.string.ag_privacy_open)), d.privacy, en) { a.patch(agentPatch("privacy", it)) }
                    ChoiceRow(stringResource(R.string.ag_wait), stringResource(R.string.ag_wait_help),
                        listOf("5" to stringResource(R.string.ag_wait_5), "15" to stringResource(R.string.ag_wait_15), "60" to stringResource(R.string.ag_wait_60), "0" to stringResource(R.string.ag_wait_off)),
                        d.approvalTimeoutMin.toString(), en) { a.patch(agentPatch("approvalTimeoutMin", it.toInt())) }
                    ChoiceRow(stringResource(R.string.ag_chats), stringResource(R.string.ag_chats_help),
                        listOf("off" to stringResource(R.string.ag_chats_off), "workspace" to stringResource(R.string.ag_chats_workspace), "all" to stringResource(R.string.ag_chats_all)), d.otherChats, en) { a.patch(agentPatch("otherChats", it)) }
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
                    SwitchRow(stringResource(R.string.ag_publish), stringResource(R.string.ag_publish_help), d.allowPublish, en) {
                        a.patch(org.json.JSONObject().put("allowPublish", it))
                    }
                }
            }

            item { SectionLabel(stringResource(R.string.ag_swarm)) }
            item {
                Group {
                    CommitRow(stringResource(R.string.ag_swarm_tasks), stringResource(R.string.ag_swarm_tasks_help), d.swarmTasks.toString(), "1-4", true, en) { v ->
                        v.toIntOrNull()?.let { a.patch(org.json.JSONObject().put("swarm", org.json.JSONObject().put("maxTasks", it))) }
                    }
                    CommitRow(stringResource(R.string.ag_swarm_parallel), stringResource(R.string.ag_swarm_parallel_help), d.swarmParallel.toString(), "1-3", true, en) { v ->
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
