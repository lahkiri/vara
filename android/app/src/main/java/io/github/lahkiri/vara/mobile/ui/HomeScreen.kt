package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.PickedFile
import io.github.lahkiri.vara.mobile.R

data class HomeState(
    val sessions: List<SessionItem>,
    val host: HostInfo? = null,
    val phoneReady: Boolean = false,
    val today: String? = null,
    val loading: Boolean = false,
    /** Where a message typed on the home screen starts: the last place used, or wherever is ready. */
    val startPlace: Place = Place.PHONE,
    /** How many approvals and questions wait, in every session. */
    val waiting: Int = 0,
    /** The time to count "2m ago" from (tests fix it). */
    val now: Long = System.currentTimeMillis(),
    val phoneStart: StartSet = StartSet(),
    val hostStart: StartSet = StartSet(),
)

class HomeActions(
    val open: (SessionItem) -> Unit,
    /** The full form: mode, workspace. */
    val options: () -> Unit,
    val refresh: () -> Unit,
    val settings: () -> Unit,
    /** Everything that waits, answered from one place. */
    val inbox: () -> Unit,
    val connect: () -> Unit,
    /** Choose the model and paste its key. */
    val addKey: () -> Unit,
    val start: (Place, StartChoice, String, List<PickedFile>) -> Unit,
    /** All the models of a place, and their keys. */
    val models: (Place) -> Unit = {},
)

enum class HomeGroup { NEEDS, TODAY, EARLIER }

/** What needs you first, then today, then the rest: the same order as the browser and the terminal. */
fun homeGroups(sessions: List<SessionItem>, today: String?): List<Pair<HomeGroup, List<SessionItem>>> =
    sessions.groupBy { if (it.needsYou) HomeGroup.NEEDS else if (today != null && it.updatedAt.startsWith(today)) HomeGroup.TODAY else HomeGroup.EARLIER }
        .toSortedMap().toList()

/** What to call a session: the first sentence of what was asked, without the full stop. */
fun nameOf(objective: String): String {
    val line = objective.trim().lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() } ?: return ""
    val m = Regex("^(.{8,90}?)([.!?\u061f\u3002])(\\s|$)").find(line) ?: return line
    return m.groupValues[1] + if (m.groupValues[2] == "?" || m.groupValues[2] == "\u061f") m.groupValues[2] else ""
}

@Composable
fun HomeScreen(s: HomeState, a: HomeActions) {
    var query by rememberSaveable { mutableStateOf<String?>(null) }
    val q = query?.trim().orEmpty()
    val shown = if (q.isEmpty()) s.sessions else s.sessions.filter { it.title.contains(q, ignoreCase = true) }
    Column(Modifier.fillMaxSize().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 12.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (query == null) {
                Mark(26)
                Text("VARA", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(start = 9.dp).weight(1f))
            } else TextField(
                value = query.orEmpty(), onValueChange = { query = it }, singleLine = true, modifier = Modifier.weight(1f),
                placeholder = { Text(stringResource(R.string.home_find), color = Vara.colors.muted) },
                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content),
                colors = TextFieldDefaults.colors(focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent),
            )
            if (s.sessions.isNotEmpty()) IconButton(onClick = { query = if (query == null) "" else null }) { Icon(if (query == null) VIcons.Find else VIcons.Close, stringResource(R.string.home_find), modifier = Modifier.size(21.dp)) }
            IconButton(onClick = a.settings) { Icon(VIcons.Tune, stringResource(R.string.settings), modifier = Modifier.size(21.dp)) }
        }
        if (s.host != null && s.host.conn == Conn.OFFLINE) Banner(stringResource(R.string.home_offline, s.host.name), "warn", VIcons.Warning) {
            Text(stringResource(R.string.retry), style = MaterialTheme.typography.labelLarge, modifier = Modifier.clickable(onClick = a.refresh).padding(6.dp))
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(bottom = 16.dp)) {
            if (s.sessions.isEmpty()) item { Greeting(s, a) }
            else if (shown.isEmpty()) item { EmptyState(VIcons.Find, stringResource(R.string.home_not_found), stringResource(R.string.home_not_found_body)) }
            for ((group, list) in homeGroups(shown, s.today)) {
                item(key = group.name) {
                    SectionLabel(stringResource(when (group) { HomeGroup.NEEDS -> R.string.needs_you; HomeGroup.TODAY -> R.string.home_today; HomeGroup.EARLIER -> R.string.home_earlier })) {
                        if (group == HomeGroup.NEEDS && s.waiting > 1) Text(stringResource(R.string.home_answer_all, s.waiting), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft, modifier = Modifier.clip(MaterialTheme.shapes.small).clickable(onClick = a.inbox).padding(horizontal = 8.dp, vertical = 2.dp))
                    }
                }
                items(list, key = { it.key }) { SessionRow(it, s.now, s.host != null) { a.open(it) } }
            }
        }
        StartBar(s, a)
    }
}

/** The mark: the rod in the text colour, the point in the colour of proof. */
@Composable
fun Mark(size: Int) {
    Box(Modifier.size(size.dp)) {
        Icon(VIcons.MarkRod, null, tint = MaterialTheme.colorScheme.onBackground, modifier = Modifier.fillMaxSize())
        Icon(VIcons.MarkPoint, null, tint = Vara.colors.done, modifier = Modifier.fillMaxSize())
    }
}

