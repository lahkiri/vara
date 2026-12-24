import type { VaraConfig } from '../config/config.js'
import { commandLine, findOutside, outsideNameProblem, type OutsideAgent } from '../outside/agents.js'
import { checkAgent, type Checked } from '../outside/check.js'
import { plain } from '../outside/client.js'
import { DEFAULT_IMAGE, hasContainers, programFound } from '../outside/launch.js'
import { agentFrom, fetchBinary, keptRegistry, loadRegistry, removeBinary, type Registry, type RegistryEntry } from '../outside/registry.js'
import { splitCommand } from '../mcp/input.js'
import { audit } from '../security/audit.js'
import { scrubAll, scrubSystem } from '../security/redact.js'
import type { MResult } from './manage.js'

/**
 * Settings → Outside agents, for the owner. Nothing here is on the agent's side: it cannot add, change or remove one.
 * An agent is added in two steps. `preview` answers with the exact command; adding it needs that command back, so what
 * was shown and what is kept cannot be two different things.
 */
const bad = (error: string, status: 400 | 404 | 409 | 502 = 400): { ok: false; status: 400 | 404 | 409 | 502; error: string } => ({ ok: false, status, error })
const good = <T>(value: T): { ok: true; value: T } => ({ ok: true, value })
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export interface OutsideRow {
  name: string
  title: string
  command: string
  how: OutsideAgent['how']
  isolation: OutsideAgent['isolation']
  image?: string
  by: string
  license: string
  url: string
  version: string
  /** The list knows a newer one. */
  newer?: string
  /** The program it needs is not on this computer. */
  missing?: string
  busy?: 'checking' | 'signing_in'
  /** While it signs in: what it writes, which is often an address to open. */
  said?: string
  checked?: { state: Checked['state']; message?: string; says?: string; methods: Array<{ id: string; name: string; description: string; type: 'agent' | 'terminal' }>; at: string }
}

export class OutsideAgents {
  private checks = new Map<string, { busy?: 'checking' | 'signing_in'; stop?: AbortController; said?: string; last?: OutsideRow['checked'] }>()
  private fetching = new Map<string, { done: number; total: number }>()

  constructor(
    private readonly config: () => VaraConfig,
    private readonly update: (fn: (c: VaraConfig) => VaraConfig) => Promise<VaraConfig>,
    private readonly net: { fetchImpl?: typeof fetch } = {},
  ) {}

  async view(): Promise<{ agents: OutsideRow[]; containers: boolean; list: { at: string; count: number } | null; fetching: Array<{ id: string; done: number; total: number }> }> {
    const list = await keptRegistry()
    const agents = Object.entries(this.config().outside.agents).map(([name, a]): OutsideRow => {
      const c = this.checks.get(name)
      const now = a.registry && list?.entries.find((e) => e.id === a.registry!.id)?.version
      const program = a.isolation === 'container' ? 'docker' : a.command
      return {
        name,
        title: a.title || name,
        command: commandLine(a),
        how: a.how,
        isolation: a.isolation,
        ...(a.isolation === 'container' ? { image: a.image || DEFAULT_IMAGE[a.how] || '' } : {}),
        by: a.registry?.by ?? '',
        license: a.registry?.license ?? '',
        url: a.registry?.url ?? '',
        version: a.registry?.version ?? '',
        ...(now && now !== a.registry!.version ? { newer: now } : {}),
        ...(programFound(program) ? {} : { missing: program }),
        ...(c?.busy ? { busy: c.busy } : {}),
        ...(c?.busy === 'signing_in' && c.said ? { said: c.said } : {}),
        ...(c?.last ? { checked: c.last } : {}),
      }
    })
    return { agents, containers: await hasContainers(), list: list ? { at: list.at, count: list.entries.length } : null, fetching: [...this.fetching].map(([id, p]) => ({ id, ...p })) }
  }

  private listView(r: Registry): unknown {
    const mine = Object.values(this.config().outside.agents)
    return {
      at: r.at,
      skipped: r.skipped,
      agents: r.entries.map((e) => ({
        id: e.id, name: e.name, version: e.version, description: e.description, by: e.by, license: e.license, licenseUrl: e.licenseUrl, url: e.url,
        how: [...(e.npx ? ['npx'] : []), ...(e.uvx ? ['uvx'] : []), ...(e.binary ? ['binary'] : [])],
        added: mine.some((a) => a.registry?.id === e.id),
      })),
    }
  }

