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
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.border
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TextField
import androidx.compose.material3.IconButton
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.PickedFile
import io.github.lahkiri.vara.mobile.R

enum class Filter { ALL, PHONE, COMPUTER, NEEDS }

data class HomeState(
    val sessions: List<SessionItem>,
    val filter: Filter = Filter.ALL,
    val host: HostInfo? = null,
    val phoneReady: Boolean = false,
    val today: String? = null,
    val loading: Boolean = false,
    /** Where a message typed on the home screen starts: the last place used, or wherever is ready. */
    val startPlace: Place = Place.PHONE,
)

@Composable
fun HomeScreen(
    s: HomeState,
    onFilter: (Filter) -> Unit,
    onOpen: (SessionItem) -> Unit,
    onNew: () -> Unit,
    onHost: () -> Unit,
    onRefresh: () -> Unit,
    onStart: (Place, String, List<PickedFile>) -> Unit = { _, _, _ -> },
) {
    val shown = s.sessions.filter {
        when (s.filter) {
            Filter.ALL -> true
            Filter.PHONE -> it.place == Place.PHONE
            Filter.COMPUTER -> it.place != Place.PHONE
            Filter.NEEDS -> it.needsYou
        }
    }
    Column(Modifier.fillMaxSize().imePadding()) {
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 20.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("VARA", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                    HostIndicator(s.host, onHost)
                }
            }
            if (s.sessions.isNotEmpty()) item {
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
                    s.sessions.isEmpty() -> Greeting(s)
                    s.filter == Filter.NEEDS -> EmptyState(VIcons.Check, stringResource(R.string.needs_nothing), stringResource(R.string.needs_nothing_body))
                    else -> EmptyState(placeIcon(if (s.filter == Filter.PHONE) Place.PHONE else Place.COMPUTER), stringResource(R.string.home_none_here), stringResource(R.string.home_none_here_body))
                }
            }
            items(shown, key = { it.key }) { SessionRow(it, s.today) { onOpen(it) } }
        }
        StartBar(s, onStart, onNew)
    }
}

/** An empty home: what to do next, in one line, above the box. */
@Composable
private fun Greeting(s: HomeState) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 28.dp, vertical = 56.dp)) {
        Text(stringResource(R.string.home_greeting), style = MaterialTheme.typography.headlineSmall)
        Text(
            stringResource(if (s.phoneReady || s.host != null) R.string.home_greeting_body else R.string.home_empty_setup),
            style = MaterialTheme.typography.bodyLarge,
            color = Vara.colors.muted,
            modifier = Modifier.padding(top = 10.dp),
        )
    }
}

/**
 * Type and go: the message starts a session where the place switch points (this phone or the computer), in build
 * mode. The tune button opens the full form (mode, workspace).
 */
@Composable
private fun StartBar(s: HomeState, onStart: (Place, String, List<PickedFile>) -> Unit, onOptions: () -> Unit) {
    var draft by rememberSaveable { mutableStateOf("") }
    var picks by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var place by rememberSaveable { mutableStateOf(s.startPlace) }
    Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 10.dp, bottom = 10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                PlaceToggle(Place.PHONE, place == Place.PHONE) { place = Place.PHONE }
                PlaceToggle(Place.COMPUTER, place == Place.COMPUTER, enabled = s.host != null) { place = Place.COMPUTER }
                Spacer(Modifier.weight(1f))
                IconButton(onClick = onOptions) { Icon(VIcons.Tune, stringResource(R.string.home_options), tint = Vara.colors.muted) }
            }
            AttachmentRow(picks, { picks = it }, Modifier.fillMaxWidth().padding(top = 6.dp))
            Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = 6.dp)) {
                TextField(
                    value = draft,
                    onValueChange = { draft = it },
                    placeholder = { Text(stringResource(R.string.home_compose_hint)) },
                    modifier = Modifier.weight(1f).heightIn(min = 52.dp, max = 180.dp),
                    shape = RoundedCornerShape(26.dp),
                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content),
                    colors = TextFieldDefaults.colors(
                        focusedIndicatorColor = Color.Transparent,
                        unfocusedIndicatorColor = Color.Transparent,
                        focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    ),
                )
                Spacer(Modifier.width(8.dp))
                val c = placeColor(place)
                val ready = draft.isNotBlank() || picks.isNotEmpty()
                IconButton(
                    onClick = { if (ready) { onStart(place, draft.trim(), picks); draft = ""; picks = emptyList() } },
                    enabled = ready,
                    modifier = Modifier.size(52.dp).background(if (ready) c else c.copy(alpha = 0.25f), CircleShape),
                ) { Icon(VIcons.Send, stringResource(R.string.send), tint = MaterialTheme.colorScheme.surface) }
            }
        }
    }
}

@Composable
private fun PlaceToggle(place: Place, selected: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    val c = placeColor(place)
    Row(
        Modifier.clip(RoundedCornerShape(50))
            .background(if (selected) c.copy(alpha = 0.16f) else Color.Transparent)
            .border(1.dp, if (selected) c.copy(alpha = 0.7f) else MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(50))
            .clickable(enabled = enabled, onClick = onClick)
            .alpha(if (enabled) 1f else 0.4f)
            .padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(placeIcon(place), null, tint = c, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(placeName(place), style = MaterialTheme.typography.labelLarge, color = if (selected) MaterialTheme.colorScheme.onSurface else Vara.colors.muted)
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
                    Text(shortTime(s.updatedAt, today), style = MaterialTheme.typography.labelMedium, color = Vara.colors.muted)
                }
                if (s.needsYou || s.movedTo != null || s.offlineCopy) {
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (s.needsYou) Pill(stringResource(R.string.needs_you), Vara.colors.waiting)
                        if (s.offlineCopy) Pill(stringResource(R.string.shared_copy), Vara.colors.muted)
                        if (s.movedTo != null) Pill(stringResource(R.string.moved_to, placeName(s.movedTo)), placeColor(s.movedTo))
                    }
                }
            }
        }
    }
}
