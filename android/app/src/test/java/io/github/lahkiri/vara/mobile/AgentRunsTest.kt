package io.github.lahkiri.vara.mobile

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The sub-agents of a session, from the plan to the merged report. */
class AgentRunsTest {
    private val plan = """{"tasks":[{"id":"a","title":"Read the API","role":"Audit"},{"title":"Read the UI"}]}"""

    @Test fun theyAreShownAsPlannedThenAsTheyMove() {
        var run = AgentRuns.plan("c1", plan, live = true)
        assertEquals(listOf("a", "t2"), run.agents.map { it.id })
        assertEquals("Audit", run.agents[0].role)
        run = AgentRuns.event(run, JSONObject("""{"type":"subagent","id":"a","title":"Read the API","status":"running","steps":2,"detail":"grep"}"""), 1_000)
        assertEquals("running", run.agents[0].status)
        assertEquals(1_000L, run.agents[0].startedAt)
        assertFalse(run.agents[0].costReported)
        // A provider without prices: the cost was reported, and it is unknown. Never zero.
        run = AgentRuns.event(run, JSONObject("""{"type":"subagent","id":"a","status":"done","calls":3,"costUsd":null,"report":"Two routes"}"""), 5_000)
        assertNull(run.agents[0].costUsd)
        assertTrue(run.agents[0].costReported)
        assertEquals(5_000L, run.agents[0].endedAt)
        assertEquals("Read the API", run.agents[0].title)
    }

    @Test fun theReportFillsInWhatThePhoneDidNotSee() {
        val report = "## Swarm result: 1 done, 1 failed, 0 skipped · 9 model calls · cost ${'$'}0.12\n### a · Read the API [Audit] — DONE\nTwo routes\n### t2 · Read the UI — FAILED\nNo such folder"
        val run = AgentRuns.finish(AgentRuns.plan("c1", plan, live = true), "[OK] $report")
        assertFalse(run.live)
        assertEquals(listOf("done", "failed"), run.agents.map { it.status })
        assertEquals("No such folder", run.agents[1].report)
        assertEquals(0.12, run.costUsd!!, 1e-9)
        assertEquals(9, run.calls)
    }

    @Test fun aRefusedPlanSaysWhy() {
        val run = AgentRuns.finish(AgentRuns.plan("c1", plan, live = true), "[FAIL] Swarm plan rejected: tasks depend on each other in a circle")
        assertEquals("tasks depend on each other in a circle", run.rejected)
    }
}
