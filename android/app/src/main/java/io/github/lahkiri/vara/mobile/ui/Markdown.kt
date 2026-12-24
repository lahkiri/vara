package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The parts of Markdown a model's answer actually uses: paragraphs, headings, lists, tables, inline code/bold/italic and code blocks. */
sealed interface MdBlock {
    data class Para(val text: String) : MdBlock
    data class Heading(val text: String, val level: Int) : MdBlock
    data class Bullet(val text: String, val marker: String) : MdBlock
    data class Code(val text: String, val lang: String) : MdBlock
    /** A pipe table: every row has exactly `header.size` cells (short rows padded, long rows cut). */
    data class Table(val header: List<String>, val rows: List<List<String>>) : MdBlock
}

object Md {
    const val LRI = '\u2066'
    const val PDI = '\u2069'
    private val RTL = Regex("[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]")
    private val LETTER = Regex("[A-Za-z]")
    private val CODE_SPAN = Regex("`[^`\n]*`")
    private val LINK = Regex("https?://\\S+")
    /** The tag of a link in drawn text; its item is the address. */
    const val URL = "url"
    /** An address as it stands in drawn text: without the marks around it and the full stop after it. */
    private val DRAWN_LINK = Regex("https?://[^\\s\u2066\u2069<>\"'`]*[^\\s\u2066\u2069<>\"'`.,;:!?)\\]*،؛]")
    private val NAMED_LINK = Regex("\\[([^\\]\n]+)]\\(\u2066?(https?://[^\\s()\u2069]+(?:\\([^\\s()]*\\)[^\\s()\u2069]*)?)\u2069?\\)")
    /**
     * What only reads right as one left-to-right unit: a path, link, amount, version, time, e-mail, flag; and a name of
     * several Latin words with a number in it ("Redmi A5", "Node 22"), which isolating word by word would turn around.
     */
    private const val LTR = "[\\x21-\\x7E&&[^()\\[\\]{}\"'*`]]"
    private const val LTR_LETTERS = "$LTR*[A-Za-z]$LTR*"
    private val LTR_RUN = Regex("$LTR_LETTERS(?: $LTR*[A-Za-z0-9]$LTR*)+|$LTR*[0-9/\\\\:$@]$LTR*")

    fun hasRtl(s: String): Boolean = RTL.containsMatchIn(s)

    private val RTL_WORD = Regex("[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]{2,}")
    private val LATIN_WORD = Regex("[A-Za-z]{2,}")

    /**
     * The side a paragraph starts from. Not its first letter: "`README.md:1` is the title" said in Arabic begins with a
     * file name and is still Arabic. Code and links do not count; Arabic needs to be a real part of the words.
     */
    fun direction(s: String): TextDirection {
        val words = LINK.replace(CODE_SPAN.replace(s, " "), " ")
        val rtl = RTL_WORD.findAll(words).count()
        val latin = LATIN_WORD.findAll(words).count()
        return when {
            rtl == 0 && latin == 0 -> TextDirection.Content
            rtl > 0 && rtl * 2 >= latin -> TextDirection.Rtl
            else -> TextDirection.Ltr
        }
    }

    /**
     * Whether `s` needs its left-to-right pieces isolated: it has Arabic (or Hebrew) in it, or it is drawn right to
     * left and has no letters of its own (a lone "$0.02" in an Arabic table). English text is left alone, so copying
     * a command out of an English answer never carries invisible characters.
     */
    fun needsIsolation(s: String, rtlLayout: Boolean = false): Boolean = hasRtl(s) || (rtlLayout && !LETTER.containsMatchIn(s))

