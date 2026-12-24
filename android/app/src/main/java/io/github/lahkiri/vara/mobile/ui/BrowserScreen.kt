package io.github.lahkiri.vara.mobile.ui

import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.text.InputType
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said
import io.github.lahkiri.vara.mobile.web.BrowserMenu
import io.github.lahkiri.vara.mobile.web.BrowserState
import io.github.lahkiri.vara.mobile.web.Hands
import io.github.lahkiri.vara.mobile.web.PageDialog
import io.github.lahkiri.vara.mobile.web.PageSize
import io.github.lahkiri.vara.mobile.web.WebEngine
import io.github.lahkiri.vara.mobile.web.WebRules
import io.github.lahkiri.vara.mobile.web.o
import org.json.JSONObject
import kotlin.math.hypot
import kotlin.math.roundToInt

/** The browser of a chat as its screen shows it. [picture] is read where it is drawn, so a new one redraws nothing else. */
data class BrowserUi(
    /** Null until it was asked for. */
    val state: BrowserState? = null,
    /** The person holds it, and the agent asks them to: known in every tab, from the chat's own stream. */
    val held: Boolean = false,
    val ask: String? = null,
    val busy: Boolean = false,
    val error: Said? = null,
    /** The computer does not answer: what is shown is what was last known. */
    val unreachable: Said? = null,
    val picture: () -> ImageBitmap? = { null },
)

class BrowserActions(
    /** Somebody looks at it, or no longer does. */
    val watch: (Boolean) -> Unit = {},
    val take: (PageSize?) -> Unit = {},
    val give: () -> Unit = {},
    /** Open it, at an address or where it was. */
    val open: (String?) -> Unit = {},
    val hands: (List<JSONObject>) -> Unit = {},
    val resize: (PageSize) -> Unit = {},
    /** Pages as on a phone or as on a computer, until it is chosen again. */
    val view: (String) -> Unit = {},
    val act: (JSONObject) -> Unit = {},
    val close: () -> Unit = {},
    val fetch: () -> Unit = {},
    /** This phone's own web engine in the store; null for a computer's browser. */
    val updateEngine: (() -> Unit)? = null,
    val dismiss: () -> Unit = {},
)

/** Pictures are asked for only while this is on the screen and the app in front. */
@Composable
private fun Watching(a: BrowserActions) {
    if (LocalInspectionMode.current) return
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val see = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) a.watch(true) else if (e == Lifecycle.Event.ON_PAUSE) a.watch(false) }
        owner.lifecycle.addObserver(see)
        onDispose { owner.lifecycle.removeObserver(see); a.watch(false) }
    }
}

/** The tab: what the agent is looking at, and the way to take it over. */
@Composable
fun BrowserPane(b: BrowserUi, a: BrowserActions, computer: Boolean) {
    Watching(a)
    val s = b.state
    Column(Modifier.fillMaxSize()) {
        when {
            s == null && b.unreachable != null -> ErrorNote(b.unreachable, Modifier.padding(top = 16.dp))
            s == null || s.status == "opening" -> { LinearProgressIndicator(Modifier.fillMaxWidth()); Text(stringResource(R.string.bw_opening), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
            s.status == "missing" -> Missing(s, b, a)
            s.status != "open" -> NoPage(s, b, a, computer)
            else -> {
                b.unreachable?.let { Banner(it.title, "warn", VIcons.Offline) }
                b.error?.let { ErrorNote(it, onClose = a.dismiss) }
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 6.dp).heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(VIcons.Globe, null, tint = Vara.colors.muted, modifier = Modifier.size(17.dp))
                    Column(Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 6.dp)) {
                        Text(s.page?.title?.ifBlank { null } ?: stringResource(R.string.bw_new_page), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        s.page?.url?.let { WebRules.hostOf(it) }?.let { Text(it, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    }
                    Tabs(s, a, mine = false)
                }
                if (s.page?.loading == true) LinearProgressIndicator(Modifier.fillMaxWidth().height(2.dp)) else Line()
                LivePicture(b, a, Modifier.weight(1f))
                Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer).padding(horizontal = 20.dp, vertical = 14.dp)) {
                    if (s.unsandboxed) Text(stringResource(R.string.bw_unsandboxed), style = MaterialTheme.typography.bodySmall, color = Vara.colors.waiting, modifier = Modifier.padding(bottom = 8.dp))
                    Text(s.ask?.let { Md.isolate(it) } ?: stringResource(R.string.bw_agent_has_it), style = (if (s.ask != null) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodyMedium).copy(textDirection = TextDirection.Content), color = if (s.ask != null) MaterialTheme.colorScheme.onSurface else Vara.colors.muted)
                    ViewChoice(s, a, Modifier.fillMaxWidth().padding(top = 12.dp))
                    Button(onClick = { a.take(null) }, enabled = !b.busy, modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) { Text(stringResource(R.string.bw_take)) }
                }
            }
        }
    }
}

