import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { featureMap } from '../src/core/feature-map.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { makeSystemPort, SYSTEM_TOPICS } from '../src/core/systeminfo.js'
import { SELF_MANAGE_NOTE } from '../src/core/prompt.js'
import { McpHub } from '../src/mcp/hub.js'
import { varaSystemTool } from '../src/tools/system-tools.js'

const cfg = (over: Partial<VaraConfig> = {}): VaraConfig => ({ ...DEFAULT_CONFIG, ...over }) as VaraConfig
const row = (rows: ReturnType<typeof featureMap>, f: string) => rows.find((r) => r.feature === f)!

describe('the agent knows what VARA can do (vara_system topic "features")', () => {
  it('covers every feature people ask about, each with what it is, its state and where to change it', () => {
    const rows = featureMap(cfg(), { surface: 'pc-web', lang: 'en' })
    for (const f of ['memory', 'skills', 'mcp', 'modes', 'sub-agents', 'other chats', 'models and cost', 'web', 'verification', 'schedules', 'gateways', 'team', 'phone', 'updates']) {
      const r = row(rows, f)
      expect(r, f).toBeTruthy()
      expect(r.what.length, f).toBeGreaterThan(20)
      expect(r.state, f).toBeTruthy()
      expect(r.change, f).toBeTruthy()
    }
  })

  it('reports the live state: memory off has no tool; on, the memory tool and how writes are approved', () => {
    expect(row(featureMap(cfg(), undefined), 'memory')).toMatchObject({ state: 'off', agentTools: [] })
    const on = row(featureMap(cfg({ memory: { enabled: true, agentWrites: 'ask', maxTokens: 400 } }), undefined), 'memory')
    expect(on.state).toContain('agent writes: ask')
    expect(on.agentTools).toEqual(['memory'])
    const gw = row(featureMap(cfg({ gateway: { telegram: { enabled: true }, discord: { enabled: false }, slack: { enabled: false } } } as Partial<VaraConfig>), undefined), 'gateways')
    expect(gw.state).toBe('telegram on, discord off, slack off')
  })

  it("a guest's agent is told plainly that memory and other chats are not for it", () => {
    const rows = featureMap(cfg({ memory: { enabled: true, agentWrites: 'auto', maxTokens: 400 }, agent: { ...DEFAULT_CONFIG.agent, otherChats: 'all' } }), undefined, { guest: true })
    expect(row(rows, 'memory')).toMatchObject({ state: 'not available in a guest session', agentTools: [] })
    expect(row(rows, 'other chats').agentTools).toEqual([])
  })

  it("says where to change it on the person's own screen, in their language", () => {
    expect(row(featureMap(cfg(), { surface: 'pc-web', lang: 'ar' }), 'memory').change).toBe('الإعدادات ← الذاكرة')
    expect(row(featureMap(cfg(), { surface: 'tui', lang: 'en' }), 'memory').change).toBe('/memory')
    expect(row(featureMap(cfg(), { surface: 'android-app', lang: 'en' }), 'memory').change).toBe('Settings → your computer (or phone Linux) → Memory')
    expect(row(featureMap(cfg(), { surface: 'android-app', lang: 'en' }), 'gateways').change).toBe('Settings → your computer (or phone Linux) → Messaging apps')
  })

  it('is a vara_system topic, named in the tool and in the prompt', async () => {
    expect(SYSTEM_TOPICS).toContain('features')
    expect(varaSystemTool.description).toContain('features')
    expect(SELF_MANAGE_NOTE).toContain('topic "features"')
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'x', cwd: process.cwd(), auto: false }), DEFAULT_CONFIG)
    const port = makeSystemPort({ session, config: () => cfg(), apply: async () => {}, hub: new McpHub(), version: 't', secretNames: async () => [], keyState: async () => 'none', listSessions: async () => [], loadSession: async () => null })
    const out = JSON.parse(await port.inspect({ topic: 'features' }))
    expect(out.note).toMatch(/not from memory/)
    expect(out.features.map((f: { feature: string }) => f.feature)).toContain('skills')
  })
})
