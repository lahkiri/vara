package io.github.lahkiri.vara.mobile.ui

import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.HostLoginStart
import io.github.lahkiri.vara.mobile.HostMcp
import io.github.lahkiri.vara.mobile.HostMcpPreset
import io.github.lahkiri.vara.mobile.HostMcpServer
import io.github.lahkiri.vara.mobile.HostProposal
import io.github.lahkiri.vara.mobile.HostScanWarning
import io.github.lahkiri.vara.mobile.HostSkill
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.toast

/* ---------------- skills and proposals ---------------- */

data class HostSkillsState(
    val host: HostView,
    val skills: List<HostSkill>?,
    val proposals: List<HostProposal>,
    val busy: Boolean = false,
    val error: String? = null,
)

class HostSkillsActions(
    val back: () -> Unit,
    val open: (String) -> Unit,
    val openProposal: (String) -> Unit,
    val add: () -> Unit,
    val setEnabled: (String, Boolean) -> Unit,
    val retry: () -> Unit,
)

@Composable
fun skillSourceName(source: String): String = stringResource(
    when (source) {
        "builtin" -> R.string.sk_src_builtin
        "project" -> R.string.sk_src_project
        else -> R.string.sk_src_user
    },
)

/** What looks like a hidden order in a skill's text, in the reader's language (the host's scan). */
@Composable
fun ScanWarnings(warnings: List<HostScanWarning>) {
    if (warnings.isEmpty()) return
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
        Banner(stringResource(R.string.sk_scan_title), "warn", VIcons.Warning)
        for (w in warnings) {
            val line = when (w.code) {
                "hidden" -> stringResource(R.string.sk_scan_hidden, w.detail ?: "?")
                "override" -> stringResource(R.string.sk_scan_override)
                "sends" -> stringResource(R.string.sk_scan_sends)
                else -> stringResource(R.string.sk_scan_private, "\u2068${w.detail.orEmpty()}\u2069")
            }
            Text("•  $line", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(start = 20.dp, end = 12.dp, top = 4.dp))
        }
        Text(stringResource(R.string.sk_scan_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SkillRow(s: HostSkill, busy: Boolean, open: () -> Unit, setEnabled: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = open).padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(s.name, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr))
                Pill(skillSourceName(s.source), if (s.source == "project") MaterialTheme.colorScheme.primary else Vara.colors.muted)
                if (s.warnings.isNotEmpty()) Pill(stringResource(R.string.sk_warnings), Vara.colors.waiting)
                if (!s.enabled) Pill(stringResource(R.string.sk_off), Vara.colors.muted)
            }
            if (s.description.isNotBlank()) {
                Text(s.description, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, maxLines = 3, modifier = Modifier.padding(top = 2.dp))
            }
        }
        Spacer(Modifier.width(8.dp))
        TextButton(onClick = open, enabled = !busy) { Text(stringResource(if (s.editable) R.string.sk_edit else R.string.sk_view)) }
        Switch(checked = s.enabled, onCheckedChange = setEnabled, enabled = !busy)
    }
}

/**
 * Settings -> Skills of the computer (or phone Linux), drawn natively: the playbooks, on or off, and above
 * them the skills the agent proposed — nothing proposed is installed until the owner approves it.
 */
@Composable
fun HostSkillsScreen(s: HostSkillsState, a: HostSkillsActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_skills), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (s.proposals.isNotEmpty()) {
                item { SectionLabel(stringResource(R.string.sk_proposals)) }
                item { Text(stringResource(R.string.sk_proposals_sub), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)) }
                item {
                    Group {
                        for (p in s.proposals) {
                            ListRow(
                                p.name,
                                subtitle = p.description.ifBlank { null },
                                icon = VIcons.File,
                                iconTint = if (p.warnings.isNotEmpty()) Vara.colors.waiting else null,
                                onClick = { a.openProposal(p.id) },
                                trailing = {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        if (p.replaces != "none") Pill(stringResource(R.string.sk_replaces, skillSourceName(p.replaces)), Vara.colors.waiting)
                                        if (p.warnings.isNotEmpty()) Pill(stringResource(R.string.sk_warnings), Vara.colors.waiting)
                                    }
                                },
                            )
                        }
                    }
                }
            }
            item { Text(stringResource(R.string.sk_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
            val skills = s.skills
            if (skills != null) {
                if (skills.isEmpty()) {
                    item { EmptyState(VIcons.File, stringResource(R.string.sk_empty_title), stringResource(R.string.sk_empty_body)) }
                } else {
                    item { Group { for (sk in skills) SkillRow(sk, s.busy, open = { a.open(sk.name) }, setEnabled = { a.setEnabled(sk.name, it) }) } }
                }
                item {
                    OutlinedButton(onClick = a.add, enabled = !s.busy, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).heightIn(min = 48.dp)) { Text(stringResource(R.string.sk_new)) }
                }
            }
        }
    }
}

