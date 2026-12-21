package io.github.lahkiri.vara.mobile.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.AttachmentIO
import io.github.lahkiri.vara.mobile.Attachments
import io.github.lahkiri.vara.mobile.PickedFile
import io.github.lahkiri.vara.mobile.R

/**
 * The native attachment row used by every composer (chat, new session, home):
 * a clip button opening Android's document picker — any file, image, video or
 * zip — and one chip per pick with its size and a remove button. Limits are
 * said up front and enforced here and again where the file is read/sent.
 */
@Composable
fun AttachmentRow(picks: List<PickedFile>, onChange: (List<PickedFile>) -> Unit, modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    var error by remember { mutableStateOf<String?>(null) }
    val tooMany = stringResource(R.string.attach_too_many)
    val tooBig = stringResource(R.string.attach_too_big)
    val empty = stringResource(R.string.attach_empty)
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris: List<Uri> ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        // Describing a document is a provider query; keep it off the main thread.
        Thread({
            val described = uris.mapNotNull { runCatching { AttachmentIO.describe(ctx, it) }.getOrNull() }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                val next = (picks + described).distinctBy { it.uri }
                error = when (Attachments.refusal(next)) {
                    "too_many" -> tooMany
                    "too_big" -> tooBig
                    "empty" -> empty
                    else -> null
                }
                if (error == null) onChange(next) else onChange(next.take(Attachments.MAX_COUNT).filter { it.size in 1..Attachments.MAX_BYTES })
            }
        }, "vara-attach-describe").start()
    }
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        IconButton(
            onClick = { launcher.launch(arrayOf("*/*")) },
            modifier = Modifier.size(48.dp).background(MaterialTheme.colorScheme.surfaceContainerHighest, CircleShape),
        ) { Icon(VIcons.Attach, stringResource(R.string.attach), tint = Vara.colors.muted) }
        Spacer(Modifier.width(8.dp))
        if (picks.isEmpty()) {
            Text(
                error ?: stringResource(R.string.attach_limits),
                style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content),
                color = if (error != null) Vara.colors.failed else Vara.colors.muted,
                modifier = Modifier.weight(1f),
            )
        } else {
            Row(
                Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                for (p in picks) {
                    Row(
                        Modifier.clip(RoundedCornerShape(16.dp))
                            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
                            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(16.dp))
                            .heightIn(min = 40.dp)
                            .padding(start = 10.dp, end = 2.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            when {
                                p.mime?.startsWith("image/") == true -> VIcons.Image
                                p.mime?.startsWith("video/") == true -> VIcons.Movie
                                else -> VIcons.File
                            },
                            null, tint = Vara.colors.muted, modifier = Modifier.size(16.dp),
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            "${p.name} · ${if (p.size >= 0) Attachments.sizeLabel(p.size) else "?"}",
                            style = MaterialTheme.typography.labelMedium.copy(textDirection = TextDirection.Ltr),
                            maxLines = 1, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.widthIn(max = 180.dp),
                        )
                        IconButton(onClick = { error = null; onChange(picks - p) }, modifier = Modifier.size(36.dp)) {
                            Icon(VIcons.Close, stringResource(R.string.attach_remove, p.name), tint = Vara.colors.muted, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
            if (error != null) Text(error!!, style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, modifier = Modifier.padding(start = 8.dp).widthIn(max = 140.dp))
        }
    }
}
