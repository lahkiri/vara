package io.github.lahkiri.vara.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MdTest {
    @Test fun `a pipe table is a table, not raw pipes`() {
        val b = Md.blocks("Here:\n\n| الملف | الحالة |\n| --- | :---: |\n| `src/app.ts` | تم |\n| README.md | بقي |\n\nDone.")
        assertEquals(3, b.size)
        val t = b[1] as MdBlock.Table
        assertEquals(listOf("الملف", "الحالة"), t.header)
        assertEquals(listOf(listOf("`src/app.ts`", "تم"), listOf("README.md", "بقي")), t.rows)
        assertTrue(b.none { it is MdBlock.Para && it.text.contains("---") })
    }

    @Test fun `outer pipes are optional, an escaped pipe stays in its cell, rows are padded or cut`() {
        val t = Md.blocks("a | b\n--|--\nx \\| y | z\n| only\n1 | 2 | 3")[0] as MdBlock.Table
        assertEquals(listOf("a", "b"), t.header)
        assertEquals(listOf(listOf("x | y", "z"), listOf("only", ""), listOf("1", "2")), t.rows)
    }

    @Test fun `pipes without a divider line stay text`() {
        val b = Md.blocks("use a | b here\nand c | d")
        assertEquals(1, b.size)
        assertTrue(b[0] is MdBlock.Para)
    }

    @Test fun `a table ends at the first line without a pipe`() {
        val b = Md.blocks("|k|v|\n|---|---|\n|a|1|\nafter")
        assertEquals(listOf(listOf("a", "1")), (b[0] as MdBlock.Table).rows)
        assertEquals(MdBlock.Para("after"), b[1])
    }
}

class BidiTest {
    private val L = Md.LRI
    private val P = Md.PDI

    @Test fun `paths, links and amounts in Arabic each read as one left-to-right unit, punctuation outside`() {
        assertEquals("عدّل ${L}src/app.ts$P ثم README.md.", Md.isolate("عدّل src/app.ts ثم README.md."))
        assertEquals("الرابط ${L}https://example.com/a?b=1$P، والتكلفة ${L}\$0.02$P", Md.isolate("الرابط https://example.com/a?b=1، والتكلفة \$0.02"))
        assertEquals("الإصدار ${L}0.8.1$P جاهز", Md.isolate("الإصدار 0.8.1 جاهز"))
        // Seen on a phone: "Redmi A5" read "A5 Redmi" when only its second word was isolated.
        assertEquals("قياس الأداء على ${L}Redmi A5$P اليوم", Md.isolate("قياس الأداء على Redmi A5 اليوم"))
    }

    @Test fun `English text is never touched, so a copied command carries no invisible characters`() {
        val s = "Run `npm test` in src/app then open https://x.dev for \$0.02"
        assertEquals(s, Md.isolate(s))
        assertEquals(s.replace("`", ""), Md.inline(s, androidx.compose.ui.graphics.Color.Black, rtlLayout = true).text)
    }

    @Test fun `plain Arabic words and parentheses are left alone, code spans are not isolated twice`() {
        assertEquals("مرحبا (عالم)", Md.isolate("مرحبا (عالم)"))
        assertEquals("شغّل `npm run build` الآن", Md.isolate("شغّل `npm run build` الآن"))
        assertEquals("شغّل ${L}npm run build$P الآن", Md.inline("شغّل `npm run build` الآن", androidx.compose.ui.graphics.Color.Black).text)
    }

    @Test fun `a lone amount drawn right to left is isolated, but not in a left-to-right layout`() {
        assertEquals("${L}\$0.02$P", Md.inline("\$0.02", androidx.compose.ui.graphics.Color.Black, rtlLayout = true).text)
        assertEquals("\$0.02", Md.inline("\$0.02", androidx.compose.ui.graphics.Color.Black).text)
    }
}
