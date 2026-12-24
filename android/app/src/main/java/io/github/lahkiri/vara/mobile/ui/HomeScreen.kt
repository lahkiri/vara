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
import io.github.lahkiri.vara.mobile.Said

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
    val linux: PhoneLinux = PhoneLinux(),
    val workspaces: List<Workspace> = emptyList(),
    val browse: FolderBrowse = FolderBrowse(),
    /** A new session is being started, or could not be. */
    val starting: Boolean = false,
    val startError: Said? = null,
)

class HomeActions(
    val open: (SessionItem) -> Unit,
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
    val installLinux: () -> Unit = {},
    val browse: (Place, String) -> Unit = { _, _ -> },
    /** The sheet with what a session runs with was opened. */
    val choosing: () -> Unit = {},
    val dismissError: () -> Unit = {},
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
        } else if (s.phoneReady && s.host == null) LinuxOffer(s.linux, a.installLinux)
    }
}

/**
 * Type and go. Under the words: the clip, one button that says what it runs with, and send. What was used last is
 * already set, so nothing has to be chosen; everything that can be is in one sheet behind that button.
 */
@Composable
private fun StartBar(s: HomeState, a: HomeActions) {
    var draft by rememberSaveable { mutableStateOf("") }
    var picks by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var place by rememberSaveable { mutableStateOf(s.startPlace) }
    var mode by rememberSaveable { mutableStateOf("build") }
    var folder by rememberSaveable(place) { mutableStateOf<String?>(null) }
    var workspace by rememberSaveable(place) { mutableStateOf<String?>(null) }
    var sheet by rememberSaveable { mutableStateOf(false) }
    val set = if (place == Place.PHONE) s.phoneStart else s.hostStart
    // A model picked for one message is forgotten when another becomes the one in use, or when it is no longer offered:
    // kept, it went to the new provider until the app was closed.
    var picked by rememberSaveable(place, set.model) { mutableStateOf<String?>(null) }
    val model = picked?.takeIf { p -> set.models.any { it.id == p } }
    val choice = StartChoice(mode, model, folder, workspace)
    val ready = (draft.isNotBlank() || picks.isNotEmpty()) && !s.starting
    Box(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).padding(start = 14.dp, end = 14.dp, top = 6.dp, bottom = 14.dp)) {
        Column {
            if (s.startError != null) ErrorNote(s.startError, Modifier.padding(bottom = 4.dp), onClose = a.dismissError)
            // The words stay in the box until the session is there: a failed start loses nothing.
            WriteBox(draft, { draft = it }, stringResource(R.string.home_compose_hint), picks, { picks = it }, end = { SendButton(ready, onClick = { a.start(place, choice, draft.trim(), picks) }, busy = s.starting) }, model = (model ?: set.model).orEmpty().substringAfterLast('\n')) {
                RunButton(runWith(mode, model ?: set.model), if (place == Place.PHONE) VIcons.Phone else VIcons.Computer) { a.choosing(); sheet = true }
            }
        }
    }
    if (sheet) VaraSheet({ sheet = false }) {
        StartSheet(
            StartSheetState(place, s.host?.name, set, choice, s.linux, s.workspaces, s.browse),
            StartSheetActions(
                place = { place = it }, connect = { sheet = false; a.connect() },
                choose = { mode = it.mode; picked = it.model; folder = it.folder; workspace = it.workspace },
                models = { sheet = false; a.models(place) }, browse = { a.browse(place, it) }, installLinux = a.installLinux,
            ),
        )
    }
}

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
