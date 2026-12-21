package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.PickedFile
import io.github.lahkiri.vara.mobile.R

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
    val error: String? = null,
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
@OptIn(ExperimentalMaterial3Api::class)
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
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.new_session), onBack = a.back) }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding().verticalScroll(rememberScrollState())) {
            SectionLabel(stringResource(R.string.ns_where))
            PlaceOption(
                Place.PHONE, place == Place.PHONE,
                stringResource(R.string.place_phone),
                phoneBody,
                enabled = s.phoneReady,
                fix = if (!s.phoneReady) ({ TextButton(onClick = a.setUpPhone) { Text(stringResource(R.string.ns_set_up)) } }) else null,
            ) { place = Place.PHONE }
            if (!s.linux.running) LinuxCard(s.linux, a)
            PlaceOption(
                Place.COMPUTER, place == Place.COMPUTER,
                s.computer?.name ?: stringResource(R.string.place_computer),
                if (s.computer != null) stringResource(R.string.ns_computer_body) else stringResource(R.string.ns_computer_needs_pair),
                enabled = s.computer != null,
                fix = if (s.computer == null) ({ TextButton(onClick = a.pair) { Text(stringResource(R.string.pair_go)) } }) else null,
            ) { place = Place.COMPUTER }

            SectionLabel(stringResource(R.string.ns_mode))
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                SegmentedButton(selected = mode == "plan", onClick = { mode = "plan" }, shape = SegmentedButtonDefaults.itemShape(0, 2)) { Text(stringResource(R.string.mode_plan)) }
                SegmentedButton(selected = mode == "build", onClick = { mode = "build" }, shape = SegmentedButtonDefaults.itemShape(1, 2)) { Text(stringResource(R.string.mode_build)) }
            }
            Text(
                stringResource(if (mode == "plan") R.string.mode_plan_help else R.string.mode_build_help),
                style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            )

            if (place == Place.COMPUTER && s.workspaces.isNotEmpty()) {
                SectionLabel(stringResource(R.string.ns_workspace))
                Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = ws == null, onClick = { ws = null }, label = { Text(stringResource(R.string.ns_no_workspace)) })
                    for (w in s.workspaces.take(6)) FilterChip(selected = ws == w.id, onClick = { ws = w.id }, label = { Text(w.name) })
                }
            }

            SectionLabel(stringResource(R.string.ns_task))
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                placeholder = { Text(stringResource(R.string.new_task_hint)) },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).heightIn(min = 140.dp),
                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content),
                shape = MaterialTheme.shapes.medium,
            )
            AttachmentRow(picks, { picks = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp))
            if (s.error != null) Banner(s.error, "bad", VIcons.Warning, Modifier.padding(top = 8.dp))
            Button(
                onClick = { a.start(place, mode, text.trim(), ws, picks) },
                enabled = canStart,
                modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
            ) { Text(stringResource(if (place == Place.PHONE) (if (linuxFull) R.string.ns_start_linux else R.string.ns_start_phone) else R.string.ns_start_computer)) }
        }
    }
}

/** Honest Linux state inside the new-session form: install, wait, retry or start — never a dead end. */
@Composable
private fun LinuxCard(l: NewSessionLinux, a: NewSessionActions) {
    SectionLabel(stringResource(R.string.ns_linux_title))
    Group(Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) {
        Column(Modifier.padding(14.dp)) {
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

@Composable
private fun PlaceOption(place: Place, selected: Boolean, title: String, body: String, enabled: Boolean, fix: (@Composable () -> Unit)?, onClick: () -> Unit) {
    val c = placeColor(place)
    Surface(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 5.dp).clip(MaterialTheme.shapes.medium).clickable(enabled = enabled, onClick = onClick),
        shape = MaterialTheme.shapes.medium,
        color = if (selected && enabled) c.copy(alpha = 0.10f) else MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(if (selected && enabled) 2.dp else 1.dp, if (selected && enabled) c else MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(40.dp).background(c.copy(alpha = if (enabled) 0.16f else 0.06f), CircleShape), contentAlignment = Alignment.Center) {
                Icon(placeIcon(place), null, tint = if (enabled) c else Vara.colors.muted, modifier = Modifier.size(22.dp))
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall, color = if (enabled) MaterialTheme.colorScheme.onSurface else Vara.colors.muted)
                Text(body, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                fix?.invoke()
            }
            if (enabled) RadioButton(selected = selected, onClick = onClick)
        }
    }
}
