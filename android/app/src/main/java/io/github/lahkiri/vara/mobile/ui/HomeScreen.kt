package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

enum class Filter { ALL, PHONE, COMPUTER, NEEDS }

data class HomeState(
    val sessions: List<SessionItem>,
    val filter: Filter = Filter.ALL,
    val host: HostInfo? = null,
    val phoneReady: Boolean = false,
    val today: String? = null,
    val loading: Boolean = false,
)

@Composable
fun HomeScreen(s: HomeState, onFilter: (Filter) -> Unit, onOpen: (SessionItem) -> Unit, onNew: () -> Unit, onHost: () -> Unit, onRefresh: () -> Unit) {
    val shown = s.sessions.filter {
        when (s.filter) {
            Filter.ALL -> true
            Filter.PHONE -> it.place == Place.PHONE
            Filter.COMPUTER -> it.place != Place.PHONE
            Filter.NEEDS -> it.needsYou
        }
    }
    Box(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 96.dp)) {
            item {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 20.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.sessions), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
                    HostIndicator(s.host, onHost)
                }
            }
            item {
                Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val needs = s.sessions.count { it.needsYou }
                    Chip(stringResource(R.string.f_all), s.filter == Filter.ALL) { onFilter(Filter.ALL) }
                    Chip(stringResource(R.string.place_phone), s.filter == Filter.PHONE, Place.PHONE) { onFilter(Filter.PHONE) }
                    Chip(stringResource(R.string.place_computer), s.filter == Filter.COMPUTER, Place.COMPUTER) { onFilter(Filter.COMPUTER) }
                    Chip(if (needs > 0) stringResource(R.string.f_needs_n, needs) else stringResource(R.string.needs_you), s.filter == Filter.NEEDS) { onFilter(Filter.NEEDS) }
                }
            }
            if (s.host != null && s.host.conn == Conn.OFFLINE) item {
                Banner(stringResource(R.string.home_offline, s.host.name), "warn", VIcons.Offline) {
                    Text(stringResource(R.string.retry), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clickable(onClick = onRefresh).padding(6.dp))
                }
            }
            if (shown.isEmpty()) item {
                when {
                    s.sessions.isEmpty() -> EmptyState(VIcons.Chat, stringResource(R.string.home_empty_title), stringResource(if (s.phoneReady || s.host != null) R.string.home_empty_body else R.string.home_empty_setup))
                    s.filter == Filter.NEEDS -> EmptyState(VIcons.Check, stringResource(R.string.needs_nothing), stringResource(R.string.needs_nothing_body))
                    else -> EmptyState(placeIcon(if (s.filter == Filter.PHONE) Place.PHONE else Place.COMPUTER), stringResource(R.string.home_none_here), stringResource(R.string.home_none_here_body))
                }
            }
            items(shown, key = { it.key }) { SessionRow(it, s.today) { onOpen(it) } }
        }
        ExtendedFloatingActionButton(
            onClick = onNew,
            icon = { Icon(VIcons.Add, null) },
            text = { Text(stringResource(R.string.new_session)) },
            containerColor = MaterialTheme.colorScheme.primary,
            contentColor = MaterialTheme.colorScheme.onPrimary,
            modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp),
        )
    }
}

@Composable
private fun Chip(label: String, selected: Boolean, place: Place? = null, onClick: () -> Unit) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(label) },
        leadingIcon = place?.let { p -> { Icon(placeIcon(p), null, tint = placeColor(p), modifier = Modifier.size(16.dp)) } },
        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MaterialTheme.colorScheme.primaryContainer, selectedLabelColor = MaterialTheme.colorScheme.onPrimaryContainer),
    )
}

/** The computer's connection in one glance: a dot and its name. Tapping opens Devices. */
@Composable
private fun HostIndicator(h: HostInfo?, onClick: () -> Unit) {
    if (h == null) return
    val c = when (h.conn) {
        Conn.LIVE -> Vara.colors.done
        Conn.CONNECTING -> Vara.colors.waiting
        Conn.OFFLINE -> Vara.colors.failed
    }
    Row(
        Modifier.clip(MaterialTheme.shapes.small).clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(VIcons.Computer, null, tint = Vara.colors.computer, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(h.name, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(end = 6.dp))
        Dot(c)
    }
}

/** One session: a rail in its place's colour, what it is about, its state, cost and time, and what it needs. */
@Composable
fun SessionRow(s: SessionItem, today: String?, onClick: () -> Unit) {
    Surface(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).clip(MaterialTheme.shapes.medium).clickable(onClick = onClick),
        color = MaterialTheme.colorScheme.surfaceContainer,
        shape = MaterialTheme.shapes.medium,
        border = androidx.compose.foundation.BorderStroke(1.dp, if (s.needsYou) Vara.colors.waiting.copy(alpha = 0.6f) else MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(Modifier.height(androidx.compose.foundation.layout.IntrinsicSize.Min)) {
            Box(Modifier.width(4.dp).fillMaxHeight().background(placeColor(s.movedTo ?: s.place)))
            Column(Modifier.weight(1f).padding(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(placeIcon(s.place), stringResource(R.string.cd_place, placeName(s.place)), tint = placeColor(s.place), modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        s.title.ifBlank { stringResource(R.string.untitled) },
                        style = MaterialTheme.typography.titleSmall.copy(textDirection = TextDirection.Content),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                }
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StateLabel(if (s.movedTo != null) "moved" else s.state)
                    Text(costLabel(s.costUsd, s.costPartial), style = MaterialTheme.typography.labelMedium, color = Vara.colors.muted)
                    Spacer(Modifier.weight(1f))
                    if (s.offlineCopy) Icon(VIcons.History, stringResource(R.string.cd_offline_copy), tint = Vara.colors.muted, modifier = Modifier.size(14.dp))
                    Text(shortTime(s.updatedAt, today), style = MaterialTheme.typography.labelMedium, color = Vara.colors.muted)
                }
                if (s.needsYou || s.movedTo != null) {
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (s.needsYou) Pill(stringResource(R.string.needs_you), Vara.colors.waiting)
                        if (s.movedTo != null) Pill(stringResource(R.string.moved_to, placeName(s.movedTo)), placeColor(s.movedTo))
                    }
                }
            }
        }
    }
}