class HostSkillActions(
    val back: () -> Unit,
    val save: (String) -> Unit,
    val setEnabled: (Boolean) -> Unit,
    val retry: () -> Unit,
)

/** One skill: its whole file, editable unless built in, with the scan's warnings above it. */
@Composable
fun HostSkillScreen(s: HostSkillsState, name: String, source: String?, a: HostSkillActions) {
    val skill = s.skills?.firstOrNull { it.name == name }
    Scaffold(topBar = { VaraTopBar(name, onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (skill == null) return@LazyColumn
            item {
                Text(
                    stringResource(if (skill.editable) R.string.sk_edit_help else R.string.sk_builtin_help),
                    style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp),
                )
            }
            item { ScanWarnings(skill.warnings) }
            item {
                Group {
                    SwitchRow(stringResource(R.string.mc_enabled), skillSourceName(skill.source), skill.enabled, !s.busy) { a.setEnabled(it) }
                }
            }
            if (source == null) {
                item { Text(stringResource(R.string.loading), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
            } else {
                item { SkillEditor(skill, source, s.busy, a.save) }
            }
        }
    }
}

@Composable
private fun SkillEditor(skill: HostSkill, source: String, busy: Boolean, save: (String) -> Unit) {
    var text by rememberSaveable(skill.name, source) { mutableStateOf(source) }
    Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
        OutlinedTextField(
            text, { text = it.take(100_000) },
            readOnly = !skill.editable,
            minLines = 12, maxLines = 24,
            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace, textDirection = TextDirection.Ltr),
            modifier = Modifier.fillMaxWidth(),
        )
        if (skill.editable) {
            Button(
                enabled = !busy && text.isNotBlank() && text != source,
                onClick = { save(text) },
                modifier = Modifier.fillMaxWidth().padding(top = 12.dp).heightIn(min = 52.dp),
            ) { Text(stringResource(R.string.save)) }
        }
    }
}

class HostAddSkillActions(val back: () -> Unit, val create: (name: String, scope: String) -> Unit)

/** A skill name is lowercase letters, digits, - or _: the host checks the same. */
fun skillNameValid(n: String): Boolean = Regex("^[a-z0-9][a-z0-9_-]{0,39}$").matches(n)

@Composable
fun HostAddSkillScreen(s: HostSkillsState, a: HostAddSkillActions) {
    var name by rememberSaveable { mutableStateOf("") }
    var scope by rememberSaveable { mutableStateOf("user") }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.sk_new), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, null) }
            item {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                    OutlinedTextField(
                        name, { name = it.lowercase().take(40) }, singleLine = true,
                        label = { Text(stringResource(R.string.mc_name)) },
                        placeholder = { Text("release-notes") },
                        isError = name.isNotBlank() && !skillNameValid(name),
                        supportingText = { Text(stringResource(R.string.sk_name_help)) },
                        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(stringResource(R.string.sk_where), style = MaterialTheme.typography.titleSmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 16.dp, bottom = 8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = scope == "user", onClick = { scope = "user" }, label = { Text(stringResource(R.string.sk_everywhere)) })
                        FilterChip(selected = scope == "project", onClick = { scope = "project" }, label = { Text(stringResource(R.string.sk_this_project)) })
                    }
                    Button(
                        enabled = !s.busy && skillNameValid(name),
                        onClick = { a.create(name, scope) },
                        modifier = Modifier.fillMaxWidth().padding(top = 20.dp).heightIn(min = 52.dp),
                    ) { Text(stringResource(R.string.sk_create)) }
                }
            }
        }
    }
}