  /** The agent a request means: one of the list, or a command the owner typed. Nothing is kept yet. */
  private async meant(body: Record<string, unknown>): Promise<MResult<{ name: string; agent: OutsideAgent; entry?: RegistryEntry }>> {
    const id = text(body['id'], 80)
    let agent: OutsideAgent
    let entry: RegistryEntry | undefined
    if (id) {
      entry = (await keptRegistry())?.entries.find((e) => e.id === id)
      if (!entry) return bad('That agent is not in the list. Load the list again.', 404)
      const how = body['how']
      const a = agentFrom(entry, how === 'npx' || how === 'uvx' || how === 'binary' ? how : undefined)
      if (typeof a === 'string') return bad(a)
      agent = a
    } else {
      const line = typeof body['command'] === 'string' ? body['command'].trim() : ''
      if (line.length > 3_000 || plain(line, 4_000) !== line) return bad('That command has characters in it that cannot be shown.')
      const [command, ...args] = splitCommand(line)
      if (!command) return bad('Type the command that starts the agent, as its maker describes it for the Agent Client Protocol.')
      if (scrubSystem(line) !== line) return bad('That looks like a key. It would be kept in the settings and shown on every card: let the agent sign in by itself instead.')
      agent = { title: text(body['title'], 80), how: 'custom', command, args, env: {}, isolation: 'copy', addedAt: '' }
    }
    if (body['isolation'] === 'container') {
      if (agent.how === 'binary') return bad('A downloaded program is made for this computer, not for a container.')
      const image = text(body['image'], 200) || DEFAULT_IMAGE[agent.how] || ''
      if (!/^[a-z0-9][\w./:@-]*$/i.test(image)) return bad('Name the container image the agent runs in.')
      if (!(await hasContainers())) return bad('Docker does not answer on this computer.', 409)
      agent = { ...agent, isolation: 'container', image }
    }
    const name = text(body['name'], 40) || (id.length <= 24 ? id : id.slice(0, 24).replace(/-+$/, ''))
    const problem = outsideNameProblem(name, this.config())
    return problem ? bad(problem, 409) : good({ name, agent, ...(entry ? { entry } : {}) })
  }

  async preview(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const m = await this.meant(body)
    if (!m.ok) return m
    const { name, agent, entry } = m.value
    const program = agent.isolation === 'container' ? 'docker' : agent.command
    return good({
      name,
      title: agent.title || name,
      command: commandLine(agent),
      how: agent.how,
      isolation: agent.isolation,
      ...(agent.image ? { image: agent.image } : {}),
      ...(agent.how === 'binary' ? { download: { from: entry!.binary!.archive, checksum: !!entry!.binary!.sha256 } } : programFound(program) ? {} : { missing: program }),
      by: agent.registry?.by ?? '', license: agent.registry?.license ?? '', licenseUrl: entry?.licenseUrl ?? '', url: agent.registry?.url ?? '', version: agent.registry?.version ?? '',
    })
  }

  async add(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const m = await this.meant(body)
    if (!m.ok) return m
    const { name, agent, entry } = m.value
    if (body['confirm'] !== commandLine(agent)) return bad('The command is not the one that was shown. Look at it again.', 409)
    if (agent.how === 'binary') {
      if (this.fetching.has(entry!.id)) return bad('It is being downloaded already.', 409)
      this.fetching.set(entry!.id, { done: 0, total: 0 })
      // A download can take longer than a request may: the page asks how far it is.
      void fetchBinary(entry!, { ...this.net, onProgress: (done, total) => this.fetching.set(entry!.id, { done, total }) })
        .then(() => this.keep(name, agent))
        .catch((e: Error) => void this.checks.set(`+${entry!.id}`, { last: { state: 'error', message: e.message, methods: [], at: new Date().toISOString() } }))
        .finally(() => this.fetching.delete(entry!.id))
      return good(await this.view())
    }
    try {
      await this.keep(name, agent)
    } catch (e) {
      return bad(scrubAll((e as Error).message))
    }
    return good(await this.view())
  }

  private async keep(name: string, agent: OutsideAgent): Promise<void> {
    const problem = outsideNameProblem(name, this.config())
    if (problem) throw new Error(problem)
    const next = await this.update((c) => ({ ...c, outside: { ...c.outside, agents: { ...c.outside.agents, [name]: { ...agent, addedAt: new Date().toISOString() } } } }))
    if (!next.outside.agents[name]) throw new Error('This host does not allow outside agents.')
    audit({ who: 'owner', what: 'connected', kind: 'connect', text: `Added the outside agent ${name}: ${commandLine(agent)}${agent.isolation === 'container' ? ' (in a container)' : ''}`, result: 'done' })
    this.startCheck(name)
  }

  /** Why the last download of a program did not work (told once). */
  private lastFetch(id: string): string | undefined {
    const c = this.checks.get(`+${id}`)
    this.checks.delete(`+${id}`)
    return c?.last?.message
  }

