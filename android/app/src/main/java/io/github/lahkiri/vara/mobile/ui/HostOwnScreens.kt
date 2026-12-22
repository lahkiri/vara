package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.AgentHint
import io.github.lahkiri.vara.mobile.HostHealth
import io.github.lahkiri.vara.mobile.HostLimits
import io.github.lahkiri.vara.mobile.HostMode
import io.github.lahkiri.vara.mobile.HostOwnAgent
import io.github.lahkiri.vara.mobile.Mentions
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said

/* ---------------- your agents ---------------- */

val AGENT_COLORS = listOf("blue", "green", "purple", "orange", "red", "teal", "pink", "yellow", "gray")

/** What the pages of this file show: each reads its own part. */
data class HostOwnState(
    val host: HostView,
    val agents: List<HostOwnAgent>? = null,
    val modes: List<HostMode>? = null,
    val limits: HostLimits? = null,
    val health: List<HostHealth>? = null,
    val version: String? = null,
    val busy: Boolean = false,
    val error: Said? = null,
)

class HostListActions(val back: () -> Unit, val open: (String?) -> Unit, val retry: () -> Unit)
class HostAgentEditActions(val back: () -> Unit, val save: (HostOwnAgent) -> Unit, val delete: (String) -> Unit)
class HostModeEditActions(val back: () -> Unit, val save: (HostMode) -> Unit, val delete: (String) -> Unit)

@Composable
private fun Page(s: HostOwnState, title: String, back: () -> Unit, retry: (() -> Unit)?, content: androidx.compose.foundation.lazy.LazyListScope.() -> Unit) =
    Scaffold(topBar = { VaraTopBar(title, onBack = back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize().imePadding(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, retry) }
            content()
        }
    }

/** Agents you call by name: type @Name in any session of this VARA. */
@Composable
fun HostAgentsScreen(s: HostOwnState, a: HostListActions) = Page(s, stringResource(R.string.hs_agents), a.back, a.retry) {
    val list = s.agents ?: return@Page
    item { Text(stringResource(R.string.oa_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 14.dp)) }
    item {
        for (x in list) Column(Modifier.fillMaxWidth().clickable { a.open(x.name) }) {
            Line()
            Row(Modifier.padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                AgentTag(AgentHint(x.name, x.color, x.description))
                Text(x.description.ifBlank { stringResource(if (x.work) R.string.oa_work else R.string.oa_reads) }, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 2, modifier = Modifier.padding(start = 12.dp).weight(1f))
            }
        }
        if (list.isNotEmpty()) Line()
    }
    item { OutlinedButton(onClick = { a.open(null) }, enabled = !s.busy, modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) { Text(stringResource(R.string.oa_new)) } }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostAgentEditScreen(s: HostOwnState, name: String?, a: HostAgentEditActions) {
    val old = s.agents?.firstOrNull { it.name == name }
    var id by rememberSaveable { mutableStateOf(old?.name ?: "") }
    var about by rememberSaveable { mutableStateOf(old?.description ?: "") }
    var role by rememberSaveable { mutableStateOf(old?.instructions ?: "") }
    var color by rememberSaveable { mutableStateOf(old?.color ?: "blue") }
    var work by rememberSaveable { mutableStateOf(old?.work ?: false) }
    val ok = Regex("^[A-Za-z][A-Za-z0-9_-]{0,23}$").matches(id)
    Page(s, old?.name ?: stringResource(R.string.oa_new), a.back, null) {
        item {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (old == null) OutlinedTextField(
                    id, { id = it.trim().take(24) }, singleLine = true, label = { Text(stringResource(R.string.oa_name)) }, isError = id.isNotEmpty() && !ok, supportingText = { Text(stringResource(R.string.oa_name_help)) },
                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(about, { about = it.take(200) }, singleLine = true, label = { Text(stringResource(R.string.oa_about)) }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(role, { role = it.take(1000) }, minLines = 5, label = { Text(stringResource(R.string.oa_role)) }, supportingText = { Text(stringResource(R.string.oa_role_help)) }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.fillMaxWidth())
                Text(stringResource(R.string.oa_color), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (c in AGENT_COLORS) {
                        val on = c == color
                        Box(
                            Modifier.size(38.dp).clip(CircleShape).border(if (on) 2.dp else 0.dp, if (on) MaterialTheme.colorScheme.onSurface else Color.Transparent, CircleShape)
                                .clickable { color = c }.semantics { contentDescription = c; selected = on }.padding(5.dp).background(Color(Mentions.argb(c)), CircleShape),
                        )
                    }
                }
            }
        }
        item { SwitchRow(stringResource(R.string.oa_may_work), stringResource(R.string.oa_may_work_help), work, !s.busy) { work = it } }
        item {
            Button(onClick = { a.save(HostOwnAgent(old?.name ?: id, work, role.trim(), color, about.trim())) }, enabled = !s.busy && (old != null || ok) && role.isNotBlank(), modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp).heightIn(min = 50.dp)) { Text(stringResource(R.string.save)) }
            if (old != null) TextButton(onClick = { a.delete(old.name) }, enabled = !s.busy, modifier = Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.oa_delete), color = Vara.colors.failed) }
        }
    }
}

