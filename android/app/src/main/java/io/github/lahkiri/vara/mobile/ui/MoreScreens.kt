package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lahkiri.vara.mobile.R

/** Spend from this phone's ledger and the computer's sessions. Unknown prices stay unknown, totals say "at least". */
@Composable
fun CostScreen(c: CostSummary, back: () -> Unit) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.cost_title), onBack = back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Total(stringResource(R.string.cost_today), c.today, c.todayPartial, Modifier.weight(1f))
                    Total(stringResource(R.string.cost_month), c.month, c.monthPartial, Modifier.weight(1f))
                }
            }
            item { Text(stringResource(R.string.cost_note), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)) }
            item { SectionLabel(stringResource(R.string.cost_by_session)) }
            if (c.rows.isEmpty()) item { EmptyState(VIcons.Coin, stringResource(R.string.cost_none), stringResource(R.string.cost_none_body)) }
            items(c.rows) { r ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (r.place != null) Icon(placeIcon(r.place), null, tint = placeColor(r.place), modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(12.dp))
                    Text(r.label, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(costLabel(r.costUsd, r.partial), style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
private fun Total(label: String, v: Double?, partial: Boolean, modifier: Modifier) {
    Surface(modifier, shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainer, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
        Column(Modifier.padding(16.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = Vara.colors.muted)
            Text(costLabel(v, partial), style = MaterialTheme.typography.headlineSmall.copy(fontSize = 26.sp), modifier = Modifier.padding(top = 6.dp))
        }
    }
}

/** The files a phone session wrote, in the app's own folder. Opening one shows it as text. */
@Composable
fun FilesScreen(title: String, files: List<FileEntry>, open: FileEntry?, content: String?, onOpen: (FileEntry) -> Unit, back: () -> Unit) {
    Scaffold(topBar = { VaraTopBar(open?.path ?: title, onBack = back) }) { pad ->
        if (open != null) {
            Column(Modifier.padding(pad).fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp)) {
                CodeBlock(content ?: "")
            }
        } else LazyColumn(Modifier.padding(pad).fillMaxSize()) {
            item { Text(stringResource(R.string.files_where), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) }
            if (files.isEmpty()) item { EmptyState(VIcons.Folder, stringResource(R.string.files_none), stringResource(R.string.files_none_body)) }
            items(files, key = { it.path }) { f ->
                ListRow(
                    f.path,
                    subtitle = if (f.dir) null else "${f.size} B · ${shortTime(f.modified)}",
                    icon = if (f.dir) VIcons.Folder else VIcons.File,
                    onClick = if (f.dir) null else ({ onOpen(f) }),
                )
            }
        }
    }
}

/** What was decided and from where: pairings, approvals, moves. */
@Composable
fun AuditScreen(entries: List<AuditEntry>, back: () -> Unit) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.audit_title), onBack = back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize()) {
            item { Text(stringResource(R.string.audit_sub), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) }
            if (entries.isEmpty()) item { EmptyState(VIcons.History, stringResource(R.string.audit_none), stringResource(R.string.audit_none_body)) }
            items(entries) { e ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp)) {
                    Text(shortTime(e.at), style = MaterialTheme.typography.labelMedium, fontFamily = FontFamily.Monospace, color = Vara.colors.muted, modifier = Modifier.width(96.dp))
                    Column(Modifier.weight(1f)) {
                        Text(e.what, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content))
                        Text(e.where, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    }
                }
            }
        }
    }
}

/**
 * First run. The name is set large and the two ways in are the whole screen: run the agent here, or connect
 * the computer. Either can be added later from Devices.
 */
@Composable
fun WelcomeScreen(onPhone: () -> Unit, onComputer: () -> Unit, onSkip: () -> Unit, onLanguage: (() -> Unit)? = null, linux: NewSessionLinux = NewSessionLinux()) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 20.dp)) {
        // The first screen follows the phone's language; one tap switches to the other one.
        if (onLanguage != null) androidx.compose.material3.TextButton(onClick = onLanguage, modifier = Modifier.align(Alignment.End)) {
            Text(stringResource(R.string.lang_switch))
        }
        Text("VARA", style = MaterialTheme.typography.headlineSmall.copy(fontSize = 56.sp, lineHeight = 60.sp, letterSpacing = (-1.5).sp), color = MaterialTheme.colorScheme.primary)
        Text(stringResource(R.string.welcome_line), style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 12.dp))
        Text(stringResource(R.string.welcome_body), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 10.dp))
        Spacer(Modifier.heightIn(min = 28.dp))
        WayIn(Place.PHONE, stringResource(R.string.welcome_phone), stringResource(if (linux.running) R.string.welcome_phone_linux_body else R.string.welcome_phone_body), onPhone)
        WayIn(Place.COMPUTER, stringResource(R.string.welcome_computer), stringResource(R.string.welcome_computer_body), onComputer)
        OutlinedButton(onClick = onSkip, modifier = Modifier.padding(top = 20.dp).fillMaxWidth()) { Text(stringResource(R.string.welcome_skip)) }
    }
}

@Composable
private fun WayIn(place: Place, title: String, body: String, onClick: () -> Unit) {
    val c = placeColor(place)
    Surface(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        shape = MaterialTheme.shapes.large,
        color = c.copy(alpha = 0.10f),
        border = androidx.compose.foundation.BorderStroke(1.dp, c.copy(alpha = 0.45f)),
    ) {
        Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(48.dp).background(c.copy(alpha = 0.18f), CircleShape), contentAlignment = Alignment.Center) {
                Icon(placeIcon(place), null, tint = c, modifier = Modifier.size(26.dp))
            }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Text(body, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }
}
