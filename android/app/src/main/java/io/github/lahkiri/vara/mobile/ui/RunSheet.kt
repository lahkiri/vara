package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said

/** The full agent in this phone's Linux, as far as a screen needs it. */
data class PhoneLinux(
    /** none, installing, ready, starting, running or failed. */
    val phase: String = "none",
    val installed: Boolean = false,
    val running: Boolean = false,
    val hasModel: Boolean = false,
    val distro: String? = null,
    val step: String = "",
    val error: String? = null,
    val done: Long = 0,
    val total: Long = -1,
)

data class Workspace(val id: String, val name: String)

/** Folders of the place a session runs in, one level at a time. */
data class FolderBrowse(val path: String = "", val parent: String? = null, val dirs: List<String> = emptyList(), val loading: Boolean = false, val error: Said? = null)

/**
 * The one button under a message: what it runs with, in a few words. Everything that can be changed is behind it, in
 * order, so the box itself stays a box to write in.
 */
@Composable
fun RowScope.RunButton(text: String, icon: ImageVector, tint: Color = Vara.colors.muted, onClick: () -> Unit) {
    Box(Modifier.weight(1f)) {
        Row(
            Modifier.clip(MaterialTheme.shapes.small).clickable(onClick = onClick).heightIn(min = 44.dp).padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(icon, null, tint = tint, modifier = Modifier.size(16.dp))
            Text(text, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false).padding(horizontal = 7.dp))
            Icon(VIcons.Down, null, tint = Vara.colors.muted, modifier = Modifier.size(13.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VaraSheet(onClose: () -> Unit, content: @Composable () -> Unit) = ModalBottomSheet(
    onDismissRequest = onClose,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = MaterialTheme.colorScheme.surfaceContainer,
    contentColor = MaterialTheme.colorScheme.onSurface,
    tonalElevation = 0.dp,
) { Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 8.dp)) { content() } }

/** What is chosen for a new session, and what may be. */
data class StartSheetState(
    val place: Place,
    val computer: String?,
    val set: StartSet,
    val choice: StartChoice,
    val linux: PhoneLinux = PhoneLinux(),
    val workspaces: List<Workspace> = emptyList(),
    val browse: FolderBrowse = FolderBrowse(),
)

class StartSheetActions(
    val place: (Place) -> Unit,
    val connect: () -> Unit,
    val choose: (StartChoice) -> Unit,
    /** Every model of the place, and their keys. */
    val models: () -> Unit,
    val browse: (String) -> Unit,
    val installLinux: () -> Unit = {},
)

private enum class Page { MAIN, MODEL, FOLDER, WORKSPACE }

/** Where a new session runs, and with what. Each line says what is set now; a tap changes it, in the same place. */
@Composable
fun StartSheet(s: StartSheetState, a: StartSheetActions) {
    var page by rememberSaveable { mutableStateOf(Page.MAIN) }
    val c = s.choice
    when (page) {
        Page.MAIN -> Column(Modifier.verticalScroll(rememberScrollState())) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PlaceCard(VIcons.Phone, stringResource(R.string.place_phone), s.place == Place.PHONE) { a.place(Place.PHONE) }
                PlaceCard(VIcons.Computer, s.computer ?: stringResource(R.string.rs_connect), s.place == Place.COMPUTER) { if (s.computer != null) a.place(Place.COMPUTER) else a.connect() }
            }
            if (s.place == Place.PHONE) LinuxOffer(s.linux, a.installLinux)
            val model = c.model ?: s.set.model
            ListRow(stringResource(R.string.pv_model), value = s.set.models.firstOrNull { it.id == model }?.label ?: model?.let { shortModel(it.substringAfterLast('\n')) } ?: stringResource(R.string.rs_no_model), valueColor = if (model == null) Vara.colors.waiting else null, onClick = { if (s.set.models.isEmpty()) a.models() else page = Page.MODEL })
            val folder = c.folder ?: s.set.folders.firstOrNull()
            if (folder != null) ListRow(stringResource(R.string.rs_folder), value = Steps.name(folder), onClick = { a.browse(folder); page = Page.FOLDER })
            if (s.place == Place.COMPUTER && s.workspaces.isNotEmpty()) ListRow(stringResource(R.string.ns_workspace), value = s.workspaces.firstOrNull { it.id == c.workspace }?.name ?: stringResource(R.string.ns_no_workspace), onClick = { page = Page.WORKSPACE })
            Line()
            ModeRow(s.set.modes, c.mode) { a.choose(c.copy(mode = it)) }
        }
        Page.MODEL -> {
            SheetTitle(stringResource(R.string.pv_model)) { page = Page.MAIN }
            Options(s.set.models.map { Triple(it.id, it.label, it.hint) }, c.model ?: s.set.model, stringResource(R.string.models_more), a.models) { a.choose(c.copy(model = it)); page = Page.MAIN }
        }
        Page.WORKSPACE -> {
            SheetTitle(stringResource(R.string.ns_workspace)) { page = Page.MAIN }
            Options(listOf(Triple("", stringResource(R.string.ns_no_workspace), null)) + s.workspaces.map { Triple(it.id, it.name, null) }, c.workspace ?: "") { a.choose(c.copy(workspace = it.ifEmpty { null })); page = Page.MAIN }
        }
        Page.FOLDER -> {
            SheetTitle(stringResource(R.string.rs_folder)) { page = Page.MAIN }
            FolderPick(s.browse, s.set.folders, a.browse) { a.choose(c.copy(folder = it)); page = Page.MAIN }
        }
    }
}

