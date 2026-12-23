package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said
import org.json.JSONArray
import org.json.JSONObject

/** One thing that had to be true, and how it was checked (src/core/proof.ts on the host judges it, never the model). */
data class ProofPoint(val text: String, val proven: Boolean, val check: String?, val command: String?, val failedBefore: Boolean, val files: List<String>)

data class ProofView(
    val points: List<ProofPoint>,
    val proven: Int,
    val total: Int,
    val notChecked: List<String> = emptyList(),
    /** What VARA saw that makes a green check worth less: the kind, and the files or the command. */
    val doubts: List<Pair<String, String>> = emptyList(),
    val outside: List<String> = emptyList(),
    val exampleTitle: String? = null,
    val before: String = "",
    val after: String = "",
) {
    companion object {
        private fun strings(a: JSONArray?): List<String> = a?.let { List(it.length()) { i -> it.optString(i) }.filter(String::isNotBlank) } ?: emptyList()

        /** Null when the host sent none, or when nothing had to be proven (an answer to a question). */
        fun of(o: JSONObject?): ProofView? {
            if (o == null || o.optInt("total") <= 0) return null
            val points = o.optJSONArray("points") ?: JSONArray()
            val example = o.optJSONObject("example")
            val outside = o.optJSONArray("outside") ?: JSONArray()
            return ProofView(
                points = List(points.length()) { i ->
                    val p = points.getJSONObject(i)
                    val c = p.optJSONObject("check")
                    ProofPoint(p.optString("text"), p.optBoolean("proven"), c?.optString("state")?.ifEmpty { null }, c?.optString("command")?.ifEmpty { null }, c?.optBoolean("failedBefore") ?: false, strings(p.optJSONArray("files")))
                },
                proven = o.optInt("proven"), total = o.optInt("total"),
                notChecked = strings(o.optJSONArray("notChecked")),
                doubts = (o.optJSONArray("doubts") ?: JSONArray()).let { d -> List(d.length()) { i -> d.getJSONObject(i).let { x -> x.optString("kind") to x.optString("command").ifEmpty { strings(x.optJSONArray("files")).joinToString(", ") } } } },
                outside = List(outside.length()) { i -> outside.getJSONObject(i).let { x -> listOf(x.optString("what"), strings(x.optJSONArray("files")).joinToString(", ") { f -> "\u2068$f\u2069" }).filter(String::isNotBlank).joinToString(" ") } },
                exampleTitle = example?.optString("title"), before = example?.optString("before") ?: "", after = example?.optString("after") ?: "",
            )
        }
    }
}

@Composable
private fun checkWords(p: ProofPoint): String = when {
    p.failedBefore -> stringResource(R.string.pv_failed_before)
    p.check == "passed" -> stringResource(R.string.pv_passed)
    p.check == "before-last-change" -> stringResource(R.string.pv_before_change)
    p.check == "failed" -> stringResource(R.string.pv_failed)
    p.check == "not-run" -> stringResource(R.string.pv_not_run)
    p.check == null -> stringResource(R.string.pv_unchecked)
    else -> stringResource(R.string.pv_reported)
}

