package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

/** Everything waiting for you, from every session on every engine, in one place (spec §5.2 screen 3). */
@Composable
fun InboxScreen(items: List<InboxItem>, onOpen: (InboxItem) -> Unit, onDecide: (InboxItem, Boolean, ApprovalDecision) -> Unit) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            Text(stringResource(R.string.needs_you), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(start = 20.dp, top = 20.dp, bottom = 4.dp))
            Text(stringResource(R.string.inbox_sub), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp))
            if (items.isNotEmpty()) Text(stringResource(R.string.ap_waiting_count, items.size), style = MaterialTheme.typography.labelLarge, color = Vara.colors.waiting, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
        }
        if (items.isEmpty()) item { EmptyState(VIcons.Check, stringResource(R.string.needs_nothing), stringResource(R.string.needs_nothing_body)) }
        items(items, key = { it.sessionKey + (it.approval?.id ?: it.question?.id ?: "") }) { it ->
            Column(Modifier.padding(top = 14.dp)) {
                Row(
                    Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).clickable { onOpen(it) }.padding(horizontal = 20.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PlaceChip(it.place)
                    Spacer(Modifier.width(10.dp))
                    Text(it.sessionTitle, style = MaterialTheme.typography.labelLarge.copy(textDirection = TextDirection.Content), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(stringResource(R.string.open), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                }
                if (it.approval != null) ApprovalCard(it.approval, onDecide = { yes, decision -> onDecide(it, yes, decision) })
                if (it.question != null) Surface(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp).clip(MaterialTheme.shapes.medium).clickable { onOpen(it) },
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.primaryContainer,
                ) {
                    Column(Modifier.padding(14.dp)) {
                        Text(stringResource(R.string.question_title), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
                        Text(it.question.text, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.padding(top = 6.dp))
                        Text(stringResource(R.string.inbox_answer_in_chat), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.8f), modifier = Modifier.padding(top = 6.dp))
                    }
                }
            }
        }
    }
}
