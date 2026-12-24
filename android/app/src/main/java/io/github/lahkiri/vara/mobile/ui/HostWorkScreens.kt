package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.HostCreatedInvite
import io.github.lahkiri.vara.mobile.HostGrant
import io.github.lahkiri.vara.mobile.HostGuest
import io.github.lahkiri.vara.mobile.HostInvite
import io.github.lahkiri.vara.mobile.HostJob
import io.github.lahkiri.vara.mobile.HostReach
import io.github.lahkiri.vara.mobile.HostSchedule
import io.github.lahkiri.vara.mobile.HostTeam
import io.github.lahkiri.vara.mobile.HostWay
import io.github.lahkiri.vara.mobile.HostWorkspace
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said
import io.github.lahkiri.vara.mobile.grantProblem
import io.github.lahkiri.vara.mobile.presetGrant

/**
 * Workspaces, Team/guests and Scheduling of one VARA host, drawn natively — the same data and the same
 * owner-only routes as that VARA's browser page (workspaces and team) and its `vara schedule` command
 * (scheduling, which has no browser page). Every change is made and checked by that VARA.
 */

@Composable
private fun RefreshAction(retry: () -> Unit) {
    IconButton(onClick = retry) { Icon(VIcons.Refresh, stringResource(R.string.refresh)) }
}

@Composable
private fun HostBar(title: String, host: HostView, back: () -> Unit, retry: (() -> Unit)? = null) {
    VaraTopBar(
        title, onBack = back,
        subtitle = { Text(hostName(host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) },
        actions = { if (retry != null) RefreshAction(retry) },
    )
}

@Composable
private fun Intro(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp))
}

/** A labelled text field with its help under it. [ltr] for paths, specs and ids, even in Arabic. */
@Composable
private fun FieldRow(
    label: String, value: String, onChange: (String) -> Unit, help: String? = null,
    singleLine: Boolean = true, ltr: Boolean = false, number: Boolean = false, decimal: Boolean = false,
    enabled: Boolean = true, minLines: Int = 1, placeholder: String? = null,
) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp)) {
        OutlinedTextField(
            value, onChange, singleLine = singleLine, enabled = enabled, minLines = minLines,
            label = { Text(label) },
            placeholder = placeholder?.let { { Text(it) } },
            keyboardOptions = KeyboardOptions(keyboardType = if (decimal) KeyboardType.Decimal else if (number) KeyboardType.Number else KeyboardType.Text),
            textStyle = if (ltr) MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr) else MaterialTheme.typography.bodyLarge,
            modifier = Modifier.fillMaxWidth(),
        )
        if (help != null) Text(help, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
    }
}

internal fun whenText(iso: String): String = "\u2068${shortTime(iso)}\u2069"

/* ---------------- workspaces ---------------- */

data class HostWorkspacesState(val host: HostView, val data: List<HostWorkspace>?, val busy: Boolean = false, val error: Said? = null)

class HostWorkspacesActions(val back: () -> Unit, val open: (String?) -> Unit, val retry: () -> Unit)

@Composable
fun HostWorkspacesScreen(s: HostWorkspacesState, a: HostWorkspacesActions) {
    Scaffold(topBar = { HostBar(stringResource(R.string.ws_title), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item { Intro(stringResource(R.string.ws_intro)) }
            val data = s.data
            if (data != null) {
                if (data.isEmpty()) {
                    item { EmptyState(VIcons.Folder, stringResource(R.string.ws_title), stringResource(R.string.ws_none)) }
                } else {
                    item {
                        Group {
                            for (w in data) {
                                val sub = listOfNotNull(
                                    stringResource(R.string.ws_chats, w.sessions),
                                    w.folder.ifBlank { null }?.let { "\u2068$it\u2069" },
                                    w.instructions.lineSequence().firstOrNull { it.isNotBlank() },
                                ).joinToString(stringResource(R.string.comma))
                                ListRow(w.name, subtitle = sub, icon = VIcons.Folder, onClick = { a.open(w.id) })
                            }
                        }
                    }
                }
                item {
                    Button(
                        onClick = { a.open(null) }, enabled = !s.busy,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp).heightIn(min = 52.dp),
                    ) { Text(stringResource(R.string.ws_new)) }
                }
            }
        }
    }
}