/** What is proven and by which check, and as plainly, what is not. The heading never says more than the host's record. */
@Composable
fun ProofCard(v: ProofView, onChanges: (() -> Unit)?, onUndoAll: (() -> Unit)?) {
    val all = v.proven == v.total
    val tone = if (all) Vara.colors.done else Vara.colors.muted
    Column(Modifier.fillMaxWidth().border(1.dp, if (all) tone.copy(alpha = 0.55f) else MaterialTheme.colorScheme.outlineVariant, MaterialTheme.shapes.medium)) {
        Column(Modifier.padding(16.dp)) {
            Text(
                when {
                    all && v.total == 1 -> stringResource(R.string.pv_one)
                    all && v.total == 2 -> stringResource(R.string.pv_two)
                    all -> stringResource(R.string.pv_all, v.total)
                    v.proven > 0 -> stringResource(R.string.pv_some, v.proven, v.total)
                    else -> stringResource(R.string.pv_none)
                },
                style = MaterialTheme.typography.titleLarge,
            )
            Text(stringResource(if (all) R.string.pv_all_body else R.string.pv_some_body), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
        }
        if (v.exampleTitle != null && (v.before.isNotEmpty() || v.after.isNotEmpty())) {
            Line()
            Text(Md.isolate(v.exampleTitle), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp))
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(top = 10.dp)) {
                Example(stringResource(R.string.pv_before), v.before, Vara.colors.failed, null, Modifier.weight(1f))
                Example(stringResource(R.string.pv_after), v.after, Vara.colors.done, Vara.colors.add, Modifier.weight(1f))
            }
        }
        for (p in v.points) {
            Line()
            Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                Text(Md.isolate(p.text), style = MaterialTheme.typography.titleSmall.copy(textDirection = TextDirection.Content))
                if (p.files.isNotEmpty()) Text(p.files.joinToString(", ") { Steps.name(it) }, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr, fontFamily = VaraMono), color = Vara.colors.soft, modifier = Modifier.padding(top = 2.dp))
                Row(Modifier.padding(top = 6.dp)) {
                    Icon(if (p.proven) VIcons.Check else if (p.check == "failed") VIcons.Close else VIcons.Dash, null, tint = if (p.proven) Vara.colors.done else if (p.check == "failed") Vara.colors.failed else Vara.colors.muted, modifier = Modifier.padding(top = 2.dp).size(17.dp))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        if (p.command != null) Text(p.command, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr, fontFamily = VaraMono))
                        Text(checkWords(p), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    }
                }
            }
        }
        if (v.doubts.isNotEmpty()) {
            Line()
            Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                Text(stringResource(R.string.pv_look), style = MaterialTheme.typography.titleSmall, color = Vara.colors.waiting)
                for ((kind, what) in v.doubts) {
                    val words = when (kind) { "tests-off" -> R.string.pv_tests_off; "tests-changed" -> R.string.pv_tests_changed; "nothing-ran" -> R.string.pv_nothing_ran; else -> null } ?: continue
                    Text(stringResource(words), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft, modifier = Modifier.padding(top = 4.dp))
                    Text(what, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr, fontFamily = VaraMono), color = Vara.colors.muted)
                }
            }
        }
        for ((label, list) in listOf(R.string.pv_not_checked to v.notChecked, R.string.pv_outside to v.outside)) if (list.isNotEmpty()) {
            Line()
            Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                Text(stringResource(label), style = MaterialTheme.typography.titleSmall)
                for (t in list) Text(Md.isolate(t), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, modifier = Modifier.padding(top = 2.dp))
            }
        }
        if (onChanges != null || onUndoAll != null) {
            Line()
            Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (onChanges != null) Button(onChanges, Modifier.weight(1f)) { Text(stringResource(R.string.ch_see)) }
                if (onUndoAll != null) OutlinedButton(onUndoAll, Modifier.weight(1f)) { Text(stringResource(R.string.ch_undo_all), color = Vara.colors.failed) }
            }
        }
    }
}

@Composable
private fun Example(label: String, value: String, color: Color, fill: Color?, modifier: Modifier) {
    Column(modifier.fillMaxHeight().let { if (fill != null) it.background(fill) else it }.padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
        Text("\u2068$value\u2069", style = MaterialTheme.typography.titleLarge, color = color, maxLines = 3, overflow = TextOverflow.Ellipsis)
    }
}

/* ---------------- changes ---------------- */

/** A line of a diff. [t]: ' ' unchanged, '+' added, '-' removed, '~' lines left out ([text] is empty, [n] how many). */
data class DiffRow(val t: Char, val n: Int, val text: String)

data class ChangedFile(val path: String, val status: String, val adds: Int, val dels: Int, val rows: List<DiffRow>, val note: String?) {
    companion object {
        /** The host's `GET /api/sessions/:id/changes` (src/core/session-changes.ts). */
        fun list(o: JSONObject): List<ChangedFile> {
            val files = o.optJSONArray("files") ?: return emptyList()
            return List(files.length()) { i ->
                val f = files.getJSONObject(i)
                val rows = ArrayList<DiffRow>()
                val hunks = f.optJSONArray("hunks") ?: JSONArray()
                for (h in 0 until hunks.length()) {
                    val hunk = hunks.getJSONObject(h)
                    if (hunk.optInt("skipped") > 0) rows += DiffRow('~', hunk.optInt("skipped"), "")
                    val ls = hunk.optJSONArray("lines") ?: JSONArray()
                    for (l in 0 until ls.length()) ls.getJSONObject(l).let { x ->
                        val t = x.optString("t").firstOrNull() ?: ' '
                        rows += DiffRow(t, if (t == '-') x.optInt("a") else x.optInt("b", x.optInt("a")), x.optString("s").replace("\t", "  "))
                    }
                }
                if (f.optInt("tail") > 0) rows += DiffRow('~', f.optInt("tail"), "")
                ChangedFile(f.optString("path"), f.optString("status"), f.optInt("adds"), f.optInt("dels"), rows, f.optString("note").ifEmpty { null })
            }
        }
    }
}

data class ChangesState(val files: List<ChangedFile>?, val error: Said? = null, val busy: Boolean = false)

@Composable
fun Counts(adds: Int, dels: Int, modifier: Modifier = Modifier) {
    val ok = Vara.colors.done
    val no = Vara.colors.failed
    Text(
        buildAnnotatedString {
            if (adds > 0) { pushStyle(SpanStyle(color = ok)); append("+$adds"); pop() }
            if (adds > 0 && dels > 0) append(" ")
            if (dels > 0) { pushStyle(SpanStyle(color = no)); append("\u2212$dels"); pop() }
        },
        style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr), modifier = modifier,
    )
}

