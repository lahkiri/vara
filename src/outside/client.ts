import { constants } from 'node:fs'
import { mkdir, open, readlink, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { hiddenPath } from '../security/secret-files.js'
import { cleanHidden } from '../security/untrusted.js'
import { staysInside } from '../tools/real-path.js'
import { VERSION } from '../version.js'

/**
 * A small client for the Agent Client Protocol, version 1 (https://agentclientprotocol.com/protocol/v1/overview):
 * newline-delimited JSON-RPC over the standard input and output of a program VARA started. Only what giving one piece
 * of work needs: initialize, sign-in, one session, one prompt, cancel, and the requests the agent may make back.
 *
 * What it offers the agent:
 *  - `fs/*` inside one folder, the copy the agent works on. A path outside it, a link that leaves it and a private file
 *    (security/secret-files.ts) are refused. That guards against mistakes; it is no wall, because the agent's process
 *    can open files by itself.
 *  - no `terminal/*`. Commands asked for that way would run as VARA's own children, outside the container when there is
 *    one, and approving them would look like control that does not exist: an agent that wants to run something without
 *    asking uses its own shell. An agent that is not offered terminals runs its commands itself, in its own process.
 */

export const PROTOCOL = 1
/** One message may be this long. A longer line without an end is not a message. */
const MAX_LINE = 16_000_000
/** Everything one run may write to VARA before it is stopped as a flood. */
const MAX_TOTAL = 256_000_000
const MAX_FILE = 5_000_000
/** What is kept of the agent's words. */
const MAX_SAID = 200_000

export class AcpError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message)
  }
  /** The agent wants a sign-in first. */
  get signIn(): boolean {
    return this.code === -32000
  }
}

export interface AuthMethod {
  id: string
  name: string
  description: string
  /** `terminal`: the agent's own program is started in a terminal with these. `agent`: the agent does it itself when asked. */
  type: 'agent' | 'terminal'
  args: string[]
  env: Record<string, string>
}

export interface AgentHello {
  name: string
  version: string
  auth: AuthMethod[]
  canClose: boolean
  canStatus: boolean
}

export interface PermissionAsk {
  /** The agent's own words for the step. */
  title: string
  /** read, edit, delete, move, search, execute, think, fetch, switch_mode, other: its own label, a hint and no proof. */
  kind: string
  /** The command, where the request carries one. */
  command?: string
  paths: string[]
  options: Array<{ id: string; name: string; kind: string }>
}

export interface TurnResult {
  stop: string
  /** The last message, which is usually its report. */
  said: string
  steps: number
  /** What the agent says it cost. Its own number. */
  cost?: { amount: number; currency: string }
}

export interface ClientOptions {
  /** The folder `fs/*` serves, as this machine names it. */
  root: string
  /** The same folder as the agent sees it (a container has its own path). */
  cwd: string
  /** Serve fs/read_text_file and fs/write_text_file. Off for a container: a write from here would be made outside it. */
  fs: boolean
  /** The person can start the agent in a terminal to sign in (`vara outside login`). */
  terminalSignIn: boolean
  onPermission?: (ask: PermissionAsk) => Promise<'allow' | 'deny' | 'cancel'>
  onStep?: (title: string, steps: number) => void
  /** Any sign of life; the caller's clock for "it went silent" starts again. */
  onLife?: () => void
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Text from the agent as it may be shown: no invisible or direction-changing characters, no terminal control codes. */
export function plain(text: unknown, max = 300): string {
  // eslint-disable-next-line no-control-regex
  return cleanHidden(str(text)).text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').slice(0, max)
}

export class AcpClient {
  private nextId = 1
  private pending = new Map<number, { method: string; resolve: (v: unknown) => void; reject: (e: Error) => void; timer?: ReturnType<typeof setTimeout> }>()
  private parts: string[] = []
  private partsLength = 0
  private total = 0
  private stderr = ''
  private dead: Error | null = null
  private session = ''
  private cancelled = false
  private steps = new Map<string, string>()
  private messages: Array<{ id: string; text: string }> = []
  private cost: TurnResult['cost']
  private onCancel = new Set<() => void>()

  constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    private readonly o: ClientOptions,
  ) {
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (d: string) => this.data(d))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d: string) => {
      this.stderr = (this.stderr + d).slice(-4_000)
      this.o.onLife?.()
    })
    child.on('error', (e) => this.fail(new AcpError(`it could not be started: ${e.message}`)))
    child.on('close', (code) => this.fail(new AcpError(`its program ended${code === null ? '' : ` (code ${code})`}${this.lastWords()}`)))
    child.stdin.on('error', () => {})
  }

  /** What it wrote beside the protocol, for an error message. */
  lastWords(): string {
    const line = plain(this.stderr.trim().split('\n').filter((l) => l.trim()).slice(-3).join(' / '), 400)
    return line ? `: ${line}` : ''
  }

  get log(): string {
    return plain(this.stderr, 4_000)
  }

  private data(chunk: string): void {
    if (this.dead) return
    this.o.onLife?.()
    this.total += chunk.length
    if (this.total > MAX_TOTAL) return this.fail(new AcpError(`it wrote more than ${MAX_TOTAL / 1_000_000} MB and was stopped`))
    // Only the new piece is searched for a line end: looking through the whole buffer again each time makes one endless line cost its square.
    let from = 0
    for (let at = chunk.indexOf('\n'); at >= 0; at = chunk.indexOf('\n', from)) {
      this.parts.push(chunk.slice(from, at))
      const line = this.parts.join('').trim()
      this.parts = []
      this.partsLength = 0
      from = at + 1
      if (line) this.line(line)
      if (this.dead) return
    }
    if (from < chunk.length) {
      this.parts.push(from ? chunk.slice(from) : chunk)
      this.partsLength += chunk.length - from
      if (this.partsLength > MAX_LINE) this.fail(new AcpError('it sent a message that never ends and was stopped'))
    }
  }

  private line(line: string): void {
    let m: Json
    try {
      m = obj(JSON.parse(line))
    } catch {
      return // some programs print logs on stdout although they should not
    }
    if (typeof m['method'] === 'string') {
      if (m['id'] === undefined) return this.notified(m['method'], obj(m['params']))
      void this.asked(m['method'], obj(m['params'])).then(
        (result) => this.write({ jsonrpc: '2.0', id: m['id'], result }),
        (e: Error) => this.write({ jsonrpc: '2.0', id: m['id'], error: { code: e instanceof AcpError && e.code ? e.code : -32603, message: e.message } }),
      )
      return
    }
    const p = typeof m['id'] === 'number' ? this.pending.get(m['id']) : undefined
    if (!p) return
    this.pending.delete(m['id'] as number)
    clearTimeout(p.timer)
    if (m['error']) {
      const e = obj(m['error'])
      const detail = plain(obj(e['data'])['details'] ?? obj(e['data'])['message'] ?? (typeof e['data'] === 'string' ? e['data'] : ''), 300)
      const said = plain(e['message'], 400) || 'an error without words'
      p.reject(new AcpError(`${said}${detail && !said.includes(detail) ? ` (${detail})` : ''}`, typeof e['code'] === 'number' ? e['code'] : undefined))
    } else p.resolve(m['result'])
  }

  private write(m: Json): void {
    if (this.dead || !this.child.stdin.writable) return
    this.child.stdin.write(JSON.stringify(m) + '\n')
  }

  private fail(e: Error): void {
    if (this.dead) return
    this.dead = e
    for (const p of this.pending.values()) (clearTimeout(p.timer), p.reject(e))
    this.pending.clear()
    for (const f of this.onCancel) f()
  }

  /** `timeoutMs` 0: the caller watches the clock itself. */
  private request(method: string, params: Json, timeoutMs: number): Promise<unknown> {
    if (this.dead) return Promise.reject(this.dead)
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      const timer = timeoutMs
        ? setTimeout(() => {
            this.pending.delete(id)
            reject(new AcpError(`it did not answer "${method}" within ${Math.round(timeoutMs / 1000)} s${this.lastWords()}`))
          }, timeoutMs)
        : undefined
      this.pending.set(id, { method, resolve, reject, ...(timer ? { timer } : {}) })
      this.write({ jsonrpc: '2.0', id, method, params })
    })
  }

  async initialize(timeoutMs: number): Promise<AgentHello> {
    const r = obj(
      await this.request(
        'initialize',
        {
          protocolVersion: PROTOCOL,
          clientCapabilities: { fs: { readTextFile: this.o.fs, writeTextFile: this.o.fs }, terminal: false, ...(this.o.terminalSignIn ? { auth: { terminal: true } } : {}) },
          clientInfo: { name: 'vara', title: 'VARA', version: VERSION },
        },
        timeoutMs,
      ),
    )
    if (r['protocolVersion'] !== PROTOCOL) throw new AcpError(`it speaks version ${plain(String(r['protocolVersion'] ?? 'unknown'), 20)} of the protocol, and VARA speaks version ${PROTOCOL}`)
    const info = obj(r['agentInfo'])
    const caps = obj(r['agentCapabilities'])
    const auth: AuthMethod[] = (Array.isArray(r['authMethods']) ? r['authMethods'] : [])
      .map(obj)
      .filter((m) => str(m['id']) && (m['type'] === undefined || m['type'] === 'agent' || m['type'] === 'terminal'))
      .slice(0, 12)
      .map((m) => ({
        id: str(m['id']).slice(0, 200),
        name: plain(m['name'] || m['id'], 80),
        description: plain(m['description'], 300),
        type: m['type'] === 'terminal' ? 'terminal' : 'agent',
        args: Array.isArray(m['args']) ? m['args'].filter((a): a is string => typeof a === 'string').slice(0, 20) : [],
        env: Object.fromEntries(Object.entries(obj(m['env'])).filter((e): e is [string, string] => typeof e[1] === 'string')),
      }))
    return {
      name: plain(info['title'] || info['name'], 80),
      version: plain(info['version'], 40),
      auth,
      canClose: !!obj(caps['sessionCapabilities'])['close'],
      canStatus: !!obj(caps['auth'])['status'],
    }
  }

  /** Whether it is signed in, as it says itself. */
  async authStatus(timeoutMs: number): Promise<'yes' | 'no' | 'unknown'> {
    const s = str(obj(await this.request('auth/status', {}, timeoutMs))['state'])
    return s === 'authenticated' || s === 'not_required' ? 'yes' : s === 'unauthenticated' ? 'no' : 'unknown'
  }

  async authenticate(methodId: string, timeoutMs: number): Promise<void> {
    await this.request('authenticate', { methodId }, timeoutMs)
  }

  async newSession(timeoutMs: number): Promise<void> {
    const r = obj(await this.request('session/new', { cwd: this.o.cwd, mcpServers: [] }, timeoutMs))
    this.session = str(r['sessionId'])
    if (!this.session) throw new AcpError('it opened a session without naming it')
  }

  async prompt(text: string): Promise<TurnResult> {
    const r = obj(await this.request('session/prompt', { sessionId: this.session, prompt: [{ type: 'text', text }] }, 0))
    return { stop: plain(r['stopReason'], 40) || 'unknown', ...this.soFar() }
  }

  /** What there is to report now, also when it never finished. */
  soFar(): Omit<TurnResult, 'stop'> {
    const said = [...this.messages].reverse().find((m) => m.text.trim())?.text ?? ''
    return { said: plain(said, MAX_SAID).trim(), steps: this.steps.size, ...(this.cost ? { cost: this.cost } : {}) }
  }

  /** Ask it to stop, and answer every question of its own that still waits. */
  cancel(): void {
    if (this.cancelled) return
    this.cancelled = true
    for (const f of this.onCancel) f()
    if (this.session) this.write({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.session } })
  }

  private notified(method: string, params: Json): void {
    if (method !== 'session/update' || (this.session && params['sessionId'] !== this.session)) return
    const u = obj(params['update'])
    switch (u['sessionUpdate']) {
      case 'agent_message_chunk': {
        const c = obj(u['content'])
        if (c['type'] !== 'text') return
        const id = str(u['messageId'])
        const last = this.messages.at(-1)
        // Without ids, words after a step are a new message: the last one is then the report and not everything it said on the way.
        if (!last || (id ? last.id !== id : last.id !== `#${this.steps.size}`)) this.messages.push({ id: id || `#${this.steps.size}`, text: '' })
        const m = this.messages.at(-1)!
        if (m.text.length < MAX_SAID) m.text += str(c['text'])
        if (this.messages.length > 200) this.messages.splice(0, 100)
        return
      }
      case 'tool_call':
      case 'tool_call_update': {
        const id = str(u['toolCallId']).slice(0, 200)
        const title = plain(u['title'], 160)
        const fresh = !this.steps.has(id)
        if (this.steps.size < 100_000) this.steps.set(id, title || this.steps.get(id) || '')
        if (fresh) this.o.onStep?.(title, this.steps.size)
        return
      }
      case 'usage_update': {
        const c = obj(u['cost'])
        if (typeof c['amount'] === 'number' && Number.isFinite(c['amount']) && c['amount'] >= 0) this.cost = { amount: c['amount'], currency: plain(c['currency'], 12) }
        return
      }
    }
  }

  private async asked(method: string, params: Json): Promise<unknown> {
    if (method === 'session/request_permission') return this.permission(params)
    if (this.o.fs && method === 'fs/read_text_file') return { content: await this.read(params) }
    if (this.o.fs && method === 'fs/write_text_file') return (await this.save(params), {})
    throw new AcpError(`VARA does not offer ${plain(method, 60)}`, -32601)
  }

  private async permission(params: Json): Promise<unknown> {
    const cancelled = { outcome: { outcome: 'cancelled' } }
    if (this.cancelled || this.dead) return cancelled
    const call = obj(params['toolCall'])
    const raw = call['rawInput']
    const command = commandOf(raw)
    const paths = [
      ...(Array.isArray(call['locations']) ? call['locations'] : []).map((l) => str(obj(l)['path'])),
      ...(Array.isArray(call['content']) ? call['content'] : []).map((c) => (obj(c)['type'] === 'diff' ? str(obj(c)['path']) : '')),
    ].filter(Boolean)
    const options = (Array.isArray(params['options']) ? params['options'] : []).map(obj).map((x) => ({ id: str(x['optionId']), name: plain(x['name'], 120), kind: str(x['kind']) }))
    const ask: PermissionAsk = {
      title: plain(call['title'] || this.steps.get(str(call['toolCallId'])), 300) || 'a step it does not describe',
      kind: str(call['kind']) || 'other',
      ...(command ? { command: plain(command, 4_000) } : {}),
      paths: [...new Set(paths)].slice(0, 50).map((p) => plain(p, 500)),
      options,
    }
    let stop = (): void => {}
    const gone = new Promise<'cancel'>((r) => this.onCancel.add((stop = () => r('cancel'))))
    const answer = await Promise.race([this.o.onPermission?.(ask) ?? Promise.resolve('deny' as const), gone]).finally(() => this.onCancel.delete(stop))
    if (answer === 'cancel' || this.cancelled) return cancelled
    // "Once" where there is a choice: a wider yes than the one that was given is never picked.
    const want = answer === 'allow' ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always']
    const chosen = want.map((k) => options.find((x) => x.kind === k)).find(Boolean)
    // Nothing it offers means what was decided: the step is called off, which no agent may read as a yes.
    return chosen ? { outcome: { outcome: 'selected', optionId: chosen.id } } : cancelled
  }

  /** The path on this machine, or a refusal. Checked again on the open file itself (`opened`). */
  private inside(params: Json): string {
    const given = str(params['path'])
    if (params['sessionId'] !== this.session) throw new AcpError('unknown session', -32002)
    if (!isAbsolute(given)) throw new AcpError('the path must be absolute', -32602)
    const path = resolve(this.o.root, relative(this.o.cwd, given))
    const rel = relative(this.o.root, path)
    if (!staysInside(this.o.root, path) || rel === '') throw new AcpError('refused: that path is outside the project copy', -32602)
    if (hiddenPath(rel)) throw new AcpError('refused: private files (dot-folders, .env, keys, credentials) are not served', -32602)
    return path
  }

  /** The agent runs beside VARA and could put a link in place between the check and the opening: what was really opened is looked at. */
  private async opened(path: string, flags: number): Promise<import('node:fs/promises').FileHandle> {
    const h = await open(path, flags | (constants.O_NOFOLLOW ?? 0), 0o644).catch((e: NodeJS.ErrnoException) => {
      throw e.code === 'ENOENT' ? new AcpError('no such file', -32002) : new AcpError(`refused: ${e.code ?? 'it cannot be opened'}`, -32602)
    })
    const real = process.platform === 'linux' ? await readlink(`/proc/self/fd/${h.fd}`).catch(() => '') : await realpath(path).catch(() => '')
    const root = await realpath(this.o.root)
    const info = await h.stat()
    if (!real || !(real === root || real.startsWith(join(root, '/'))) || !info.isFile() || info.nlink > 1) {
      await h.close()
      throw new AcpError('refused: that is not a plain file of the project copy', -32602)
    }
    return h
  }

  private async read(params: Json): Promise<string> {
    const h = await this.opened(this.inside(params), constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
    try {
      if ((await h.stat()).size > MAX_FILE) throw new AcpError('the file is too large to read this way', -32602)
      const text = await h.readFile('utf8')
      const line = Number.isInteger(params['line']) ? Math.max(1, params['line'] as number) : 1
      const limit = Number.isInteger(params['limit']) ? Math.max(0, params['limit'] as number) : undefined
      if (line === 1 && limit === undefined) return text
      return text.split('\n').slice(line - 1, limit === undefined ? undefined : line - 1 + limit).join('\n')
    } finally {
      await h.close()
    }
  }

  private async save(params: Json): Promise<void> {
    const path = this.inside(params)
    const text = params['content']
    if (typeof text !== 'string') throw new AcpError('content must be text', -32602)
    if (Buffer.byteLength(text) > MAX_FILE) throw new AcpError('that is too much for one file', -32602)
    await mkdir(dirname(path), { recursive: true })
    if (!staysInside(this.o.root, path)) throw new AcpError('refused: that path is outside the project copy', -32602)
    const h = await this.opened(path, constants.O_RDWR | constants.O_CREAT)
    try {
      await h.truncate(0)
      await h.write(text, 0, 'utf8')
    } finally {
      await h.close()
    }
  }

  /** Close the session kindly where the agent knows how; the process itself is ended by whoever started it. */
  async closeSession(hello: AgentHello | undefined): Promise<void> {
    if (hello?.canClose && this.session && !this.dead) await this.request('session/close', { sessionId: this.session }, 2_000).catch(() => {})
    this.child.stdin.end()
  }
}

/** The command in a request's raw input. Agents name it differently; anything unclear stays unknown. */
function commandOf(raw: unknown): string {
  const r = obj(raw)
  for (const k of ['command', 'cmd', 'script']) {
    const v = r[k]
    if (typeof v === 'string' && v.trim()) {
      const args = Array.isArray(r['args']) ? r['args'].filter((a): a is string => typeof a === 'string') : []
      return [v.trim(), ...args].join(' ')
    }
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string')) {
      // ["bash", "-lc", "npm test"] is the command `npm test`.
      const words = v as string[]
      return /^(?:.*\/)?(?:ba|z|da)?sh$/.test(words[0]!) && /^-\w*c$/.test(words[1] ?? '') && words[2] ? words[2] : words.join(' ')
    }
  }
  return ''
}
