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
private fun HostStatus(busy: Boolean, error: String?, retry: (() -> Unit)?) {
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (error != null) Banner(error, "bad", VIcons.Warning, action = retry?.let { r -> { TextButton(onClick = r) { Text(stringResource(R.string.retry)) } } })
}

/* ---------------- the hub ---------------- */

data class HostHubState(val host: HostView, val defaultModel: String?, val busy: Boolean = false, val error: String? = null)

class HostHubActions(val back: () -> Unit, val models: () -> Unit, val retry: () -> Unit)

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