class HostProposalActions(val back: () -> Unit, val approve: () -> Unit, val reject: () -> Unit, val retry: () -> Unit)

/** One proposed skill, read before deciding: why, what it replaces, the scan, then the steps themselves. */
@Composable
fun HostProposalScreen(s: HostSkillsState, id: String, a: HostProposalActions) {
    val p = s.proposals.firstOrNull { it.id == id }
    Scaffold(topBar = { VaraTopBar(p?.name ?: stringResource(R.string.sk_proposals), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (p == null) return@LazyColumn
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) {
                    if (p.description.isNotBlank()) Text(p.description, style = MaterialTheme.typography.bodyLarge)
                    if (p.reason.isNotBlank()) Text(p.reason, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                    Text(
                        stringResource(if (p.scope == "project") R.string.sk_this_project else R.string.sk_everywhere) +
                            if (p.replaces != "none") " · " + stringResource(R.string.sk_replaces, skillSourceName(p.replaces)) else "",
                        style = MaterialTheme.typography.bodySmall, color = if (p.replaces != "none") Vara.colors.waiting else Vara.colors.muted,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                    if (p.cwd.isNotBlank()) {
                        Text(stringResource(R.string.sk_proposed_for, "\u2068${p.cwd}\u2069"), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp))
                    }
                }
            }
            item { ScanWarnings(p.warnings) }
            item {
                OutlinedTextField(
                    p.body, {}, readOnly = true, minLines = 10, maxLines = 24,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace, textDirection = TextDirection.Ltr),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            item {
                Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(enabled = !s.busy, onClick = a.reject, modifier = Modifier.weight(1f).heightIn(min = 52.dp)) {
                        Text(stringResource(R.string.sk_reject), color = Vara.colors.failed)
                    }
                    Button(enabled = !s.busy, onClick = a.approve, modifier = Modifier.weight(1f).heightIn(min = 52.dp)) {
                        Text(stringResource(R.string.sk_approve))
                    }
                }
            }
        }
    }
}

/* ---------------- MCP servers ---------------- */

data class HostMcpState(val host: HostView, val data: HostMcp?, val busy: Boolean = false, val error: String? = null)

class HostMcpActions(
    val back: () -> Unit,
    val open: (String) -> Unit,
    val add: () -> Unit,
    val setEnabled: (String, Boolean) -> Unit,
    val enterKey: (HostMcpServer) -> Unit,
    val signIn: (String) -> Unit,
    val retry: () -> Unit,
)

@Composable
fun mcpStatusName(status: String): String = stringResource(
    when (status) {
        "ready" -> R.string.mc_st_ready
        "error" -> R.string.mc_st_error
        "disabled" -> R.string.mc_st_disabled
        else -> R.string.mc_st_connecting
    },
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun McpRow(srv: HostMcpServer, busy: Boolean, a: HostMcpActions) {
    Column(Modifier.fillMaxWidth().clickable { a.open(srv.name) }.padding(horizontal = 20.dp, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Dot(
                when (srv.status) {
                    "ready" -> Vara.colors.done
                    "error" -> Vara.colors.failed
                    "connecting" -> Vara.colors.waiting
                    else -> Vara.colors.muted
                },
            )
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(srv.name, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.padding(top = 3.dp)) {
                    Pill(stringResource(if (srv.kind == "remote") R.string.mc_remote else R.string.mc_local), Vara.colors.muted)
                    if (srv.auth == "key") Pill(stringResource(R.string.mc_auth_key_badge), Vara.colors.muted)
                    if (srv.auth == "oauth" && !srv.needsAuth) Pill(stringResource(R.string.mc_auth_oauth_badge), Vara.colors.done)
                    if (srv.connector) Pill(stringResource(R.string.mc_connector), Vara.colors.muted)
                    Text(
                        if (srv.status == "ready") stringResource(R.string.mc_tools_n, srv.tools) else mcpStatusName(srv.status),
                        style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted,
                    )
                }
            }
            Switch(checked = srv.enabled, onCheckedChange = { a.setEnabled(srv.name, it) }, enabled = !busy)
        }
        if (srv.status == "error" && srv.needsAuth) {
            Banner(stringResource(R.string.mc_needs_auth), "warn", VIcons.Shield, Modifier.padding(top = 8.dp))
            if (srv.kind == "remote" && !srv.connector) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
                    if (srv.auth != "oauth") Button(enabled = !busy, onClick = { a.enterKey(srv) }) { Text(stringResource(R.string.mc_enter_key)) }
                    OutlinedButton(enabled = !busy, onClick = { a.signIn(srv.name) }) { Text(stringResource(R.string.mc_sign_in)) }
                }
            }
        } else if (srv.status == "error" && srv.error.isNotBlank()) {
            Text(srv.error, style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, maxLines = 3, modifier = Modifier.padding(start = 18.dp, top = 4.dp))
        }
    }
}