/** Nothing is open: the agent opens one when it needs it, and so can the person. */
@Composable
private fun NoPage(s: BrowserState, b: BrowserUi, a: BrowserActions, computer: Boolean) {
    var typed by rememberSaveable { mutableStateOf("") }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 24.dp)) {
        val lost = s.error == BrowserState.GONE
        val kept = s.page?.url?.ifBlank { null }
        Text(stringResource(if (lost) R.string.bw_gone else R.string.bw_none), style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 20.dp))
        Text(stringResource(if (lost) R.string.bw_gone_body else if (computer) R.string.bw_none_computer else R.string.bw_none_phone), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 6.dp))
        if (s.error != null && !lost) ErrorNote(Said(stringResource(R.string.bw_failed), null, s.error), Modifier.padding(top = 14.dp))
        b.error?.let { ErrorNote(it, Modifier.padding(top = 14.dp), onClose = a.dismiss) }
        if (kept != null) {
            Text(WebRules.hostOf(kept) ?: kept, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 18.dp))
            Button(onClick = { a.open(null) }, enabled = !b.busy, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 10.dp)) { Text(stringResource(R.string.bw_again)) }
        }
        OutlinedTextField(
            typed, { typed = it.take(2000) }, singleLine = true, enabled = !b.busy, label = { Text(stringResource(R.string.bw_address)) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go), keyboardActions = KeyboardActions(onGo = { if (typed.isNotBlank()) a.open(typed) }),
            textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.ContentOrLtr), modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 18.dp),
        )
        val go = @Composable { Text(stringResource(R.string.bw_open)) }
        Box(Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp)) { if (kept == null) Button(onClick = { a.open(typed) }, enabled = !b.busy && typed.isNotBlank()) { go() } else OutlinedButton(onClick = { a.open(typed) }, enabled = !b.busy && typed.isNotBlank()) { go() } }
        if (b.busy) LinearProgressIndicator(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 18.dp))
        Text(stringResource(if (computer) R.string.bw_keeps_computer else R.string.bw_keeps_phone), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 22.dp))
    }
}

/** There is no browser to use: what to do about it, and the button that does it. */
@Composable
private fun Missing(s: BrowserState, b: BrowserUi, a: BrowserActions) {
    val old = s.error == WebEngine.OLD
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 24.dp)) {
        val phone = a.updateEngine != null
        Text(stringResource(if (phone) (if (old) R.string.bw_old else R.string.bw_no_engine) else R.string.bw_missing), style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 20.dp))
        Text(
            if (phone) stringResource(R.string.bw_old_body) else if (s.fetchMb != null) stringResource(R.string.bw_missing_fetch, s.fetchMb) else stringResource(R.string.bw_missing_body),
            style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 6.dp),
        )
        b.error?.let { ErrorNote(it, Modifier.padding(top = 14.dp), onClose = a.dismiss) }
        if (!phone && s.error != null) ErrorNote(Said(stringResource(R.string.bw_failed), null, s.error), Modifier.padding(top = 14.dp))
        val f = s.fetching
        Box(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 18.dp)) {
            when {
                a.updateEngine != null -> Button(onClick = a.updateEngine) { Text(stringResource(R.string.bw_update_engine)) }
                f != null -> Column {
                    if (f.second > 0) LinearProgressIndicator(progress = { (f.first.toFloat() / f.second).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth()) else LinearProgressIndicator(Modifier.fillMaxWidth())
                    Text(stringResource(R.string.bw_fetching), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 8.dp))
                }
                s.fetchMb != null -> Button(onClick = a.fetch, enabled = !b.busy) { Text(stringResource(R.string.bw_fetch)) }
            }
        }
    }
}