@Composable
private fun SheetTitle(text: String, back: () -> Unit) = Row(Modifier.fillMaxWidth().padding(start = 6.dp, end = 20.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
    IconButton(onClick = back) { Icon(VIcons.Go, stringResource(R.string.back), modifier = Modifier.size(20.dp).scale(-1f, 1f)) }
    Text(text, style = MaterialTheme.typography.titleMedium)
}

@Composable
private fun RowScope.PlaceCard(icon: ImageVector, name: String, on: Boolean, go: () -> Unit) {
    val shape = MaterialTheme.shapes.medium
    Row(
        Modifier.weight(1f).clip(shape).background(if (on) MaterialTheme.colorScheme.surfaceContainerHighest else Color.Transparent)
            .border(1.dp, if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outlineVariant, shape)
            .clickable(onClick = go).semantics { role = Role.RadioButton; selected = on }.heightIn(min = 54.dp).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = if (on) MaterialTheme.colorScheme.onSurface else Vara.colors.muted, modifier = Modifier.size(19.dp))
        Text(name, style = MaterialTheme.typography.titleSmall, color = if (on) MaterialTheme.colorScheme.onSurface else Vara.colors.soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 10.dp))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ModeRow(modes: List<String>, mode: String, pick: (String) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (m in modes) {
                val on = m == mode
                Box(
                    Modifier.clip(MaterialTheme.shapes.small).background(if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.surfaceContainerHighest)
                        .clickable { pick(m) }.semantics { role = Role.RadioButton; selected = on }.heightIn(min = 42.dp).padding(horizontal = 18.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(modeName(m), style = MaterialTheme.typography.titleSmall, color = if (on) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurface) }
            }
        }
        val help = when (mode) { "plan" -> R.string.mode_plan_help; "build" -> R.string.mode_build_help; else -> null }
        if (help != null) Text(stringResource(help), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 10.dp))
    }
}

/** What the phone can do depends on this: the full agent, one tap away, or how far its installation is. */
@Composable
fun LinuxOffer(l: PhoneLinux, install: () -> Unit) {
    if (l.installed && l.phase != "failed") return
    Line()
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
        when (l.phase) {
            "installing" -> {
                Text(stringResource(R.string.ns_linux_installing, l.step.ifBlank { l.distro ?: "Alpine" }), style = MaterialTheme.typography.bodyMedium)
                if (l.total > 0) LinearProgressIndicator(progress = { (l.done.toFloat() / l.total).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(top = 10.dp))
                else LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 10.dp))
            }
            else -> {
                Text(stringResource(R.string.rs_full_title), style = MaterialTheme.typography.titleSmall)
                Text(if (l.phase == "failed") stringResource(R.string.ns_linux_failed, l.error ?: "") else stringResource(R.string.rs_full_body), style = MaterialTheme.typography.bodyMedium, color = if (l.phase == "failed") Vara.colors.failed else Vara.colors.muted, modifier = Modifier.padding(top = 3.dp))
                Button(onClick = install, modifier = Modifier.padding(top = 12.dp)) { Text(stringResource(if (l.phase == "failed") R.string.retry else R.string.rs_full_install)) }
            }
        }
    }
}

