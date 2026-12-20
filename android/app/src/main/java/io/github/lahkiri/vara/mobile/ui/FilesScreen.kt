package io.github.lahkiri.vara.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.engine.FileTree

/** What an opened file shows: its text, its picture, or why there is no preview (then Open with / Save). */
sealed interface FilePreview {
    data class Text(val text: String, val truncated: Boolean) : FilePreview
    data class Picture(val bitmap: ImageBitmap) : FilePreview
    data class None(val kind: String) : FilePreview
}

/**
 * The Files screen. [dir] is the folder shown ("" = the session folder); [results] is non-null while searching.
 * [where] says which folder this is (the app's own, or /root/work in the phone's Linux).
 */
data class FilesState(
    val title: String,
    val where: String,
    val dir: String,
    val entries: List<FileEntry>,
    val query: String = "",
    val results: List<FileEntry>? = null,
    val open: FileEntry? = null,
    val preview: FilePreview? = null,
    val loading: Boolean = false,
    val error: String? = null,
)

class FilesActions(
    val back: () -> Unit,
    val openDir: (String) -> Unit,
    val openFile: (FileEntry) -> Unit,
    val closeFile: () -> Unit,
    val search: (String) -> Unit,
    val share: (FileEntry) -> Unit,
    val openWith: (FileEntry) -> Unit,
    val save: (FileEntry) -> Unit,
)

/**
 * A real file browser: one folder at a time with folders first, a path bar to jump back up, a small search box,
 * and a preview (text and pictures inside the app; anything else opens in another app or is saved where the
 * person chooses). Back closes the preview, then goes up a folder, then leaves.
 */
@Composable
fun FilesScreen(s: FilesState, a: FilesActions) {
    val up: () -> Unit = {
        when {
            s.open != null -> a.closeFile()
            s.results != null -> a.search("")
            s.dir.isNotEmpty() -> a.openDir(FileTree.parent(s.dir))
            else -> a.back()
        }
    }
    BackHandler(enabled = s.open != null || s.results != null || s.dir.isNotEmpty()) { up() }
    val open = s.open
    Scaffold(topBar = {
        VaraTopBar(
            open?.name ?: s.dir.substringAfterLast('/').ifEmpty { s.title },
            onBack = up,
            actions = {
                if (open != null) {
                    IconButton(onClick = { a.share(open) }) { Icon(VIcons.Share, stringResource(R.string.files_share)) }
                    IconButton(onClick = { a.save(open) }) { Icon(VIcons.Download, stringResource(R.string.files_save)) }
                }
            },
        )
    }) { pad ->
        if (open != null) Preview(Modifier.padding(pad), open, s.preview, a)
        else Column(Modifier.padding(pad).fillMaxSize()) {
            SearchBox(s.query, a.search)
            if (s.results == null) PathBar(s.title, s.dir, a.openDir)
            HorizontalDivider(color = Vara.colors.line)
            if (s.error != null) Text(s.error, style = MaterialTheme.typography.bodySmall, color = Vara.colors.failed, modifier = Modifier.padding(horizontal = 20.dp, vertical = 10.dp))
            val rows = s.results ?: s.entries
            LazyColumn(Modifier.fillMaxSize()) {
                if (rows.isEmpty() && s.loading && s.results == null) item {
                    Text(stringResource(R.string.files_loading), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(20.dp))
                } else if (rows.isEmpty()) item {
                    if (s.results != null) EmptyState(VIcons.Search, stringResource(R.string.files_no_match), s.query)
                    else if (s.dir.isEmpty()) EmptyState(VIcons.Folder, stringResource(R.string.files_none), stringResource(R.string.files_none_body))
                    else EmptyState(VIcons.Folder, stringResource(R.string.files_empty_dir), s.dir)
                }
                items(rows, key = { it.path }) { f -> FileRow(f, showPath = s.results != null) { if (f.dir) a.openDir(f.path) else a.openFile(f) } }
                if (s.results == null && s.dir.isEmpty()) item {
                    Text(s.where, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp))
                }
            }
        }
    }
}