/** In the person's hands: the page fills the screen, their keyboard and fingers go to it, and one button gives it back. */
@Composable
fun BrowserHeld(b: BrowserUi, a: BrowserActions, talk: () -> Unit) {
    Watching(a)
    val s = b.state
    val page = s?.page
    val open = s?.status == "open"
    var keys by remember { mutableStateOf<KeysView?>(null) }
    val inTest = LocalInspectionMode.current
    // The keyboard comes with the cursor and goes with it, where the browser says that there is one.
    LaunchedEffect(s?.typing) { s?.typing?.let { on -> if (on) keys?.show() else keys?.hide() } }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).systemBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp).heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = talk) { Icon(VIcons.Chat, stringResource(R.string.bw_to_chat), tint = Vara.colors.soft, modifier = Modifier.size(20.dp)) }
            AddressField(page?.url.orEmpty(), Modifier.weight(1f)) { a.act(o("do" to "go", "url" to it)) }
            IconButton(onClick = { a.act(o("do" to "reload")) }, enabled = open) { Icon(VIcons.Refresh, stringResource(R.string.bw_reload), tint = Vara.colors.soft, modifier = Modifier.size(20.dp)) }
            if (s != null) Tabs(s, a, mine = true)
            More(a, open)
        }
        if (page?.loading == true || b.busy || s?.status == "opening") LinearProgressIndicator(Modifier.fillMaxWidth().height(2.dp)) else Line()
        b.unreachable?.let { Banner(it.title, "warn", VIcons.Offline) }
        b.error?.let { ErrorNote(it, onClose = a.dismiss) }
        if (open && s?.error != null) ErrorNote(Said(stringResource(R.string.bw_failed), null, s.error))
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (s != null && !open && s.status != "opening") Column(Modifier.align(Alignment.Center).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(stringResource(if (s.error == BrowserState.GONE) R.string.bw_gone else R.string.bw_none), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                if (s.error == BrowserState.GONE) Text(stringResource(R.string.bw_gone_body), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp))
                Button(onClick = { a.open(null) }, enabled = !b.busy, modifier = Modifier.padding(top = 16.dp)) { Text(stringResource(R.string.bw_again)) }
            } else LivePicture(b, a, Modifier.fillMaxSize(), held = true)
            // Nobody sees it: it is what the keyboard writes into, and hands everything on at once.
            if (!inTest) AndroidView(factory = { c -> KeysView(c) { a.hands(it) }.also { keys = it } }, onRelease = { keys = null }, modifier = Modifier.size(1.dp).align(Alignment.BottomStart))
        }
        Line()
        s?.ask?.let { Text(Md.isolate(it), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 10.dp)) }
        if (s != null) ViewChoice(s, a, Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 8.dp))
        Row(Modifier.fillMaxWidth().padding(start = 6.dp, end = 12.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { a.act(o("do" to "back")) }, enabled = open) { Icon(VIcons.Back, stringResource(R.string.bw_back), tint = Vara.colors.soft, modifier = Modifier.size(20.dp)) }
            IconButton(onClick = { keys?.toggle() }, enabled = open) { Icon(VIcons.Keyboard, stringResource(R.string.bw_keyboard), tint = Vara.colors.soft, modifier = Modifier.size(20.dp)) }
            Spacer(Modifier.weight(1f))
            Button(onClick = { keys?.hide(); a.give() }, enabled = !b.busy) { Text(stringResource(R.string.bw_give)) }
        }
    }
    s?.dialog?.let { PageQuestion(it) { yes, text -> a.act(o("do" to "dialog", "accept" to yes, "text" to text)) } }
    s?.menu?.let { m -> VaraSheet({ a.act(o("do" to "choose", "id" to m.id, "n" to -1)) }) { PageMenu(m) { a.act(o("do" to "choose", "id" to m.id, "n" to it)) } } }
}

