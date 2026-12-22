package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.PickedFile
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said

data class Workspace(val id: String, val name: String)

/** The Linux engine on this phone, as far as the new-session form needs it. */
data class NewSessionLinux(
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

data class NewSessionState(
    val phoneReady: Boolean,
    val phoneModel: String?,
    val computer: HostInfo?,
    val workspaces: List<Workspace> = emptyList(),
    val preferred: Place = Place.PHONE,
    val busy: Boolean = false,
    val error: Said? = null,
    val linux: NewSessionLinux = NewSessionLinux(),
)

class NewSessionActions(
    val back: () -> Unit,
    val start: (place: Place, mode: String, text: String, workspaceId: String?, picks: List<PickedFile>) -> Unit,
    val setUpPhone: () -> Unit,
    val pair: () -> Unit,
    val installLinux: () -> Unit = {},
    val startLinux: () -> Unit = {},
    val openLinux: () -> Unit = {},
)

/** A new session starts with where it runs: the place decides the tools and the rules (spec §3.1, §4.4). */
@Composable
fun NewSessionScreen(s: NewSessionState, a: NewSessionActions) {
    val defaultPlace = when {
        s.preferred == Place.COMPUTER && s.computer != null -> Place.COMPUTER
        s.phoneReady -> Place.PHONE
        s.computer != null -> Place.COMPUTER
        else -> Place.PHONE
    }
    var place by rememberSaveable { mutableStateOf(defaultPlace) }
    var mode by rememberSaveable { mutableStateOf("build") }
    var text by rememberSaveable { mutableStateOf("") }
    var ws by rememberSaveable { mutableStateOf<String?>(null) }
    var picks by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    val canStart = (text.isNotBlank() || picks.isNotEmpty()) && !s.busy && ((place == Place.PHONE && s.phoneReady) || (place != Place.PHONE && s.computer != null))
    val linuxFull = s.linux.running && (s.linux.hasModel || s.phoneReady)
    val phoneBody = when {
        linuxFull -> stringResource(R.string.ns_phone_linux_body)
        s.linux.running -> stringResource(R.string.ns_phone_linux_needs_model)
        s.phoneReady -> stringResource(R.string.ns_phone_body, s.phoneModel?.let(::shortModel) ?: "")
        else -> stringResource(R.string.ns_phone_needs_key)
    }
    var wsMenu by remember { mutableStateOf(false) }
    Scaffold(
        topBar = { VaraTopBar(stringResource(R.string.new_session), onBack = a.back) },
        bottomBar = {
            Button(onClick = { a.start(place, mode, text.trim(), ws, picks) }, enabled = canStart, modifier = Modifier.imePadding().fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                Text(if (place == Place.PHONE) stringResource(if (linuxFull) R.string.ns_start_linux else R.string.ns_start_phone) else stringResource(R.string.ns_start_on, s.computer?.name ?: stringResource(R.string.place_computer)))
            }
        },
        containerColor = MaterialTheme.colorScheme.background,
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().verticalScroll(rememberScrollState())) {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                Column(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large).background(MaterialTheme.colorScheme.surfaceContainer).border(1.dp, MaterialTheme.colorScheme.outlineVariant, MaterialTheme.shapes.large)) {
                    TextField(
                        value = text, onValueChange = { text = it },
                        placeholder = { Text(stringResource(R.string.new_task_hint), color = Vara.colors.muted) },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 130.dp, max = 320.dp),
                        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content),
                        colors = TextFieldDefaults.colors(focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent),
                    )
                    Attachments(picks, { picks = it }) { clip -> Box(Modifier.padding(6.dp)) { clip() } }
                }
            }
            if (s.error != null) ErrorNote(s.error)

            SectionLabel(stringResource(R.string.ns_where))
            Group {
                PlaceOption(Place.COMPUTER, place == Place.COMPUTER, s.computer?.name ?: stringResource(R.string.place_computer), stringResource(if (s.computer != null) R.string.ns_computer_body else R.string.ns_computer_needs_pair)) { if (s.computer != null) place = Place.COMPUTER else a.pair() }
                PlaceOption(Place.PHONE, place == Place.PHONE, stringResource(R.string.place_phone), phoneBody) { if (s.phoneReady) place = Place.PHONE else a.setUpPhone() }
            }
            if (place == Place.PHONE && !s.linux.running) LinuxCard(s.linux, a)

            SectionLabel(stringResource(R.string.ns_how))
            Group {
                ListRow(stringResource(R.string.ns_mode), subtitle = stringResource(if (mode == "plan") R.string.mode_plan_help else R.string.mode_build_help), value = modeName(mode), onClick = { mode = if (mode == "plan") "build" else "plan" })
                if (place == Place.COMPUTER && s.workspaces.isNotEmpty()) Box {
                    ListRow(stringResource(R.string.ns_workspace), value = s.workspaces.firstOrNull { it.id == ws }?.name ?: stringResource(R.string.ns_no_workspace), onClick = { wsMenu = true })
                    DropdownMenu(expanded = wsMenu, onDismissRequest = { wsMenu = false }) {
                        DropdownMenuItem(text = { Text(stringResource(R.string.ns_no_workspace)) }, onClick = { ws = null; wsMenu = false })
                        for (w in s.workspaces) DropdownMenuItem(text = { Text(w.name) }, onClick = { ws = w.id; wsMenu = false })
                    }
                }
            }
        }
    }
}

/** Honest Linux state inside the new-session form: install, wait, retry or start — never a dead end. */
@Composable
private fun LinuxCard(l: NewSessionLinux, a: NewSessionActions) {
    SectionLabel(stringResource(R.string.ns_linux_title))
    Group {
        Line()
        Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp)) {
            when (l.phase) {
                "installing" -> {
                    Text(stringResource(R.string.ns_linux_installing, l.step.ifBlank { l.distro ?: "Alpine" }), style = MaterialTheme.typography.bodyMedium)
                    if (l.total > 0) {
                        LinearProgressIndicator(progress = { (l.done.toFloat() / l.total).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(top = 10.dp))
                    } else LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 10.dp))
                }
                "failed" -> {
                    Text(stringResource(R.string.ns_linux_failed, l.error ?: ""), style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed)
                    Button(onClick = a.installLinux, modifier = Modifier.padding(top = 10.dp)) { Text(stringResource(R.string.ns_linux_install)) }
                }
                else -> if (l.installed) {
                    Text(stringResource(R.string.ns_phone_linux_stopped), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    Button(onClick = a.startLinux, modifier = Modifier.padding(top = 10.dp)) { Text(stringResource(R.string.ns_linux_start)) }
                } else {
                    Text(stringResource(R.string.ns_linux_install_body), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    Button(onClick = a.installLinux, modifier = Modifier.padding(top = 10.dp)) { Text(stringResource(R.string.ns_linux_install)) }
                }
            }
        }
    }
}

/** A place the session can run in. One that is not set up yet leads to setting it up. */
@Composable
private fun PlaceOption(place: Place, selected: Boolean, title: String, body: String, onClick: () -> Unit) =
    ListRow(title, subtitle = body, icon = placeIcon(place), onClick = onClick, trailing = { if (selected) Icon(VIcons.Check, stringResource(R.string.ns_chosen), tint = Vara.colors.done, modifier = Modifier.size(20.dp)) })
