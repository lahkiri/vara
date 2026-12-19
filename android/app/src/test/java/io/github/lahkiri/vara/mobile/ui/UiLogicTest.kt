package io.github.lahkiri.vara.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UiLogicTest {
    @Test fun `typed amounts are read as dollars, nonsense is refused`() {
        assertEquals(3.0, parseAmount("3")!!, 0.0)
        assertEquals(0.75, parseAmount(" 0,75 ")!!, 0.0)
        assertEquals(2.5, parseAmount("$2.5")!!, 0.0)
        assertNull(parseAmount(""))
        assertNull(parseAmount("0"))
        assertNull(parseAmount("-1"))
        assertNull(parseAmount("abc"))
        assertNull(parseAmount("NaN"))
        assertNull(parseAmount("100000"))
    }

    @Test fun `long model ids are shown by their own name`() {
        assertEquals("deepseek-v4.1-flash-1214", shortModel("deepseek/deepseek-v4.1-flash-1214:free"))
        assertEquals("claude-haiku-5-5", shortModel("claude-haiku-5-5"))
    }
}