/** Phone or computer: which kind of page this is. The person's choice, the same whoever holds the browser. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ViewChoice(s: BrowserState, a: BrowserActions, modifier: Modifier) {
    val now = s.view ?: return
    SingleChoiceSegmentedButtonRow(modifier) {
        listOf("phone" to R.string.bw_view_phone, "computer" to R.string.bw_view_computer).forEachIndexed { i, (v, label) ->
            SegmentedButton(selected = now == v, onClick = { if (now != v) a.view(v) }, shape = SegmentedButtonDefaults.itemShape(i, 2), icon = {}) { Text(stringResource(label)) }
        }
    }
}

/** The address: the site's name while it is read, the whole of it while it is written. Always from left to right. */
@Composable
private fun AddressField(url: String, modifier: Modifier, go: (String) -> Unit) {
    var here by remember { mutableStateOf(false) }
    var typed by remember { mutableStateOf(TextFieldValue()) }
    val focus = LocalFocusManager.current
    val safe = url.startsWith("https://")
    val label = stringResource(R.string.bw_address)
    Row(modifier.heightIn(min = 40.dp).background(MaterialTheme.colorScheme.surfaceContainerHighest, MaterialTheme.shapes.small).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        BasicTextField(
            if (here) typed else TextFieldValue(WebRules.hostOf(url)?.removePrefix("www.") ?: url.takeIf { it.startsWith("http") }.orEmpty()), { if (here) typed = it.copy(text = it.text.take(2000)) },
            singleLine = true, cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            textStyle = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface, textDirection = TextDirection.Ltr, textAlign = TextAlign.Left),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrect = false),
            keyboardActions = KeyboardActions(onGo = { typed.text.trim().takeIf { it.isNotEmpty() }?.let(go); focus.clearFocus() }),
            decorationBox = { field -> Box(contentAlignment = Alignment.CenterStart) { if (url.isEmpty() && !here || here && typed.text.isEmpty()) Text(label, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, maxLines = 1); field() } },
            modifier = Modifier.weight(1f).semantics { contentDescription = label }.onFocusChanged { f -> if (f.isFocused && !here) typed = TextFieldValue(url.takeIf { it.startsWith("http") }.orEmpty(), TextRange(0, 4000)); here = f.isFocused },
        )
        if (!here && url.startsWith("http://")) Icon(VIcons.Warning, stringResource(R.string.bw_not_private), tint = Vara.colors.waiting, modifier = Modifier.size(15.dp))
        else if (!here && safe) Icon(VIcons.Lock, stringResource(R.string.bw_private), tint = Vara.colors.muted, modifier = Modifier.size(14.dp))
    }
}

@Composable
private fun Tabs(s: BrowserState, a: BrowserActions, mine: Boolean) {
    if (s.tabs.size < 2 && !mine) return
    var open by rememberSaveable { mutableStateOf(false) }
    val label = pluralStringResource(R.plurals.bw_tabs, s.tabs.size, s.tabs.size)
    Box(Modifier.size(44.dp).clickable { open = true }.semantics { role = Role.Button; contentDescription = label }, contentAlignment = Alignment.Center) {
        Box(Modifier.size(22.dp).background(MaterialTheme.colorScheme.surfaceContainerHighest, MaterialTheme.shapes.extraSmall), contentAlignment = Alignment.Center) { Text("${s.tabs.size}", style = MaterialTheme.typography.labelSmall) }
    }
    if (open) VaraSheet({ open = false }) {
        Text(label, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 10.dp))
        LazyColumn(Modifier.heightIn(max = 460.dp)) {
            items(s.tabs, key = { it.id }) { t ->
                Row(Modifier.fillMaxWidth().clickable { open = false; a.act(o("do" to "tab", "tab" to t.id)) }.semantics { selected = t.id == s.active }.padding(start = 20.dp, end = 6.dp).heightIn(min = 60.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                        Text(t.title.ifBlank { stringResource(R.string.bw_new_page) }, style = MaterialTheme.typography.titleSmall.copy(textDirection = TextDirection.Content), color = if (t.id == s.active) MaterialTheme.colorScheme.onSurface else Vara.colors.soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        WebRules.hostOf(t.url)?.let { Text(it, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    }
                    if (t.id == s.active) Icon(VIcons.Check, null, tint = Vara.colors.soft, modifier = Modifier.size(18.dp))
                    if (mine) IconButton(onClick = { a.act(o("do" to "closeTab", "tab" to t.id)) }) { Icon(VIcons.Close, stringResource(R.string.bw_close_tab, t.title.ifBlank { WebRules.hostOf(t.url).orEmpty() }), tint = Vara.colors.muted, modifier = Modifier.size(16.dp)) }
                }
            }
            if (mine) item { ListRow(stringResource(R.string.bw_new_tab), icon = VIcons.Add, onClick = { open = false; a.act(o("do" to "newTab")) }) }
        }
        Spacer(Modifier.height(20.dp))
    }
}

@Composable
private fun More(a: BrowserActions, open: Boolean) {
    var menu by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { menu = true }) { Icon(VIcons.More, stringResource(R.string.more), tint = Vara.colors.soft, modifier = Modifier.size(20.dp)) }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            @Composable fun entry(label: Int, on: Boolean = true, go: () -> Unit) = DropdownMenuItem(text = { Text(stringResource(label)) }, enabled = on, onClick = { menu = false; go() })
            entry(R.string.bw_forward, open) { a.act(o("do" to "forward")) }
            entry(R.string.bw_new_tab) { a.act(o("do" to "newTab")) }
            entry(R.string.bw_copy, open) { a.act(o("do" to "copy")) }
            entry(R.string.bw_close) { a.close() }
        }
    }
}

