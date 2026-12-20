package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The parts of Markdown a model's answer actually uses: paragraphs, headings, lists, inline code/bold/italic and code blocks. */
sealed interface MdBlock {
    data class Para(val text: String) : MdBlock
    data class Heading(val text: String, val level: Int) : MdBlock
    data class Bullet(val text: String, val marker: String) : MdBlock
    data class Code(val text: String, val lang: String) : MdBlock
}

object Md {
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

    /** **bold**, *italic*, `code`. Unclosed markers are left as typed. */
    fun inline(s: String, codeBg: androidx.compose.ui.graphics.Color): AnnotatedString = buildAnnotatedString {
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '`') {
                val end = s.indexOf('`', i + 1)
                if (end > i) {
                    pushStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBg, fontSize = 13.sp))
                    append(s.substring(i + 1, end))
                    pop()
                    i = end + 1
                    continue
                }
            }
            if (s.startsWith("**", i)) {
                val end = s.indexOf("**", i + 2)
                if (end > i + 2) {
                    pushStyle(SpanStyle(fontWeight = FontWeight.SemiBold))
                    append(s.substring(i + 2, end))
                    pop()
                    i = end + 2
                    continue
                }
            }
            if (c == '*' && i + 1 < s.length && s[i + 1] != ' ') {
                val end = s.indexOf('*', i + 1)
                if (end > i + 1) {
                    pushStyle(SpanStyle(fontStyle = FontStyle.Italic))
                    append(s.substring(i + 1, end))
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
fun Markdown(text: String, modifier: Modifier = Modifier) {
    val blocks = remember(text) { Md.blocks(text) }
    val codeBg = Vara.colors.code
    val body = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp, lineHeight = 23.sp, textDirection = TextDirection.Content)
    SelectionContainer {
        Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (b in blocks) when (b) {
                is MdBlock.Para -> Text(Md.inline(b.text, codeBg), style = body)
                is MdBlock.Heading -> Text(Md.inline(b.text, codeBg), style = (if (b.level <= 1) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium).copy(textDirection = TextDirection.Content))
                is MdBlock.Bullet -> Row {
                    Text(b.marker, style = body, color = Vara.colors.muted, modifier = Modifier.width(if (b.marker.length > 1) 26.dp else 16.dp))
                    Text(Md.inline(b.text, codeBg), style = body)
                }
                is MdBlock.Code -> CodeBlock(b.text)
            }
        }
    }
}

/** Code reads left to right in every language, scrolls sideways instead of wrapping, and keeps its spacing. */
@Composable
fun CodeBlock(text: String, modifier: Modifier = Modifier) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Text(
            text,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace, fontSize = 12.5.sp, lineHeight = 18.sp, textDirection = TextDirection.Ltr),
            softWrap = false,
            modifier = modifier
                .fillMaxWidth()
                .background(Vara.colors.code, MaterialTheme.shapes.small)
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp, vertical = 10.dp),
        )
    }
}
