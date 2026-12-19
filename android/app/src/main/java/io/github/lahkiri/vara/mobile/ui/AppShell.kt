package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import io.github.lahkiri.vara.mobile.R

enum class Tab { SESSIONS, INBOX, DEVICES, SETTINGS }

/** The four places of the app, one tap away. "Needs you" carries the count of what is waiting. */
@Composable
fun AppShell(tab: Tab, needs: Int, onTab: (Tab) -> Unit, content: @Composable () -> Unit) {
    Scaffold(
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainerLow) {
                val colors = NavigationBarItemDefaults.colors(indicatorColor = MaterialTheme.colorScheme.primaryContainer)
                NavigationBarItem(tab == Tab.SESSIONS, { onTab(Tab.SESSIONS) }, { Icon(VIcons.Chat, null) }, label = { Text(stringResource(R.string.sessions)) }, colors = colors)
                NavigationBarItem(tab == Tab.INBOX, { onTab(Tab.INBOX) }, {
                    BadgedBox(badge = { if (needs > 0) Badge(containerColor = Vara.colors.waiting) { Text("$needs") } }) { Icon(VIcons.Inbox, null) }
                }, label = { Text(stringResource(R.string.needs_you)) }, colors = colors)
                NavigationBarItem(tab == Tab.DEVICES, { onTab(Tab.DEVICES) }, { Icon(VIcons.Devices, null) }, label = { Text(stringResource(R.string.tab_devices)) }, colors = colors)
                NavigationBarItem(tab == Tab.SETTINGS, { onTab(Tab.SETTINGS) }, { Icon(VIcons.Settings, null) }, label = { Text(stringResource(R.string.settings)) }, colors = colors)
            }
        },
        containerColor = MaterialTheme.colorScheme.background,
    ) { pad -> Box(Modifier.padding(pad)) { content() } }
}