/** What the page itself asks: its words are shown as its own. */
@Composable
private fun PageQuestion(d: PageDialog, answer: (Boolean, String?) -> Unit) {
    val context = LocalContext.current
    // A date or a time has a window of Android's own.
    if (d.type == "date" || d.type == "time") return DisposableEffect(d) {
        val w = chooser(context, d.type, d.value.orEmpty()) { answer(true, it) }
        w.setOnCancelListener { answer(false, null) }
        w.show()
        onDispose { w.setOnCancelListener(null); w.dismiss() }
    }
    val chosen = d.type !in setOf("alert", "confirm", "prompt", "beforeunload")
    var text by remember(d) { mutableStateOf(d.value.orEmpty()) }
    AlertDialog(
        onDismissRequest = { answer(false, null) }, containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
        title = { Text(stringResource(if (chosen) R.string.bw_choose_value else if (d.type == "beforeunload") R.string.bw_leave else R.string.bw_page_says), style = MaterialTheme.typography.titleMedium) },
        text = {
            Column(Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState())) {
                val words = if (chosen) stringResource(R.string.bw_written_like, EXAMPLES[d.type] ?: "") else if (d.type == "beforeunload") stringResource(R.string.bw_leave_body) else d.message
                Text(words, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content))
                if (chosen || d.type == "prompt") OutlinedTextField(text, { text = it.take(2000) }, singleLine = true, textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = if (chosen) TextDirection.Ltr else TextDirection.Content), modifier = Modifier.fillMaxWidth().padding(top = 12.dp))
            }
        },
        confirmButton = { TextButton(onClick = { answer(true, if (chosen || d.type == "prompt") text else null) }) { Text(stringResource(if (d.type == "beforeunload") R.string.bw_leave_yes else R.string.bw_ok)) } },
        dismissButton = if (d.type == "alert") null else ({ TextButton(onClick = { answer(false, null) }) { Text(stringResource(R.string.cancel)) } }),
    )
}

private val EXAMPLES = mapOf("month" to "2026-01", "week" to "2026-W05", "datetime-local" to "2026-01-31T14:05", "color" to "#1a2b3c")

private fun chooser(c: Context, type: String, now: String, done: (String) -> Unit): android.app.AlertDialog {
    val n = now.split('-', ':').mapNotNull { it.toIntOrNull() }
    fun two(v: Int) = v.toString().padStart(2, '0')
    if (type == "time") return TimePickerDialog(c, { _, h, m -> done("${two(h)}:${two(m)}") }, n.getOrElse(0) { 12 }, n.getOrElse(1) { 0 }, true)
    val d = java.time.LocalDate.now().let { t -> if (n.size == 3) runCatching { java.time.LocalDate.of(n[0], n[1], n[2]) }.getOrDefault(t) else t }
    return DatePickerDialog(c, { _, y, m, day -> done("${y.toString().padStart(4, '0')}-${two(m + 1)}-${two(day)}") }, d.year, d.monthValue - 1, d.dayOfMonth)
}

@Composable
fun PageMenu(m: BrowserMenu, pick: (Int) -> Unit) {
    Text(stringResource(R.string.bw_choose), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 10.dp))
    LazyColumn(Modifier.heightIn(max = 460.dp)) {
        items(m.options, key = { it.n }) { e ->
            Line()
            Row(Modifier.fillMaxWidth().clickable(enabled = !e.off) { pick(e.n) }.semantics { selected = e.on }.padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(e.text.ifBlank { "—" }, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), color = if (e.off) Vara.colors.muted else MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                if (e.on) Icon(VIcons.Check, null, tint = Vara.colors.soft, modifier = Modifier.size(18.dp))
            }
        }
    }
    Spacer(Modifier.height(20.dp))
}

