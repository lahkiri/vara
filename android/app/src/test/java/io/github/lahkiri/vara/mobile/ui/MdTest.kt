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
