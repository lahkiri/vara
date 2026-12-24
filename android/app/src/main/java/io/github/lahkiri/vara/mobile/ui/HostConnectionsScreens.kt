package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.HostAuditLine
import io.github.lahkiri.vara.mobile.HostConnection
import io.github.lahkiri.vara.mobile.HostSharing
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said

data class HostConnectionsState(val host: HostView, val rows: List<HostConnection>?, val sharing: HostSharing?, val busy: Boolean = false, val error: Said? = null)
class HostConnectionsActions(
    val back: () -> Unit, val retry: () -> Unit,
    /** connection, read/change/remove, allow/ask/never. */
    val rule: (String, String, String) -> Unit,
    /** repository, read/write, null = close it. */
    val place: (String, String?) -> Unit,
    val matter: (String, String) -> Unit,
    val cut: (HostConnection) -> Unit,
    val tools: () -> Unit,
)

@Composable
private fun answerName(a: String): String = stringResource(when (a) { "allow" -> R.string.cx_allow; "never" -> R.string.cx_never; else -> R.string.cx_ask })

@Composable
private fun matterName(m: String): String = stringResource(when (m) {
    "files" -> R.string.mt_files; "mail" -> R.string.mt_mail; "calendar" -> R.string.mt_calendar; "contacts" -> R.string.mt_contacts
    "location" -> R.string.mt_location; "health" -> R.string.mt_health; "money" -> R.string.mt_money; else -> R.string.mt_work
})

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Answers(label: String, value: String, enabled: Boolean, set: (String) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (a in listOf("allow", "ask", "never")) FilterChip(selected = value == a, onClick = { if (value != a) set(a) }, enabled = enabled, label = { Text(answerName(a)) })
        }
    }
}

/** Everything one VARA is connected to: whose account, what it may do, and one button that cuts it (server/connections.ts). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HostConnectionsScreen(s: HostConnectionsState, a: HostConnectionsActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.cx_title), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            val rows = s.rows ?: return@LazyColumn
            item { Text(stringResource(if (rows.isEmpty()) R.string.cx_none else R.string.cx_about), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
            for (c in rows) item(key = c.id) {
                Column(Modifier.fillMaxWidth().padding(top = 10.dp)) {
                    Line()
                    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(c.name + (c.account?.let { "  " + Md.isolate(it) } ?: ""), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium)
                            Text(c.host + (c.lastUsed?.let { "  " + stringResource(R.string.cx_used, whenText(it)) } ?: ""), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                        }
                        TextButton(onClick = { a.cut(c) }, enabled = !s.busy) { Text(stringResource(R.string.cx_cut), color = Vara.colors.failed) }
                    }
                    if (c.state == "ended") Text(stringResource(R.string.cx_ended), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.waiting, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
                    if (c.places != null) for ((repo, access) in c.places) Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp)) {
                        Text(repo, style = MaterialTheme.typography.bodyLarge.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (v in listOf("read", "write")) FilterChip(selected = access == v, onClick = { if (access != v) a.place(repo, v) }, enabled = !s.busy, label = { Text(stringResource(if (v == "read") R.string.gh_read else R.string.gh_write)) })
                            TextButton(onClick = { a.place(repo, null) }, enabled = !s.busy) { Text(stringResource(R.string.cx_close), color = Vara.colors.failed) }
                        }
                    } else for (v in listOf("read", "change", "remove")) if (v == "read" || (c.tools[v] ?: 0) > 0) {
                        Answers(stringResource(when (v) { "read" -> R.string.cx_read; "change" -> R.string.cx_change; else -> R.string.cx_remove }), c.rules[v] ?: "ask", !s.busy) { a.rule(c.id, v, it) }
                    }
                }
            }
            item { TextButton(onClick = a.tools, modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) { Text(stringResource(R.string.cx_more)) } }
            s.sharing?.let { r ->
                item { SectionLabel(stringResource(R.string.cx_matters)) }
                item { Text(stringResource(R.string.cx_matters_help), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) }
                for (m in r.all) item(key = "m-$m") { Answers(matterName(m), r.matters[m] ?: if (m in r.personal) "ask" else "allow", !s.busy) { a.matter(m, it) } }
            }
        }
    }
}

data class HostActivityState(val host: HostView, val lines: List<HostAuditLine>?, val whole: Boolean?, val busy: Boolean = false, val error: Said? = null)
class HostActivityActions(val back: () -> Unit, val retry: () -> Unit, val older: () -> Unit)

@Composable
private fun didName(l: HostAuditLine): String = stringResource(when {
    l.result == "failed" -> R.string.ac_failed
    l.result == "unsure" -> R.string.ac_unsure
    else -> when (l.what) {
        "asked" -> R.string.ac_asked; "allowed" -> R.string.ac_allowed; "declined" -> R.string.ac_declined; "connected" -> R.string.ac_connected; "disconnected" -> R.string.ac_disconnected
        "rule" -> R.string.ac_rule; "guest" -> R.string.ac_guest; "device" -> R.string.ac_device; "secret" -> R.string.ac_secret; "opened" -> R.string.ac_opened; "closed" -> R.string.ac_closed; "undone" -> R.string.ac_undone
        else -> R.string.ac_did
    }
})

@Composable
private fun whoName(w: String): String = when (w) {
    "owner" -> stringResource(R.string.ac_you); "agent" -> "VARA"; "rule" -> stringResource(R.string.ac_by_rule); "bypass" -> stringResource(R.string.ac_bypass)
    "timeout", "nobody here" -> stringResource(R.string.ac_nobody); else -> w.substringAfter(':')
}

/** What was done in the owner's name, newest first (security/audit.ts). */
@Composable
fun HostActivityScreen(s: HostActivityState, a: HostActivityActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.ac_title), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            item { Text(stringResource(R.string.ac_about), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp)) }
            if (s.whole == false) item { Banner(stringResource(R.string.ac_broken), "bad", VIcons.Warning, Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) }
            val lines = s.lines ?: return@LazyColumn
            if (lines.isEmpty()) item { Text(stringResource(R.string.ac_none), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(20.dp)) }
            for (l in lines) item(key = l.seq) {
                Line()
                Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp)) {
                    Row {
                        Text(Md.isolate(whoName(l.who)) + "  " + didName(l), style = MaterialTheme.typography.bodyMedium, color = when { l.result == "failed" || l.what == "declined" -> Vara.colors.failed; l.result == "unsure" -> Vara.colors.waiting; else -> MaterialTheme.colorScheme.onSurface }, modifier = Modifier.weight(1f))
                        Text(whenText(l.at), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    }
                    Text(l.text, style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, textDirection = TextDirection.Content), color = Vara.colors.soft, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
                    l.to?.let { Text(it, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted) }
                }
            }
            if (lines.size >= 100) item { TextButton(onClick = a.older, enabled = !s.busy, modifier = Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.ac_older)) } }
        }
    }
}