/* ---------------- your modes ---------------- */

@Composable
fun HostModesScreen(s: HostOwnState, a: HostListActions) = Page(s, stringResource(R.string.hs_modes), a.back, a.retry) {
    val list = s.modes ?: return@Page
    item { Text(stringResource(R.string.om_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 14.dp)) }
    item {
        Group { for (m in list) ListRow(m.name, subtitle = m.description.ifBlank { null }, value = modeName(m.base), onClick = { a.open(m.name) }) }
    }
    item { OutlinedButton(onClick = { a.open(null) }, enabled = !s.busy, modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) { Text(stringResource(R.string.om_new)) } }
}

@Composable
fun HostModeEditScreen(s: HostOwnState, name: String?, a: HostModeEditActions) {
    val old = s.modes?.firstOrNull { it.name == name }
    var id by rememberSaveable { mutableStateOf(old?.name ?: "") }
    var about by rememberSaveable { mutableStateOf(old?.description ?: "") }
    var base by rememberSaveable { mutableStateOf(old?.base ?: "plan") }
    var lists by rememberSaveable { mutableStateOf(listOf(old?.allowTools, old?.denyTools, old?.allowCommands, old?.denyCommands).map { it.orEmpty().joinToString("\n") }) }
    val ok = Regex("^[a-z][a-z0-9_-]{0,29}$").matches(id) && id != "plan" && id != "build"
    fun lines(i: Int) = lists[i].lines().map { it.trim() }.filter { it.isNotEmpty() }
    Page(s, old?.name ?: stringResource(R.string.om_new), a.back, null) {
        item {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (old == null) OutlinedTextField(
                    id, { id = it.trim().lowercase().take(30) }, singleLine = true, label = { Text(stringResource(R.string.oa_name)) }, isError = id.isNotEmpty() && !ok, supportingText = { Text(stringResource(R.string.om_name_help)) },
                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(about, { about = it.take(300) }, singleLine = true, label = { Text(stringResource(R.string.om_about)) }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for (b in listOf("plan", "build")) FilterChip(selected = base == b, onClick = { base = b }, label = { Text(modeName(b)) }) }
                Text(stringResource(R.string.om_base_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                for ((i, label) in listOf(R.string.om_allow_tools, R.string.om_deny_tools, R.string.om_allow_cmds, R.string.om_deny_cmds).withIndex()) OutlinedTextField(
                    lists[i], { v -> lists = lists.mapIndexed { n, x -> if (n == i) v.take(4000) else x } }, minLines = 2, label = { Text(stringResource(label)) },
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth(),
                )
                Text(stringResource(R.string.om_lists_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
            }
        }
        item {
            Button(onClick = { a.save(HostMode(old?.name ?: id, about.trim(), base, lines(0), lines(1), lines(2), lines(3))) }, enabled = !s.busy && (old != null || ok), modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp).heightIn(min = 50.dp)) { Text(stringResource(R.string.save)) }
            if (old != null) TextButton(onClick = { a.delete(old.name) }, enabled = !s.busy, modifier = Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.om_delete), color = Vara.colors.failed) }
        }
    }
}

/* ---------------- the limit of that VARA, and what its computer has ---------------- */

class HostLimitsActions(val back: () -> Unit, val patch: (org.json.JSONObject) -> Unit, val retry: () -> Unit)

/** The owner's limit over every session of that VARA, and how it saves. The month itself is under Settings → Cost. */
@Composable
fun HostLimitsScreen(s: HostOwnState, a: HostLimitsActions) = Page(s, stringResource(R.string.hs_limits), a.back, a.retry) {
    val l = s.limits ?: return@Page
    fun limits(k: String, v: Any) = a.patch(org.json.JSONObject().put("limits", org.json.JSONObject().put(k, v)))
    item {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
            Text("$" + money(l.spent), style = MaterialTheme.typography.headlineSmall)
            Text(listOfNotNull(stringResource(R.string.ol_month), l.forecast?.let { stringResource(R.string.ol_forecast, apart("$" + money(it))) }).joinToString(stringResource(R.string.comma)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
        }
    }
    item {
        ChoiceRow(stringResource(R.string.ol_limit), stringResource(R.string.ol_limit_help), listOf("none" to stringResource(R.string.ol_none), "usd" to stringResource(R.string.ol_usd), "tokens" to stringResource(R.string.ol_tokens)) + if (l.unit == "percent") listOf("percent" to stringResource(R.string.ol_percent)) else emptyList(), l.unit, !s.busy) { limits("unit", it) }
    }
    if (l.unit == "usd" || l.unit == "tokens") {
        item { CommitRow(stringResource(R.string.ol_amount), stringResource(if (l.unit == "usd") R.string.ol_usd else R.string.ol_tokens), if (l.amount % 1.0 == 0.0) l.amount.toLong().toString() else l.amount.toString(), "", true, !s.busy) { v -> v.replace(',', '.').toDoubleOrNull()?.takeIf { it >= 0 }?.let { limits("amount", it) } } }
    }
    if (l.unit != "none") {
        item {
            ChoiceRow(stringResource(R.string.ol_period), stringResource(R.string.ol_period_help), listOf("day" to stringResource(R.string.ol_day), "week" to stringResource(R.string.ol_week), "month" to stringResource(R.string.ol_each_month)) + if (l.window == "rolling") listOf("rolling" to stringResource(R.string.ol_rolling, l.hours)) else emptyList(), l.window, !s.busy) {
                a.patch(org.json.JSONObject().put("limits", org.json.JSONObject().put("window", org.json.JSONObject().put("kind", it))))
            }
        }
        item { SwitchRow(stringResource(R.string.ol_stop), stringResource(R.string.ol_stop_help), l.stop, !s.busy) { limits("stop", it) } }
        item { SwitchRow(stringResource(R.string.ol_slow), stringResource(R.string.ol_slow_help, l.ecoAt), l.autoEco, !s.busy) { limits("autoEco", it) } }
    }
    item { SectionLabel(stringResource(R.string.ol_less)) }
    item { SwitchRow(stringResource(R.string.ol_outline), stringResource(R.string.ol_outline_help), l.smartRead, !s.busy) { a.patch(org.json.JSONObject().put("context", org.json.JSONObject().put("smartRead", it))) } }
    item { SwitchRow(stringResource(R.string.ol_fold), stringResource(R.string.ol_fold_help), l.summarize, !s.busy) { a.patch(org.json.JSONObject().put("context", org.json.JSONObject().put("summarize", it))) } }
}

/** What that computer has of the few things VARA leans on. */
@Composable
fun HostHealthScreen(s: HostOwnState, a: HostListActions) = Page(s, stringResource(R.string.hs_about), a.back, a.retry) {
    item { Group { ListRow("VARA", value = s.version?.removePrefix("v") ?: "—") } }
    val lines = s.health ?: return@Page
    item { SectionLabel(stringResource(R.string.oh_health)) }
    item {
        Group {
            for (h in lines) {
                val (title, good, bad) = when (h.key) {
                    "node" -> Triple("Node.js", R.string.oh_node, R.string.oh_node)
                    "git" -> Triple("Git", R.string.oh_git, R.string.oh_git_no)
                    "rg" -> Triple("ripgrep", R.string.oh_rg, R.string.oh_rg_no)
                    "keys" -> Triple(stringResource(R.string.oh_keys), R.string.oh_keys_help, R.string.oh_keys_help)
                    "browser" -> Triple(stringResource(R.string.oh_browser), R.string.oh_browser_yes, R.string.oh_browser_no)
                    else -> continue
                }
                ListRow(title, subtitle = stringResource(if (h.ok) good else bad), value = h.value.ifBlank { null }, subtitleColor = if (h.ok) null else Vara.colors.waiting)
            }
        }
    }
}
