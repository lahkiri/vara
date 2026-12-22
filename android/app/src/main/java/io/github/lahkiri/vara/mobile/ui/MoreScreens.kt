package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lahkiri.vara.mobile.R

/** Spend on this phone and on the computer: the month against its limit, the last days, and where it went. */
@Composable
fun CostScreen(c: CostSummary, back: () -> Unit) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.cost_title), onBack = back) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 20.dp)) {
                    Text(stringResource(R.string.cost_month_all), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(costLabel(c.month, c.monthPartial), style = MaterialTheme.typography.headlineMedium)
                        c.limit?.let { Text(stringResource(R.string.cost_of, money(it)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 8.dp, bottom = 6.dp)) }
                    }
                    if (c.limit != null && c.limit > 0 && c.month != null) {
                        val part = (c.month / c.limit).toFloat()
                        Box(Modifier.padding(top = 12.dp).fillMaxWidth().height(6.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHighest)) {
                            Box(Modifier.fillMaxWidth(part.coerceIn(0f, 1f)).fillMaxHeight().background(if (part >= 1f) Vara.colors.failed else if (part >= 0.8f) Vara.colors.waiting else MaterialTheme.colorScheme.primary))
                        }
                    }
                    c.forecast?.let { Text(stringResource(R.string.cost_forecast, money(it)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft, modifier = Modifier.padding(top = 10.dp)) }
                    Text(stringResource(R.string.cost_today_is, costLabel(c.today, c.todayPartial)), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft, modifier = Modifier.padding(top = 4.dp))
                }
            }
            if (c.days.any { it.second > 0 }) item { DayBars(c.days) }
            item { SectionLabel(stringResource(R.string.cost_by_session)) }
            if (c.rows.isEmpty()) item { EmptyState(VIcons.Coin, stringResource(R.string.cost_none), stringResource(R.string.cost_none_body)) }
            items(c.rows) { r ->
                ListRow(Md.isolate(nameOf(r.label)), subtitle = r.place?.let { placeName(it) }, value = costLabel(r.costUsd, r.partial))
            }
            item { Text(stringResource(R.string.cost_note), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
        }
    }
}

/** One column a day, today in the text colour. Time runs left to right here in every language, as on a calendar page. */
@Composable
private fun DayBars(days: List<Pair<Int, Double>>) {
    val max = days.maxOf { it.second }.coerceAtLeast(0.0001)
    androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides androidx.compose.ui.unit.LayoutDirection.Ltr) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            days.forEachIndexed { i, (day, usd) ->
                val today = i == days.lastIndex
                Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.height(110.dp).fillMaxWidth(), contentAlignment = Alignment.BottomCenter) {
                        if (usd > 0) Box(Modifier.fillMaxWidth().fillMaxHeight((usd / max).toFloat().coerceIn(0.03f, 1f)).background(if (today) MaterialTheme.colorScheme.primary else Vara.colors.muted.copy(alpha = 0.55f), RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)))
                    }
                    Text("$day", style = MaterialTheme.typography.labelSmall, color = if (today) MaterialTheme.colorScheme.onBackground else Vara.colors.muted, maxLines = 1, modifier = Modifier.padding(top = 6.dp))
                }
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
                    Text(shortTime(e.at), style = MaterialTheme.typography.labelMedium, fontFamily = VaraMono, color = Vara.colors.muted, modifier = Modifier.width(96.dp))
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
 * First run: what this is, in one sentence, and the two ways in. The computer comes first, because that is where the
 * projects are. Either can be added later from Settings.
 */
@Composable
fun WelcomeScreen(onPhone: () -> Unit, onComputer: () -> Unit, onSkip: () -> Unit, onLanguage: (() -> Unit)? = null, linux: NewSessionLinux = NewSessionLinux()) {
    Column(Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 16.dp)) {
        // The first screen follows the phone's language; one tap switches to the other one.
        if (onLanguage != null) androidx.compose.material3.TextButton(onClick = onLanguage, modifier = Modifier.align(Alignment.End)) { Text(stringResource(R.string.lang_switch), color = Vara.colors.soft) }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            Spacer(Modifier.height(36.dp))
            Mark(64)
            Text("VARA", style = MaterialTheme.typography.headlineMedium.copy(fontSize = 40.sp, lineHeight = 48.sp), modifier = Modifier.padding(top = 14.dp))
            Text(stringResource(R.string.welcome_line), style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Normal), modifier = Modifier.padding(top = 6.dp))
            Text(stringResource(R.string.welcome_body), style = MaterialTheme.typography.bodyLarge, color = Vara.colors.muted, modifier = Modifier.padding(top = 10.dp, bottom = 24.dp))
        }
        WayIn(VIcons.Computer, stringResource(R.string.welcome_computer), stringResource(R.string.welcome_computer_body), true, onComputer)
        WayIn(VIcons.Phone, stringResource(R.string.welcome_phone), stringResource(if (linux.running) R.string.welcome_phone_linux_body else R.string.welcome_phone_body), false, onPhone)
        androidx.compose.material3.TextButton(onClick = onSkip, modifier = Modifier.padding(top = 8.dp).fillMaxWidth()) { Text(stringResource(R.string.welcome_skip), color = Vara.colors.soft) }
    }
}

@Composable
private fun WayIn(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, body: String, first: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 6.dp).clip(MaterialTheme.shapes.medium)
            .border(if (first) 1.5.dp else 1.dp, if (first) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant, MaterialTheme.shapes.medium)
            .clickable(onClick = onClick).padding(18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, modifier = Modifier.size(22.dp))
        Column(Modifier.weight(1f).padding(start = 18.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(body, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
        }
    }
}