data class HostWorkspaceEditState(val host: HostView, val workspace: HostWorkspace?, val isNew: Boolean, val busy: Boolean = false, val error: Said? = null)

class HostWorkspaceEditActions(
    val back: () -> Unit,
    val save: (name: String, instructions: String, folder: String) -> Unit,
    val delete: () -> Unit,
    val retry: () -> Unit,
)

@Composable
fun HostWorkspaceEditScreen(s: HostWorkspaceEditState, a: HostWorkspaceEditActions) {
    val w = s.workspace
    var name by rememberSaveable(w?.id) { mutableStateOf(w?.name.orEmpty()) }
    var instructions by rememberSaveable(w?.id) { mutableStateOf(w?.instructions.orEmpty()) }
    var folder by rememberSaveable(w?.id) { mutableStateOf(w?.folder.orEmpty()) }
    Scaffold(topBar = { HostBar(stringResource(if (s.isNew) R.string.ws_new else R.string.ws_edit), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (!s.isNew && w == null) return@LazyColumn
            item { FieldRow(stringResource(R.string.ws_name), name, { name = it.take(80) }, enabled = !s.busy) }
            item {
                FieldRow(
                    stringResource(R.string.ws_instructions), instructions, { instructions = it.take(8000) },
                    help = stringResource(R.string.ws_instructions_help), singleLine = false, minLines = 5, enabled = !s.busy,
                )
            }
            item {
                FieldRow(
                    stringResource(R.string.ws_folder), folder, { folder = it.take(1000) },
                    help = stringResource(R.string.ws_folder_help, hostName(s.host)), ltr = true, enabled = !s.busy,
                    placeholder = "/path/to/project",
                )
            }
            item {
                Button(
                    onClick = { a.save(name.trim(), instructions, folder.trim()) },
                    enabled = !s.busy && name.isNotBlank(),
                    modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
                ) { Text(stringResource(R.string.save)) }
            }
            if (!s.isNew) item {
                TextButton(onClick = a.delete, enabled = !s.busy, modifier = Modifier.padding(horizontal = 8.dp)) {
                    Text(stringResource(R.string.ws_delete), color = Vara.colors.failed)
                }
            }
        }
    }
}

/* ---------------- the grant form (invite and guest edit share it) ---------------- */

@Composable
private fun GrantSwitch(title: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(12.dp))
        Switch(checked = checked, onCheckedChange = onChange, enabled = enabled)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GrantForm(
    initial: HostGrant, models: List<String>, currentModel: String, host: HostView,
    enabled: Boolean, onChange: (HostGrant) -> Unit,
) {
    var grant by remember(initial) { mutableStateOf(initial) }
    var calls by remember(initial) { mutableStateOf(initial.maxModelCalls?.toString().orEmpty()) }
    var cost by remember(initial) { mutableStateOf(initial.maxCostUsd?.toString().orEmpty()) }
    fun set(next: HostGrant) {
        // Plan is the ceiling: nothing to switch to, whatever the switch said before.
        val fixed = if (next.mode == "plan") next.copy(canChangeMode = false) else next
        grant = fixed
        onChange(fixed)
    }
    Group {
        GrantSwitch(stringResource(R.string.tm_can_watch), grant.watch, enabled) { set(grant.copy(watch = it)) }
        GrantSwitch(stringResource(R.string.tm_can_send), grant.sendShared, enabled) { set(grant.copy(sendShared = it)) }
        GrantSwitch(stringResource(R.string.tm_can_own), grant.ownSession, enabled) { set(grant.copy(ownSession = it)) }
        GrantSwitch(stringResource(R.string.tm_can_interrupt), grant.canInterrupt, enabled) { set(grant.copy(canInterrupt = it)) }
        ChoiceRow(
            stringResource(R.string.tm_power), "",
            listOf("plan" to stringResource(R.string.tm_power_plan), "build" to stringResource(R.string.tm_power_build)),
            grant.mode, enabled,
        ) { set(grant.copy(mode = it)) }
        if (grant.mode == "build") {
            Banner(stringResource(R.string.tm_build_warn, hostName(host)), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp))
        }
        GrantSwitch(stringResource(R.string.tm_can_change_mode), grant.canChangeMode, enabled && grant.mode == "build") { set(grant.copy(canChangeMode = it)) }
        ChoiceRow(
            stringResource(R.string.tm_models),
            if (currentModel.isNotBlank()) stringResource(R.string.tm_current_model, "\u2068$currentModel\u2069") else "",
            listOf(
                "locked" to stringResource(R.string.tm_models_locked),
                "list" to stringResource(R.string.tm_models_list),
                "any" to stringResource(R.string.tm_models_any),
            ),
            grant.modelPolicy, enabled,
        ) { set(grant.copy(modelPolicy = it)) }
        if (grant.modelPolicy == "list") {
            // Models the grant already names stay listed even if they are not the active provider's.
            val choices = (models + grant.allowedModels).distinct()
            Column(Modifier.padding(horizontal = 12.dp)) {
                for (m in choices) {
                    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = m in grant.allowedModels, enabled = enabled,
                            onCheckedChange = { on -> set(grant.copy(allowedModels = if (on) grant.allowedModels + m else grant.allowedModels - m)) },
                        )
                        Text(m, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr))
                    }
                }
                if (grant.allowedModels.isEmpty()) {
                    Text(stringResource(R.string.tm_models_none), style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                }
            }
        }
        FieldRow(
            stringResource(R.string.tm_max_calls), calls,
            { v ->
                calls = v.filter { it.isDigit() }.take(9)
                set(grant.copy(maxModelCalls = if (calls.isEmpty()) null else calls.toIntOrNull() ?: 0))
            },
            help = stringResource(R.string.tm_cap_help), ltr = true, number = true, enabled = enabled,
        )
        FieldRow(
            stringResource(R.string.tm_max_cost), cost,
            { v ->
                cost = v.replace(',', '.').filter { it.isDigit() || it == '.' }.take(12)
                set(grant.copy(maxCostUsd = if (cost.isEmpty()) null else cost.toDoubleOrNull() ?: 0.0))
            },
            help = stringResource(R.string.tm_cap_help), ltr = true, decimal = true, enabled = enabled,
        )
        val problem = grantProblem(grant)
        if (problem == "calls" || problem == "cost") {
            Banner(stringResource(R.string.tm_cap_bad), "bad", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp))
        }
    }
}

