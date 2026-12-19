package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

data class DevicesState(
    val provider: ProviderInfo?,
    val host: HostInfo?,
    val devices: List<DeviceItem> = emptyList(),
    val phoneSessions: Int = 0,
    val linux: NewSessionLinux = NewSessionLinux(),
)

class DevicesActions(
    val setUpPhone: () -> Unit,
    val pair: () -> Unit,
    val saveRemote: (String) -> Unit,
    val signOut: (DeviceItem) -> Unit,
    val unpair: () -> Unit,
    val refresh: () -> Unit,
    /** Open the Linux screen on this phone (install, start, stop, terminal). */
    val linux: () -> Unit = {},
)

/** The engines this app can use: this phone's own, and the paired computer — each with its real state. */
@Composable
fun DevicesScreen(s: DevicesState, a: DevicesActions) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item { Text(stringResource(R.string.tab_devices), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(start = 20.dp, top = 20.dp, bottom = 4.dp)) }

        item { SectionLabel(stringResource(R.string.place_phone)) }
        item {
            Group {
                val p = s.provider
                ListRow(
                    stringResource(R.string.d_phone_engine),
                    subtitle = if (p?.hasKey == true) stringResource(R.string.d_phone_ready, p.model, providerName(p.provider)) else stringResource(R.string.d_phone_no_key),
                    icon = VIcons.Phone,
                    iconTint = Vara.colors.phone,
                    onClick = a.setUpPhone,
                    trailing = { Text(stringResource(if (p?.hasKey == true) R.string.change else R.string.ns_set_up), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge) },
                )
                ListRow(stringResource(R.string.d_phone_tools), subtitle = stringResource(if (s.linux.running) R.string.d_phone_tools_body_linux else R.string.d_phone_tools_body), icon = VIcons.Tool)
                val (dot, line) = when {
                    s.linux.running -> Vara.colors.done to stringResource(R.string.d_linux_running)
                    s.linux.installed -> Vara.colors.waiting to stringResource(R.string.d_linux_stopped)
                    else -> Vara.colors.muted to stringResource(R.string.d_linux_none)
                }
                ListRow(stringResource(R.string.d_linux), subtitle = line, icon = VIcons.Server, onClick = a.linux, trailing = { Dot(dot, 10.dp) })
            }
        }

        item { SectionLabel(stringResource(R.string.place_computer)) }
        val h = s.host
        if (h == null) item {
            EmptyState(VIcons.Computer, stringResource(R.string.d_no_computer), stringResource(R.string.d_no_computer_body)) {
                Button(onClick = a.pair) { Text(stringResource(R.string.pair_title)) }
            }
        } else {
            item {
                Group {
                    val (dot, line) = when (h.conn) {
                        Conn.LIVE -> Vara.colors.done to stringResource(R.string.d_connected, h.via ?: "")
                        Conn.CONNECTING -> Vara.colors.waiting to stringResource(R.string.d_connecting)
                        Conn.OFFLINE -> Vara.colors.failed to stringResource(R.string.d_offline, h.error ?: "")
                    }
                    ListRow(h.name, subtitle = line, icon = VIcons.Computer, iconTint = Vara.colors.computer, onClick = a.refresh, trailing = { Dot(dot, 10.dp) })
                    if (h.protocolMismatch != null) Banner(h.protocolMismatch, "warn", VIcons.Warning)
                    ListRow(stringResource(R.string.d_version), subtitle = listOfNotNull(h.version?.let { "VARA $it" }, h.fingerprint?.let { stringResource(R.string.d_key, it) }).joinToString("\n").ifEmpty { "—" }, icon = VIcons.Shield)
                    ListRow(stringResource(R.string.d_local), subtitle = h.localUrl ?: "—", icon = VIcons.Link)
                }
            }
            item {
                var remote by rememberSaveable(h.remoteUrl) { mutableStateOf(h.remoteUrl ?: "") }
                Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                    OutlinedTextField(
                        value = remote, onValueChange = { remote = it },
                        label = { Text(stringResource(R.string.pair_remote)) },
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(R.string.s_remote_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.weight(1f))
                        TextButton(onClick = { a.saveRemote(remote.trim()) }) { Text(stringResource(R.string.save)) }
                    }
                }
            }
            item { SectionLabel(stringResource(R.string.s_devices)) }
            item {
                Group {
                    if (s.devices.isEmpty()) ListRow(stringResource(R.string.s_no_devices))
                    for (d in s.devices) ListRow(
                        d.name + if (d.current) " · " + stringResource(R.string.s_this_phone) else "",
                        subtitle = stringResource(if (d.kind == "paired") R.string.s_kind_paired else R.string.s_kind_browser),
                        icon = if (d.kind == "paired") VIcons.Phone else VIcons.Computer,
                        trailing = if (!d.current) ({ TextButton(onClick = { a.signOut(d) }) { Text(stringResource(R.string.s_sign_out), color = Vara.colors.failed) } }) else null,
                    )
                }
            }
            item {
                Column(Modifier.padding(16.dp)) {
                    Text(stringResource(R.string.s_unpair_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    OutlinedButton(onClick = a.unpair, modifier = Modifier.padding(top = 8.dp)) { Text(stringResource(R.string.s_unpair_go), color = Vara.colors.failed) }
                }
            }
        }
    }
}

@Composable
fun providerName(id: String): String = when (id) {
    "anthropic" -> "Anthropic"
    "openai" -> "OpenAI"
    "openrouter" -> "OpenRouter"
    else -> stringResource(R.string.pv_compatible)
}