/** Every change the session made with the file tools, one file at a time. */
@Composable
fun ChangesPane(s: ChangesState, retry: () -> Unit, undo: ((ChangedFile) -> Unit)?, ask: (ChangedFile) -> Unit) {
    var index by rememberSaveable { mutableStateOf(0) }
    var menu by remember { mutableStateOf(false) }
    val files = s.files.orEmpty()
    val f = files.getOrNull(index.coerceIn(0, maxOf(0, files.lastIndex)))
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f)) {
            HostStatus(s.busy || (s.files == null && s.error == null), s.error, retry)
            if (s.files != null && files.isEmpty()) EmptyState(VIcons.Pencil, stringResource(R.string.ch_none), stringResource(R.string.ch_none_body))
            if (f == null) return@Column
            Box {
                Row(Modifier.fillMaxWidth().clickable(enabled = files.size > 1) { menu = true }.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                        Text(Steps.name(f.path), style = MaterialTheme.typography.titleSmall.copy(textDirection = TextDirection.Ltr), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                        Counts(f.adds, f.dels, Modifier.padding(start = 10.dp))
                    }
                    if (files.size > 1) {
                        Text(stringResource(R.string.ch_of, files.indexOf(f) + 1, files.size), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
                        Icon(VIcons.Down, null, tint = Vara.colors.muted, modifier = Modifier.padding(start = 8.dp).size(17.dp))
                    }
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    files.forEachIndexed { i, x ->
                        DropdownMenuItem(text = { Text("\u2068${x.path}\u2069", maxLines = 1, overflow = TextOverflow.Ellipsis) }, trailingIcon = { Counts(x.adds, x.dels) }, onClick = { index = i; menu = false })
                    }
                }
            }
            Line()
            if (f.note != null) Text(
                stringResource(when (f.note) { "private" -> R.string.ch_private; "binary" -> R.string.ch_binary; "unsaved" -> R.string.ch_unsaved; else -> R.string.ch_large }),
                style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(20.dp),
            )
            // Code reads left to right in every language.
            androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides androidx.compose.ui.unit.LayoutDirection.Ltr) {
                LazyColumn(Modifier.weight(1f).fillMaxWidth()) { itemsIndexed(f.rows) { i, r -> DiffLine(r, partner(f.rows, i)) } }
            }
        }
        if (f != null) {
            Line()
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton({ ask(f) }, Modifier.weight(1f)) { Text(stringResource(R.string.ch_ask)) }
                if (undo != null) OutlinedButton({ undo(f) }, Modifier.weight(1f), enabled = !s.busy) { Text(stringResource(R.string.ch_undo_file), color = Vara.colors.failed) }
            }
        }
    }
}

/** The removed line an added one stands for (or the other way round): the same place in the two halves of a change. */
internal fun partner(rows: List<DiffRow>, i: Int): DiffRow? {
    val t = rows[i].t
    if (t != '+' && t != '-') return null
    var start = i
    while (start > 0 && (rows[start - 1].t == '+' || rows[start - 1].t == '-')) start--
    var end = i
    while (end < rows.lastIndex && (rows[end + 1].t == '+' || rows[end + 1].t == '-')) end++
    val block = rows.subList(start, end + 1)
    val mine = block.filter { it.t == t }
    val other = block.filter { it.t != t }
    val at = block.subList(0, i - start).count { it.t == t }
    return if (mine.size == other.size) other.getOrNull(at) else null
}

/** The part of [a] that differs from [b], between what both start and end with. Null when they share too little to compare. */
internal fun changedPart(a: String, b: String): IntRange? {
    var head = 0
    while (head < a.length && head < b.length && a[head] == b[head]) head++
    var tail = 0
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] == b[b.length - 1 - tail]) tail++
    // Whole words: back to the start of the one it begins in, on to the end of the one it ends in.
    while (head > 0 && a[head - 1].isLetterOrDigit()) head--
    var end = a.length - tail
    while (end < a.length && a[end].isLetterOrDigit()) end++
    val same = a.length - (end - head)
    return if (end <= head || same * 3 < a.trim().length) null else head until end
}

@Composable
private fun DiffLine(r: DiffRow, other: DiffRow?) {
    if (r.t == '~') {
        Text(stringResource(R.string.ch_unchanged, r.n), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer).padding(start = 68.dp, top = 6.dp, bottom = 6.dp))
        return
    }
    val mono = TextStyle(fontFamily = VaraMono, fontSize = 13.sp, lineHeight = 21.sp)
    val word = if (r.t == '+') Vara.colors.addWord else Vara.colors.delWord
    val part = other?.let { changedPart(r.text, it.text) }
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).background(when (r.t) { '+' -> Vara.colors.add; '-' -> Vara.colors.del; else -> Color.Transparent })) {
        Text("${r.n}", style = mono, color = Vara.colors.muted, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(38.dp))
        Text(if (r.t == '-') "\u2212" else if (r.t == '+') "+" else "", style = mono, color = if (r.t == '+') Vara.colors.done else Vara.colors.failed, textAlign = TextAlign.Center, modifier = Modifier.width(28.dp))
        Text(
            buildAnnotatedString { append(r.text.ifEmpty { " " }); if (part != null) addStyle(SpanStyle(background = word), part.first, part.last + 1) },
            style = mono, modifier = Modifier.weight(1f).padding(end = 12.dp),
        )
    }
}
