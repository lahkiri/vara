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

    @Test fun `a paragraph starts from the side of its language, not of its first letter`() {
        val rtl = androidx.compose.ui.text.style.TextDirection.Rtl
        val ltr = androidx.compose.ui.text.style.TextDirection.Ltr
        assertEquals(rtl, Md.direction("`README.md:1` \u2014 \u00abVARA \u2014 \u0641\u064a\u062f\u064a\u0648 \u062a\u0639\u0631\u064a\u0641\u064a 5 \u062b\u0648\u0627\u0646\u064d\u00bb"))
        assertEquals(rtl, Md.direction("package.json:13 \u0647\u0648 \u0627\u0644\u0627\u0639\u062a\u0645\u0627\u062f \u0627\u0644\u0648\u062d\u064a\u062f"))
        assertEquals(ltr, Md.direction("The word \u0633\u0644\u0627\u0645 means peace in Arabic"))
        assertEquals(ltr, Md.direction("Run `npm test` again"))
    }

    @Test fun `an address can be tapped, without the mark after it, in Arabic too`() {
        fun links(s: String) = Md.inline(s, androidx.compose.ui.graphics.Color.Gray).let { t -> t.getStringAnnotations(Md.URL, 0, t.length).map { it.item to t.text.substring(it.start, it.end) } }
        assertEquals(listOf("https://rentry.co/owp" to "https://rentry.co/owp"), links("\u0627\u0644\u0631\u0627\u0628\u0637: https://rentry.co/owp."))
        assertEquals(listOf("https://a.dev/x?y=1" to "https://a.dev/x?y=1"), links("See https://a.dev/x?y=1, then stop"))
        assertEquals(listOf("https://a.dev/x" to "the page"), links("Open [the page](https://a.dev/x) now"))
        assertEquals(listOf("https://a.dev/x" to "\u0627\u0644\u0635\u0641\u062d\u0629"), links("\u0627\u0641\u062a\u062d [\u0627\u0644\u0635\u0641\u062d\u0629](https://a.dev/x) \u0627\u0644\u0622\u0646"))
        assertTrue(links("no address in src/app.ts").isEmpty())
    }

    @Test fun `bold holds code`() {
        val t = Md.inline("**the folder `/root/work`** is new", androidx.compose.ui.graphics.Color.Gray)
        assertEquals("the folder /root/work is new", t.text)
    }
}
