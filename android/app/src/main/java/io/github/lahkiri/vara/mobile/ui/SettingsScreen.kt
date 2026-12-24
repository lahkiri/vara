package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

data class SettingsState(
    val language: String,
    val theme: String,
    val notifications: Boolean,
    val provider: ProviderInfo?,
    val budgetUsd: Double,
    val offlineBytes: Long,
    val version: String,
    val protocol: Int,
    val linux: String = "",
    val updates: String = "",
    /** The paired computer's name; null when no computer is paired. */
    val computerName: String? = null,
    val computerConn: Conn = Conn.CONNECTING,
    /** What the app wrote when it last closed by itself ([io.github.lahkiri.vara.mobile.Crash]); null: nothing. */
    val lastCrash: String? = null,
    /** Bytes the agent's browser keeps on this phone; null while they are counted. */
    val signIns: Long? = null,
)

class SettingsActions(
    val language: () -> Unit,
    val theme: () -> Unit,
    val notifications: (Boolean) -> Unit,
    val battery: () -> Unit,
    val provider: () -> Unit,
    val budget: () -> Unit,
    val cost: () -> Unit,
    val activity: () -> Unit,
    val clearOffline: () -> Unit,
    val linux: () -> Unit = {},
    val updates: () -> Unit = {},
    /** The paired computer's own settings (null: no computer paired). */
    val computer: (() -> Unit)? = null,
    /** The settings of the VARA inside this phone's Linux (null: Linux not installed). */
    val linuxSettings: (() -> Unit)? = null,
    val rules: () -> Unit = {},
    val crash: () -> Unit = {},
    val back: () -> Unit = {},
    /** The connection to the computer and the devices it trusts. */
    val devices: () -> Unit = {},
    val pair: () -> Unit = {},
    val licences: () -> Unit = {},
    val forgetSignIns: () -> Unit = {},
)

/** The app's settings in three groups: what runs on this phone, the computers it is connected to, and the app itself. */
@Composable
fun SettingsScreen(s: SettingsState, a: SettingsActions) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.settings), onBack = a.back) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { SectionLabel(stringResource(R.string.place_phone)) }
            item {
                Group {
                    ListRow(
                        stringResource(R.string.set_model_key),
                        subtitle = s.provider?.let { "\u2068${shortModel(it.model)}\u2069, ${it.provider}" } ?: stringResource(R.string.d_phone_no_key),
                        subtitleColor = if (s.provider != null) null else Vara.colors.waiting, onClick = a.provider,
                    )
                    ListRow(stringResource(R.string.rr_title), subtitle = stringResource(R.string.rr_row_body), onClick = a.rules)
                    ListRow(stringResource(R.string.lx_title), subtitle = s.linux, onClick = a.linux)
                    ListRow(
                        stringResource(R.string.set_signins), subtitle = if ((s.signIns ?: 0) > 0) stringResource(R.string.set_signins_kept, apart(size(s.signIns ?: 0))) else if (s.signIns == null) stringResource(R.string.loading) else stringResource(R.string.set_signins_none),
                        onClick = a.forgetSignIns.takeIf { (s.signIns ?: 0) > 0 }, trailing = if ((s.signIns ?: 0) > 0) ({ Text(stringResource(R.string.clear), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft) }) else null,
                    )
                    a.linuxSettings?.let { ListRow(stringResource(R.string.hs_title, stringResource(R.string.hs_linux_name)), subtitle = stringResource(R.string.hs_row_body), onClick = it) }
                    ListRow(stringResource(R.string.set_budget), value = if (s.budgetUsd < 0) stringResource(R.string.set_none) else apart("$" + money(s.budgetUsd)), onClick = a.budget)
                }
            }
            item { SectionLabel(stringResource(R.string.set_computers)) }
            item {
                Group {
                    a.computer?.let {
                        ListRow(s.computerName ?: stringResource(R.string.hs_computer_name), subtitle = stringResource(when (s.computerConn) { Conn.LIVE -> R.string.set_connected; Conn.CONNECTING -> R.string.set_connecting; else -> R.string.set_unreachable }), subtitleColor = when (s.computerConn) { Conn.LIVE -> Vara.colors.done; Conn.CONNECTING -> null; else -> Vara.colors.waiting }, onClick = it)
                        ListRow(stringResource(R.string.set_connection), subtitle = stringResource(R.string.set_connection_body), onClick = a.devices)
                    }
                    if (a.computer == null) ListRow(stringResource(R.string.welcome_computer), subtitle = stringResource(R.string.welcome_computer_body), onClick = a.pair)
                }
            }
            item { SectionLabel(stringResource(R.string.set_app)) }
            item {
                Group {
                    ListRow(stringResource(R.string.s_notifications), subtitle = stringResource(R.string.set_notify_body), trailing = { Switch(checked = s.notifications, onCheckedChange = a.notifications) })
                    ListRow(stringResource(R.string.s_battery_open), subtitle = stringResource(R.string.s_battery_help), onClick = a.battery)
                    ListRow(stringResource(R.string.s_language), value = stringResource(when (s.language) { "ar" -> R.string.lang_ar; "en" -> R.string.lang_en; else -> R.string.lang_system }), onClick = a.language)
                    ListRow(stringResource(R.string.set_theme), value = stringResource(when (s.theme) { "dark" -> R.string.theme_dark; "light" -> R.string.theme_light; else -> R.string.theme_system }), onClick = a.theme)
                    ListRow(stringResource(R.string.cost_title), subtitle = stringResource(R.string.set_cost_body), onClick = a.cost)
                    ListRow(stringResource(R.string.audit_title), subtitle = stringResource(R.string.set_audit_body), onClick = a.activity)
                    ListRow(stringResource(R.string.set_offline), subtitle = stringResource(R.string.set_offline_body, s.offlineBytes / 1024), onClick = a.clearOffline, trailing = { Text(stringResource(R.string.clear), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft) })
                    ListRow(stringResource(R.string.up_title), subtitle = s.updates, onClick = a.updates)
                    ListRow(stringResource(R.string.lic_title), subtitle = stringResource(R.string.lic_row), onClick = a.licences)
                    s.lastCrash?.let { crash -> ListRow(stringResource(R.string.set_last_crash), subtitle = "\u2068$crash\u2069", onClick = a.crash) }
                }
            }
            item { Text(stringResource(R.string.s_version, s.version, s.protocol), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
        }
    }
}

private fun size(bytes: Long): String = if (bytes < 1_000_000) "${maxOf(1, bytes / 1000)} KB" else String.format(java.util.Locale.US, "%.1f MB", bytes / 1_000_000.0)
