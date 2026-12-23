package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.Licence
import io.github.lahkiri.vara.mobile.Licences
import io.github.lahkiri.vara.mobile.R

/** What others wrote that this app carries, under which licence, and where the source is. A tap opens the whole text. */
@Composable
fun LicencesScreen(back: () -> Unit, open: (Licence) -> Unit, source: () -> Unit) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.lic_title), onBack = back) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { Text(stringResource(R.string.lic_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft, modifier = Modifier.padding(20.dp)) }
            item {
                Group {
                    for (l in Licences.ALL) ListRow(apart(l.name + (l.version?.let { " $it" } ?: "")), subtitle = apart(l.licence), onClick = { open(l) })
                }
            }
            item { SectionLabel(stringResource(R.string.lic_source)) }
            item { Group { ListRow(stringResource(R.string.lic_source_open), subtitle = stringResource(R.string.lic_source_body), onClick = source) } }
        }
    }
}

/** One licence as it was written: English, left to right, in pieces so a long one opens at once. */
@Composable
fun LicenceTextScreen(l: Licence, text: String, back: () -> Unit) {
    Scaffold(topBar = { VaraTopBar(l.name, onBack = back, subtitle = { Text(l.licence, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted) }) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        val parts = text.trim().split(Regex("\n\\s*\n"))
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(20.dp)) {
            items(parts) { part ->
                Column { Text(part.trimEnd(), style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), color = Vara.colors.soft, modifier = Modifier.padding(bottom = 12.dp)) }
            }
        }
    }
}