/** The live page. It is drawn as it is, never mirrored; in the person's hands it is laid out for exactly this room. */
@Composable
private fun LivePicture(b: BrowserUi, a: BrowserActions, modifier: Modifier, held: Boolean = false) {
    val s = b.state
    val density = LocalDensity.current.density
    var room by remember { mutableStateOf(IntSize.Zero) }
    val told = stringResource(if (held) R.string.bw_picture_yours else R.string.bw_picture, s?.page?.title?.ifBlank { null } ?: stringResource(R.string.bw_new_page))
    var sent by remember(held) { mutableStateOf<PageSize?>(null) }
    if (held) LaunchedEffect(room, s?.status) {
        // Turning the phone and opening the keyboard pass through many sizes: the page is laid out for the last one.
        kotlinx.coroutines.delay(220)
        val want = PageSize((room.width / density).roundToInt(), (room.height / density).roundToInt(), density.toDouble().coerceIn(1.0, 3.0), true)
        if (s?.status == "open" && want.width >= 200 && want.height >= 160 && want != sent) { sent = want; a.resize(want) }
    }
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        val ground = MaterialTheme.colorScheme.surfaceContainerLowest
        Box(modifier.background(ground).onSizeChanged { room = it }.semantics { contentDescription = told }) {
            Canvas(
                Modifier.fillMaxSize().then(if (!held) Modifier else Modifier.pointerInput(s?.size) {
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        val p = b.picture() ?: return@awaitEachGesture
                        val box = fit(p.width, p.height, size.width, size.height)
                        fun x(v: Float) = ((v - box.x) / box.w).coerceIn(0f, 1f)
                        fun y(v: Float) = ((v - box.y) / box.h).coerceIn(0f, 1f)
                        if (down.position.x < box.x || down.position.x > box.x + box.w || down.position.y < box.y || down.position.y > box.y + box.h) return@awaitEachGesture
                        val f = Fingers(s?.size ?: PageSize(400, 800))
                        a.hands(f.down(x(down.position.x), y(down.position.y)))
                        while (true) {
                            val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                            c.consume()
                            if (!c.pressed) break
                            a.hands(f.move(x(c.position.x), y(c.position.y)))
                        }
                        a.hands(f.up())
                    }
                }),
            ) {
                val p = b.picture() ?: return@Canvas
                val r = fit(p.width, p.height, size.width.toInt(), size.height.toInt())
                drawImage(p, dstOffset = IntOffset(r.x.roundToInt(), r.y.roundToInt()), dstSize = IntSize(r.w.roundToInt(), r.h.roundToInt()), filterQuality = FilterQuality.Medium)
            }
        }
    }
}

class Fit(val x: Float, val y: Float, val w: Float, val h: Float)

/** The whole picture inside the room, at the top of it. */
fun fit(pw: Int, ph: Int, w: Int, h: Int): Fit {
    val k = minOf(w.toFloat() / pw, h.toFloat() / ph)
    return Fit((w - pw * k) / 2, 0f, pw * k, ph * k)
}

/**
 * One finger on the picture, as events of the contract. A page laid out for a phone gets the finger itself; one laid out
 * for a desk knows a mouse only: a tap is its click, and a drag turns its wheel.
 */
class Fingers(private val page: PageSize) {
    private var from = 0f to 0f
    private var at = 0f to 0f
    private var moved = false

    fun down(x: Float, y: Float): List<JSONObject> {
        from = x to y
        at = from
        moved = false
        return if (page.mobile) listOf(Hands.touch("start", listOf(at))) else emptyList()
    }

    fun move(x: Float, y: Float): List<JSONObject> {
        val last = at
        if (x == last.first && y == last.second) return emptyList()
        if (!moved && hypot((x - from.first) * page.width, (y - from.second) * page.height) < 8f) return emptyList()
        moved = true
        at = x to y
        return listOf(if (page.mobile) Hands.touch("move", listOf(at)) else Hands.wheel(from.first, from.second, (last.first - x) * page.width, (last.second - y) * page.height))
    }

    fun up(): List<JSONObject> = when {
        page.mobile -> listOf(Hands.touch("end", emptyList()))
        moved -> emptyList()
        else -> listOf("move", "down", "up").map { Hands.mouse(it, from.first, from.second) }
    }
}

/**
 * What the phone's keyboard writes into while the person holds the browser. Nothing stays here: a word the keyboard
 * still holds is written on the page letter by letter and rewritten there when the keyboard changes it (Arabic too), and
 * the keyboard is told not to learn from it.
 */
