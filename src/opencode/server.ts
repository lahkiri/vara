import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { registerSecret, scrubAll } from '../security/redact.js'
import { findOpenCode } from './program.js'

/**
 * One OpenCode server for this VARA, on this machine only, with a password made for it. It is started when it is needed
 * and ended after a while without use. It works in an empty folder of VARA's: it never sees the project, its files or
 * the settings a project carries, because VARA's own tools do the work (bridge.ts).
 */
export interface OpenCodeEvent {
  type: string
  properties: Record<string, unknown>
}

/** What VARA puts over the person's OpenCode settings for its own server. Their file is not touched. */
export const AGENT = 'vara'
export const MCP = 'vara'
const OVER = {
  share: 'disabled',
  autoupdate: false,
  snapshot: false,
  lsp: false,
  formatter: false,
  compaction: { auto: false, prune: false },
  agent: { [AGENT]: { mode: 'primary', prompt: ' ', tools: { '*': false, [`${MCP}_*`]: true }, permission: { '*': 'deny', [`${MCP}_*`]: 'allow' } } },
}
const IDLE_MS = 15 * 60_000

export const openCodeHome = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'opencode')

/** Everything of the environment except what belongs to VARA: keys in it are how many people sign OpenCode in. */
export function openCodeEnv(base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !/^(VARA_|GITHUB_SIGN_IN$|(TELEGRAM|DISCORD|SLACK)_.*TOKEN$|NODE_OPTIONS$|OPENCODE_(SERVER|CONFIG_CONTENT))/i.test(k)) out[k] = v
  return out
}

export interface OpenCodeDeps {
  program?: () => string | null
  /** For tests: a server that runs already. */
  attach?: { url: string; password: string }
  idleMs?: number
}

export class OpenCode {
  private child: ChildProcess | undefined
  private at: Promise<{ url: string; auth: string }> | undefined
  private users = 0
  /** Chats in the middle of a step: a person may take hours to answer, and it must still be there. */
  readonly keep = new Set<unknown>()
  private idle: ReturnType<typeof setTimeout> | undefined
  /** Goes up with every start: what was said to an earlier one is gone. */
  life = 0
  constructor(private readonly d: OpenCodeDeps = {}) {}

  get running(): boolean {
    return this.at !== undefined
  }
  program(): string | null {
    return this.d.attach ? 'attached' : (this.d.program ?? findOpenCode)()
  }

  private start(): Promise<{ url: string; auth: string }> {
    if (this.ended) return Promise.reject(new Error('VARA is closing'))
    this.at ??= this.launch().catch((e: Error) => {
      this.at = undefined
      throw e
    })
    return this.at
  }

  /** The tool servers of the person's OpenCode would start with it and have nothing to do here: started once more without them. */
  private async launch(): Promise<{ url: string; auth: string }> {
    const first = await this.open([])
    if (this.d.attach) return first
    const config = await fetch(`${first.url}/global/config`, { headers: { authorization: first.auth }, signal: AbortSignal.timeout(20_000) }).then((r) => r.json() as Promise<{ mcp?: Record<string, unknown> }>, () => ({ mcp: undefined }))
    const theirs = Object.keys(config.mcp ?? {})
    if (!theirs.length) return first
    const old = this.child
    this.child = undefined
    if (old) this.kill(old)
    return this.open(theirs)
  }

