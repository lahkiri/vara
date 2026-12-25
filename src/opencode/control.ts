import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { scrubAll } from '../security/redact.js'
import type { Running } from '../signin/attempts.js'
import { fetchOpenCode, findOpenCode, openCodePackage, OPENCODE_MB, ownOpenCode } from './program.js'
import { openCode, openCodeHome, type OpenCode } from './server.js'

/**
 * OpenCode, looked after from VARA's settings: is it here, get it, and connect providers to it, with a key or with the
 * sign-ins its makers built. What is connected is OpenCode's own, in its own file, the same for the person in a terminal.
 */
export interface OpenCodeState {
  found: boolean
  /** VARA fetched it (then VARA may fetch a newer one too). */
  own: boolean
  version?: string
  /** It can be fetched for this machine; about so many MB. */
  mb?: number
  fetching?: { done: number; total: number }
  error?: string
}

export interface Ask {
  key: string
  message: string
  placeholder?: string
  options?: Array<{ label: string; value: string; hint?: string }>
  when?: { key: string; op: 'eq' | 'neq'; value: string }
}
export interface Way {
  type: 'oauth' | 'api'
  label: string
  /** Its place in OpenCode's own list, which is how it wants to be called. */
  index: number
  asks: Ask[]
}
export interface OpenCodeAccount {
  id: string
  name: string
  connected: boolean
  models: number
  /** Names of variables it also takes a key from. */
  env: string[]
  ways: Way[]
}

export class OpenCodeControl {
  private fetching: { done: number; total: number } | undefined
  private error: string | undefined
  private known: { path: string; version: string } | undefined
  constructor(
    private readonly oc: OpenCode = openCode,
    private readonly d: { find?: () => string | null; get?: typeof fetchOpenCode; pack?: string | null } = {},
  ) {}

  private get dir(): string {
    return join(openCodeHome(), 'work')
  }

  async state(): Promise<OpenCodeState> {
    const path = (this.d.find ?? findOpenCode)()
    if (path && this.known?.path !== path) {
      const shell = process.platform === 'win32' && !/\.exe$/i.test(path)
      const version = await new Promise<string>((r) => execFile(shell ? `"${path}"` : path, ['--version'], { timeout: 15_000, windowsHide: true, shell }, (e, out) => r(e ? '' : (/\d+\.\d+\.\d+\S*/.exec(out)?.[0] ?? ''))))
      this.known = { path, version }
    }
    const pack = this.d.pack === undefined ? openCodePackage() : this.d.pack
    return {
      found: path !== null,
      own: path === ownOpenCode(),
      ...(path && this.known?.version ? { version: this.known.version } : {}),
      ...(pack ? { mb: OPENCODE_MB } : {}),
      ...(this.fetching ? { fetching: this.fetching } : {}),
      ...(this.error ? { error: this.error } : {}),
    }
  }

  /** Begins to fetch it; `state` says how far it is. */
  install(): void {
    if (this.fetching) return
    this.error = undefined
    this.fetching = { done: 0, total: 0 }
    // The one that runs would keep its file in use.
    this.oc.stop()
    void (this.d.get ?? fetchOpenCode)({ onProgress: (done, total) => (this.fetching = { done, total }) })
      .then(() => (this.known = undefined), (e: Error) => (this.error = scrubAll(e.message)))
      .finally(() => (this.fetching = undefined))
  }

  async accounts(): Promise<OpenCodeAccount[]> {
    return this.oc.use(async () => {
      const at = { dir: this.dir, ms: 60_000 }
      const list = await this.oc.call<{ all: Array<{ id: string; name: string; env?: string[]; models: Record<string, unknown> }>; connected: string[] }>('GET', '/provider', at)
      const ways = await this.oc.call<Record<string, Array<{ type: 'oauth' | 'api'; label: string; prompts?: Array<Ask & { type?: string }> }>>>('GET', '/provider/auth', at)
      const on = new Set(list.connected)
      return list.all
        .map((p) => {
          const own = (ways[p.id] ?? []).map((w, index): Way => ({ type: w.type, label: w.label, index, asks: (w.prompts ?? []).map((q) => ({ key: q.key, message: q.message, ...(q.placeholder ? { placeholder: q.placeholder } : {}), ...(q.options ? { options: q.options } : {}), ...(q.when ? { when: q.when } : {}) })) }))
          return { id: p.id, name: p.name, connected: on.has(p.id), models: Object.keys(p.models).length, env: p.env ?? [], ways: own.some((w) => w.type === 'api') ? own : [...own, { type: 'api' as const, label: 'API key', index: -1, asks: [] }] }
        })
        .sort((a, b) => Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name))
    })
  }

  /** What OpenCode knew of its providers is read again. Chats at work have a place of their own and go on. */
  private async again(): Promise<void> {
    await this.oc.call('POST', '/instance/dispose', { dir: this.dir }).catch(() => undefined)
  }

  async key(provider: string, key: string, inputs: Record<string, string>): Promise<void> {
    await this.oc.use(async () => {
      await this.oc.call('PUT', `/auth/${encodeURIComponent(provider)}`, { dir: this.dir, body: { type: 'api', key, ...(Object.keys(inputs).length ? { metadata: inputs } : {}) } })
      await this.again()
    })
  }

  async forget(provider: string): Promise<void> {
    await this.oc.use(async () => {
      await this.oc.call('DELETE', `/auth/${encodeURIComponent(provider)}`, { dir: this.dir })
      await this.again()
    })
  }

  /** One of OpenCode's own sign-ins. */
  async signIn(provider: string, index: number, inputs: Record<string, string>): Promise<Running> {
    const path = `/provider/${encodeURIComponent(provider)}/oauth`
    const began = await this.oc.use(() => this.oc.call<{ url: string; method: 'auto' | 'code'; instructions?: string }>('POST', `${path}/authorize`, { dir: this.dir, body: { method: index, inputs }, ms: 60_000 }))
    if (!began?.url) throw new Error('OpenCode did not begin the sign-in')
    if (!/^https?:\/\//.test(began.url)) throw new Error('OpenCode gave an address that is no web page')
    const stop = new AbortController()
    const finish = (code?: string): Promise<void> =>
      this.oc.use(async () => {
        await this.oc.call('POST', `${path}/callback`, { dir: this.dir, body: { method: index, ...(code ? { code } : {}) }, ms: 15 * 60_000, signal: stop.signal })
        await this.again()
      })
    const base = { url: began.url, ...(began.instructions ? { note: began.instructions } : {}) }
    if (began.method === 'auto') return { ...base, done: finish(), cancel: () => stop.abort(new Error('cancelled')) }
    let yes!: () => void
    let no!: (e: Error) => void
    const done = new Promise<void>((a, b) => ((yes = a), (no = b)))
    return { ...base, paste: 'code', done, cancel: () => (stop.abort(), no(new Error('cancelled'))), take: async (code) => finish(code.trim()).then(yes, (e: Error) => (no(e), Promise.reject(e))) }
  }
}
