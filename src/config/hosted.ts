import type { VaraConfig } from './config.js'
import { disabledFeatures, type Feature } from '../server/features.js'

/**
 * The hosted lock. On a host whose operator turned the expert controls off (`VARA_DISABLE=expert`), the operator owns
 * every setting that changes what the host costs or reaches: the model and providers, MCP servers, outside agents, routing, swarm and
 * goal limits, schedules, publishing, the browser and desktop tools, updates. A change to any of them, from the web
 * interface, the API or the agent changing itself, is quietly put back to what the host already had. What stays with
 * the customer: the language and look, memory, skills, web search, the default mode, and the limits of one task, which
 * they may lower but never raise past the operator's ceiling (`VARA_CAP_TASK_CALLS`, `_TURNS`, `_MINUTES`).
 * The ceiling that really protects a plan is outside this process (the operator's metering proxy); this keeps the
 * interface honest and stops the agent from undoing the operator's choices.
 */
export function hostedLock(prev: VaraConfig, next: VaraConfig, disabled: ReadonlySet<Feature> = disabledFeatures(), env: NodeJS.ProcessEnv = process.env): VaraConfig {
  if (!disabled.has('expert')) return next
  const caps = taskCaps(env)
  const task = next.budgets.task
  return {
    ...next,
    provider: prev.provider,
    providers: prev.providers,
    context: prev.context,
    defaultVerifyCommand: prev.defaultVerifyCommand,
    allowPublish: prev.allowPublish,
    routing: prev.routing,
    limits: prev.limits,
    mcp: prev.mcp,
    outside: prev.outside,
    swarm: prev.swarm,
    modes: prev.modes,
    updates: prev.updates,
    schedule: prev.schedule,
    gateway: prev.gateway,
    agent: { ...prev.agent, defaultMode: next.agent.defaultMode, webSearch: { ...prev.agent.webSearch, enabled: next.agent.webSearch.enabled, fetch: next.agent.webSearch.fetch } },
    budgets: {
      goal: prev.budgets.goal,
      task: {
        maxModelCalls: clamp(task.maxModelCalls, caps.calls),
        maxTurns: clamp(task.maxTurns, caps.turns),
        maxDurationMs: clamp(task.maxDurationMs, caps.minutes * 60_000),
      },
    },
  }
}

/** The operator's ceiling for one task. Unset or invalid: the built-in defaults. */
export function taskCaps(env: NodeJS.ProcessEnv = process.env): { calls: number; turns: number; minutes: number } {
  const n = (name: string, fallback: number): number => {
    const v = Number(env[name])
    return Number.isInteger(v) && v > 0 ? v : fallback
  }
  return { calls: n('VARA_CAP_TASK_CALLS', 300), turns: n('VARA_CAP_TASK_TURNS', 60), minutes: n('VARA_CAP_TASK_MINUTES', 60) }
}

const clamp = (v: number, max: number): number => (Number.isFinite(v) && v >= 1 ? Math.min(Math.round(v), max) : max)
