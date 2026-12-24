package io.github.lahkiri.vara.mobile.ui

import org.json.JSONObject

/**
 * The conversation as a thread, the same reading as the browser's (ui/src/steps.ts) and the terminal's
 * (src/tui/steps.ts): reads in a row are one step, edits to one file in a row are one change, a test run says how
 * many passed, and a long finished run folds into one line. Pure, tested in StepsTest.
 */
object Steps {
    enum class Kind { READ, FIND, CHANGE, ADD, DELETE, RUN, WEB, PAGE, BROWSER, AGENTS, ASK, TOOL }

    data class Step(val key: String, val kind: Kind, val items: List<ChatItem.Tool>) {
        /** "running", "ok", "failed" or "denied". */
        val status: String get() = items.last().status
        val adds: Int get() = items.sumOf { it.adds }
        val dels: Int get() = items.sumOf { it.dels }
        val ms: Long get() = items.sumOf { it.ms ?: 0L }
        val output: String get() = items.filter { it.output.isNotEmpty() }.joinToString("\n\n") { it.output }
        val tests: Tests? get() = if (kind == Kind.RUN) testsIn(output) else null
    }

    sealed interface Shown {
        val key: String
        data class One(val item: ChatItem) : Shown { override val key get() = item.key }
        data class Row(val step: Step) : Shown { override val key get() = "s:" + step.key }
        /** Many finished steps as one line; what failed stays visible under it. */
        data class Folded(val steps: List<Step>) : Shown {
            override val key get() = "f:" + steps.first().key
            val count get() = steps.sumOf { it.items.size }
            val files get() = steps.filter { it.kind == Kind.CHANGE || it.kind == Kind.ADD || it.kind == Kind.DELETE }.map { it.items.first().summary }.distinct().size
            val failed get() = steps.filter { it.status == "failed" || it.status == "denied" }
        }
    }

    data class Tests(val passed: Int?, val failed: Int?)

    private val KIND = mapOf(
        "read_file" to Kind.READ, "list_files" to Kind.READ, "read_symbol" to Kind.READ, "list_dir" to Kind.READ, "git_status" to Kind.READ, "git_diff" to Kind.READ, "git_log" to Kind.READ, "repo_map" to Kind.READ,
        "grep" to Kind.FIND, "search_files" to Kind.FIND, "glob" to Kind.FIND, "session_search" to Kind.FIND,
        "edit_file" to Kind.CHANGE, "apply_patch" to Kind.CHANGE, "write_file" to Kind.ADD, "delete_file" to Kind.DELETE,
        "shell" to Kind.RUN, "process" to Kind.RUN, "preview" to Kind.RUN,
        "web_search" to Kind.WEB, "web_fetch" to Kind.PAGE, "browser" to Kind.BROWSER,
        "delegate" to Kind.AGENTS, "ask_user" to Kind.ASK,
    )

    /** Calls that keep the books: the thread says the same thing another way. */
    private val SILENT = setOf("todo", "escalate", "tool_output", "switch_mode", "complete")
    private const val FOLD_AT = 7

    fun kindOf(name: String): Kind = KIND[name] ?: Kind.TOOL

    /** What a test run says about itself: vitest, jest, node --test, pytest, go. Null when it says nothing clear. */
    fun testsIn(output: String): Tests? {
        val clean = output.replace(Regex("\u001b\\[[0-9;]*m"), "")
        fun last(vararg res: String): Int? {
            for (re in res) Regex(re, RegexOption.MULTILINE).findAll(clean).lastOrNull()?.let { return it.groupValues[1].toIntOrNull() }
            return null
        }
        val passed = last("^\\s*Tests\\b[^\\n]*?(\\d+) passed", "^(?:# |\u2139 )pass (\\d+)\\s*$", "(\\d+) passed\\b", "(\\d+) passing\\b")
        val failed = last("^\\s*Tests\\b[^\\n]*?(\\d+) failed", "^(?:# |\u2139 )fail (\\d+)\\s*$", "(\\d+) failed\\b", "(\\d+) failing\\b")
        return if (failed != null && failed > 0) Tests(null, failed) else if (passed != null) Tests(passed, null) else null
    }

    /** Lines added and removed, as the call itself says; (0, 0) for a call that changes no text. */
    fun lines(name: String, args: Any?): Pair<Int, Int> {
        val o = when (args) {
            is JSONObject -> args
            is String -> try { JSONObject(args) } catch (_: Exception) { null }
            else -> null
        } ?: return 0 to 0
        if (name == "write_file") return o.optString("content").trimEnd('\n').let { if (it.isEmpty()) 0 else it.count { c -> c == '\n' } + 1 } to 0
        if (name != "edit_file") return 0 to 0
        val x = o.optString("oldString").ifEmpty { o.optString("old") }.split("\n")
        val y = o.optString("newString").ifEmpty { o.optString("new") }.split("\n")
        var head = 0
        while (head < x.size && head < y.size && x[head] == y[head]) head++
        var tail = 0
        while (tail < x.size - head && tail < y.size - head && x[x.size - 1 - tail] == y[y.size - 1 - tail]) tail++
        return (y.size - head - tail) to (x.size - head - tail)
    }

    fun build(items: List<ChatItem>): List<Shown> {
        val rows = ArrayList<Shown>()
        for (it in items) {
            if (it !is ChatItem.Tool) { rows += Shown.One(it); continue }
            if (it.name in SILENT && it.status != "failed") continue
            val kind = kindOf(it.name)
            val prev = (rows.lastOrNull() as? Shown.Row)?.step
            val joins = prev != null && prev.kind == kind && prev.status == "ok" && it.status == "ok" &&
                (kind == Kind.READ || (kind == Kind.CHANGE && prev.items.first().summary == it.summary))
            if (joins) rows[rows.lastIndex] = Shown.Row(prev!!.copy(items = prev.items + it)) else rows += Shown.Row(Step(it.key, kind, listOf(it)))
        }
        val out = ArrayList<Shown>()
        var i = 0
        while (i < rows.size) {
            var end = i
            while (end < rows.size && rows[end] is Shown.Row) end++
            // The run in progress, and the last one before a question, stay open: they are what the person is reading.
            if (end - i >= FOLD_AT && end < rows.size) out += Shown.Folded(rows.subList(i, end).map { (it as Shown.Row).step }) else for (j in i until end) out += rows[j]
            if (end < rows.size) out += rows[end]
            i = end + 1
        }
        return out
    }

    /** "coupons.ts" out of a path; other details as they are. */
    fun name(path: String): String = path.trimEnd('/', '\\').substringAfterLast('/').substringAfterLast('\\').ifEmpty { path }

    /** 0.8s, 12s, 1m 48s; nothing for what took no time worth naming. */
    fun took(ms: Long): String = when {
        ms < 50 -> ""
        ms < 9_950 -> String.format(java.util.Locale.US, "%.1fs", ms / 1000.0)
        ms < 59_500 -> "${Math.round(ms / 1000.0)}s"
        ms < 3_600_000 -> "${ms / 60_000}m ${ms % 60_000 / 1000}s"
        else -> "${ms / 3_600_000}h ${ms % 3_600_000 / 60_000}m"
    }
}