/** One of many: a search appears when there are too many to see at once. */
@Composable
private fun Options(list: List<Triple<String, String, String?>>, current: String?, more: String? = null, onMore: () -> Unit = {}, pick: (String) -> Unit) {
    var q by remember { mutableStateOf("") }
    if (list.size > 9) OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text(stringResource(R.string.rs_find)) }, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp))
    val shown = list.filter { q.isBlank() || it.first.contains(q.trim(), true) || it.second.contains(q.trim(), true) }.let { l -> if (q.isBlank()) l.sortedByDescending { it.first == current } else l }
    LazyColumn(Modifier.heightIn(max = 460.dp)) {
        items(shown, key = { it.first }) { (id, label, hint) ->
            ListRow(apart(label), subtitle = hint, onClick = { pick(id) }, trailing = { if (id == current) Icon(VIcons.Check, null, Modifier.size(18.dp)) })
        }
        if (more != null) item { ListRow(more, onClick = onMore) }
    }
}

/** Choose a folder: the ones used lately, or down the tree to any other. */
@Composable
fun FolderPick(b: FolderBrowse, recent: List<String>, open: (String) -> Unit, choose: (String) -> Unit) {
    LazyColumn(Modifier.heightIn(max = 480.dp)) {
        if (recent.isNotEmpty()) {
            item { SheetLabel(stringResource(R.string.rs_recent)) }
            items(recent.take(6), key = { "r:$it" }) { f -> ListRow(apart(Steps.name(f)), subtitle = apart(f), icon = VIcons.History, onClick = { choose(f) }, trailing = {}) }
        }
        item { SheetLabel(stringResource(R.string.rs_browse)) }
        item {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(b.path.ifEmpty { "…" }, style = MaterialTheme.typography.bodyMedium.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), color = Vara.colors.soft, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (b.path.isNotEmpty()) OutlinedButton(onClick = { choose(b.path) }, modifier = Modifier.padding(start = 12.dp)) { Text(stringResource(R.string.rs_use)) }
            }
        }
        if (b.error != null) item { ErrorNote(b.error) }
        if (b.loading) item { LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) }
        b.parent?.let { up -> item { ListRow("..", icon = VIcons.Folder, onClick = { open(up) }) } }
        items(b.dirs, key = { "d:$it" }) { d -> ListRow(apart(d), icon = VIcons.Folder, onClick = { open(b.path.trimEnd('/', '\\') + (if ('\\' in b.path) "\\" else "/") + d) }) }
    }
}

@Composable
private fun SheetLabel(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 8.dp))

/** What an open session runs with. A line that cannot be changed here says so by not being a button. */
@Composable
fun ChatSheet(s: ChatState, a: ChatActions, close: () -> Unit) {
    fun go(f: (() -> Unit)?): (() -> Unit)? = f?.let { { close(); it() } }
    Column(Modifier.verticalScroll(rememberScrollState())) {
        if (s.model != null) ListRow(stringResource(R.string.pv_model), value = shortModel(s.model), onClick = go(a.pickModel))
        if (s.thinking != null) ListRow(stringResource(R.string.pr_set_thinking), value = thinkingName(s.thinking), onClick = go(a.setThinking))
        if (s.mode != null) ListRow(stringResource(R.string.ns_mode), value = modeName(s.mode), onClick = go(a.setMode))
        if (s.permissions != null) ListRow(stringResource(R.string.perm_title), value = permName(s.permissions), valueColor = if (s.permissions == "bypass") Vara.colors.waiting else null, onClick = go(a.setPermissions))
        if (s.folder != null) ListRow(stringResource(R.string.rs_folder), subtitle = apart(s.folder), subtitleColor = if (s.folderRefused) Vara.colors.waiting else null, onClick = go(a.pickFolder.takeIf { !s.running }))
        val limit = limitLabel(s.budgetUsd)
        ListRow(
            stringResource(R.string.wt_cost), value = if (s.costUsd == null && s.tokens == null) stringResource(R.string.cost_unknown) else costShort(s.costUsd, s.costPartial, s.tokens),
            subtitle = limit?.let { stringResource(R.string.rs_limit, apart(it)) }, onClick = go(a.setLimit ?: a.work?.let { w -> { w.tab(WorkTab.COST) } }),
        )
        Line()
    }
}

/** What the button under the message says: plan when it only plans, then the model. */
@Composable
fun runWith(mode: String?, model: String?): String =
    listOfNotNull(mode?.takeIf { it != "build" }?.let { modeName(it) }, model?.let { apart(shortModel(it.substringAfterLast('\n'))) }).joinToString(stringResource(R.string.comma)).ifEmpty { stringResource(R.string.rs_no_model) }
