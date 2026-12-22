package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.ui.AgentRow
import io.github.lahkiri.vara.mobile.ui.AgentRun
import org.json.JSONObject

/**
 * The sub-agents of a session, from what the host sends: the plan in a `delegate` call, a `subagent` event per change,
 * and the merged report at the end. The same reading as the browser's (ui/src/swarm-model.ts). What a host does not
 * report stays unknown here, never zero. Pure, tested in AgentRunsTest.
 */
object AgentRuns {
    private const val MAX_RUNS = 20
    private val HEAD = Regex("""^## Swarm result: \d+ done, \d+ failed, \d+ skipped · (\d+) model calls · (?:cost \$([\d.]+))?""")
    private val SECTION = Regex("""^### (\S+) · (.*) — (DONE|FAILED|SKIPPED)$""")

    /** A run as planned: the call's id and its tasks, all waiting. Ids default to t1, t2… as the engine gives them. */
    fun plan(key: String, args: Any?, live: Boolean): AgentRun {
        val o = args as? JSONObject ?: runCatching { JSONObject(args.toString()) }.getOrNull()
        val tasks = o?.optJSONArray("tasks")
        val rows = if (tasks == null) emptyList() else List(tasks.length()) { i ->
            val t = tasks.optJSONObject(i) ?: JSONObject()
            AgentRow(t.optString("id").trim().take(24).ifEmpty { "t${i + 1}" }, t.optString("title").ifBlank { "task ${i + 1}" }, role = t.optString("role").ifBlank { null })
        }
        return AgentRun(key, live, rows)
    }

    /** One `subagent` event: an agent started, moved on, or finished. A host may name an agent the plan did not. */
    fun event(run: AgentRun, e: JSONObject, now: Long): AgentRun {
        val id = e.optString("id")
        val status = e.optString("status")
        val old = run.agents.firstOrNull { it.id == id } ?: AgentRow(id, e.optString("title"))
        val over = status == "done" || status == "failed" || status == "skipped"
        val next = old.copy(
            title = e.optString("title").ifBlank { old.title },
            role = e.optString("role").ifBlank { null } ?: old.role,
            status = status.ifBlank { old.status },
            detail = e.optString("detail").ifBlank { null } ?: old.detail,
            steps = if (e.has("steps")) e.optInt("steps") else old.steps,
            calls = if (e.has("calls")) e.optInt("calls") else old.calls,
            costUsd = if (e.has("costUsd") && !e.isNull("costUsd")) e.optDouble("costUsd") else old.costUsd,
            costReported = old.costReported || e.has("costUsd"),
            report = e.optString("report").ifBlank { null } ?: old.report,
            cancelled = old.cancelled || e.optBoolean("cancelled"),
            startedAt = old.startedAt ?: if (status == "running") now else null,
            endedAt = if (over) old.endedAt ?: now else null,
        )
        return run.copy(agents = if (run.agents.any { it.id == id }) run.agents.map { if (it.id == id) next else it } else run.agents + next)
    }

    /** The run is over: the merged report fills in what the events did not say. */
    fun finish(run: AgentRun, output: String): AgentRun {
        val text = output.removePrefix("[OK]").removePrefix("[FAIL]").trimStart()
        if (text.startsWith("Swarm plan rejected:")) return run.copy(live = false, rejected = text.removePrefix("Swarm plan rejected:").trim().ifEmpty { text })
        val head = HEAD.find(text) ?: return run.copy(live = false, agents = run.agents.map { if (it.status == "running" || it.status == "waiting") it.copy(status = "failed") else it })
        var agents = run.agents
        for (part in text.split(Regex("""\n(?=### )""")).drop(1)) {
            val m = SECTION.find(part.substringBefore('\n')) ?: continue
            val (id, title, status) = m.destructured
            val report = part.substringAfter('\n', "").substringBefore("\n\nSub-agents that edit files have finished:").trim()
            val old = agents.firstOrNull { it.id == id } ?: AgentRow(id, title).also { agents = agents + it }
            agents = agents.map { if (it.id == id) old.copy(status = status.lowercase(), report = report.ifEmpty { old.report }) else it }
        }
        return run.copy(live = false, agents = agents, calls = head.groupValues[1].toIntOrNull(), costUsd = head.groupValues[2].toDoubleOrNull())
    }

    /** Newest last; a very long session keeps the latest ones. */
    fun add(runs: List<AgentRun>, run: AgentRun): List<AgentRun> = (runs + run).takeLast(MAX_RUNS)
}
