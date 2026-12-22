package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said

/** What the server said, reduced to what the screen shows. */
data class UpdateOffer(val tag: String, val version: String, val prerelease: Boolean, val newer: Boolean, val older: Boolean, val sizeBytes: Long, val notes: String)

/** The agent inside the phone's Linux and the newest one on the channel. */
data class CoreUpdate(val tag: String?, val newest: String?, val behind: Boolean, val updating: Boolean, val auto: Boolean, val error: String? = null)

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
    val error: Said? = null,
    /** The VARA in the phone's Linux; null when Linux is not installed. */
    val core: CoreUpdate? = null,
    /** How long ago the last check was ("5m"), or null when there was none. */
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
    val updateCore: () -> Unit,
    val pickInterval: () -> Unit = {},
    val setAutoDownload: (Boolean) -> Unit = {},
    val setAutoCore: (Boolean) -> Unit = {},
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
 * Updates without hunting for APK files. First the answer (are you up to date, and the one thing to do), then how
 * updates arrive, then the VARA in the phone's Linux, which follows the same channel by itself.
 */
@Composable
fun UpdatesScreen(s: UpdatesState, a: UpdatesActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.up_title), onBack = a.back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { AppUpdate(s, a) }
            item { SectionLabel(stringResource(R.string.up_how)) }
            item {
                Group {
                    ListRow(stringResource(R.string.up_channel), subtitle = stringResource(if (s.channel == "beta") R.string.up_beta_body else R.string.up_stable_body), onClick = a.channel,
                        value = stringResource(if (s.channel == "beta") R.string.up_beta else R.string.up_stable))
                    ListRow(stringResource(R.string.up_interval), subtitle = stringResource(R.string.up_interval_body), onClick = a.pickInterval, value = updateIntervalLabel(s.intervalMinutes))
                    SwitchRow(stringResource(R.string.up_auto_download), stringResource(R.string.up_auto_download_body), s.autoDownload, true, a.setAutoDownload)
                }
            }
            val c = s.core
            if (c != null) {
                item { SectionLabel(stringResource(R.string.lx_title)) }
                item {
                    Group {
                        ListRow(
                            stringResource(R.string.lx_core), value = c.tag?.removePrefix("v") ?: "?",
                            subtitle = when {
                                c.updating -> stringResource(R.string.lx_core_updating)
                                c.behind -> stringResource(R.string.lx_core_behind, c.newest?.removePrefix("v") ?: "")
                                else -> stringResource(R.string.lx_core_current)
                            },
                            subtitleColor = if (c.behind) Vara.colors.waiting else null,
                        )
                        SwitchRow(stringResource(R.string.lx_core_auto), stringResource(R.string.lx_core_auto_help), c.auto, true, a.setAutoCore)
                    }
                }
                if (c.error != null) item { ErrorNote(Said(stringResource(R.string.lx_core_failed), null, c.error)) }
                if (c.behind && !c.updating) item { OutlinedButton(onClick = a.updateCore, modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp)) { Text(stringResource(R.string.lx_core_now)) } }
            }
            val notes = s.offer?.notes?.takeIf { it.isNotBlank() && s.offer.newer }
            if (notes != null) {
                item { SectionLabel(stringResource(R.string.up_whats_new)) }
                item { Column(Modifier.padding(horizontal = 20.dp)) { Markdown(notes) } }
            }
            item { Text(stringResource(R.string.up_watcher_note) + "\n\n" + stringResource(R.string.up_trust), style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
        }
    }
}

/** Where this app stands, in one sentence, and the next step. */
@Composable
private fun AppUpdate(s: UpdatesState, a: UpdatesActions) {
    val o = s.offer
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 20.dp)) {
        Text(
            when {
                s.ready && o != null -> stringResource(R.string.up_ready, o.version)
                s.downloading && o != null -> stringResource(R.string.up_getting, o.version)
                o?.newer == true -> stringResource(R.string.up_available, o.version)
                s.checking -> stringResource(R.string.up_checking)
                o?.older == true -> stringResource(R.string.up_older, o.version)
                o != null -> stringResource(R.string.up_ok)
                else -> stringResource(R.string.up_never_checked)
            },
            style = MaterialTheme.typography.titleLarge,
        )
        Text(
            stringResource(R.string.up_installed_body, s.version, s.code) + (s.lastChecked?.let { "\n" + stringResource(R.string.up_last_checked, it) } ?: ""),
            style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp),
        )
        if (s.checking || s.downloading) {
            if (s.downloading && s.total > 0) LinearProgressIndicator(progress = { (s.done.toFloat() / s.total).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(top = 14.dp))
            else LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 14.dp))
        }
        if (s.downloading) Text(stringResource(R.string.lx_mb_of, s.done / 1_048_576, maxOf(s.total, 0) / 1_048_576), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
        if (s.ready) Text(stringResource(R.string.up_confirm_note), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 8.dp))
        Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            when {
                s.ready -> Button(onClick = a.install) { Text(stringResource(R.string.up_install)) }
                s.downloading -> OutlinedButton(onClick = a.cancel) { Text(stringResource(R.string.cancel)) }
                o?.newer == true -> Button(onClick = a.download) { Text(stringResource(R.string.up_download_size, o.sizeBytes / 1_048_576.0)) }
            }
            if (!s.downloading && !s.checking) {
                if (s.ready || o?.newer == true) TextButton(onClick = a.check) { Text(stringResource(R.string.up_check)) }
                else OutlinedButton(onClick = a.check) { Text(stringResource(R.string.up_check)) }
            }
        }
    }
    if (s.error != null) ErrorNote(s.error)
}