    /**
     * Paths, links, amounts and versions inside right-to-left text, each wrapped in LRI…PDI so it reads as one
     * left-to-right unit ("src/app.ts", not "app.ts/src"; "$0.02", not "0.02$"). Trailing sentence punctuation
     * stays outside. `code` spans are left as typed: [inline] isolates them where it draws them.
     */
    fun isolate(s: String, rtlLayout: Boolean = false): String {
        if (!needsIsolation(s, rtlLayout)) return s
        val out = StringBuilder()
        var last = 0
        fun plain(t: String) = out.append(LTR_RUN.replace(t) { m ->
            val v = m.value
            val core = v.trimEnd('.', ',', ';', ':', '!', '?', '،', '؛')
            if (core.none { it.isDigit() || it in "/\\:$@" }) v else "$LRI$core$PDI${v.substring(core.length)}"
        })
        for (m in CODE_SPAN.findAll(s)) {
            plain(s.substring(last, m.range.first))
            out.append(m.value)
            last = m.range.last + 1
        }
        plain(s.substring(last))
        return out.toString()
    }

    /** Above this many columns a table becomes one card per row: a phone is too narrow for more side by side. */
    const val MAX_TABLE_COLUMNS = 3

    private val DIVIDER = Regex("^\\|?\\s*:?-{2,}:?\\s*(\\|\\s*:?-{2,}:?\\s*)*\\|?$")

    /** `| a | b \| c |` → [a, b | c]: outer pipes optional, `\|` is a pipe inside a cell. */
    fun cells(line: String): List<String> {
        var t = line.trim()
        if (t.startsWith("|")) t = t.substring(1)
        if (t.endsWith("|") && !t.endsWith("\\|")) t = t.dropLast(1)
        val out = ArrayList<String>()
        val cur = StringBuilder()
        var i = 0
        while (i < t.length) {
            if (t[i] == '\\' && i + 1 < t.length && t[i + 1] == '|') { cur.append('|'); i += 2; continue }
            if (t[i] == '|') { out += cur.toString().trim(); cur.setLength(0) } else cur.append(t[i])
            i++
        }
        out += cur.toString().trim()
        return out
    }

    private fun isTableStart(lines: List<String>, i: Int): Boolean =
        i + 1 < lines.size && lines[i].contains('|') && DIVIDER.matches(lines[i + 1].trim()) && cells(lines[i]).size == cells(lines[i + 1]).size

    fun blocks(src: String): List<MdBlock> {
        val out = ArrayList<MdBlock>()
        val lines = src.replace("\r\n", "\n").split('\n')
        var i = 0
        val para = StringBuilder()
        fun flush() {
            if (para.isNotBlank()) out += MdBlock.Para(para.toString().trim())
            para.setLength(0)
        }
        while (i < lines.size) {
            val line = lines[i]
            val t = line.trimStart()
            when {
                t.startsWith("```") -> {
                    flush()
                    val lang = t.removePrefix("```").trim()
                    val code = StringBuilder()
                    i++
                    while (i < lines.size && !lines[i].trimStart().startsWith("```")) {
                        if (code.isNotEmpty()) code.append('\n')
                        code.append(lines[i])
                        i++
                    }
                    out += MdBlock.Code(code.toString(), lang)
                }
                isTableStart(lines, i) -> {
                    flush()
                    val header = cells(line)
                    val rows = ArrayList<List<String>>()
                    i += 2
                    while (i < lines.size && lines[i].contains('|') && lines[i].isNotBlank()) {
                        val c = cells(lines[i])
                        rows += List(header.size) { c.getOrElse(it) { "" } }
                        i++
                    }
                    i--
                    out += MdBlock.Table(header, rows)
                }
                t.startsWith("#") && t.trimStart('#').startsWith(" ") -> {
                    flush()
                    out += MdBlock.Heading(t.trimStart('#').trim(), t.takeWhile { it == '#' }.length)
                }
                t.startsWith("- ") || t.startsWith("* ") || t.startsWith("• ") -> {
                    flush()
                    out += MdBlock.Bullet(t.substring(2).trim(), "•")
                }
                Regex("^\\d{1,3}[.)] ").containsMatchIn(t) -> {
                    flush()
                    val n = t.takeWhile { it.isDigit() }
                    out += MdBlock.Bullet(t.substring(n.length + 2).trim(), "$n.")
                }
                t.isEmpty() -> flush()
                else -> {
                    if (para.isNotEmpty()) para.append('\n')
                    para.append(line)
                }
            }
            i++
        }
        flush()
        return out
    }

