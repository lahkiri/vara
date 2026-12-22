package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.background
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

/** Everything waiting for you, from every session on every engine, in one place (spec §5.2 screen 3). */
@Composable
fun InboxScreen(items: List<InboxItem>, onOpen: (InboxItem) -> Unit, onDecide: (InboxItem, Boolean, ApprovalDecision) -> Unit, back: () -> Unit = {}) {
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.needs_you), onBack = back) }, containerColor = MaterialTheme.colorScheme.background) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            if (items.isEmpty()) item { EmptyState(VIcons.Check, stringResource(R.string.needs_nothing), stringResource(R.string.needs_nothing_body)) }
            items(items, key = { it.sessionKey + (it.approval?.id ?: it.question?.id ?: "") }) { it ->
                Column(Modifier.padding(top = 18.dp)) {
                    Row(Modifier.fillMaxWidth().clickable { onOpen(it) }.padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(placeIcon(it.place), placeName(it.place), tint = Vara.colors.muted, modifier = Modifier.size(16.dp))
                        Text(nameOf(it.sessionTitle), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 10.dp).weight(1f))
                        Icon(VIcons.Go, stringResource(R.string.open), tint = Vara.colors.muted, modifier = Modifier.size(17.dp))
                    }
                    if (it.approval != null) ApprovalCard(it.approval, onDecide = { yes, decision -> onDecide(it, yes, decision) })
                    if (it.question != null) Column(Modifier.fillMaxWidth().clickable { onOpen(it) }.background(MaterialTheme.colorScheme.surfaceContainer).padding(horizontal = 20.dp, vertical = 14.dp)) {
                        Text(Md.isolate(splitQuestion(it.question.text).first), style = MaterialTheme.typography.titleMedium.copy(textDirection = TextDirection.Content))
                        Text(stringResource(R.string.inbox_answer_in_chat), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }
        }
    }
}
