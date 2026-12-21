package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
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
    /** What the app wrote when it last closed by itself ([io.github.lahkiri.vara.mobile.Crash]); null: nothing. */
    val lastCrash: String? = null,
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
)

@Composable
fun SettingsScreen(s: SettingsState, a: SettingsActions) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item { Text(stringResource(R.string.settings), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(start = 20.dp, top = 20.dp, bottom = 4.dp)) }
        item { SectionLabel(stringResource(R.string.set_phone_agent)) }
        item {
            Group {
                ListRow(
                    stringResource(R.string.set_model_key),
                    subtitle = s.provider?.takeIf { it.hasKey }?.let { stringResource(R.string.d_phone_ready, it.model, providerName(it.provider)) } ?: stringResource(R.string.d_phone_no_key),
                    icon = VIcons.Key, onClick = a.provider,
                )
                ListRow(stringResource(R.string.lx_title), subtitle = s.linux, icon = VIcons.Server, onClick = a.linux)
                ListRow(stringResource(R.string.set_budget), subtitle = if (s.budgetUsd < 0) stringResource(R.string.set_budget_none) else stringResource(R.string.set_budget_body, money(s.budgetUsd)), icon = VIcons.Coin, onClick = a.budget)
                ListRow(stringResource(R.string.rr_title), subtitle = stringResource(R.string.rr_row_body), icon = VIcons.Shield, onClick = a.rules)
            }
        }
        if (a.computer != null || a.linuxSettings != null) {
            item { SectionLabel(stringResource(R.string.hs_section)) }
            item {
                Group {
                    a.computer?.let { ListRow(stringResource(R.string.hs_title, s.computerName ?: stringResource(R.string.hs_computer_name)), subtitle = stringResource(R.string.hs_row_body), icon = VIcons.Devices, onClick = it) }
                    a.linuxSettings?.let { ListRow(stringResource(R.string.hs_title, stringResource(R.string.hs_linux_name)), subtitle = s.linux, icon = VIcons.Server, onClick = it) }
                }
            }
        }
        item { SectionLabel(stringResource(R.string.set_spend)) }
        item {
            Group {
                ListRow(stringResource(R.string.cost_title), subtitle = stringResource(R.string.set_cost_body), icon = VIcons.Coin, onClick = a.cost)
                ListRow(stringResource(R.string.audit_title), subtitle = stringResource(R.string.set_audit_body), icon = VIcons.History, onClick = a.activity)
            }
        }
        item { SectionLabel(stringResource(R.string.set_look)) }
        item {
            Group {
                ListRow(stringResource(R.string.s_language), subtitle = stringResource(when (s.language) { "ar" -> R.string.lang_ar; "en" -> R.string.lang_en; else -> R.string.lang_system }), onClick = a.language)
                ListRow(stringResource(R.string.set_theme), subtitle = stringResource(when (s.theme) { "dark" -> R.string.theme_dark; "light" -> R.string.theme_light; else -> R.string.theme_system }), onClick = a.theme)
            }
        }
        item { SectionLabel(stringResource(R.string.s_notifications)) }
        item {
            Group {
                ListRow(stringResource(R.string.s_notify_switch), subtitle = stringResource(R.string.set_notify_body), trailing = { Switch(checked = s.notifications, onCheckedChange = a.notifications) })
                ListRow(stringResource(R.string.s_battery_open), subtitle = stringResource(R.string.s_battery_help), onClick = a.battery)
            }
        }
        item { SectionLabel(stringResource(R.string.set_storage)) }
        item {
            Group {
                ListRow(stringResource(R.string.set_offline), subtitle = stringResource(R.string.set_offline_body, s.offlineBytes / 1024), icon = VIcons.History, onClick = a.clearOffline, trailing = { Text(stringResource(R.string.clear), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge) })
            }
        }
        item { SectionLabel(stringResource(R.string.up_title)) }
        item { Group { ListRow(stringResource(R.string.up_title), subtitle = s.updates, icon = VIcons.History, onClick = a.updates) } }
        s.lastCrash?.let { crash ->
            item { SectionLabel(stringResource(R.string.set_diag)) }
            item { Group { ListRow(stringResource(R.string.set_last_crash), subtitle = "\u2068$crash\u2069", icon = VIcons.Warning, onClick = a.crash) } }
        }
        item { Text(stringResource(R.string.s_version, s.version, s.protocol), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
    }
}