    /** **bold**, *italic*, `code`. Unclosed markers are left as typed. In right-to-left text, code, paths and amounts are isolated ([isolate]). */
    fun inline(raw: String, codeBg: androidx.compose.ui.graphics.Color, rtlLayout: Boolean = false): AnnotatedString = buildAnnotatedString {
        val iso = needsIsolation(raw, rtlLayout)
        spans(if (iso) isolate(raw, rtlLayout) else raw, iso, codeBg)
    }.let(::withLinks)

    /** The addresses in it can be tapped ([LinkText]); one inside a named link already is. */
    fun withLinks(s: AnnotatedString): AnnotatedString {
        val found = DRAWN_LINK.findAll(s.text).filter { s.getStringAnnotations(URL, it.range.first, it.range.last + 1).isEmpty() }.toList()
        if (found.isEmpty()) return s
        return AnnotatedString.Builder(s).apply {
            for (m in found) {
                addStyle(SpanStyle(textDecoration = TextDecoration.Underline), m.range.first, m.range.last + 1)
                addStringAnnotation(URL, m.value, m.range.first, m.range.last + 1)
            }
        }.toAnnotatedString()
    }

    /** Bold and italic may hold code: "**the folder `/root/work`**". */
    private fun AnnotatedString.Builder.spans(s: String, iso: Boolean, codeBg: androidx.compose.ui.graphics.Color) {
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '`') {
                val end = s.indexOf('`', i + 1)
                if (end > i) {
                    pushStyle(SpanStyle(fontFamily = VaraMono, background = codeBg, fontSize = 13.sp))
                    if (iso) append(LRI)
                    append(s.substring(i + 1, end))
                    if (iso) append(PDI)
                    pop()
                    i = end + 1
                    continue
                }
            }
            if (s.startsWith("**", i)) {
                val end = s.indexOf("**", i + 2)
                if (end > i + 2) {
                    pushStyle(SpanStyle(fontWeight = FontWeight.SemiBold))
                    spans(s.substring(i + 2, end), iso, codeBg)
                    pop()
                    i = end + 2
                    continue
                }
            }
            val named = if (c == '[') NAMED_LINK.matchAt(s, i) else null
            if (named != null) {
                pushStringAnnotation(URL, named.groupValues[2])
                pushStyle(SpanStyle(textDecoration = TextDecoration.Underline))
                append(named.groupValues[1])
                pop()
                pop()
                i = named.range.last + 1
                continue
            }
            if (c == '*' && i + 1 < s.length && s[i + 1] != ' ') {
                val end = s.indexOf('*', i + 1)
                if (end > i + 1) {
                    pushStyle(SpanStyle(fontStyle = FontStyle.Italic))
                    spans(s.substring(i + 1, end), iso, codeBg)
                    pop()
                    i = end + 1
                    continue
                }
            }
            append(c)
            i++
        }
    }
}

@Composable
fun Markdown(text: String, modifier: Modifier = Modifier, selectable: Boolean = true) {
    val blocks = remember(text) { Md.blocks(text) }
    val codeBg = Vara.colors.code
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val body = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp, lineHeight = 23.sp, textDirection = TextDirection.Content)
    val drawn: @Composable () -> Unit = {
        Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (b in blocks) when (b) {
                is MdBlock.Para -> LinkText(Md.inline(b.text, codeBg, rtl), style = body.copy(textDirection = Md.direction(b.text)), modifier = Modifier.fillMaxWidth())
                is MdBlock.Heading -> LinkText(Md.inline(b.text, codeBg, rtl), style = (if (b.level <= 1) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium).copy(textDirection = Md.direction(b.text)), modifier = Modifier.fillMaxWidth())
                is MdBlock.Bullet -> Row {
                    Text(b.marker, style = body, color = Vara.colors.muted, modifier = Modifier.width(if (b.marker.length > 1) 26.dp else 16.dp))
                    LinkText(Md.inline(b.text, codeBg, rtl), style = body.copy(textDirection = Md.direction(b.text)), modifier = Modifier.weight(1f))
                }
                is MdBlock.Code -> CodeBlock(b.text)
                is MdBlock.Table -> MdTable(b, body, codeBg, rtl)
            }
        }
    }
    if (selectable) SelectionContainer { drawn() } else drawn()
}