@Composable
private fun SearchBox(query: String, onChange: (String) -> Unit) {
    Row(
        Modifier.padding(horizontal = 16.dp, vertical = 8.dp).fillMaxWidth().heightIn(min = 40.dp)
            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(VIcons.Search, null, tint = Vara.colors.muted, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(10.dp))
        Box(Modifier.weight(1f)) {
            if (query.isEmpty()) Text(stringResource(R.string.files_search), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
            BasicTextField(
                query, onChange, singleLine = true,
                textStyle = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface, textDirection = TextDirection.Content),
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (query.isNotEmpty()) IconButton(onClick = { onChange("") }, modifier = Modifier.size(32.dp)) { Icon(VIcons.Close, stringResource(R.string.files_clear), modifier = Modifier.size(16.dp)) }
    }
}

/** The folder path as steps: the session folder, then each folder down to this one. Tap one to go back to it. */
@Composable
private fun PathBar(title: String, dir: String, openDir: (String) -> Unit) {
    val steps = listOf(stringResource(R.string.files_root) to "") + FileTree.crumbs(dir)
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        steps.forEachIndexed { i, (label, path) ->
            val last = i == steps.lastIndex
            Text(
                label,
                style = MaterialTheme.typography.labelLarge.copy(textDirection = TextDirection.Content),
                color = if (last) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.primary,
                maxLines = 1,
                modifier = Modifier.let { if (last) it else it.clickable { openDir(path) } }.padding(horizontal = 6.dp, vertical = 8.dp),
            )
            if (!last) Icon(VIcons.Chevron, null, tint = Vara.colors.muted, modifier = Modifier.size(16.dp))
        }
    }
}

@Composable
private fun FileRow(f: FileEntry, showPath: Boolean, onClick: () -> Unit) {
    val kind = if (f.dir) "dir" else FileTree.kind(f.name)
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = 56.dp).padding(horizontal = 20.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            when (kind) { "dir" -> VIcons.Folder; "image" -> VIcons.Image; "video" -> VIcons.Movie; else -> VIcons.File },
            null,
            tint = if (f.dir) MaterialTheme.colorScheme.primary else Vara.colors.muted,
            modifier = Modifier.size(22.dp),
        )
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            // File names are left-to-right text inside a right-to-left screen: isolated, never reordered.
            Text(f.name, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), maxLines = 1, overflow = TextOverflow.Ellipsis)
            val meta = if (f.dir) stringResource(R.string.files_items, maxOf(f.items, 0)) else "${FileTree.size(f.size)} · ${shortTime(f.modified)}"
            val sub = if (showPath && f.path.contains('/')) "${FileTree.parent(f.path)}/ · $meta" else meta
            Text(sub, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (f.dir) Icon(VIcons.Chevron, null, tint = Vara.colors.muted, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun Preview(modifier: Modifier, f: FileEntry, p: FilePreview?, a: FilesActions) {
    Column(modifier.fillMaxSize()) {
        Text(
            "${FileTree.size(f.size)} · ${shortTime(f.modified)} · ${f.path}",
            style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content),
            color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
        )
        when (p) {
            is FilePreview.Text -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp)) {
                CodeBlock(p.text)
                if (p.truncated) Text(stringResource(R.string.files_truncated), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 8.dp))
            }
            is FilePreview.Picture -> Box(Modifier.fillMaxSize().padding(12.dp), contentAlignment = Alignment.Center) {
                Image(p.bitmap, f.name, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
            }
            is FilePreview.None -> Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                EmptyState(
                    if (p.kind == "image") VIcons.Image else if (p.kind == "video") VIcons.Movie else VIcons.File,
                    stringResource(R.string.files_no_preview),
                    stringResource(R.string.files_no_preview_body),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedButton(onClick = { a.openWith(f) }) { Icon(VIcons.OpenWith, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.files_open_with)) }
                    OutlinedButton(onClick = { a.save(f) }) { Icon(VIcons.Download, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.files_save)) }
                }
            }
            null -> Unit
        }
    }
}