  private async open(off: string[]): Promise<{ url: string; auth: string }> {
    this.life++
    const basic = (p: string): string => `Basic ${Buffer.from(`opencode:${p}`).toString('base64')}`
    if (this.d.attach) return { url: this.d.attach.url, auth: basic(this.d.attach.password) }
    const program = this.program()
    if (!program) throw new Error('OpenCode is not on this computer. Settings → Models installs it.')
    const password = randomBytes(24).toString('base64url')
    registerSecret(password, 'OPENCODE_SERVER')
    const cwd = join(openCodeHome(), 'work')
    mkdirSync(cwd, { recursive: true })
    const shell = process.platform === 'win32' && !/\.exe$/i.test(program)
    // `--pure`: without the plugins of the person's OpenCode, which may rewrite what a model is told.
    const child = spawn(shell ? `"${program}"` : program, ['serve', '--pure', '--hostname', '127.0.0.1', '--port', '0'], {
      cwd,
      shell,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...openCodeEnv(), OPENCODE_SERVER_PASSWORD: password, OPENCODE_SERVER_USERNAME: 'opencode', OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...OVER, ...(off.length ? { mcp: Object.fromEntries(off.map((n) => [n, { enabled: false }])) } : {}) }), OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_EXTERNAL_SKILLS: '1', OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER: '1', OPENCODE_DB: join(openCodeHome(), 'opencode.db') },
    })
    this.child = child
    const url = await new Promise<string>((done, fail) => {
      let said = ''
      const late = setTimeout(() => fail(new Error('OpenCode did not start within a minute')), 60_000)
      const read = (d: Buffer): void => {
        said = (said + d.toString()).slice(-4_000)
        const m = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(said)
        if (m) (clearTimeout(late), done(m[1]!))
      }
      child.stdout!.on('data', read)
      child.stderr!.on('data', read)
      child.once('error', (e) => (clearTimeout(late), fail(new Error(`OpenCode could not be started: ${e.message}`))))
      child.once('exit', (code) => (clearTimeout(late), fail(new Error(`OpenCode ended at once (${code ?? 'stopped'}): ${scrubAll(said.replace(/\x1b\[[0-9;]*m/g, '').trim()).slice(-300) || 'it said nothing'}`))))
    }).catch((e: Error) => {
      this.kill(child)
      throw e
    })
    child.once('exit', () => {
      if (this.child === child) (this.child = undefined), (this.at = undefined)
    })
    this.rest()
    return { url, auth: basic(password) }
  }

  private kill(child: ChildProcess): void {
    if (!child.pid || child.exitCode !== null) return
    try {
      // Waited for: this may be the last thing this process does.
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
      else process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill()
    }
  }

  /** Keep it running while `run` works; the clock towards its end starts when nobody uses it. */
  async use<T>(run: () => Promise<T>): Promise<T> {
    this.users++
    clearTimeout(this.idle)
    try {
      return await run()
    } finally {
      this.users--
      this.rest()
    }
  }
  private rest(): void {
    clearTimeout(this.idle)
    if (this.users || !this.child) return
    this.idle = setTimeout(() => (this.keep.size ? this.rest() : this.stop()), this.d.idleMs ?? IDLE_MS)
    this.idle.unref()
  }

  /** For good: this VARA is closing, and nothing that is still on its way may start it once more. */
  end(): void {
    this.ended = true
    this.stop()
  }
  private ended = false

  /** Said only to one that runs. Tidying up is no reason to start it. */
  async tell(method: string, path: string, dir: string): Promise<void> {
    if (this.running && !this.ended) await this.call(method, path, { dir }).catch(() => undefined)
  }

  stop(): void {
    clearTimeout(this.idle)
    const child = this.child
    this.child = undefined
    this.at = undefined
    if (child) this.kill(child)
  }

  /** A request to its API. `dir`: the instance (a folder of VARA's own) it is for. */
  async call<T>(method: string, path: string, o: { dir?: string; body?: unknown; signal?: AbortSignal; ms?: number } = {}): Promise<T> {
    const { url, auth } = await this.start()
    const where = o.dir ? `${path.includes('?') ? '&' : '?'}directory=${encodeURIComponent(o.dir)}` : ''
    const limit = AbortSignal.timeout(o.ms ?? 30_000)
    const res = await fetch(`${url}${path}${where}`, {
      method,
      headers: { authorization: auth, ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}),
      signal: o.signal ? AbortSignal.any([o.signal, limit]) : limit,
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`OpenCode answered ${res.status}: ${scrubAll(reason(text)).slice(0, 300)}`)
    try {
      return (text ? JSON.parse(text) : null) as T
    } catch {
      throw new Error('OpenCode answered something that is not JSON. A newer OpenCode may help.')
    }
  }

  /** The events of one instance, until `signal`. Resolves when the stream is open. */
  async events(dir: string, on: (e: OpenCodeEvent) => void, gone: () => void, signal: AbortSignal): Promise<void> {
    const { url, auth } = await this.start()
    const res = await fetch(`${url}/event?directory=${encodeURIComponent(dir)}`, { headers: { authorization: auth, accept: 'text/event-stream' }, signal })
    if (!res.ok || !res.body) throw new Error(`OpenCode answered ${res.status}`)
    void (async () => {
      let rest = ''
      const text = new TextDecoder()
      for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
        rest += text.decode(c, { stream: true })
        for (let i = rest.indexOf('\n\n'); i >= 0; i = rest.indexOf('\n\n')) {
          const data = rest.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
          rest = rest.slice(i + 2)
          if (!data) continue
          let e: OpenCodeEvent
          try {
            e = JSON.parse(data) as OpenCodeEvent
          } catch {
            continue
          }
          on(e)
        }
      }
    })()
      .catch(() => undefined)
      .finally(() => {
        if (!signal.aborted) gone()
      })
  }
}

/** The words inside an error body, whatever its shape. */
export function reason(text: string): string {
  try {
    const e = JSON.parse(text) as { message?: string; error?: unknown; data?: { message?: string }; name?: string }
    return e.data?.message ?? e.message ?? (typeof e.error === 'string' ? e.error : ((e.error as { message?: string } | undefined)?.message ?? e.name)) ?? text
  } catch {
    return text
  }
}

/** The one this process uses. */
export const openCode = new OpenCode()
// However this process ends, what it started ends with it.
process.once('exit', () => openCode.end())