/**
 * A table follows the reading direction (in Arabic the first column is on the right). Up to three columns it is a
 * real grid; wider, each row becomes a card of "column: value" lines, so nothing is squeezed or cut on a phone.
 */
@Composable
fun MdTable(t: MdBlock.Table, body: androidx.compose.ui.text.TextStyle, codeBg: androidx.compose.ui.graphics.Color, rtl: Boolean = false) {
    val line = Vara.colors.muted.copy(alpha = 0.35f)
    val shape = MaterialTheme.shapes.small
    val small = body.copy(fontSize = 14.sp, lineHeight = 20.sp)
    if (t.header.size <= Md.MAX_TABLE_COLUMNS) {
        Column(Modifier.fillMaxWidth().border(1.dp, line, shape)) {
            Row(Modifier.fillMaxWidth().background(codeBg, shape)) {
                for (h in t.header) Text(Md.inline(h, codeBg, rtl), style = small.copy(fontWeight = FontWeight.SemiBold), modifier = Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 8.dp))
            }
            for (r in t.rows) {
                HorizontalDivider(color = line)
                Row(Modifier.fillMaxWidth()) {
                    for (c in r) Text(Md.inline(c, codeBg, rtl), style = small, modifier = Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 8.dp))
                }
            }
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (r in t.rows) {
                Column(Modifier.fillMaxWidth().border(1.dp, line, shape).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    t.header.forEachIndexed { k, h ->
                        if (r[k].isNotBlank()) Text(
                            buildAnnotatedString {
                                pushStyle(SpanStyle(color = Vara.colors.muted)); append(h); append(": "); pop()
                                append(Md.inline(r[k], codeBg, rtl || Md.hasRtl(h)))
                            },
                            style = small,
                        )
                    }
                }
            }
        }
    }
}

/** Text whose links open when tapped. A long press still belongs to whatever holds the text. */
@Composable
fun LinkText(text: AnnotatedString, style: TextStyle, modifier: Modifier = Modifier, color: Color = Color.Unspecified) {
    if (text.getStringAnnotations(Md.URL, 0, text.length).isEmpty()) return Text(text, style = style, color = color, modifier = modifier)
    val uri = LocalUriHandler.current
    var laid by remember(text) { mutableStateOf<TextLayoutResult?>(null) }
    Text(text, style = style, color = color, onTextLayout = { laid = it }, modifier = modifier.pointerInput(text) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            val up = waitForUpOrCancellation() ?: return@awaitEachGesture
            if (up.uptimeMillis - down.uptimeMillis >= viewConfiguration.longPressTimeoutMillis) return@awaitEachGesture
            val at = laid?.getOffsetForPosition(up.position) ?: return@awaitEachGesture
            val link = text.getStringAnnotations(Md.URL, at, at).firstOrNull() ?: return@awaitEachGesture
            up.consume()
            runCatching { uri.openUri(link.item) }
        }
    })
}

/**
 * Code reads left to right in every language and keeps its spacing. It scrolls sideways and starts at its first letter;
 * with [wrap] (what a command printed) long lines go on below, so nothing is cut off at either edge.
 */
@Composable
fun CodeBlock(text: String, modifier: Modifier = Modifier, wrap: Boolean = false) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Text(
            text,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, fontSize = 12.5.sp, lineHeight = 18.sp, textDirection = TextDirection.Ltr),
            softWrap = wrap,
            modifier = modifier
                .fillMaxWidth()
                .background(Vara.colors.code, MaterialTheme.shapes.small)
                .then(if (wrap) Modifier.verticalScroll(remember(text) { ScrollState(0) }) else Modifier.horizontalScroll(remember(text) { ScrollState(0) }))
                .padding(horizontal = 12.dp, vertical = 10.dp),
        )
    }
}
