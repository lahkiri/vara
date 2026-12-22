package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.term.Key
import io.github.lahkiri.vara.mobile.term.TermSession
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class TerminalActions(
    val back: () -> Unit,
    val copy: (String) -> Unit,
    /** What is on the clipboard, or null. */
    val clipboard: () -> String?,
    val textSize: (Float) -> Unit,
    /** End the program and everything it started. */
    val end: () -> Unit,
)

/**
 * The terminal of the phone's Linux: the program's own screen, as on a computer, with the keys a phone's keyboard does
 * not have in two rows above it. Nothing is added to what the program shows.
 */
@Composable
fun TerminalScreen(title: String, session: TermSession, textSp: Float, a: TerminalActions) {
    var held by remember { mutableIntStateOf(0) }
    val mods = remember(session) { Modifiers { held++ } }
    var view by remember { mutableStateOf<TerminalView?>(null) }
    var selected by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    val dark = MaterialTheme.colorScheme.background.toArgb().let { (it shr 16 and 255) + (it shr 8 and 255) + (it and 255) < 380 }
    val colors = if (dark) TermColors.DARK else TermColors.LIGHT
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).systemBarsPadding().imePadding()) {
        VaraTopBar(title, onBack = a.back) {
            if (selected) {
                IconButton(onClick = { view?.let { a.copy(it.selected()); it.clearSelection() } }) { Icon(VIcons.Copy, stringResource(R.string.copy), modifier = Modifier.size(20.dp)) }
            }
            IconButton(onClick = { a.clipboard()?.let { view?.paste(it) } }) { Icon(VIcons.Paste, stringResource(R.string.paste), modifier = Modifier.size(20.dp)) }
            Box {
                IconButton(onClick = { menu = true }) { Icon(VIcons.More, stringResource(R.string.more)) }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(text = { Text(stringResource(R.string.tm_bigger)) }, onClick = { view?.let { it.textSp += 1; a.textSize(it.textSp) } })
                    DropdownMenuItem(text = { Text(stringResource(R.string.tm_smaller)) }, onClick = { view?.let { it.textSp -= 1; a.textSize(it.textSp) } })
                    DropdownMenuItem(text = { Text(stringResource(R.string.clear)) }, onClick = { menu = false; session.terminal.clear(); view?.invalidate() })
                    DropdownMenuItem(text = { Text(stringResource(R.string.tm_end)) }, onClick = { menu = false; a.end() })
                }
            }
        }
        AndroidView(
            factory = { c -> TerminalView(c, session, mods).also { v -> v.textSp = textSp; v.onTextSize = a.textSize; v.onSelection = { selected = it }; view = v } },
            update = { it.colors = colors },
            modifier = Modifier.weight(1f).fillMaxWidth().clipToBounds().background(Color(colors.ground)),
        )
        KeyRows(held.let { mods }, mods.ctrl, mods.alt, press = { k -> view?.press(k) }, type = { s -> view?.type(s) })
    }
    LaunchedEffect(view) { view?.keyboard() }
}

/** The keys a program needs and a phone lacks. Always in this order, left to right, in every language. */
@Composable
private fun KeyRows(mods: Modifiers, ctrl: Boolean, alt: Boolean, press: (Key) -> Unit, type: (String) -> Unit) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).padding(horizontal = 4.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                KeyCap("Esc") { press(Key.ESC) }
                KeyCap("/") { type("/") }
                KeyCap("-", repeats = true) { type("-") }
                KeyCap("|") { type("|") }
                KeyCap("Home") { press(Key.HOME) }
                KeyCap("↑", stringResource(R.string.tm_up), repeats = true) { press(Key.UP) }
                KeyCap("End") { press(Key.END) }
                KeyCap("PgUp", repeats = true) { press(Key.PAGE_UP) }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                KeyCap("Tab", repeats = true) { press(Key.TAB) }
                KeyCap("Ctrl", on = ctrl) { mods.set(ctrl = !mods.ctrl) }
                KeyCap("Alt", on = alt) { mods.set(alt = !mods.alt) }
                KeyCap("~") { type("~") }
                KeyCap("←", stringResource(R.string.tm_left), repeats = true) { press(Key.LEFT) }
                KeyCap("↓", stringResource(R.string.tm_down), repeats = true) { press(Key.DOWN) }
                KeyCap("→", stringResource(R.string.tm_right), repeats = true) { press(Key.RIGHT) }
                KeyCap("PgDn", repeats = true) { press(Key.PAGE_DOWN) }
            }
        }
    }
}

/** One key. It works when it is touched, not when it is let go, and holding it repeats. */
@Composable
private fun androidx.compose.foundation.layout.RowScope.KeyCap(label: String, spoken: String = label, on: Boolean? = null, repeats: Boolean = false, go: () -> Unit) {
    val scope = rememberCoroutineScope()
    var down by remember { mutableStateOf(false) }
    val act by androidx.compose.runtime.rememberUpdatedState(go)
    val lit = on == true
    Box(
        Modifier.weight(1f).height(38.dp).clip(RoundedCornerShape(6.dp))
            .background(if (lit) MaterialTheme.colorScheme.onSurface else if (down) MaterialTheme.colorScheme.surfaceContainerHighest else MaterialTheme.colorScheme.surfaceContainer)
            .semantics { role = Role.Button; contentDescription = spoken; if (on != null) selected = on; onClick { act(); true } }
            .pointerInput(repeats) {
                awaitEachGesture {
                    awaitFirstDown().consume()
                    down = true
                    act()
                    val more = if (repeats) scope.launch { delay(380); while (true) { act(); delay(55) } } else null
                    waitForUpOrCancellation()
                    more?.cancel()
                    down = false
                }
            },
        contentAlignment = Alignment.Center,
    ) { Text(label, style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono), color = if (lit) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurface, maxLines = 1, softWrap = false) }
}
