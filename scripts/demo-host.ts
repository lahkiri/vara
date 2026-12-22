/**
 * The demo shop (demo-story.ts) behind the real host, in a throw-away folder.
 *
 *   npx tsx scripts/demo-host.ts            → prints the owner link
 *   npx tsx scripts/demo-host.ts --stop-at-approval   → leaves the main session waiting for its approval
 *
 * capture-screens.ts starts it to take the README pictures. It never touches the real ~/.vara.
 */
import { demoHome, demoWork as work } from './demo-home.js'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { VaraConfig } from '../src/config/config.js'
import type { Provider } from '../src/llm/provider.js'

export interface DemoHost {
  url: string
  project: string
  /** Session ids by story: tax, move, speed. */
  ids: { tax: string; move: string; speed: string }
  /** Answer what the main session waits for, and wait until it is finished. */
  finish: () => Promise<void>
  stop: () => Promise<void>
  /** For the terminal demo, which runs the main story itself. */
  config: () => VaraConfig
  teller: Provider & { pace: number }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function startDemoHost(opts: { port?: number; pace?: number; firstRun?: boolean; outOfCredit?: boolean; seedOnly?: boolean } = {}): Promise<DemoHost> {
  // demo-home.ts chose the data folder. If a VARA module was loaded before it, stop: the demo would go to the real one.
  const { VARA_HOME } = await import('../src/config/paths.js')
  if (VARA_HOME !== demoHome) throw new Error(`the demo would write into ${VARA_HOME}: import ./demo-home.js first`)
  const project = join(work, 'northwind')
  mkdirSync(project)
  const { CREDIT, MOVE, PAST, SPEED, Storyteller, TAX, writeProject } = await import('./demo-story.js')
  writeProject(project)
  const { DEFAULT_CONFIG } = await import('../src/config/config.js')
  const { addProviderFromPreset, ensureProviders } = await import('../src/config/providers.js')
  const { findPreset } = await import('../src/llm/presets.js')
  const { sessionStateFile } = await import('../src/config/paths.js')
  const { McpHub } = await import('../src/mcp/hub.js')
  const { ensureStore } = await import('../src/core/store.js')
  const { AccessStore, presetGrant } = await import('../src/server/access.js')
  const { VaraHost } = await import('../src/server/host.js')
  const { newOwnerToken, startServer } = await import('../src/server/http.js')
  const { Manager } = await import('../src/server/manage.js')
  const { DeviceStore } = await import('../src/server/devices.js')



  await ensureStore()
  let config = ensureProviders({ ...DEFAULT_CONFIG, provider: { ...DEFAULT_CONFIG.provider, name: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKeyEnv: 'DEEPSEEK_API_KEY', apiKeySecret: 'DEEPSEEK_API_KEY' } })
  // Another provider with a key and one without, so every state of the Models page can be seen.
  for (const n of ['openrouter', 'groq']) config = addProviderFromPreset(config, findPreset(n)!)
  if (config.providers['openrouter']) config.providers['openrouter'].models = { 'qwen/qwen3-coder': { status: 'ok' } } as never
  const keys = new Map<string, string>(opts.firstRun ? [] : [['OPENROUTER_API_KEY', 'demo'],['DEEPSEEK_API_KEY', 'demo'], ['OPENAI_API_KEY', 'demo']])
  const access = new AccessStore(join(work, 'host'))
  const hub = new McpHub()
  let version = 0
  const teller = new Storyteller(opts.pace)
  const host = new VaraHost({ config: () => config, provider: () => teller, hub, access, cwd: project, providerVersion: () => version, applyConfig: async (next) => ((config = next), version++, next) })
  const manager = new Manager({
    config: () => config,
    apply: async (next) => {
      config = next
      version++
    },
    hub,
    cwd: project,
    discover: async () => [{ id: 'deepseek-chat', contextWindow: 128_000 }, { id: 'deepseek-reasoner', contextWindow: 128_000, reasoning: true }],
    check: async () => (await sleep(400), { status: 'ok' as const, detail: 'answered', latencyMs: 600 }),
    endpoint: async (entry) => ({ type: entry.type, baseUrl: entry.baseUrl, apiKey: 'demo' }),
    saveKey: async (name, value) => void keys.set(name, value),
    deleteKey: async (name) => keys.delete(name),
    secretNames: async () => [...keys.keys()],
    keyState: async (entry) => (entry.keyless ? 'not needed' : keys.has(entry.apiKeySecret) ? 'vault' : 'none'),
    mapLimit: async (items, _limit, fn) => Promise.all(items.map(fn)),
  })
  const token = newOwnerToken()
  const server = await startServer({ host, manager, ownerToken: token, devices: new DeviceStore(work, Buffer.from('demo'), 1), port: opts.port ?? 7790, bind: '127.0.0.1', onError: (e) => console.error('[demo]', e) })
  const owner = { kind: 'owner' as const }
  access.createInvite(presetGrant('collaborator'), { label: 'Contractor', ttlMs: 48 * 3_600_000, maxUses: 1 })

  const start = async (ask: string): Promise<string> => {
    const r = await host.create(owner, { message: ask, permissions: 'risky' })
    if (!r.ok) throw new Error(JSON.stringify(r))
    return r.value.id
  }
  const state = async (id: string): Promise<{ state: string; pendingApprovals: Array<{ id: string }> }> => {
    const r = await host.get(owner, id)
    if (!r.ok) throw new Error(JSON.stringify(r))
    return r.value
  }
  const until = async (id: string, ok: (v: Awaited<ReturnType<typeof state>>) => boolean, ms = 120_000): Promise<void> => {
    const end = Date.now() + ms
    for (;;) {
      const v = await state(id)
      if (ok(v)) return
      if (Date.now() > end) throw new Error(`${id} is still ${v.state}`)
      await sleep(150)
    }
  }
  const settled = (v: { state: string }): boolean => ['completed', 'ready', 'waiting_user', 'paused', 'failed'].includes(v.state)

  const shared = { config: () => config, teller }
  if (opts.firstRun) return { ...shared, url: `http://127.0.0.1:${server.port}/#token=${token}`, project, ids: { tax: '', move: '', speed: '' }, finish: async () => {}, stop: async () => server.close() }

  // Finished work first, moved back in time so the list looks like a week of use.
  for (const { story, hoursAgo } of PAST) {
    const id = await start(story.ask)
    await until(id, settled)
    await sleep(80)
    const back = (s: string): string => s.replace(/"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g, (_, d: string) => `"${new Date(Date.parse(d) - hoursAgo * 3_600_000).toISOString()}"`)
    const f = sessionStateFile(id)
    writeFileSync(f, back(readFileSync(f, 'utf8')))
  }
  const move = await start(MOVE.ask)
  await until(move, settled)
  const speed = await start(SPEED.ask)
  if (opts.outOfCredit) await until(await start(CREDIT.ask), settled)
  const tax = opts.seedOnly ? '' : await start(TAX.ask)
  if (tax) await until(tax, (v) => v.pendingApprovals.length > 0 || settled(v))
  return {
    ...shared,
    url: `http://127.0.0.1:${server.port}/#token=${token}`,
    project,
    ids: { tax, move, speed },
    finish: async () => {
      const v = await state(tax)
      const a = v.pendingApprovals[0]
      if (a) await host.resolveApproval(owner, tax, a.id, true)
      await until(tax, (x) => x.state === 'completed')
    },
    stop: async () => {
      await host.closeAll()
      await server.close?.()
    },
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const d = await startDemoHost({ port: Number(process.env['PORT'] ?? 7790), firstRun: process.argv.includes('--first-run'), outOfCredit: process.argv.includes('--out-of-credit') })
  if (!process.argv.some((a) => ['--stop-at-approval', '--first-run'].includes(a))) await d.finish()
  console.log(JSON.stringify({ url: d.url, project: d.project, ids: d.ids }))
  process.on('SIGINT', () => void d.stop().then(() => process.exit(0)))
}
