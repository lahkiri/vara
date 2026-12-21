package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

/** What the server said, reduced to what the screen shows. */
data class UpdateOffer(val tag: String, val version: String, val prerelease: Boolean, val newer: Boolean, val older: Boolean, val sizeBytes: Long, val notes: String)

data class UpdatesState(
    val version: String,
    val code: Long,
    val channel: String,
    val checking: Boolean = false,
    val offer: UpdateOffer? = null,
    val downloading: Boolean = false,
    val done: Long = 0,
    val total: Long = -1,
    val ready: Boolean = false,
    val error: String? = null,
    val coreTag: String? = null,
    val lastChecked: String? = null,
    /** Minutes between checks (0 = off); see UpdateSchedule. */
    val intervalMinutes: Int = 15,
    val autoDownload: Boolean = true,
)

class UpdatesActions(
    val back: () -> Unit,
    val channel: () -> Unit,
    val check: () -> Unit,
    val download: () -> Unit,
    val cancel: () -> Unit,
    val install: () -> Unit,
    val updateCore: (() -> Unit)?,
    val pickInterval: () -> Unit = {},
    val setAutoDownload: (Boolean) -> Unit = {},
)

/** The interval as words, shared by the row and the choice dialog. */
@Composable
fun updateIntervalLabel(minutes: Int): String = stringResource(
    when (minutes) {
        0 -> R.string.up_off
        15 -> R.string.up_every_15
        30 -> R.string.up_every_30
        60 -> R.string.up_every_60
        180 -> R.string.up_every_180
        360 -> R.string.up_every_360
        720 -> R.string.up_every_720
        else -> R.string.up_every_1440
    },
)

/**
 * Updates without hunting for APK files: the official channel (tested releases) or beta (every change to the
 * project, as soon as it is built). The app is checked by SHA-256 and Android asks you to confirm the install.
 */
@Composable
fun UpdatesScreen(s: UpdatesState, a: UpdatesActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.up_title), onBack = a.back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                Group(Modifier.padding(top = 8.dp)) {
                    ListRow(stringResource(R.string.up_installed), subtitle = stringResource(R.string.up_installed_body, s.version, s.code))
                    ListRow(stringResource(R.string.up_channel), subtitle = stringResource(if (s.channel == "beta") R.string.up_beta_body else R.string.up_stable_body), onClick = a.channel,
                        trailing = { Pill(stringResource(if (s.channel == "beta") R.string.up_beta else R.string.up_stable), if (s.channel == "beta") Vara.colors.waiting else Vara.colors.done) })
                    ListRow(stringResource(R.string.up_interval), subtitle = stringResource(R.string.up_interval_body), onClick = a.pickInterval,
                        trailing = { Pill(updateIntervalLabel(s.intervalMinutes), if (s.intervalMinutes == 0) Vara.colors.muted else Vara.colors.done) })
                    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.up_auto_download), style = MaterialTheme.typography.bodyLarge)
                            Text(stringResource(R.string.up_auto_download_body), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp))
                        }
                        Switch(checked = s.autoDownload, onCheckedChange = a.setAutoDownload, modifier = Modifier.padding(start = 12.dp))
                    }
                }
                Text(stringResource(R.string.up_watcher_note), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
            }
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                    val o = s.offer
                    when {
                        s.checking -> { Text(stringResource(R.string.up_checking), style = MaterialTheme.typography.bodyMedium); LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 8.dp)) }
                        o == null -> Text(s.lastChecked?.let { stringResource(R.string.up_last_checked, it) } ?: stringResource(R.string.up_never_checked), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                        o.newer -> {
                            Text(stringResource(R.string.up_available, o.version), style = MaterialTheme.typography.titleMedium)
                            Text(stringResource(R.string.up_size, o.sizeBytes / 1_048_576.0), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp))
                        }
                        o.older -> Text(stringResource(R.string.up_older, o.version), style = MaterialTheme.typography.bodyMedium)
                        else -> Text(stringResource(R.string.up_current, o.version), style = MaterialTheme.typography.bodyMedium)
                    }
                    if (s.error != null) Banner(s.error, tone = "bad", modifier = Modifier.padding(top = 8.dp))
                    if (s.downloading) {
                        if (s.total > 0) LinearProgressIndicator(progress = { (s.done.toFloat() / s.total).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(top = 12.dp))
                        else LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 12.dp))
                        Text(stringResource(R.string.lx_mb_of, s.done / 1_048_576, maxOf(s.total, 0) / 1_048_576), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
                    }
                    Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        when {
                            s.ready -> Button(onClick = a.install) { Text(stringResource(R.string.up_install)) }
                            s.downloading -> OutlinedButton(onClick = a.cancel) { Text(stringResource(R.string.cancel)) }
                            o?.newer == true -> Button(onClick = a.download) { Text(stringResource(R.string.up_download)) }
                        }
                        if (!s.downloading && !s.checking) TextButton(onClick = a.check) { Text(stringResource(R.string.up_check)) }
                    }
                    if (s.ready) Text(stringResource(R.string.up_confirm_note), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 8.dp))
                }
            }
            val notes = s.offer?.notes?.takeIf { it.isNotBlank() && s.offer.newer }
            if (notes != null) {
                item { SectionLabel(stringResource(R.string.up_whats_new)) }
                item { Group { Column(Modifier.padding(16.dp)) { Markdown(notes) } } }
            }
            if (a.updateCore != null) {
                item { SectionLabel(stringResource(R.string.lx_title)) }
                item { Group { ListRow(stringResource(R.string.lx_update_core), subtitle = stringResource(R.string.lx_update_core_body, s.coreTag ?: "?"), icon = VIcons.History, onClick = a.updateCore) } }
            }
            item { Text(stringResource(R.string.up_trust), style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
        }
    }
}