/**
 * Settings -> MCP servers of the computer (or phone Linux), drawn natively. Servers connect in the
 * background, so the list keeps asking while any is still connecting — the same as the browser page.
 */
@Composable
fun HostMcpScreen(s: HostMcpState, a: HostMcpActions) {
    val connecting = s.error == null && s.data?.servers?.any { it.status == "connecting" } == true
    DisposableEffect(connecting, s.busy) {
        if (!connecting || s.busy) {
            onDispose { }
        } else {
            val handler = Handler(Looper.getMainLooper())
            val again = Runnable { a.retry() }
            handler.postDelayed(again, 1500)
            onDispose { handler.removeCallbacks(again) }
        }
    }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_mcp), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item { Text(stringResource(R.string.mc_intro, hostName(s.host)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
            val d = s.data
            if (d != null) {
                if (d.servers.isEmpty()) {
                    item { EmptyState(VIcons.Link, stringResource(R.string.mc_empty_title), stringResource(R.string.mc_empty_body)) }
                } else {
                    item { Group { for (srv in d.servers) McpRow(srv, s.busy, a) } }
                }
                item {
                    OutlinedButton(onClick = a.add, enabled = !s.busy, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp).heightIn(min = 48.dp)) { Text(stringResource(R.string.mc_add)) }
                }
                item { Text(stringResource(R.string.mc_secrets_note, hostName(s.host)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)) }
            }
        }
    }
}

class HostMcpServerActions(
    val back: () -> Unit,
    val setEnabled: (Boolean) -> Unit,
    val edit: (String) -> Unit,
    val saveKey: (header: String, key: String) -> Unit,
    val signIn: () -> Unit,
    val signOut: () -> Unit,
    val reconnect: () -> Unit,
    val remove: () -> Unit,
    val retry: () -> Unit,
)

