package io.github.lahkiri.vara.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
    @Test fun `skill and MCP names follow the host's rules`() {
        assertTrue(skillNameValid("release-notes"))
        assertTrue(skillNameValid("a1_b"))
        assertFalse(skillNameValid("Release"))
        assertFalse(skillNameValid("-x"))
        assertFalse(skillNameValid("a".repeat(41)))
        assertTrue(mcpNameValid("Docs-2"))
        assertFalse(mcpNameValid("docs.example"))
        assertFalse(mcpNameValid("a".repeat(32)))
    }

    @Test fun `moving an MCP server to another host is noticed, a path change is not`() {
        val srv = io.github.lahkiri.vara.mobile.HostMcpServer(
            "docs", "ready", 1, "", false, "key", "Authorization", true, "remote",
            "https://docs.example/mcp", emptyList(), false,
        )
        assertTrue(movingHost(srv, "https://other.example/mcp"))
        assertFalse(movingHost(srv, "https://docs.example/other"))
        assertFalse(movingHost(srv.copy(auth = "none"), "https://other.example/mcp"))
        assertFalse(movingHost(srv.copy(kind = "local", target = "npx server"), "npx other"))
        assertFalse(movingHost(srv, "not a url"))
    }

    @Test fun `the waiting counter counts up in minutes and hours`() {
        assertEquals("0:00", formatWait(0))
        assertEquals("0:42", formatWait(42_000))
        assertEquals("2:05", formatWait(125_000))
        assertEquals("1:02:05", formatWait(3_725_000))
    }

    @Test fun `a card rule must cover the action as edited`() {
        val ap = Approval("a1", "Run a shell command", "npm test", null, "shell", editable = true, editValue = "npm test", rulePattern = "npm test")
        fun d(kind: String, pattern: String, edited: String? = null) =
            ApprovalDecision(scope = "session", duration = "day", ruleKind = kind, rulePattern = pattern, editedDetail = edited)
        assertTrue(ruleCovers(ap, d("exact", "npm test")))
        assertFalse(ruleCovers(ap, d("exact", "npm test", "npm run build")))
        assertTrue(ruleCovers(ap, d("prefix", "npm test", "npm test --watch")))
        assertFalse(ruleCovers(ap, d("prefix", "npm test", "npm testify")))
        assertTrue(ruleCovers(ap, d("action", "shell", "anything")))
    }

    @Test fun `what a program prints can be read in both themes`() {
        for (theme in listOf(TermColors.DARK, TermColors.LIGHT)) {
            for (ground in listOf(theme.ground, theme.text) + theme.named.toList()) for (c in theme.named.toList() + theme.text)
                if (c != ground) assertTrue(TermColors.contrast(theme.legible(c, ground), ground) >= TermColors.READABLE)
            assertEquals("text hidden on purpose stays hidden", theme.named[1], theme.legible(theme.named[1], theme.named[1]))
            assertEquals("a colour that can be read is left as it is", theme.named[2], theme.legible(theme.named[2], theme.ground))
        }
    }
}
