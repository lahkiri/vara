package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.HostTrustedFolder
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.RememberedRule
import io.github.lahkiri.vara.mobile.Said

data class HostTrustState(val host: HostView, val folders: List<HostTrustedFolder>?, val rules: List<RememberedRule>?, val busy: Boolean = false, val error: Said? = null)

class HostTrustActions(val back: () -> Unit, val retry: () -> Unit, val forgetFolder: (HostTrustedFolder) -> Unit, val forgetRule: (RememberedRule) -> Unit)

@Composable
private fun Note(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp))

/** A row whose only action is to take a past "yes" (or "no") back. */
@Composable
private fun ForgetRow(title: String, detail: String, busy: Boolean, mark: String? = null, forget: () -> Unit) {
    Line()
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("\u2068$title\u2069", style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content))
            Text(detail, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
            if (mark != null) Pill(mark, Vara.colors.waiting, Modifier.padding(top = 4.dp))
        }
        TextButton(onClick = forget, enabled = !busy) { Text(stringResource(R.string.tf_forget)) }
    }
}

@Composable
private fun ruleDetail(r: RememberedRule): String = listOf(
    stringResource(if (r.effect == "allow") R.string.rr_allow else R.string.rr_deny),
    stringResource(when (r.scope) { "folder" -> R.string.ap_scope_folder; "session" -> R.string.ap_scope_session; else -> R.string.ap_scope_all }) + (r.folder?.let { " \u2068$it\u2069" } ?: ""),
    stringResource(when (r.kind) { "prefix" -> R.string.ap_rule_prefix; "action" -> R.string.ap_rule_action; else -> R.string.ap_rule_exact }),
    r.expiresAt?.let { stringResource(R.string.rr_until, shortTime(it)) } ?: stringResource(R.string.ap_duration_always),
).joinToString(stringResource(R.string.comma))

@Composable
fun RuleRows(rules: List<RememberedRule>, busy: Boolean, forget: (RememberedRule) -> Unit) = Group {
    for (r in rules) ForgetRow(if (r.kind == "action") r.action else r.pattern, ruleDetail(r), busy) { forget(r) }
}

/** Everything this VARA no longer asks about: folders it trusts, and approval choices kept beyond one chat. */
@Composable
fun HostTrustScreen(s: HostTrustState, a: HostTrustActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.hs_trust), onBack = a.back, subtitle = { Text(hostName(s.host), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { HostStatus(s.busy, s.error, a.retry) }
            s.rules?.let { rules ->
                item { SectionLabel(stringResource(R.string.rr_title)) }
                item { Note(stringResource(if (rules.isEmpty()) R.string.rr_empty else R.string.rr_help)) }
                if (rules.isNotEmpty()) item { RuleRows(rules, s.busy, a.forgetRule) }
            }
            s.folders?.let { folders ->
                item { SectionLabel(stringResource(R.string.tf_title)) }
                item { Note(stringResource(R.string.tf_help)) }
                if (folders.isEmpty()) item { Note(stringResource(R.string.tf_empty)) }
                else item {
                    Group {
                        for (f in folders) ForgetRow(f.path, "\u2068${f.files.joinToString(", ")}\u2069, ${shortTime(f.at)}", s.busy, if (f.current) null else stringResource(R.string.tf_changed)) { a.forgetFolder(f) }
                    }
                }
            }
        }
    }
}

/** The choices kept on this phone for its own sessions. */
@Composable
fun PhoneRulesScreen(rules: List<RememberedRule>, back: () -> Unit, forget: (RememberedRule) -> Unit) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.rr_title), onBack = back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { Note(stringResource(if (rules.isEmpty()) R.string.rr_empty else R.string.rr_help)) }
            if (rules.isNotEmpty()) item { RuleRows(rules, false, forget) }
        }
    }
}
