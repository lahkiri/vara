import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { hostedLock } from '../src/config/hosted.js'
import { browserOn, type Feature } from '../src/server/features.js'

const off = new Set<Feature>(['expert'])
const env = { VARA_CAP_TASK_CALLS: '80', VARA_CAP_TASK_TURNS: '40', VARA_CAP_TASK_MINUTES: '30' }
const base: VaraConfig = { ...DEFAULT_CONFIG, mcp: { ...DEFAULT_CONFIG.mcp, servers: { 'host-panel': { command: 'node', args: ['x'], env: {}, secretEnv: [], headers: {}, enabled: true } } } }

describe('hostedLock', () => {
  it('changes nothing when expert controls are on', () => {
    const next = { ...base, allowPublish: true }
    expect(hostedLock(base, next, new Set(), env)).toBe(next)
  })

  it('keeps the operator settings whatever the change asks', () => {
    const next: VaraConfig = {
      ...base,
      allowPublish: true,
      mcp: { ...base.mcp, servers: {} },
      agent: { ...base.agent, browser: true, desktop: true, cheapModel: 'other', defaultMode: 'plan', webSearch: { ...base.agent.webSearch, enabled: false } },
      swarm: { ...base.swarm, maxTasks: 4 },
      budgets: { ...base.budgets, goal: { maxTurns: 9999, maxDurationMs: 1, maxModelCalls: 9999 } },
    }
    const r = hostedLock(base, next, off, env)
    expect(r.allowPublish).toBe(base.allowPublish)
    expect(Object.keys(r.mcp.servers)).toEqual(['host-panel'])
    expect(r.agent.browser).toBe(base.agent.browser)
    expect(r.agent.desktop).toBe(false)
    expect(r.agent.cheapModel).toBe(base.agent.cheapModel)
    expect(r.swarm).toEqual(base.swarm)
    expect(r.budgets.goal).toEqual(base.budgets.goal)
    // what the customer owns goes through
    expect(r.agent.defaultMode).toBe('plan')
    expect(r.agent.webSearch.enabled).toBe(false)
  })

  it('a hosted customer cannot switch off the yes before risky commands', () => {
    const r = hostedLock(base, { ...base, agent: { ...base.agent, shellApproval: 'off' } }, off, env)
    expect(r.agent.shellApproval).toBe('risky')
  })

  it('lets a task limit go down but never above the ceiling', () => {
    const up = hostedLock(base, { ...base, budgets: { ...base.budgets, task: { maxModelCalls: 5000, maxTurns: 5000, maxDurationMs: 999 * 60_000 } } }, off, env)
    expect(up.budgets.task).toEqual({ maxModelCalls: 80, maxTurns: 40, maxDurationMs: 30 * 60_000 })
    const down = hostedLock(base, { ...base, budgets: { ...base.budgets, task: { maxModelCalls: 20, maxTurns: 10, maxDurationMs: 5 * 60_000 } } }, off, env)
    expect(down.budgets.task).toEqual({ maxModelCalls: 20, maxTurns: 10, maxDurationMs: 5 * 60_000 })
    const bad = hostedLock(base, { ...base, budgets: { ...base.budgets, task: { maxModelCalls: -1, maxTurns: Number.NaN, maxDurationMs: 0 } } }, off, env)
    expect(bad.budgets.task).toEqual({ maxModelCalls: 80, maxTurns: 40, maxDurationMs: 30 * 60_000 })
    // 0 means "no limit" elsewhere; on a hosted plan it can only mean the operator's ceiling
    const off0 = hostedLock(base, { ...base, budgets: { ...base.budgets, task: { maxModelCalls: 0, maxTurns: 0, maxDurationMs: 0 } } }, off, env)
    expect(off0.budgets.task).toEqual({ maxModelCalls: 80, maxTurns: 40, maxDurationMs: 30 * 60_000 })
  })
})