/** One MCP server: where it runs, its tools, and everything that can be done with it. */
@Composable
fun HostMcpServerScreen(s: HostMcpState, name: String, a: HostMcpServerActions) {
    val srv = s.data?.servers?.firstOrNull { it.name == name }
    var target by rememberSaveable(name, srv?.target) { mutableStateOf(srv?.target.orEmpty()) }
    var header by rememberSaveable(name, srv?.keyHeader) { mutableStateOf(srv?.keyHeader ?: "Authorization") }
    var key by rememberSaveable(name) { mutableStateOf("") }
    Scaffold(topBar = { VaraTopBar(name, onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            if (srv == null) return@LazyColumn
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Dot(
                            when (srv.status) {
                                "ready" -> Vara.colors.done
                                "error" -> Vara.colors.failed
                                "connecting" -> Vara.colors.waiting
                                else -> Vara.colors.muted
                            },
                        )
                        Text(
                            if (srv.status == "ready") stringResource(R.string.mc_tools_n, srv.tools) else mcpStatusName(srv.status),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        Pill(stringResource(if (srv.kind == "remote") R.string.mc_remote else R.string.mc_local), Vara.colors.muted)
                        if (srv.connector) Pill(stringResource(R.string.mc_connector), Vara.colors.muted)
                    }
                    if (srv.status == "error" && srv.error.isNotBlank()) {
                        Text(srv.error, style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, modifier = Modifier.padding(top = 6.dp))
                    }
                    if (srv.connector) {
                        Text(stringResource(R.string.mc_connector_note), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                    }
                }
            }
            if (srv.status == "error" && srv.needsAuth && srv.kind == "remote") {
                item { Banner(stringResource(R.string.mc_needs_auth), "warn", VIcons.Shield) }
            }
            item {
                Group {
                    SwitchRow(stringResource(R.string.mc_enabled), stringResource(R.string.mc_enabled_help), srv.enabled, !s.busy) { a.setEnabled(it) }
                }
            }
            if (!srv.connector) {
                item { SectionLabel(stringResource(if (srv.kind == "remote") R.string.mc_edit_url else R.string.mc_edit_command)) }
                item {
                    Column(Modifier.padding(horizontal = 16.dp)) {
                        OutlinedTextField(
                            target, { target = it.take(2000) }, singleLine = true, enabled = !s.busy,
                            textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Text(
                            stringResource(if (srv.kind == "remote") R.string.mc_edit_url_help else R.string.mc_edit_command_help, hostName(s.host)),
                            style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(vertical = 6.dp),
                        )
                        if (movingHost(srv, target)) {
                            Banner(stringResource(R.string.mc_edit_moves), "warn", VIcons.Shield)
                        }
                        if (target.trim() != srv.target) {
                            Button(enabled = !s.busy && target.isNotBlank(), onClick = { a.edit(target.trim()) }, modifier = Modifier.padding(top = 8.dp)) {
                                Text(stringResource(R.string.save))
                            }
                        }
                    }
                }
            } else {
                item {
                    Text(srv.target, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
                }
            }
            if (srv.kind == "remote") {
                item { SectionLabel(stringResource(R.string.mc_auth)) }
                item {
                    Column(Modifier.padding(horizontal = 16.dp)) {
                        Text(
                            when (srv.auth) {
                                "key" -> stringResource(R.string.mc_auth_key_note, srv.keyHeader ?: "Authorization", hostName(s.host))
                                "oauth" -> stringResource(R.string.mc_auth_oauth_note, hostName(s.host))
                                else -> stringResource(R.string.mc_auth_none_note)
                            },
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        if (!srv.connector) {
                            if (srv.auth != "oauth" || srv.needsAuth) {
                                OutlinedTextField(
                                    header, { header = it.take(64) }, singleLine = true, enabled = !s.busy,
                                    label = { Text(stringResource(R.string.mc_header)) },
                                    supportingText = { Text(stringResource(R.string.mc_header_help)) },
                                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                                )
                                OutlinedTextField(
                                    key, { key = it.take(4000) }, singleLine = true, enabled = !s.busy,
                                    label = { Text(stringResource(R.string.mc_key)) },
                                    placeholder = { Text(stringResource(if (srv.auth == "key") R.string.mc_replace_key else R.string.mc_enter_key)) },
                                    visualTransformation = PasswordVisualTransformation(),
                                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                                )
                                Text(stringResource(R.string.mc_key_help, hostName(s.host)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(vertical = 6.dp))
                                Button(enabled = !s.busy && key.isNotBlank() && header.isNotBlank(), onClick = { a.saveKey(header.trim(), key.trim()); key = "" }) {
                                    Text(stringResource(if (srv.auth == "key") R.string.mc_replace_key else R.string.mc_enter_key))
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 10.dp)) {
                                if (srv.auth != "oauth" || srv.needsAuth) {
                                    OutlinedButton(enabled = !s.busy, onClick = a.signIn) { Text(stringResource(R.string.mc_sign_in)) }
                                }
                                if (srv.auth == "oauth" && !srv.needsAuth) {
                                    OutlinedButton(enabled = !s.busy, onClick = a.signOut) { Text(stringResource(R.string.mc_sign_out)) }
                                }
                            }
                            if (srv.auth != "oauth") {
                                Text(stringResource(R.string.mc_oauth_hint, hostName(s.host)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 8.dp))
                            }
                        }
                    }
                }
            }
            if (srv.toolList.isNotEmpty()) {
                item { SectionLabel(stringResource(R.string.mc_tools_list)) }
                item {
                    Group {
                        for (tool in srv.toolList) {
                            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(tool.name, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr), modifier = Modifier.weight(1f))
                                    if (tool.readOnly) Pill(stringResource(R.string.mc_read_only), Vara.colors.done)
                                }
                                if (tool.description.isNotBlank()) {
                                    Text(tool.description, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, maxLines = 3, modifier = Modifier.padding(top = 2.dp))
                                }
                            }
                        }
                    }
                }
            }
            item {
                Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(enabled = !s.busy && srv.enabled, onClick = a.reconnect) { Text(stringResource(R.string.mc_reconnect)) }
                    TextButton(enabled = !s.busy, onClick = a.remove) { Text(stringResource(R.string.mc_remove), color = Vara.colors.failed) }
                }
            }
        }
    }
}

