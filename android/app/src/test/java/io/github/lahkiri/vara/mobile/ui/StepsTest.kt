package io.github.lahkiri.vara.mobile.ui

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The thread reads the same way on the phone, in the browser (tests/ui-steps.test.ts) and in the terminal (tests/tui-design.test.tsx). */
class StepsTest {
    private fun tool(key: String, name: String, summary: String, status: String = "ok", output: String = "", adds: Int = 0, dels: Int = 0) =
        ChatItem.Tool(key, name, summary, status, output, adds, dels)

    @Test fun `reads in a row are one step, and so are edits to one file`() {
        val rows = Steps.build(listOf(
            tool("1", "read_file", "src/a.ts"), tool("2", "read_file", "src/b.ts"),
            tool("3", "edit_file", "src/a.ts", adds = 2, dels = 1), tool("4", "edit_file", "src/a.ts", adds = 1, dels = 1), tool("5", "edit_file", "src/b.ts", adds = 1),
            tool("6", "todo", ""),
        )).map { (it as Steps.Shown.Row).step }
        assertEquals(listOf(2, 2, 1), rows.map { it.items.size })
        assertEquals(3 to 2, rows[1].adds to rows[1].dels)
        assertEquals(rows.map { it.key }.toSet().size, rows.size)
    }

    @Test fun `a long finished run folds into one line, and what failed stays out of the fold`() {
        val many = (1..8).map { tool("t$it", if (it % 2 == 0) "shell" else "edit_file", "f$it", if (it == 4) "failed" else "ok") }
        val done = Steps.build(many + ChatItem.Assistant("a", "Done"))
        val fold = done[0] as Steps.Shown.Folded
        assertEquals(8, fold.count)
        assertEquals(4, fold.files)
        assertEquals(listOf("f4"), fold.failed.map { it.items.first().summary })
        assertTrue("the run in progress stays open", Steps.build(many).all { it is Steps.Shown.Row })
    }

    @Test fun `searching, reading a page and driving the browser are three different things`() {
        assertEquals(listOf(Steps.Kind.WEB, Steps.Kind.PAGE, Steps.Kind.BROWSER), listOf("web_search", "web_fetch", "browser").map(Steps::kindOf))
    }

    @Test fun `a test run says how many passed or failed`() {
        assertEquals(Steps.Tests(45, null), Steps.testsIn("Test Files  3 passed (3)\n     Tests  45 passed (45)"))
        assertEquals(Steps.Tests(null, 3), Steps.testsIn("# pass 1\n# fail 3"))
        assertNull(Steps.testsIn("added 1 package"))
    }

    @Test fun `lines are counted from the call, without the lines that only find the place`() {
        assertEquals(2 to 1, Steps.lines("edit_file", JSONObject().put("oldString", "same\nold\nend").put("newString", "same\nnew\nmore\nend")))
        assertEquals(3 to 0, Steps.lines("write_file", JSONObject().put("content", "a\nb\nc\n").toString()))
        assertEquals(0 to 0, Steps.lines("shell", """{"command":"ls"}"""))
    }

    @Test fun `times are short`() {
        assertEquals(listOf("", "0.8s", "12s", "1m 48s", "1h 2m"), listOf(10L, 800L, 12_000L, 108_000L, 3_720_000L).map(Steps::took))
    }

    @Test fun `a question comes with its choices`() {
        assertEquals("Which one?" to listOf("v2", "v3, newer"), splitQuestion("Which one?\nOptions:\n- v2\n- v3, newer"))
        assertEquals("Just tell me" to emptyList<String>(), splitQuestion("Just tell me"))
    }

    @Test fun `sessions are named by their first sentence and grouped by what needs you`() {
        assertEquals("Tax is charged twice with a coupon", nameOf("Tax is charged twice with a coupon. Fix it."))
        assertEquals("Why is the cart slow?", nameOf("Why is the cart slow? Look at Safari."))
        fun s(key: String, at: String, needs: Boolean = false) = SessionItem(key, Place.COMPUTER, key, "completed", null, false, at, needsYou = needs)
        val g = homeGroups(listOf(s("a", "2026-12-22T10:00:00Z"), s("b", "2026-12-20T10:00:00Z"), s("c", "2026-12-01T10:00:00Z", true)), "2026-12-22")
        assertEquals(listOf(HomeGroup.NEEDS, HomeGroup.TODAY, HomeGroup.EARLIER), g.map { it.first })
    }

    @Test fun `the proof and the changes are read from the host's own words`() {
        val v = ProofView.of(JSONObject("""{"proven":1,"total":2,"points":[
            {"n":1,"text":"Tax is charged once","proven":true,"files":["src/a.ts"],"check":{"state":"passed","command":"npm test","failedBefore":true}},
            {"n":2,"text":"A test covers it","proven":false,"files":[]}],"notChecked":["Two regions"],"outside":[{"what":"The minimum","files":["b.ts"]}],
            "example":{"title":"A cart","before":"$125","after":"$106"}}"""))!!
        assertEquals(listOf(true, false), v.points.map { it.proven })
        assertTrue(v.points[0].failedBefore)
        assertNull(v.points[1].check)
        assertEquals("$106", v.after)
        assertNull("nothing had to be proven", ProofView.of(JSONObject("""{"proven":0,"total":0,"points":[]}""")))

        val f = ChangedFile.list(JSONObject("""{"files":[{"path":"src/a.ts","status":"modified","adds":1,"dels":1,"tail":2,"hunks":[{"skipped":3,"lines":[
            {"t":"-","a":4,"s":"return addTax(net)"},{"t":"+","b":4,"s":"return taxOnce(net)"}]}]}]}""")).single()
        assertEquals(listOf('~', '-', '+', '~'), f.rows.map { it.t })
        assertEquals(f.rows[2], partner(f.rows, 1))
        assertEquals("addTax", f.rows[1].text.substring(changedPart(f.rows[1].text, f.rows[2].text)!!))
    }
}