  async change(wanted: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const f = findOutside(this.config().outside.agents, wanted)
    if (!f) return bad('No such agent.', 404)
    const to = body['isolation']
    if (to !== 'copy' && to !== 'container') return bad('isolation: copy or container')
    let next: OutsideAgent = { ...f.agent, isolation: 'copy' }
    delete next.image
    if (to === 'container') {
      const image = text(body['image'], 200) || f.agent.image || DEFAULT_IMAGE[f.agent.how] || ''
      if (f.agent.how === 'binary') return bad('A downloaded program is made for this computer, not for a container.')
      if (!/^[a-z0-9][\w./:@-]*$/i.test(image)) return bad('Name the container image the agent runs in.')
      if (!(await hasContainers())) return bad('Docker does not answer on this computer.', 409)
      next = { ...next, isolation: 'container', image }
    }
    this.checks.get(f.name)?.stop?.abort()
    this.checks.delete(f.name)
    await this.update((c) => ({ ...c, outside: { ...c.outside, agents: { ...c.outside.agents, [f.name]: next } } }))
    audit({ who: 'owner', what: 'rule', kind: 'connect', text: `Outside agent ${f.name} now runs ${to === 'container' ? `in a container (${next.image})` : 'on a copy, with the rights of this account'}`, result: 'done' })
    return good(await this.view())
  }

  async remove(wanted: string): Promise<MResult<unknown>> {
    const f = findOutside(this.config().outside.agents, wanted)
    if (!f) return bad('No such agent.', 404)
    this.checks.get(f.name)?.stop?.abort()
    this.checks.delete(f.name)
    const next = await this.update((c) => ({ ...c, outside: { ...c.outside, agents: Object.fromEntries(Object.entries(c.outside.agents).filter(([n]) => n !== f.name)) } }))
    if (f.agent.how === 'binary' && f.agent.registry && !Object.values(next.outside.agents).some((a) => a.registry?.id === f.agent.registry!.id)) await removeBinary(f.agent.registry.id)
    audit({ who: 'owner', what: 'disconnected', kind: 'connect', text: `Removed the outside agent ${f.name}`, result: 'done' })
    return good(await this.view())
  }

  /** Start it once in an empty folder and see what it answers; with `method`, have it sign in first. The page asks for the result. */
  private startCheck(name: string, method?: string): void {
    const agent = this.config().outside.agents[name]
    if (!agent || this.checks.get(name)?.busy) return
    const stop = new AbortController()
    const c: { busy?: 'checking' | 'signing_in'; stop?: AbortController; said?: string; last?: OutsideRow['checked'] } = { busy: method ? 'signing_in' : 'checking', stop }
    this.checks.set(name, c)
    void checkAgent(name, agent, { signal: stop.signal, ...(method ? { method, onSaid: (t: string) => void (c.said = scrubAll(t).slice(-800)) } : {}) })
      .catch((e: Error): Checked => ({ state: 'error', message: e.message, methods: [] }))
      .then((r) => {
        delete c.busy
        delete c.stop
        delete c.said
        c.last = {
          state: r.state,
          ...(r.message ? { message: scrubAll(r.message) } : {}),
          ...(r.name || r.version ? { says: [r.name, r.version].filter(Boolean).join(' ') } : {}),
          methods: r.methods.map(({ id, name: n, description, type }) => ({ id, name: n, description, type })),
          at: new Date().toISOString(),
        }
        if (method) audit({ who: 'owner', what: 'connected', kind: 'connect', text: `Sign-in of the outside agent ${name}`, result: r.state === 'ready' ? 'done' : 'failed' })
      })
  }

  async route(method: string, parts: string[], body: Record<string, unknown>): Promise<MResult<unknown>> {
    const [a, b] = parts
    if (!a && method === 'GET') return good(await this.view())
    if (!a && method === 'POST') return this.add(body)
    if (a === 'registry' && !b) {
      if (method === 'GET') return good(((r) => (r ? this.listView(r) : { at: null, skipped: 0, agents: [] }))(await keptRegistry()))
      if (method === 'POST')
        try {
          return good(this.listView(await loadRegistry({ ...this.net, ...(body['fresh'] === true ? { fresh: true } : {}) })))
        } catch (e) {
          return bad((e as Error).message, 502)
        }
    }
    if (a === 'preview' && !b && method === 'POST') return this.preview(body)
    if (a === 'fetched' && b && method === 'GET') return good({ fetching: this.fetching.get(b) ?? null, error: this.fetching.has(b) ? null : (this.lastFetch(b) ?? null) })
    if (a && !b && method === 'PATCH') return this.change(a, body)
    if (a && !b && method === 'DELETE') return this.remove(a)
    if (a && (b === 'check' || b === 'login') && method === 'POST') {
      const f = findOutside(this.config().outside.agents, a)
      if (!f) return bad('No such agent.', 404)
      const way = text(body['method'], 200)
      if (b === 'login' && !way) return bad('Which way to sign in?')
      this.startCheck(f.name, b === 'login' ? way : undefined)
      return good(await this.view())
    }
    if (a && b === 'cancel' && method === 'POST') {
      this.checks.get(findOutside(this.config().outside.agents, a)?.name ?? '')?.stop?.abort()
      return good(await this.view())
    }
    return bad('not found', 404)
  }
}