/** A URL moving to another host: its key and sign-in stay behind (the host drops them). */
fun movingHost(srv: HostMcpServer, input: String): Boolean {
    if (srv.kind != "remote" || srv.auth == "none") return false
    fun host(u: String): String = runCatching { java.net.URI(u.trim()).host?.lowercase().orEmpty() }.getOrDefault("")
    val next = host(input)
    return next.isNotEmpty() && next != host(srv.target)
}

class HostAddMcpActions(
    val back: () -> Unit,
    val preset: (HostMcpPreset) -> Unit,
    val custom: (name: String, input: String, authType: String, header: String, key: String) -> Unit,
)

/** An MCP server name is letters, digits, - or _: the host checks the same. */
fun mcpNameValid(n: String): Boolean = Regex("^[a-zA-Z0-9][a-zA-Z0-9_-]{0,30}$").matches(n)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostAddMcpScreen(s: HostMcpState, a: HostAddMcpActions) {
    var name by rememberSaveable { mutableStateOf("") }
    var input by rememberSaveable { mutableStateOf("") }
    var auth by rememberSaveable { mutableStateOf("none") }
    var header by rememberSaveable { mutableStateOf("Authorization") }
    var key by rememberSaveable { mutableStateOf("") }
    val remote = input.trim().startsWith("http://", ignoreCase = true) || input.trim().startsWith("https://", ignoreCase = true)
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.mc_add), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, null) }
            item { SectionLabel(stringResource(R.string.mc_quick)) }
            item {
                Group {
                    for (p in s.data?.presets.orEmpty()) {
                        ListRow(
                            p.label,
                            subtitle = if (p.added) stringResource(R.string.mc_added_already) else p.note.ifBlank { null },
                            icon = VIcons.Server,
                            onClick = if (p.added || s.busy) null else ({ a.preset(p) }),
                        )
                    }
                }
            }
            item { SectionLabel(stringResource(R.string.mc_custom)) }
            item {
                Column(Modifier.padding(horizontal = 16.dp)) {
                    OutlinedTextField(
                        name, { name = it.take(31) }, singleLine = true,
                        label = { Text(stringResource(R.string.mc_name)) },
                        placeholder = { Text("docs") },
                        isError = name.isNotBlank() && !mcpNameValid(name),
                        supportingText = { Text(stringResource(R.string.mc_name_help)) },
                        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        input, { input = it.take(2000) }, singleLine = true,
                        label = { Text(stringResource(R.string.mc_input)) },
                        placeholder = { Text("npx -y @scope/server  ·  https://…") },
                        supportingText = { Text(stringResource(R.string.mc_input_help)) },
                        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    )
                    if (remote) {
                        Text(stringResource(R.string.mc_auth), style = MaterialTheme.typography.titleSmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 14.dp, bottom = 8.dp))
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(selected = auth == "none", onClick = { auth = "none" }, label = { Text(stringResource(R.string.mc_auth_none)) })
                            FilterChip(selected = auth == "key", onClick = { auth = "key" }, label = { Text(stringResource(R.string.mc_auth_key)) })
                            FilterChip(selected = auth == "oauth", onClick = { auth = "oauth" }, label = { Text(stringResource(R.string.mc_auth_oauth)) })
                        }
                        if (auth == "key") {
                            OutlinedTextField(
                                header, { header = it.take(64) }, singleLine = true,
                                label = { Text(stringResource(R.string.mc_header)) },
                                supportingText = { Text(stringResource(R.string.mc_header_help)) },
                                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                                modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                            )
                            OutlinedTextField(
                                key, { key = it.take(4000) }, singleLine = true,
                                label = { Text(stringResource(R.string.mc_key)) },
                                supportingText = { Text(stringResource(R.string.mc_key_help, hostName(s.host))) },
                                visualTransformation = PasswordVisualTransformation(),
                                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                            )
                        }
                        if (auth == "oauth") {
                            Text(stringResource(R.string.mc_oauth_hint, hostName(s.host)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 8.dp))
                        }
                    }
                    Button(
                        enabled = !s.busy && mcpNameValid(name.trim()) && input.isNotBlank() && (!remote || auth != "key" || (key.isNotBlank() && header.isNotBlank())),
                        onClick = { a.custom(name.trim(), input.trim(), if (remote) auth else "none", header.trim(), key.trim()) },
                        modifier = Modifier.fillMaxWidth().padding(top = 20.dp).heightIn(min = 52.dp),
                    ) { Text(stringResource(R.string.mc_connect)) }
                }
            }
        }
    }
}