@SuppressLint("ViewConstructor")
class KeysView(context: Context, private val send: (List<JSONObject>) -> Unit) : View(context) {
    private var word = ""
    private val ime get() = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
    private var up = false

    init {
        isFocusable = true
        isFocusableInTouchMode = true
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    fun show() { requestFocus(); post { ime.showSoftInput(this, 0) }; up = true }
    fun hide() { word = ""; ime.hideSoftInputFromWindow(windowToken, 0); up = false }

    /** The keys are the page's from the moment the person holds it: a real keyboard writes without a tap first. */
    override fun onAttachedToWindow() { super.onAttachedToWindow(); post { requestFocus() } }
    fun toggle() = if (up && ime.isActive(this)) hide() else show()

    override fun onCheckIsTextEditor() = true

    private fun rewrite(next: String) { send(Hands.rewrite(word, next)); word = next }

    override fun onCreateInputConnection(out: EditorInfo): InputConnection {
        word = ""
        out.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        out.imeOptions = EditorInfo.IME_FLAG_NO_FULLSCREEN or EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING or EditorInfo.IME_ACTION_GO
        return object : BaseInputConnection(this, true) {
            override fun setComposingText(text: CharSequence?, at: Int): Boolean { rewrite(text?.toString().orEmpty()); return true }
            override fun commitText(text: CharSequence?, at: Int): Boolean { rewrite(text?.toString().orEmpty()); word = ""; return true }
            override fun finishComposingText(): Boolean { word = ""; return true }
            /** What was written before is on the page, not here: a keyboard that would take it back up starts a new word. */
            override fun setComposingRegion(start: Int, end: Int) = true
            override fun getTextBeforeCursor(n: Int, flags: Int): CharSequence = word.takeLast(n)
            override fun getTextAfterCursor(n: Int, flags: Int): CharSequence = ""
            override fun getSelectedText(flags: Int): CharSequence? = null
            override fun deleteSurroundingText(before: Int, after: Int): Boolean {
                word = word.dropLast(before)
                send(List(before.coerceIn(0, 200)) { Hands.key("Backspace") } + List(after.coerceIn(0, 200)) { Hands.key("Delete") })
                return true
            }
            override fun deleteSurroundingTextInCodePoints(before: Int, after: Int) = deleteSurroundingText(before, after)
            override fun performEditorAction(a: Int): Boolean { word = ""; send(listOf(Hands.key("Enter"))); return true }
            override fun sendKeyEvent(e: KeyEvent): Boolean { if (e.action == KeyEvent.ACTION_DOWN) return onKeyDown(e.keyCode, e) || true; return true }
        }
    }

    /** A real keyboard, and the keys a phone's one sends as keys. */
    override fun onKeyDown(code: Int, e: KeyEvent): Boolean {
        val name = NAMES[code]
        val c = if (e.isCtrlPressed || e.isMetaPressed) 0 else e.unicodeChar
        when {
            name != null -> { word = ""; send(listOf(Hands.key(name, if (e.isShiftPressed) 8 else 0))) }
            c != 0 && c and android.view.KeyCharacterMap.COMBINING_ACCENT == 0 -> { word = ""; send(listOf(Hands.text(String(Character.toChars(c))))) }
            else -> return super.onKeyDown(code, e)
        }
        return true
    }

    private companion object {
        val NAMES = mapOf(
            KeyEvent.KEYCODE_ENTER to "Enter", KeyEvent.KEYCODE_NUMPAD_ENTER to "Enter", KeyEvent.KEYCODE_DEL to "Backspace", KeyEvent.KEYCODE_FORWARD_DEL to "Delete", KeyEvent.KEYCODE_TAB to "Tab",
            KeyEvent.KEYCODE_ESCAPE to "Escape", KeyEvent.KEYCODE_DPAD_UP to "ArrowUp", KeyEvent.KEYCODE_DPAD_DOWN to "ArrowDown", KeyEvent.KEYCODE_DPAD_LEFT to "ArrowLeft", KeyEvent.KEYCODE_DPAD_RIGHT to "ArrowRight",
            KeyEvent.KEYCODE_MOVE_HOME to "Home", KeyEvent.KEYCODE_MOVE_END to "End", KeyEvent.KEYCODE_PAGE_UP to "PageUp", KeyEvent.KEYCODE_PAGE_DOWN to "PageDown",
        )
    }
}
