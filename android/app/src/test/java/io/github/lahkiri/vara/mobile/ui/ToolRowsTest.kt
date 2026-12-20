package io.github.lahkiri.vara.mobile.ui

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolRowsTest {
    @Test fun `steps have human titles in both languages, an MCP tool by its own name`() {
        assertEquals("Read file", ToolRows.title("read_file", ar = false))
        assertEquals("قراءة ملف", ToolRows.title("read_file", ar = true))
        assertEquals("إعدادات VARA", ToolRows.title("vara_system", ar = true))
        assertEquals("search docs", ToolRows.title("docs__search_docs", ar = false))
    }

    @Test fun `the detail is the path, command or topic, never raw JSON`() {
        assertEquals("src/app.ts", ToolRows.detail("read_file", JSONObject("""{"path":"src/app.ts","limit":40}""")))
        assertEquals("npm test", ToolRows.detail("shell", """{"command":"npm   test"}"""))
        assertEquals("overview", ToolRows.detail("vara_system", """{"topic":"overview"}"""))
        assertEquals("session abc123", ToolRows.detail("vara_system", """{"topic":"session","id":"abc123","section":"summary"}"""))
        val odd = ToolRows.detail("docs__lookup", """{"filters":{"a":1},"lang":"ar"}""")
        assertEquals("ar", odd)
        assertFalse(ToolRows.detail("x", """{"filters":{"a":1},"n":3}""").contains("{"))
        assertEquals("", ToolRows.detail("x", """{"n":3}"""))
        assertEquals("plain summary", ToolRows.detail("x", "plain summary"))
    }

    @Test fun `two or more steps in a row fold into one group, a single step stays alone`() {
        val u = ChatItem.User("u", "hi")
        val t1 = ChatItem.Tool("t1", "read_file", "a", "ok")
        val t2 = ChatItem.Tool("t2", "shell", "npm test", "failed")
        val t3 = ChatItem.Tool("t3", "edit_file", "a", "running")
        val a = ChatItem.Assistant("a", "done")
        val t4 = ChatItem.Tool("t4", "grep", "x", "ok")
        val g = ToolRows.group(listOf(u, t1, t2, t3, a, t4))
        assertEquals(4, g.size)
        val steps = g[1] as ToolRows.Shown.Steps
        assertEquals(listOf(t1, t2, t3), steps.tools)
        assertEquals(listOf(t2), steps.failed)
        assertTrue(steps.running)
        assertEquals(ToolRows.Shown.One(t4), g[3])
        assertEquals(g.map { it.key }.toSet().size, g.size)
    }
}