/* ---------------- browser sign-in ---------------- */

data class HostLoginState(
    val host: HostView,
    val server: String,
    val start: HostLoginStart?,
    /** none | pending | done | error */
    val state: String,
    val busy: Boolean = false,
    val error: String? = null,
)

class HostLoginActions(
    val back: () -> Unit,
    val start: () -> Unit,
    val submitCode: (String) -> Unit,
    val cancel: () -> Unit,
)

/**
 * Sign in to a remote MCP server: the host starts the flow, this phone opens the service's own page, and
 * the host waits for the answer. When the browser lands on an address that will not load, the whole
 * address can be pasted here instead. No token ever reaches the phone.
 */
@Composable
fun HostMcpLoginScreen(s: HostLoginState, a: HostLoginActions) {
    val context = LocalContext.current
    var pasted by rememberSaveable(s.server) { mutableStateOf("") }
    fun open(url: String) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
            .onFailure { context.toast(context.getString(R.string.mc_no_browser)) }
    }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.mc_signin_title, s.server), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, null) }
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) {
                    Text(stringResource(R.string.mc_oauth_hint, hostName(s.host)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                    val start = s.start
                    if (start == null || s.state == "error") {
                        Button(enabled = !s.busy, onClick = a.start, modifier = Modifier.fillMaxWidth().padding(top = 16.dp).heightIn(min = 52.dp)) {
                            Text(stringResource(R.string.mc_signin_open))
                        }
                    } else {
                        Text(stringResource(R.string.mc_signin_wait), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 16.dp))
                        OutlinedButton(enabled = !s.busy, onClick = { open(start.authUrl) }, modifier = Modifier.fillMaxWidth().padding(top = 12.dp).heightIn(min = 48.dp)) {
                            Text(stringResource(R.string.mc_signin_again))
                        }
                        Text(stringResource(R.string.mc_signin_paste), style = MaterialTheme.typography.titleSmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 20.dp, bottom = 8.dp))
                        OutlinedTextField(
                            pasted, { pasted = it.take(4000) }, singleLine = true, enabled = !s.busy,
                            placeholder = { Text(start.redirectUri) },
                            supportingText = { Text(stringResource(R.string.mc_signin_paste_hint, start.redirectUri)) },
                            textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Button(enabled = !s.busy && pasted.isNotBlank(), onClick = { a.submitCode(pasted.trim()) }, modifier = Modifier.fillMaxWidth().padding(top = 12.dp).heightIn(min = 52.dp)) {
                            Text(stringResource(R.string.mc_signin_submit))
                        }
                    }
                    TextButton(enabled = !s.busy, onClick = a.cancel, modifier = Modifier.padding(top = 12.dp)) {
                        Text(stringResource(R.string.mc_signin_cancel), color = Vara.colors.failed)
                    }
                }
            }
        }
    }
}
