package io.github.lahkiri.vara.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UiLogicTest {
    @Test fun `token counts are short and never rounded to zero`() {
        assertEquals("950", tokenCount(950))
        assertEquals("1.0k", tokenCount(1_000))
        assertEquals("9.9k", tokenCount(9_940))
        assertEquals("12k", tokenCount(12_340))
        assertEquals("2.5M", tokenCount(2_500_000))
    }

    @Test fun `a host's usage gives tokens only when it reports them`() {
        assertEquals(1_500L, io.github.lahkiri.vara.mobile.usageTokens(org.json.JSONObject("""{"inputTokens":1200,"outputTokens":300,"costUsd":null}""")))
        assertEquals(40L, io.github.lahkiri.vara.mobile.usageTokens(org.json.JSONObject("""{"inputTokens":null,"outputTokens":40}""")))
        assertNull(io.github.lahkiri.vara.mobile.usageTokens(org.json.JSONObject("""{"inputTokens":null,"outputTokens":null,"costUsd":null}""")))
        assertNull(io.github.lahkiri.vara.mobile.usageTokens(org.json.JSONObject("""{"costUsd":0.2}""")))
    }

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
