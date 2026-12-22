package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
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
    val host: HostInfo?,
    val devices: List<DeviceItem> = emptyList(),
)

class DevicesActions(
    val pair: () -> Unit,
    val saveRemote: (String) -> Unit,
    val signOut: (DeviceItem) -> Unit,
    val unpair: () -> Unit,
    val refresh: () -> Unit,
    val back: () -> Unit = {},
)

/** The paired computer: how it is reached, which key it answers with, and the devices it trusts. */
@Composable
fun DevicesScreen(s: DevicesState, a: DevicesActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.set_connection), onBack = a.back) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            val h = s.host
            if (h == null) {
                item {
                    EmptyState(VIcons.Computer, stringResource(R.string.d_no_computer), stringResource(R.string.d_no_computer_body)) {
                        Button(onClick = a.pair) { Text(stringResource(R.string.pair_title)) }
                    }
                }
                return@LazyColumn
            }
            if (h.protocolMismatch != null) item { Banner(h.protocolMismatch, "warn", VIcons.Warning) }
            item {
                val (color, line) = when (h.conn) {
                    Conn.LIVE -> Vara.colors.done to stringResource(R.string.d_connected, h.via ?: "")
                    Conn.CONNECTING -> Vara.colors.muted to stringResource(R.string.d_connecting)
                    Conn.OFFLINE -> Vara.colors.failed to stringResource(R.string.d_offline, h.error ?: "")
                }
                Group(Modifier.padding(top = 20.dp)) {
                    ListRow(h.name, subtitle = line, subtitleColor = color, onClick = a.refresh, trailing = { Text(stringResource(R.string.refresh), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft) })
                    ListRow(stringResource(R.string.d_version), value = h.version?.let { "\u2068$it\u2069" } ?: "\u2014")
                    ListRow(stringResource(R.string.d_key_label), subtitle = h.fingerprint?.let { "\u2068$it\u2069" } ?: "\u2014")
                    ListRow(stringResource(R.string.d_local), subtitle = h.localUrl?.let { "\u2068$it\u2069" } ?: "\u2014")
                }
            }
            item {
                var remote by rememberSaveable(h.remoteUrl) { mutableStateOf(h.remoteUrl ?: "") }
                Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                    OutlinedTextField(
                        value = remote, onValueChange = { remote = it },
                        label = { Text(stringResource(R.string.pair_remote)) },
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(stringResource(R.string.s_remote_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                    if (remote.trim() != (h.remoteUrl ?: "")) Button(onClick = { a.saveRemote(remote.trim()) }, modifier = Modifier.padding(top = 10.dp)) { Text(stringResource(R.string.save)) }
                }
            }
            item { SectionLabel(stringResource(R.string.s_devices)) }
            item {
                Group {
                    if (s.devices.isEmpty()) ListRow(stringResource(R.string.s_no_devices))
                    for (d in s.devices) ListRow(
                        d.name,
                        subtitle = if (d.current) stringResource(R.string.s_this_phone) else stringResource(if (d.kind == "paired") R.string.s_kind_paired else R.string.s_kind_browser),
                        trailing = if (!d.current) ({ TextButton(onClick = { a.signOut(d) }) { Text(stringResource(R.string.s_sign_out), color = Vara.colors.failed) } }) else null,
                    )
                }
            }
            item {
                Column(Modifier.padding(20.dp)) {
                    Text(stringResource(R.string.s_unpair_help), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                    OutlinedButton(onClick = a.unpair, modifier = Modifier.padding(top = 12.dp)) { Text(stringResource(R.string.s_unpair_go), color = Vara.colors.failed) }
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