/** An empty home: what to do next, and when nothing can run yet, the two ways to make it run. */
@Composable
private fun Greeting(s: HomeState, a: HomeActions) {
    val ready = s.phoneReady || s.host != null
    Column(Modifier.fillMaxWidth().padding(vertical = 40.dp)) {
        Text(stringResource(R.string.home_greeting), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(horizontal = 20.dp))
        Text(
            stringResource(if (ready) R.string.home_greeting_body else R.string.home_empty_setup),
            style = MaterialTheme.typography.bodyLarge, color = Vara.colors.muted, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 6.dp, bottom = 24.dp),
        )
        if (!ready) Group {
            ListRow(stringResource(R.string.welcome_computer), subtitle = stringResource(R.string.welcome_computer_body), icon = VIcons.Computer, onClick = a.connect)
            ListRow(stringResource(R.string.home_add_key), subtitle = stringResource(R.string.home_add_key_body), icon = VIcons.Key, onClick = a.addKey)
        }
    }
}

/**
 * Type and go. Under the words: where it runs, in which folder, with which model, and whether it only plans. Each is
 * already set to what you used last, so nothing has to be chosen.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StartBar(s: HomeState, a: HomeActions) {
    var draft by rememberSaveable { mutableStateOf("") }
    var picks by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var place by rememberSaveable { mutableStateOf(s.startPlace) }
    var mode by rememberSaveable { mutableStateOf("build") }
    var model by rememberSaveable(place) { mutableStateOf<String?>(null) }
    var folder by rememberSaveable(place) { mutableStateOf<String?>(null) }
    val set = if (place == Place.PHONE) s.phoneStart else s.hostStart
    val ready = draft.isNotBlank() || picks.isNotEmpty()
    Box(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).padding(start = 14.dp, end = 14.dp, top = 6.dp, bottom = 14.dp)) {
        WriteBox(
            draft, { draft = it }, stringResource(R.string.home_compose_hint), picks, { picks = it },
            end = { SendButton(ready, onClick = { a.start(place, StartChoice(mode, model, folder), draft.trim(), picks); draft = ""; picks = emptyList() }) },
        ) {
            FlowRow(Modifier.weight(1f)) {
                Pick(stringResource(if (place == Place.PHONE) R.string.on_phone else R.string.on_computer)) { close ->
                    Choice(stringResource(R.string.on_phone), null, place == Place.PHONE) { place = Place.PHONE; close() }
                    if (s.host != null) Choice(s.host.name, null, place == Place.COMPUTER) { place = Place.COMPUTER; close() }
                    else Choice(stringResource(R.string.welcome_computer), null, false) { close(); a.connect() }
                    Choice(stringResource(R.string.home_options), null, false) { close(); a.options() }
                }
                if (set.folders.isNotEmpty()) Pick(Steps.name(folder ?: set.folders.first())) { close ->
                    for (f in set.folders) Choice(Steps.name(f), f, f == (folder ?: set.folders.first())) { folder = f; close() }
                }
                val current = model ?: set.model
                if (current != null) Pick(set.models.firstOrNull { it.id == current }?.label ?: shortModel(current.substringAfterLast('\n'))) { close ->
                    // A provider can have hundreds: the first ones here, all of them in the models screen.
                    for (m in set.models.sortedByDescending { it.id == current }.take(24)) Choice(m.label, m.hint, m.id == current) { model = m.id; close() }
                    Choice(stringResource(R.string.models_more), null, false) { close(); a.models(place) }
                }
                Pick(modeName(mode)) { close ->
                    for (m in set.modes) Choice(modeName(m), when (m) { "plan" -> stringResource(R.string.mode_plan_help); "build" -> stringResource(R.string.mode_build_help); else -> null }, m == mode) { mode = m; close() }
                }
            }
        }
    }
}

/** A quiet word with a menu behind it. */
@Composable
private fun Pick(label: String, menu: @Composable (close: () -> Unit) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Row(Modifier.clip(MaterialTheme.shapes.small).clickable { open = true }.padding(horizontal = 7.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 150.dp))
            Icon(VIcons.Down, null, tint = Vara.colors.muted, modifier = Modifier.padding(start = 4.dp).size(13.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) { menu { open = false } }
    }
}

@Composable
private fun Choice(label: String, hint: String?, on: Boolean, go: () -> Unit) = DropdownMenuItem(
    text = {
        Column(Modifier.widthIn(max = 260.dp)) {
            Text(label, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (hint != null) Text(hint, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    },
    trailingIcon = if (on) ({ Icon(VIcons.Check, null, Modifier.size(17.dp)) }) else null,
    onClick = go,
)

/** One session: how it stands as a mark, what it is about, what it asks or how it ended, and when it was last touched. */
@Composable
fun SessionRow(s: SessionItem, now: Long, showPlace: Boolean, onClick: () -> Unit) {
    val state = if (s.movedTo != null) "moved" else s.state
    val tone = toneOf(state, s.proven, s.points)
    val words = s.asks?.takeIf { s.needsYou }?.let { Md.isolate(splitQuestion(it).first) } ?: standingText(state, s.proven, s.points, s.chat)
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Line()
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 13.dp)) {
            Box(Modifier.padding(top = 7.dp).size(10.dp), contentAlignment = Alignment.Center) { ToneMark(tone) }
            Column(Modifier.weight(1f).padding(start = 14.dp)) {
                Text(nameOf(s.title).ifBlank { stringResource(R.string.untitled) }, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(words, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (showPlace && s.place == Place.PHONE) Icon(VIcons.Phone, placeName(Place.PHONE), tint = Vara.colors.muted, modifier = Modifier.padding(start = 8.dp).size(14.dp))
                }
            }
            Text("\u2068${ago(s.updatedAt, now)}\u2069", style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 12.dp, top = 1.dp))
        }
    }
}
