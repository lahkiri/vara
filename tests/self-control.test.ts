import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Browsers } from '../src/browser/chats.js'
import { ConfigSchema, DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { hostDir } from '../src/config/paths.js'
import { phoneApp } from '../src/core/phone-app.js'
import { SETTING_NAMES, settingCard } from '../src/core/setting-cards.js'
import { listChanges } from '../src/core/self-changes.js'
import { AGENT_SETTINGS, onlyByHand } from '../src/core/systeminfo.js'
import { createWorkspace } from '../src/core/workspaces.js'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { addJob, removeJob } from '../src/schedule/store.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'

/** VARA knows every setting it has, says how things stand now, and changes what it may on a card a person understands. */
class Script implements Provider {
  id = 'openai' as const
  sent: ProviderRequest[] = []
  steps: Array<{ name: string; args: unknown } | string> = []
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.sent.push(structuredClone({ ...req, signal: undefined }))
    const s = this.steps.shift() ?? 'ok'
    if (typeof s === 'string') yield { type: 'text', delta: s }
    yield { type: 'done', result: { content: typeof s === 'string' ? s : 'As you asked.', toolCalls: typeof s === 'string' ? [] : [{ id: `c${this.sent.length}`, name: s.name, arguments: JSON.stringify(s.args) }] } }
  }
}
let cfg: VaraConfig = structuredClone(DEFAULT_CONFIG)
const model = new Script()
const cwd = mkdtempSync(join(tmpdir(), 'vara-control-'))
let host: VaraHost, server: RunningServer
const token = newOwnerToken()
beforeAll(async () => {
  host = new VaraHost({ config: () => cfg, provider: () => model, hub: new McpHub(), access: new AccessStore(join(cwd, '.a')), cwd, browsers: new Browsers(async () => { throw new Error('none here') }), applyConfig: async (c) => (cfg = c) })
  server = await startServer({ host, ownerToken: token, port: 0 })
})
afterAll(async () => {
  await server.close()
  await host.closeAll()
  rmSync(cwd, { recursive: true, force: true })
})
const call = async (method: string, path: string, body?: unknown, lang = 'en') =>
  (await fetch(`http://127.0.0.1:${server.port}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'x-vara-client': `pc-web; v=1; lang=${lang}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>
const lastTool = (): string => String(model.sent.at(-1)!.messages.filter((m) => m.role === 'tool').at(-1)?.content ?? '')

/** The agent uses one of the two tools; the person answers its card. Gives back the card (null: none came) and what the agent was told. */
async function agent(name: string, args: unknown, yes: boolean, lang = 'en'): Promise<{ card: any; told: string }> {
  model.steps = [{ name, args }, 'Done.']
  const { id } = await call('POST', '/api/sessions', { message: 'change it', kind: 'task', mode: 'build' }, lang)
  let card: any = null
  await vi.waitFor(async () => {
    const v = await call('GET', `/api/sessions/${id}`)
    const c = v.pendingApprovals?.[0]
    if (c && !card) {
      card = c
      await call('POST', `/api/sessions/${id}/approvals/${c.id}`, { approved: yes })
    }
    expect(model.steps).toEqual([])
    expect(['running', 'idle']).not.toContain((await call('GET', `/api/sessions/${id}`)).state)
  }, { timeout: 15_000, interval: 15 })
  return { card, told: lastTool() }
}

/** Another value that this setting takes. */
function other(key: string, now: unknown): string {
  for (const v of [now === true ? 'false' : 'true', ...(typeof now === 'number' ? [String(now + 1), String(now - 1), '0.6'] : []), 'build', 'plan', 'workspace', 'beta', 'week', 'usd', 'strong', 'light', '32000', 'small-model']) {
    try {
      const parsed = AGENT_SETTINGS[key]!.parse(v)
      if (JSON.stringify(parsed) !== JSON.stringify(now) && ConfigSchema.safeParse(AGENT_SETTINGS[key]!.set(cfg, parsed as never)).success) return v
    } catch { /* not one of its values */ }
  }
  throw new Error(`no other value for ${key}`)
}

describe('nothing in the settings is unknown to the agent', () => {
  const leaves: string[] = []
  const bare = (s: any): any => (s?._def?.innerType ? bare(s._def.innerType) : s?._def?.schema ? bare(s._def.schema) : s)
  const walk = (s: any, at: string): void => {
    const u = bare(s)
    if (u?._def?.typeName === 'ZodObject') for (const [k, v] of Object.entries(u.shape)) walk(v, at ? `${at}.${k}` : k)
    else leaves.push(at)
  }
  walk(ConfigSchema, '')
  it('every one is changed on a card, has a tool of its own, or is by hand with the reason', () => {
    expect(leaves.length).toBeGreaterThan(90)
    // Kept in milliseconds, asked in minutes; and the mark that somebody chose, which is not a setting.
    const same = (k: string): string => k.replace('maxDurationMs', 'maxMinutes')
    expect(leaves.filter((k) => k !== 'agent.browserSet' && !AGENT_SETTINGS[same(k)] && !onlyByHand(k))).toEqual([])
    expect(Object.keys(AGENT_SETTINGS).filter((k) => !leaves.map(same).includes(k))).toEqual([])
  })
  it('nothing that grants power is among those on a card', () => {
    for (const k of ['allowPublish', 'defaultVerifyCommand', 'agent.shellApproval', 'agent.privacy', 'agent.kinds.send', 'agent.desktop', 'agent.shellPassthrough', 'memory.agentWrites', 'provider.model', 'providers', 'gateway.telegram.enabled', 'outside.agents']) {
      expect(AGENT_SETTINGS[k], k).toBeUndefined()
      expect(onlyByHand(k), k).toBeTruthy()
    }
  })
  it('each has a name for people, in English and Arabic', () => {
    expect(Object.keys(SETTING_NAMES).sort()).toEqual(Object.keys(AGENT_SETTINGS).sort())
    for (const [k, [en, ar]] of Object.entries(SETTING_NAMES)) {
      expect(en, k).not.toContain('.m')
      expect(ar, k).toMatch(/[؀-ۿ]/)
    }
  })
})

describe('each setting, for real: refused, changed, taken back', () => {
  it.each(Object.keys(AGENT_SETTINGS))('%s', async (key) => {
    const def = AGENT_SETTINGS[key]!
    const before = structuredClone(cfg)
    const now = def.get(cfg)
    const value = other(key, now)

    const no = await agent('setting_change', { key, value }, false)
    expect(no.card.title).toBe(`Change a setting: ${SETTING_NAMES[key]![0]}`)
    expect(no.card.detail).toMatch(/^Now: .+\nAfter your yes: .+\nSetting: /)
    expect(no.card.alwaysAsk, 'a remembered yes never changes a setting').toBe(true)
    expect(no.told).toMatch(/declined/)
    expect(cfg).toEqual(before)

    const yes = await agent('setting_change', { key, value }, true)
    expect(yes.card).toBeTruthy()
    expect(def.get(cfg)).toEqual(def.parse(value))
    expect(ConfigSchema.safeParse(cfg).success).toBe(true)

    const change = listChanges().at(-1)!
    const back = await agent('undo_change', { id: change.id }, true)
    expect(back.told).not.toMatch(/no such|refused|cannot/i)
    expect(def.get(cfg)).toEqual(now)
  }, 30_000)
})

describe('a card is only for what can be done', () => {
  it('what is by hand gets no card, and the agent is told why and where', async () => {
    for (const key of ['agent.shellApproval', 'allowPublish', 'gateway.telegram.enabled', 'agent.kinds.send']) {
      const r = await agent('setting_change', { key, value: 'off' }, true)
      expect(r.card, key).toBeNull()
      expect(r.told, key).toMatch(/by the owner by hand: /)
    }
  })
  it('a value it does not take, an unknown name, and what is so already get none either', async () => {
    expect(await agent('setting_change', { key: 'limits.amount', value: 'a lot' }, true)).toMatchObject({ card: null, told: expect.stringContaining('expected a number') })
    expect(await agent('setting_change', { key: 'agent.magic', value: 'true' }, true)).toMatchObject({ card: null, told: expect.stringContaining('is not a setting') })
    expect(await agent('setting_change', { key: 'agent.browser', value: 'true' }, true)).toMatchObject({ card: null, told: expect.stringContaining('already') })
  })
  it('several settings of one wish are one card, one yes and one undo', async () => {
    const before = structuredClone(cfg)
    const also = [{ key: 'limits.amount', value: '5' }, { key: 'limits.window.kind', value: 'day' }]
    const bad = await agent('setting_change', { key: 'limits.unit', value: 'usd', also: [{ key: 'limits.amount', value: 'much' }] }, true)
    expect(bad.card).toBeNull()
    expect(cfg).toEqual(before)
    const r = await agent('setting_change', { key: 'limits.unit', value: 'usd', also }, true)
    expect(r.card.title).toBe('Change 3 settings')
    expect(r.card.detail).toContain('The spending limit\nNow: 0\nAfter your yes: 5')
    expect(cfg.limits).toMatchObject({ unit: 'usd', amount: 5, window: { kind: 'day' } })
    // Seen with a real model: it said that work stops at the limit, when VARA only warns.
    expect(r.told).toContain('work does NOT stop')
    expect((await agent('setting_change', { key: 'limits.stop', value: 'true' }, true)).told).toContain('At the limit, work stops.')
    await agent('undo_change', { id: listChanges().at(-1)!.id }, true)
    await agent('undo_change', { id: listChanges().filter((c) => !c.undoneAt).at(-1)!.id }, true)
    expect(cfg.limits).toEqual(before.limits)
    expect((await agent('setting_change', { key: 'limits.amount', value: '5' }, true)).told).toContain('no spending limit in force')
    await agent('undo_change', { id: listChanges().at(-1)!.id }, true)
    expect(cfg.limits).toEqual(before.limits)
  })
  it('can be asked for in a question and in plan mode, without looking for the tool', async () => {
    for (const extra of [{}, { kind: 'task', mode: 'plan' }]) {
      model.sent = []
      model.steps = ['Said.']
      await call('POST', '/api/sessions', { message: 'which settings do you have?', ...extra })
      await vi.waitFor(() => expect(model.steps).toEqual([]), { timeout: 10_000 })
      const names = (model.sent[0]!.tools ?? []).map((t: any) => t.function.name)
      expect(names).toEqual(expect.arrayContaining(['vara_system', 'setting_change', 'undo_change']))
    }
  })
  it('is in the words of an Arabic screen, and finds a setting by the end of its name', async () => {
    const r = await agent('setting_change', { key: 'browser', value: 'false' }, false, 'ar')
    expect(r.card.title).toBe('تغيير إعداد: متصفح الوكيل')
    expect(r.card.detail).toBe('الآن: مشغّل\nبعد موافقتك: متوقف\nالإعداد: agent.browser')
    expect(settingCard('context.windowTokens', undefined, 32000, 'ar').detail).toContain('الآن: تلقائي')
  })
})

describe('how things stand is counted, not described', () => {
  it('jobs, workspaces, phones, skills and the team, as they are now; and none is said as none', async () => {
    const look = async (topic: string): Promise<any> => {
      model.steps = [{ name: 'vara_system', args: { topic } }, 'Said.']
      const { id } = await call('POST', '/api/sessions', { message: 'what is set up here?' })
      await vi.waitFor(async () => { expect(model.steps).toEqual([]); expect(['running', 'idle']).not.toContain((await call('GET', `/api/sessions/${id}`)).state) }, { timeout: 15_000 })
      return JSON.parse(lastTool().replace(/^\[OK\] /, ''))
    }
    const state = (r: any, f: string): string => r.features.find((x: any) => x.feature === f).state
    const none = await look('self')
    expect(state(none, 'workspaces')).toBe('none yet')
    expect(state(none, 'phone')).toBe('no phone is paired')
    expect(state(none, 'schedules')).toContain('no jobs')
    expect(state(none, 'GitHub')).toBe('not signed in')
    await createWorkspace({ name: 'Shop' })
    const job = addJob({ spec: 'every 2h', prompt: 'look at the shop', cwd, name: 'shop watch' }, { maxJobs: 5, minIntervalMinutes: 5 })
    mkdirSync(hostDir, { recursive: true })
    writeFileSync(join(hostDir, 'paired.json'), JSON.stringify({ devices: [{ id: 'd1', name: 'Test phone', level: 'watch' }] }))
    try {
      for (const topic of ['self', 'features']) {
        const r = await look(topic)
        expect(state(r, 'workspaces')).toContain('1 workspace: Shop')
        expect(state(r, 'schedules')).toContain('"shop watch" (every 2h')
        expect(state(r, 'phone')).toBe('1 phone paired: Test phone (may only look)')
        expect(state(r, 'skills')).toMatch(/\d+ built in/)
        expect(r.features.some((f: any) => /^see |shows whether/.test(f.state)), 'a pointer is not a state').toBe(false)
      }
    } finally {
      removeJob(job.id)
      rmSync(join(hostDir, 'paired.json'), { force: true })
    }
  })
})

describe('in the Android app, the app’s own settings too', () => {
  it('are listed by "self", planned by the app, asked here, and set only after a yes', async () => {
    const asked: string[] = []
    let theme = 'system'
    const app = createServer((q, r) => {
      const u = new URL(q.url!, 'http://x')
      asked.push(u.pathname)
      const send = (code: number, v: unknown): void => void r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v))
      if (u.pathname === '/k/app') return send(200, { app: { version: '9.9' }, settings: { 'app.theme': { now: theme, means: 'colours: system, dark' } }, byHand: {} })
      if (u.searchParams.get('value') !== 'dark') return send(400, { error: 'it takes system, dark' })
      if (u.pathname === '/k/plan') return send(200, { key: 'app.theme', now: theme, next: 'dark', title: 'Change a setting: Look', detail: 'Now: system\nAfter your yes: Dark' })
      theme = 'dark'
      send(200, { key: 'app.theme', now: theme })
    })
    await new Promise<void>((r) => app.listen(0, '127.0.0.1', r))
    process.env['VARA_BROWSER_DOOR'] = `http://127.0.0.1:${(app.address() as AddressInfo).port}/k`
    try {
      expect(await agent('setting_change', { key: 'app.theme', value: 'pink' }, true)).toMatchObject({ card: null, told: expect.stringContaining('it takes system, dark') })
      const no = await agent('setting_change', { key: 'app.theme', value: 'dark' }, false)
      expect(no.card).toMatchObject({ title: 'Change a setting: Look', detail: 'Now: system\nAfter your yes: Dark' })
      expect(asked).not.toContain('/k/set')
      expect((await agent('setting_change', { key: 'app.theme', value: 'dark' }, true)).told).toContain('is now "dark" in the app')
      expect(theme).toBe('dark')
      expect(JSON.stringify(await phoneApp())).toContain('"version":"9.9"')
    } finally {
      delete process.env['VARA_BROWSER_DOOR']
      await new Promise((r) => (app.closeAllConnections(), app.close(r)))
    }
    expect((await agent('setting_change', { key: 'app.theme', value: 'dark' }, true)).told).toContain('does not run inside the Android app')
  })
})