@Composable
private fun presetName(preset: String): String = stringResource(
    when (preset) {
        "viewer" -> R.string.tm_preset_viewer
        "participant" -> R.string.tm_preset_participant
        "collaborator" -> R.string.tm_preset_collaborator
        else -> R.string.tm_preset_custom
    },
)

/* ---------------- team ---------------- */

data class HostTeamState(val host: HostView, val data: HostTeam?, val busy: Boolean = false, val error: Said? = null)

class HostTeamActions(
    val back: () -> Unit,
    val create: () -> Unit,
    val edit: (HostGuest) -> Unit,
    val revokeGuest: (HostGuest) -> Unit,
    val revokeInvite: (HostInvite) -> Unit,
    val retry: () -> Unit,
    /** Close "lan" or "public". */
    val closeWay: (String) -> Unit = {},
)

/** How people get in now, with the way to close it. Nothing open: only the machine itself. */
@Composable
private fun WaysIn(r: HostReach, busy: Boolean, close: (String) -> Unit) {
    val open = listOf("lan", "public").filter { r.of(it).state == "on" || r.of(it).state == "opening" }
    if (open.isEmpty()) {
        Text(stringResource(R.string.tm_ways_none), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
        return
    }
    Group {
        for (where in open) {
            val w = r.of(where)
            Line()
            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                Text(stringResource(if (where == "lan") R.string.tm_way_lan else R.string.tm_way_public), style = MaterialTheme.typography.titleMedium)
                w.url?.let { Text(it, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp)) }
                val note = when {
                    w.state == "opening" -> stringResource(R.string.tm_opening)
                    w.fixed -> stringResource(R.string.tm_way_fixed)
                    w.expiresAt != null -> stringResource(R.string.tm_way_until, whenText(w.expiresAt))
                    else -> null
                }
                if (note != null) Text(note, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
                if (!w.fixed) TextButton(onClick = { close(where) }, enabled = !busy) { Text(stringResource(R.string.tm_way_close), color = Vara.colors.failed) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostTeamScreen(s: HostTeamState, a: HostTeamActions) {
    Scaffold(topBar = { HostBar(stringResource(R.string.tm_title), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item { Intro(stringResource(R.string.tm_intro, hostName(s.host))) }
            val data = s.data
            if (data != null) {
                item {
                    Button(
                        onClick = a.create, enabled = !s.busy,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp).heightIn(min = 52.dp),
                    ) { Text(stringResource(R.string.tm_create)) }
                }
                item { SectionLabel(stringResource(R.string.tm_guests)) }
                if (data.guests.isEmpty()) {
                    item { Text(stringResource(R.string.tm_no_guests), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) }
                } else {
                    item {
                        Group {
                            for (g in data.guests) {
                                Line()
                                Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(g.name, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                                        Pill(presetName(g.grant.preset), MaterialTheme.colorScheme.primary)
                                        if (g.grant.mode == "build") {
                                            Spacer(Modifier.width(6.dp))
                                            Pill(stringResource(R.string.tm_power_build), Vara.colors.waiting)
                                        }
                                    }
                                    val costText = when {
                                        g.modelCalls == 0 -> null
                                        g.costUsd != null -> stringResource(R.string.tm_cost, "\u2068\$${money(g.costUsd)}\u2069")
                                        else -> stringResource(R.string.tm_cost_unknown)
                                    }
                                    val sub = listOfNotNull(
                                        stringResource(R.string.tm_last_seen, whenText(g.lastSeenAt)),
                                        stringResource(R.string.tm_usage, g.sessions, g.modelCalls),
                                        if (g.running > 0) stringResource(R.string.tm_running_n, g.running) else null,
                                        costText,
                                        g.grant.expiresAt?.let { stringResource(R.string.tm_access_ends, whenText(it)) },
                                    ).joinToString(stringResource(R.string.comma))
                                    Text(sub, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
                                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        TextButton(onClick = { a.edit(g) }, enabled = !s.busy) { Text(stringResource(R.string.tm_edit_guest, g.name)) }
                                        TextButton(onClick = { a.revokeGuest(g) }, enabled = !s.busy) { Text(stringResource(R.string.tm_revoke), color = Vara.colors.failed) }
                                    }
                                }
                            }
                        }
                    }
                }
                data.reach?.let { r ->
                    item { SectionLabel(stringResource(R.string.tm_ways)) }
                    item { WaysIn(r, s.busy, a.closeWay) }
                }
                item { SectionLabel(stringResource(R.string.tm_invites)) }
                if (data.invites.isEmpty()) {
                    item { Text(stringResource(R.string.tm_no_invites), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) }
                } else {
                    item {
                        Group {
                            for (i in data.invites) {
                                Line()
                                Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(i.label.ifBlank { presetName(i.grant.preset) }, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                                        Pill(presetName(i.grant.preset), MaterialTheme.colorScheme.primary)
                                        if (i.grant.mode == "build") {
                                            Spacer(Modifier.width(6.dp))
                                            Pill(stringResource(R.string.tm_power_build), Vara.colors.waiting)
                                        }
                                    }
                                    Text(
                                        stringResource(R.string.tm_uses_left, i.maxUses - i.uses, i.maxUses) + ", " + stringResource(R.string.tm_expires, whenText(i.expiresAt)),
                                        style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp),
                                    )
                                    TextButton(onClick = { a.revokeInvite(i) }, enabled = !s.busy) { Text(stringResource(R.string.tm_revoke), color = Vara.colors.failed) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

data class HostInviteState(val host: HostView, val data: HostTeam?, val busy: Boolean = false, val error: Said? = null, val opening: HostWay? = null)

class HostInviteActions(
    val back: () -> Unit,
    /** where: lan or public; null on a host too old to choose. */
    val create: (preset: String, label: String, hours: Int, uses: Int, grant: HostGrant, where: String?) -> Unit,
    val retry: () -> Unit,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostInviteScreen(s: HostInviteState, a: HostInviteActions) {
    var preset by rememberSaveable { mutableStateOf("collaborator") }
    var label by rememberSaveable { mutableStateOf("") }
    var hours by rememberSaveable { mutableStateOf("24") }
    var uses by rememberSaveable { mutableStateOf("1") }
    var grant by remember(preset) { mutableStateOf(presetGrant(preset)) }
    val reach = s.data?.reach
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    val where = reach?.let { chosen ?: if (it.anywhere.on) "public" else "lan" }
    val hoursN = hours.toIntOrNull()
    val usesN = uses.toIntOrNull()
    val ok = !s.busy && grantProblem(grant) == null && hoursN != null && hoursN in 1..720 && usesN != null && usesN in 1..100
    Scaffold(topBar = { HostBar(stringResource(R.string.tm_create), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item {
                FlowRow(
                    Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (p in listOf("viewer", "participant", "collaborator")) {
                        FilterChip(selected = preset == p, onClick = { preset = p }, enabled = !s.busy, label = { Text(presetName(p)) })
                    }
                }
            }
            item {
                Intro(
                    stringResource(
                        when (preset) {
                            "viewer" -> R.string.tm_banner_viewer
                            "participant" -> R.string.tm_banner_participant
                            else -> R.string.tm_banner_collaborator
                        },
                    ),
                )
            }
            if (reach != null) {
                item { SectionLabel(stringResource(R.string.tm_where)) }
                item {
                    FlowRow(
                        Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        for (w in listOf("lan", "public")) {
                            if (reach.of(w).state == "unavailable") continue
                            FilterChip(selected = where == w, onClick = { chosen = w }, enabled = !s.busy, label = { Text(stringResource(if (w == "lan") R.string.tm_where_lan else R.string.tm_where_public)) })
                        }
                    }
                }
                item { Intro(stringResource(if (where == "public") R.string.tm_where_public_help else R.string.tm_where_lan_help)) }
                if (where == "public" && reach.anywhere.needsMb > 0) item { Intro(stringResource(R.string.tm_needs, reach.anywhere.needsMb)) }
            }
            item { FieldRow(stringResource(R.string.tm_label), label, { label = it.take(60) }, enabled = !s.busy) }
            item { FieldRow(stringResource(R.string.tm_valid_hours), hours, { hours = it.filter { c -> c.isDigit() }.take(4) }, ltr = true, number = true, enabled = !s.busy) }
            item { FieldRow(stringResource(R.string.tm_uses), uses, { uses = it.filter { c -> c.isDigit() }.take(3) }, ltr = true, number = true, enabled = !s.busy) }
            item {
                key(preset) {
                    GrantForm(presetGrant(preset), s.data?.models.orEmpty(), s.data?.currentModel.orEmpty(), s.host, !s.busy) { grant = it }
                }
            }
            s.opening?.let { o ->
                item { Intro(o.fetched?.let { (done, total) -> stringResource(R.string.tm_fetching, (done / 1_000_000).toInt(), (total / 1_000_000).toInt()) } ?: stringResource(R.string.tm_opening)) }
            }
            item {
                Button(
                    onClick = { a.create(preset, label.trim(), hoursN ?: 24, usesN ?: 1, grant, where) },
                    enabled = ok,
                    modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
                ) { Text(stringResource(R.string.tm_create)) }
            }
        }
    }
}

data class HostGuestEditState(
    val host: HostView, val guest: HostGuest?, val models: List<String>, val currentModel: String,
    val busy: Boolean = false, val error: Said? = null,
)

class HostGuestEditActions(val back: () -> Unit, val save: (HostGrant) -> Unit, val retry: () -> Unit)

@Composable
fun HostGuestEditScreen(s: HostGuestEditState, a: HostGuestEditActions) {
    val g = s.guest
    var grant by remember(g?.id) { mutableStateOf(g?.grant ?: presetGrant("collaborator")) }
    Scaffold(topBar = { HostBar(g?.let { stringResource(R.string.tm_edit_guest, it.name) } ?: stringResource(R.string.tm_guests), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (g == null) return@LazyColumn
            g.grant.expiresAt?.let { ends ->
                item { Banner(stringResource(R.string.tm_access_ends, whenText(ends)), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) }
            }
            item {
                key(g.id) {
                    GrantForm(g.grant, s.models, s.currentModel, s.host, !s.busy) { grant = it }
                }
            }
            item {
                Button(
                    onClick = { a.save(grant) },
                    enabled = !s.busy && grantProblem(grant) == null,
                    modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
                ) { Text(stringResource(R.string.save)) }
            }
        }
    }
}

data class HostInviteReadyState(val host: HostView, val created: HostCreatedInvite?, val busy: Boolean = false, val error: Said? = null)

class HostInviteReadyActions(val back: () -> Unit, val copy: (String) -> Unit, val share: (String) -> Unit)

/** The QR the host sent as rows of 1/0, drawn with its quiet zone. */
@Composable
private fun QrCode(rows: List<String>) {
    if (rows.isEmpty()) return
    Box(Modifier.background(Color.White).padding(16.dp)) {
        Canvas(Modifier.size(220.dp)) {
            val n = rows.size
            val cell = size.width / n
            for (r in rows.indices) {
                val row = rows[r]
                for (c in row.indices) {
                    if (row[c] == '1') drawRect(Color.Black, Offset(c * cell, r * cell), Size(cell + 0.5f, cell + 0.5f))
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostInviteReadyScreen(s: HostInviteReadyState, a: HostInviteReadyActions) {
    val created = s.created
    Scaffold(topBar = { HostBar(stringResource(R.string.tm_invite_ready), s.host, a.back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, null) }
            if (created == null) return@LazyColumn
            item { Intro(stringResource(R.string.tm_scan)) }
            item {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { QrCode(created.qr) }
            }
            item {
                SelectionContainer {
                    Text(
                        created.link,
                        style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr),
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                    )
                }
            }
            if (Regex("^https?://(127\\.0\\.0\\.1|localhost|\\[::1])").containsMatchIn(created.link)) {
                item { Banner(stringResource(R.string.tm_loopback), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) }
            }
            if (created.slow) item { Banner(stringResource(R.string.tm_slow), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) }
            if (created.via == "public" && !created.checked) {
                item { Banner(stringResource(R.string.tm_unchecked), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) }
            } else if (created.via != null) {
                item { Intro(stringResource(if (created.via == "public") R.string.tm_checked else R.string.tm_firewall)) }
            }
            item {
                Text(
                    stringResource(R.string.tm_invite_once) + " " + stringResource(R.string.tm_expires, whenText(created.expiresAt)),
                    style = MaterialTheme.typography.bodySmall, color = Vara.colors.waiting,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp),
                )
            }
            item {
                FlowRow(
                    Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(onClick = { a.copy(created.link) }) { Text(stringResource(R.string.tm_copy_link)) }
                    OutlinedButton(onClick = { a.share(created.link) }) { Text(stringResource(R.string.tm_share_link)) }
                    TextButton(onClick = a.back) { Text(stringResource(R.string.tm_done)) }
                }
            }
        }
    }
}

/* ---------------- scheduling ---------------- */

data class HostScheduleState(val host: HostView, val data: HostSchedule?, val busy: Boolean = false, val error: Said? = null)

class HostScheduleActions(
    val back: () -> Unit,
    val patch: (org.json.JSONObject) -> Unit,
    val add: () -> Unit,
    val edit: (HostJob) -> Unit,
    val run: (HostJob) -> Unit,
    val pause: (HostJob, Boolean) -> Unit,
    val log: (HostJob) -> Unit,
    val remove: (HostJob) -> Unit,
    val retry: () -> Unit,
)

private fun schedulePatch(key: String, value: Any): org.json.JSONObject = org.json.JSONObject().put(key, value)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostScheduleScreen(s: HostScheduleState, a: HostScheduleActions) {
    val d = s.data
    Scaffold(topBar = { HostBar(stringResource(R.string.sc_title), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item { Intro(stringResource(R.string.sc_intro, hostName(s.host))) }
            if (d == null) return@LazyColumn
            item {
                Group {
                    SwitchRow(stringResource(R.string.sc_enabled), stringResource(R.string.sc_enabled_help), d.enabled, !s.busy) {
                        a.patch(schedulePatch("enabled", it))
                    }
                }
            }
            item { SectionLabel(stringResource(R.string.sc_limits)) }
            item {
                Group {
                    CommitRow(stringResource(R.string.sc_max_jobs), stringResource(R.string.sc_max_jobs_help), d.maxJobs.toString(), "1-50", true, !s.busy) { v ->
                        v.toIntOrNull()?.let { a.patch(schedulePatch("maxJobs", it)) }
                    }
                    CommitRow(stringResource(R.string.sc_max_run), stringResource(R.string.sc_max_run_help), d.maxRunMinutes.toString(), "1-240", true, !s.busy) { v ->
                        v.toIntOrNull()?.let { a.patch(schedulePatch("maxRunMinutes", it)) }
                    }
                    CommitRow(stringResource(R.string.sc_min_interval), stringResource(R.string.sc_min_interval_help), d.minIntervalMinutes.toString(), "1-1440", true, !s.busy) { v ->
                        v.toIntOrNull()?.let { a.patch(schedulePatch("minIntervalMinutes", it)) }
                    }
                }
            }
            item { SectionLabel(stringResource(R.string.sc_jobs)) }
            if (!d.canRun) {
                item { Banner(stringResource(R.string.sc_cannot_run), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) }
            }
            if (d.jobs.isEmpty()) {
                item { Text(stringResource(R.string.sc_no_jobs), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) }
            } else {
                item {
                    Group {
                        for (j in d.jobs) {
                            Line()
                            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(j.name, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                                    if (j.running) Pill(stringResource(R.string.sc_running), MaterialTheme.colorScheme.primary)
                                    else if (j.paused) Pill(stringResource(R.string.sc_paused), Vara.colors.muted)
                                    if (j.mode == "build") {
                                        Spacer(Modifier.width(6.dp))
                                        Pill(stringResource(R.string.sc_mode_build), Vara.colors.waiting)
                                    }
                                }
                                Text(
                                    "\u2068${j.spec}\u2069, " + stringResource(R.string.sc_next, if (j.paused) "—" else whenText(j.nextAt)),
                                    style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp),
                                )
                                Text(j.prompt, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, maxLines = 2, modifier = Modifier.padding(top = 2.dp))
                                Text("\u2068${j.cwd}\u2069", style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, maxLines = 1, modifier = Modifier.padding(top = 2.dp))
                                j.lastStatus?.let { status ->
                                    val word = stringResource(
                                        when (status) {
                                            "ok" -> R.string.sc_last_ok
                                            "failed" -> R.string.sc_last_failed
                                            else -> R.string.sc_last_skipped
                                        },
                                    )
                                    val at = j.lastFinishedAt?.let { ", ${whenText(it)}" }.orEmpty()
                                    Text(
                                        stringResource(R.string.sc_last, word) + at + (j.lastNote?.let { ", $it" }.orEmpty()),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = if (status == "failed") Vara.colors.failed else Vara.colors.muted,
                                        maxLines = 2, modifier = Modifier.padding(top = 2.dp),
                                    )
                                }
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    TextButton(onClick = { a.run(j) }, enabled = !s.busy && d.enabled && d.canRun && !j.running) { Text(stringResource(R.string.sc_run_now)) }
                                    if (j.paused) TextButton(onClick = { a.pause(j, false) }, enabled = !s.busy) { Text(stringResource(R.string.sc_resume)) }
                                    else TextButton(onClick = { a.pause(j, true) }, enabled = !s.busy) { Text(stringResource(R.string.sc_pause)) }
                                    TextButton(onClick = { a.log(j) }, enabled = !s.busy) { Text(stringResource(R.string.sc_log)) }
                                    TextButton(onClick = { a.edit(j) }, enabled = !s.busy && !j.running) { Text(stringResource(R.string.ws_edit)) }
                                    TextButton(onClick = { a.remove(j) }, enabled = !s.busy && !j.running) { Text(stringResource(R.string.sc_remove), color = Vara.colors.failed) }
                                }
                            }
                        }
                    }
                }
            }
            item {
                if (!d.enabled) {
                    Text(stringResource(R.string.sc_add_off), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
                }
                Button(
                    onClick = a.add, enabled = !s.busy && d.enabled,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp).heightIn(min = 52.dp),
                ) { Text(stringResource(R.string.sc_add)) }
            }
        }
    }
}

data class HostJobEditState(val host: HostView, val job: HostJob?, val isNew: Boolean, val busy: Boolean = false, val error: Said? = null)

class HostJobEditActions(
    val back: () -> Unit,
    val save: (name: String, spec: String, prompt: String, cwd: String, mode: String) -> Unit,
    val retry: () -> Unit,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostJobEditScreen(s: HostJobEditState, a: HostJobEditActions) {
    val j = s.job
    var name by rememberSaveable(j?.id) { mutableStateOf(j?.name.orEmpty()) }
    var spec by rememberSaveable(j?.id) { mutableStateOf(j?.spec ?: "every 1d") }
    var prompt by rememberSaveable(j?.id) { mutableStateOf(j?.prompt.orEmpty()) }
    var cwd by rememberSaveable(j?.id) { mutableStateOf(j?.cwd.orEmpty()) }
    var mode by rememberSaveable(j?.id) { mutableStateOf(j?.mode ?: "plan") }
    Scaffold(topBar = { HostBar(stringResource(if (s.isNew) R.string.sc_new_job else R.string.sc_edit_job), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (!s.isNew && j == null) return@LazyColumn
            item { FieldRow(stringResource(R.string.sc_name), name, { name = it.take(40) }, enabled = !s.busy) }
            item {
                FieldRow(
                    stringResource(R.string.sc_spec), spec, { spec = it.take(100) },
                    help = stringResource(R.string.sc_spec_help), ltr = true, enabled = !s.busy,
                )
            }
            item {
                FieldRow(
                    stringResource(R.string.sc_prompt), prompt, { prompt = it.take(4000) },
                    help = stringResource(R.string.sc_prompt_help), singleLine = false, minLines = 4, enabled = !s.busy,
                )
            }
            item {
                FieldRow(
                    stringResource(R.string.sc_folder), cwd, { cwd = it.take(1000) },
                    help = stringResource(R.string.sc_folder_help, hostName(s.host)), ltr = true, enabled = !s.busy,
                    placeholder = "/path/to/project",
                )
            }
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) {
                    Text(stringResource(R.string.sc_mode), style = MaterialTheme.typography.bodyLarge)
                    FlowRow(
                        Modifier.padding(top = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        FilterChip(selected = mode == "plan", onClick = { mode = "plan" }, enabled = !s.busy, label = { Text(stringResource(R.string.sc_mode_plan)) })
                        FilterChip(selected = mode == "build", onClick = { mode = "build" }, enabled = !s.busy, label = { Text(stringResource(R.string.sc_mode_build)) })
                    }
                }
                if (mode == "build") {
                    Banner(stringResource(R.string.sc_build_warn, hostName(s.host)), "warn", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp))
                }
            }
            item {
                Button(
                    onClick = { a.save(name.trim(), spec.trim(), prompt.trim(), cwd.trim(), mode) },
                    enabled = !s.busy && spec.isNotBlank() && prompt.isNotBlank(),
                    modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
                ) { Text(stringResource(R.string.save)) }
            }
        }
    }
}

data class HostJobLogState(val host: HostView, val job: HostJob?, val log: String?, val busy: Boolean = false, val error: Said? = null)

class HostJobLogActions(val back: () -> Unit, val retry: () -> Unit)

@Composable
fun HostJobLogScreen(s: HostJobLogState, a: HostJobLogActions) {
    Scaffold(topBar = { HostBar(s.job?.let { stringResource(R.string.sc_log_title, it.name) } ?: stringResource(R.string.sc_log), s.host, a.back, a.retry) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            val log = s.log
            if (log != null) {
                if (log.isBlank()) {
                    item { EmptyState(VIcons.History, stringResource(R.string.sc_log), stringResource(R.string.sc_no_log)) }
                } else {
                    item {
                        SelectionContainer {
                            Text(
                                log,
                                style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr),
                                modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}
