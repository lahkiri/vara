import type { Readable } from 'node:stream'
import { isWorkIntent } from '../core/intent.js'
import { proofOf } from '../core/proof.js'
import { loadSession } from '../core/store.js'
import type { ApprovalRequest, EngineEvent, Mode, Session } from '../core/types.js'
import { scrubAll } from '../security/redact.js'
import { VERSION } from '../version.js'
import { factLines } from '../embed/approvals.js'
import { DrivenSession, NotSetUp, OwnerSide, programName, Refused, workFolder, type ProgramSays } from '../embed/session.js'
import { INVALID_PARAMS, INVALID_REQUEST, JsonLines, METHOD_NOT_FOUND, NO_ANSWER, RpcError, type RpcId } from '../embed/stdio.js'
import { proofText, SAY } from '../embed/words.js'

/**
 * VARA as a server of the Model Context Protocol, over stdio, for programs that speak only that. Six tools: give VARA a
 * task, wait for it, see how it stands, answer it, stop it, read its proof.
 *
 * Both eras of the protocol are spoken. Up to 2025-11-25 a client opens with `initialize`, and VARA may ask it something
 * at any time. From 2026-07-28 there is no opening: every request says its version and what the client can do, and VARA
 * asks by answering "input required", which the client answers by calling again.
 *
 * Work takes longer than clients wait, so no call lasts longer than `HOLD_S`: it answers with the task's id and how it
 * stands, and the work goes on. A task is an ordinary VARA session; its id works after this process is gone.
 */
export const MODERN = '2026-07-28'
/** Newest first. Elicitation exists since 2025-06-18. */
export const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const UNSUPPORTED_VERSION = -32022
const META = 'io.modelcontextprotocol/'
/** The usual client gives up after 60 seconds. */
const HOLD_S = 25
const HOLD_MAX_S = 50
const AT_ONCE = 4

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})

const ID = { type: 'string', description: 'The task_id vara_start gave you' }
const SECONDS = { type: 'integer', minimum: 0, maximum: HOLD_MAX_S, description: `How long to wait for the work before answering (default ${HOLD_S}). The work goes on either way.` }
const MODE = { type: 'string', enum: ['plan', 'build'] }

/** The annotations are about what a call can lead to, not only what it does at once. */
export const TOOLS = [
  {
    name: 'vara_start',
    title: 'Give VARA a task',
    description:
      'Start a coding task in a folder on this computer and get its task_id. VARA is a coding agent of its own: describe the result you want, not the steps. ' +
      'mode "plan" (the default) only reads and answers; mode "build" may change files and run commands, so use it only when the user asked for changes. ' +
      'If the answer says it is still running, call vara_wait. What needs a yes is asked of the person, never of you.',
    inputSchema: {
      type: 'object',
      properties: { objective: { type: 'string', description: 'What should be true at the end' }, cwd: { type: 'string', description: 'Absolute path of the project folder' }, mode: MODE, wait_seconds: SECONDS },
      required: ['objective', 'cwd'],
      additionalProperties: false,
    },
    annotations: { title: 'Give VARA a task', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'vara_wait',
    title: 'Wait for a task',
    description: 'Wait for a running task until it stops, asks something, or the time is over, then get how it stands. The person may be asked for a yes during this call.',
    inputSchema: { type: 'object', properties: { task_id: ID, wait_seconds: SECONDS }, required: ['task_id'], additionalProperties: false },
    // A yes given during this call lets a command run.
    annotations: { title: 'Wait for a task', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'vara_status',
    title: 'How a task stands',
    description: 'How a task stands right now: its state, the last thing VARA said, and what it waits for. Changes nothing and asks nothing.',
    inputSchema: { type: 'object', properties: { task_id: ID }, required: ['task_id'], additionalProperties: false },
    annotations: { title: 'How a task stands', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'vara_reply',
    title: 'Answer or continue a task',
    description:
      "Send a task a message: the answer to VARA's question, a correction while it works, or what to do next. mode \"build\" lets it change files from here on; use it only when the user asked for changes. " +
      'A message is never a yes to something that waits for approval.',
    inputSchema: { type: 'object', properties: { task_id: ID, message: { type: 'string' }, mode: MODE, wait_seconds: SECONDS }, required: ['task_id', 'message'], additionalProperties: false },
    annotations: { title: 'Answer or continue a task', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'vara_stop',
    title: 'Stop a task',
    description: 'Stop a running task now. What it did so far stays; vara_reply goes on from there.',
    inputSchema: { type: 'object', properties: { task_id: ID }, required: ['task_id'], additionalProperties: false },
    annotations: { title: 'Stop a task', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'vara_proof',
    title: "VARA's proof",
    description:
      "VARA's own record of what is proven in a task: each point, the command that checked it, and whether it passed on the final files. Report it as it is: a point that is not proven here is not proven.",
    inputSchema: { type: 'object', properties: { task_id: ID }, required: ['task_id'], additionalProperties: false },
    annotations: { title: "VARA's proof", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
]
const INSTRUCTIONS =
  'VARA is a coding agent that works in a folder on this computer and proves its results. Start with vara_start, follow with vara_wait until it is no longer running, then read vara_proof before you tell the user that something is done.'

/** One request's side of the conversation: which era it is, who asks, and what they can show. */
interface Caller {
  era: 'legacy' | 'modern'
  program: string
  /** The client can show a form to a person. */
  forms: boolean
}
interface Task {
  s: DrivenSession
  program: string
  running: boolean
  /** The last thing VARA said in this turn. */
  said: string
  steps: number
  doing: string
  error?: string
  /** An ordinary approval the program may show, and what takes its answer. */
  asks: Map<string, { r: ApprovalRequest; answer: (a: ProgramSays) => void; /** The person has it before them (legacy: VARA asked the client itself). */ shown: boolean }>
  /** The program can show a form, as its last call said. */
  forms: boolean
  /** Approvals that wait in VARA's own interface. */
  waits: Map<string, { r: ApprovalRequest; why: string }>
  listeners: Set<() => void>
  /** What the person should know about how this task works, e.g. that a folder's instructions were left out. */
  notes: string[]
}

export interface McpServeOptions {
  owner?: OwnerSide
  log?: (line: string) => void
  where?: () => string | null
}

export class VaraMcpServer {
  readonly rpc: JsonLines
  private readonly owner: OwnerSide
  private readonly tasks = new Map<string, Task>()
  /** Set by `initialize`. */
  private legacy: Caller | null = null
  private readonly cancelled = new Map<RpcId, () => void>()

  constructor(
    input: Readable,
    write: (line: string) => void,
    private readonly o: McpServeOptions = {},
  ) {
    this.owner = o.owner ?? new OwnerSide()
    this.rpc = new JsonLines(input, write, { request: (m, p, id) => this.request(m, p, id), notification: (m, p) => this.notification(m, p) }, o.log)
  }

  async run(): Promise<void> {
    await this.rpc.closed
    for (const end of this.cancelled.values()) end()
    await Promise.all([...this.tasks.values()].map((t) => t.s.close().catch(() => {})))
    this.owner.close()
  }

  private notification(method: string, p: Json): void {
    if (method === 'notifications/cancelled') this.cancelled.get(p['requestId'] as RpcId)?.()
  }

  private async request(method: string, p: Json, id: RpcId): Promise<unknown> {
    if (method === 'initialize') return this.initialize(p)
    const meta = obj(p['_meta'])
    const version = meta[`${META}protocolVersion`]
    let who: Caller
    if (version !== undefined) {
      if (version !== MODERN) throw new RpcError(UNSUPPORTED_VERSION, 'Unsupported protocol version', { supported: [MODERN, ...LEGACY], requested: version })
      const can = meta[`${META}clientCapabilities`]
      if (!can || typeof can !== 'object') throw new RpcError(INVALID_PARAMS, `Invalid params: _meta must hold ${META}clientCapabilities`)
      const info = obj(meta[`${META}clientInfo`])
      who = { era: 'modern', program: programName(info['title'] ?? info['name']), forms: showsForms(obj(can)) }
    } else if (this.legacy) who = this.legacy
    // An older client asks nothing before `initialize`, a newer one always says its version: this is neither.
    else throw new RpcError(method === 'server/discover' ? INVALID_PARAMS : INVALID_REQUEST, `Send initialize first (${LEGACY.join(', ')}), or _meta with ${META}protocolVersion "${MODERN}"`)
    const result = await this.answer(method, p, id, who)
    if (result === NO_ANSWER || who.era === 'legacy') return result
    return { resultType: 'complete', ...(result as Json), _meta: { [`${META}serverInfo`]: { name: 'vara', title: 'VARA', version: VERSION } } }
  }

  private async answer(method: string, p: Json, id: RpcId, who: Caller): Promise<unknown> {
    const fresh = who.era === 'modern' ? { ttlMs: 3_600_000, cacheScope: 'public' } : {}
    if (method === 'tools/list') return { tools: TOOLS, ...fresh }
    if (method === 'tools/call') return this.call(p, id, who)
    if (who.era === 'legacy' && method === 'ping') return {}
    if (who.era === 'modern' && method === 'server/discover') return { supportedVersions: [MODERN], capabilities: { tools: {} }, instructions: INSTRUCTIONS, ...fresh }
    if (who.era === 'modern' && method === 'subscriptions/listen') {
      // Nothing here ever changes by itself, so nothing is agreed to; the stream stays open until it is cancelled.
      this.rpc.notify('notifications/subscriptions/acknowledged', { _meta: { [`${META}subscriptionId`]: id }, notifications: {} })
      await new Promise<void>((r) => this.cancelled.set(id, r))
      this.cancelled.delete(id)
      return NO_ANSWER
    }
    throw new RpcError(METHOD_NOT_FOUND, 'Method not found', { method })
  }

  private initialize(p: Json): unknown {
    const want = p['protocolVersion']
    if (typeof want !== 'string') throw new RpcError(INVALID_PARAMS, 'Invalid params: protocolVersion must be a text')
    const version = LEGACY.includes(want) ? want : LEGACY[0]!
    const info = obj(p['clientInfo'])
    this.legacy = { era: 'legacy', program: programName(info['title'] ?? info['name']), forms: version >= '2025-06-18' && showsForms(obj(p['capabilities'])) }
    return { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: 'vara', title: 'VARA', version: VERSION }, instructions: INSTRUCTIONS }
  }

  /* ---------------- the tools ---------------- */

  private async call(p: Json, id: RpcId, who: Caller): Promise<unknown> {
    const tool = TOOLS.find((t) => t.name === p['name'])
    if (!tool) throw new RpcError(INVALID_PARAMS, `Invalid params: unknown tool ${String(p['name'])}`)
    const a = obj(p['arguments'])
    const token = obj(p['_meta'])['progressToken']
    const gone = new AbortController()
    this.cancelled.set(id, () => gone.abort())
    try {
      const wrong = badArgument(tool.inputSchema, a)
      if (wrong) return failed(wrong)
      const hold = (t: Task): Promise<unknown> => this.hold(t, typeof a['wait_seconds'] === 'number' ? a['wait_seconds'] : HOLD_S, gone.signal, who, tool.name === 'vara_wait', typeof token === 'string' || typeof token === 'number' ? token : undefined)
      switch (tool.name) {
        case 'vara_start':
          return await hold(await this.start(a, who))
        case 'vara_reply':
          return await hold(await this.reply(a, who))
        case 'vara_wait': {
          const t = this.tasks.get(String(a['task_id']))
          if (!t) return this.stored(await this.find(a))
          this.takeAnswers(t, p['inputResponses'])
          return await hold(t)
        }
        case 'vara_stop': {
          const t = this.tasks.get(String(a['task_id']))
          if (!t) return this.stored(await this.find(a))
          t.s.cancel()
          // Mostly at once; a tool that cannot be cut short is not waited for.
          await this.quiet(t, 10_000, gone.signal)
          return this.standing(t)
        }
        case 'vara_status': {
          const t = this.tasks.get(String(a['task_id']))
          return t ? this.standing(t) : this.stored(await this.find(a))
        }
        default: {
          const t = this.tasks.get(String(a['task_id']))
          const s = t?.s.session ?? (await this.find(a))
          const lang = t?.s.lang ?? 'en'
          const text = isWorkIntent(s.intent ?? 'chat') ? proofText(s, lang) : null
          if (!text) return { content: [{ type: 'text', text: 'Nothing to prove yet: this was a question, or no work was done.' }], structuredContent: { task_id: s.id, state: s.state, proven: 0, total: 0, points: [] } }
          const proof = proofOf(s)
          const points = proof.points.map((x) => ({ text: scrubAll(x.text), proven: x.proven, ...(x.check ? { check: { state: x.check.state, ...(x.check.command ? { command: scrubAll(x.check.command) } : {}) } } : {}) }))
          return { content: [{ type: 'text', text }], structuredContent: { task_id: s.id, state: s.state, proven: proof.proven, total: proof.total, points } }
        }
      }
    } catch (err) {
      if (err instanceof RpcError) throw err
      if (err instanceof NotSetUp) return failed(`VARA has no working model yet. The user sets it up with \`vara setup\`. (${scrubAll(err.message)})`)
      if (err instanceof Refused) return failed(err.message)
      throw err
    } finally {
      this.cancelled.delete(id)
    }
  }

  private async start(a: Json, who: Caller): Promise<Task> {
    const cwd = workFolder(a['cwd'])
    if ([...this.tasks.values()].filter((t) => t.running).length >= AT_ONCE) throw new Refused(`${AT_ONCE} tasks are running already. Wait for one, or stop one.`)
    await this.owner.refresh()
    const t = this.empty(who)
    t.s = await DrivenSession.create(this.drive(t), { cwd, mode: a['mode'] === 'build' ? 'build' : 'plan' })
    this.tasks.set(t.s.id, t)
    const c = t.s.session.config
    if (c.startedIn) t.notes.push(SAY.moved('en', c.startedIn, c.cwd))
    return this.go(t, String(a['objective']))
  }

  private async reply(a: Json, who: Caller): Promise<Task> {
    let t = this.tasks.get(String(a['task_id']))
    if (!t) {
      await this.find(a)
      await this.owner.refresh()
      t = this.empty(who)
      const s = await DrivenSession.open(this.drive(t), String(a['task_id']))
      if (!s) throw new Refused('there is no such task')
      t.s = s
      this.tasks.set(s.id, t)
    }
    if (a['mode'] === 'plan' || a['mode'] === 'build') await t.s.setMode(a['mode'] as Mode)
    return this.go(t, String(a['message']))
  }

  private empty(who: Caller): Task {
    return { s: null as never, program: who.program, running: false, said: '', steps: 0, doing: '', forms: who.forms, asks: new Map(), waits: new Map(), listeners: new Set(), notes: [] }
  }

  private go(t: Task, message: string): Task {
    const keys = DrivenSession.keysIn(message)
    if (keys) throw new Refused(`the message holds a key or a password (${keys}). It was not sent, and no model has it. The user keeps it with \`vara secret set NAME\`; name it instead.`)
    // While it works, a message reaches it at its next step.
    if (t.running && t.s.steer(message)) return t
    t.running = true
    t.said = ''
    t.error = undefined
    void t.s
      .prompt(message)
      .then((end) => void (end.error && (t.error = end.error)))
      .catch((err: Error) => void (t.error = err instanceof Refused || err instanceof NotSetUp ? err.message : (this.o.log?.(String(err.stack)), 'VARA stopped on an internal error')))
      .finally(() => {
        t.running = t.s.busy
        this.changed(t)
      })
    return t
  }

  private drive(t: Task): Parameters<typeof DrivenSession.create>[0] {
    return {
      program: t.program,
      door: 'mcp',
      owner: this.owner,
      onEvent: (e) => this.event(t, e),
      ask: (r, gone) => this.ask(t, r, gone),
      onWait: (r, why) => (t.waits.set(r.id, { r, why }), this.changed(t)),
    }
  }

  private event(t: Task, e: EngineEvent): void {
    if (e.type === 'turn') t.said = ''
    else if (e.type === 'text') t.said = (t.said + e.delta).slice(-8_000)
    else if (e.type === 'project_untrusted') t.notes = [...new Set([...t.notes, SAY.untrusted('en', e.files)])]
    else if (e.type === 'completed') t.said = scrubAll(e.summary)
    else if (e.type === 'tool_start') {
      t.steps++
      t.doing = e.name.replace(/_/g, ' ')
      this.changed(t)
    } else if (e.type === 'approval_resolved') {
      t.waits.delete(e.id)
      this.changed(t)
    }
  }

  private changed(t: Task): void {
    for (const l of [...t.listeners]) l()
  }

  /** A task that is not running here: only one that came in through this door, so that other chats stay the owner's. */
  private async find(a: Json): Promise<Session> {
    const id = String(a['task_id'] ?? '')
    const s = /^[\w-]{4,64}$/.test(id) ? await loadSession(id).catch(() => null) : null
    if (!s || s.participant || s.config.client?.door !== 'mcp') throw new Refused('there is no such task')
    return s
  }

  /* ---------------- waiting, and asking the person ---------------- */

  /**
   * Answer when the work stops, when a person has to be asked, or when the time is over. In the modern era the question
   * to the person travels in the answer of `vara_wait`: called again with what the person said, it goes on waiting.
   */
  private async hold(t: Task, seconds: number, gone: AbortSignal, who: Caller, mayAsk: boolean, token?: string | number): Promise<unknown> {
    const until = Date.now() + Math.min(HOLD_MAX_S, Math.max(0, seconds)) * 1000
    let n = 0
    const tell = (): void => {
      if (token !== undefined && t.running) this.rpc.notify('notifications/progress', { progressToken: token, progress: ++n, message: `${t.steps} steps${t.doing ? `, now: ${t.doing}` : ''}` })
    }
    t.listeners.add(tell)
    t.forms = who.forms
    // One that waited in VARA before this call is no news.
    const known = new Set(t.waits.keys())
    try {
      while (t.running && !gone.aborted && Date.now() < until && ![...t.waits.keys()].some((id) => !known.has(id))) {
        const open = [...t.asks].filter(([, a]) => !a.shown)
        if (open.length && !who.forms) for (const [, a] of open) a.answer('cannot')
        else if (open.length) {
          if (!mayAsk) break
          return { resultType: 'input_required', inputRequests: Object.fromEntries(open.map(([id, { r }]) => [id, { method: 'elicitation/create', params: { mode: 'form', ...form(r, t.s.lang) } }])) }
        }
        await this.quiet(t, Math.min(until - Date.now(), 5_000), gone, true)
      }
    } finally {
      t.listeners.delete(tell)
    }
    // A cancelled request is not answered; the task itself goes on until vara_stop.
    return gone.aborted ? NO_ANSWER : this.standing(t)
  }

  /** Until the task stops (or, with `any`, until anything happens). */
  private quiet(t: Task, ms: number, gone: AbortSignal, any = false): Promise<void> {
    return new Promise((resolve) => {
      const end = (): void => {
        clearTimeout(timer)
        t.listeners.delete(look)
        gone.removeEventListener('abort', end)
        resolve()
      }
      const look = (): void => void ((any || !t.running) && end())
      const timer = setTimeout(end, Math.max(0, ms))
      t.listeners.add(look)
      gone.addEventListener('abort', end, { once: true })
      if (!t.running || gone.aborted) end()
    })
  }

  private async ask(t: Task, r: ApprovalRequest, gone: AbortSignal): Promise<ProgramSays> {
    if (!t.forms) return 'cannot'
    if (this.legacy) {
      t.asks.set(r.id, { r, shown: true, answer: () => {} })
      gone.addEventListener('abort', () => t.asks.delete(r.id), { once: true })
      const q = this.rpc.ask('elicitation/create', form(r, t.s.lang))
      const over = (): void => (this.rpc.notify('notifications/cancelled', { requestId: q.id, reason: 'no longer waiting' }), q.drop())
      gone.addEventListener('abort', over, { once: true })
      return said(await q.answer.finally(() => (t.asks.delete(r.id), gone.removeEventListener('abort', over))))
    }
    // Modern: the next vara_wait carries it to the client, and the one after that brings the answer.
    return new Promise((resolve) => {
      const answer = (a: ProgramSays): void => (t.asks.delete(r.id), resolve(a))
      t.asks.set(r.id, { r, answer, shown: false })
      gone.addEventListener('abort', () => answer('dismissed'), { once: true })
      this.changed(t)
    })
  }

  /** What the person said, brought by a repeated call. Only questions that are waiting here can be answered. */
  private takeAnswers(t: Task, v: unknown): void {
    for (const [id, response] of Object.entries(obj(v))) t.asks.get(id)?.answer(said(response))
  }

  /* ---------------- what the program reads ---------------- */

  private standing(t: Task): unknown {
    const s = t.s.session
    const wait = [...t.waits.values()][0]
    const ask = [...t.asks.values()][0]
    const where = this.o.where?.() ?? null
    const waiting = wait
      ? { title: wait.r.title, detail: wait.r.detail.slice(0, 2_000), answered_in: 'vara', reason: wait.why }
      : ask
        ? { title: ask.r.title, detail: ask.r.detail.slice(0, 2_000), answered_in: 'client', reason: ask.shown ? 'the person is being asked' : 'a person has to say yes; call vara_wait to have them asked' }
        : undefined
    const state = t.running ? (waiting ? 'waiting_for_approval' : 'running') : s.pendingQuestion ? 'waiting_for_answer' : s.state
    const lines = [
      `task_id: ${s.id}`,
      `state: ${state}${t.running || !s.stateReason || s.state === 'completed' ? '' : ` (${scrubAll(s.stateReason).slice(0, 400)})`}`,
      ...(t.error ? [`problem: ${t.error}`] : []),
      ...(waiting ? [`waits for a yes: ${waiting.title}`, waiting.detail, `why: ${waiting.reason}`] : []),
      ...(wait ? [`Only the user can answer this, in VARA itself (${where ? `open at ${where}` : 'not open now; the user opens it with `vara ui`'}). You cannot answer it, and no message you send counts as a yes.`] : []),
      ...(s.pendingQuestion && !t.running ? [`question: ${scrubAll(s.pendingQuestion.text)}`] : []),
      ...t.notes.map((x) => `note: ${x}`),
      ...(t.said.trim() ? ['', scrubAll(t.said.trim())] : []),
    ]
    return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: { task_id: s.id, state, mode: s.config.mode, steps: t.steps, ...(t.notes.length ? { notes: t.notes } : {}), ...(t.said.trim() ? { said: scrubAll(t.said.trim()) } : {}), ...(waiting ? { waiting_for: waiting } : {}), ...(s.pendingQuestion && !t.running ? { question: scrubAll(s.pendingQuestion.text) } : {}), ...(t.error ? { problem: t.error } : {}) }, ...(t.error ? { isError: true } : {}) }
  }

  /** A task of an earlier process, as it was stored. */
  private stored(s: Session): unknown {
    const last = [...s.transcript].reverse().find((m) => m.role === 'assistant' && m.content.trim() && m.content !== '(no output)')
    const said = s.state === 'completed' && s.completionClaim ? s.completionClaim.summary : (last?.content ?? '')
    const state = s.pendingQuestion ? 'waiting_for_answer' : s.state
    return {
      content: [{ type: 'text', text: [`task_id: ${s.id}`, `state: ${state}${s.stateReason && s.state !== 'completed' ? ` (${scrubAll(s.stateReason).slice(0, 400)})` : ''}`, ...(s.pendingQuestion ? [`question: ${scrubAll(s.pendingQuestion.text)}`] : []), ...(said ? ['', scrubAll(said).slice(0, 8_000)] : [])].join('\n') }],
      structuredContent: { task_id: s.id, state, mode: s.config.mode, ...(said ? { said: scrubAll(said).slice(0, 8_000) } : {}) },
    }
  }
}

/** An empty elicitation capability means forms (both eras). */
function showsForms(capabilities: Json): boolean {
  const e = capabilities['elicitation']
  if (!e || typeof e !== 'object') return false
  return 'form' in e || !('url' in e)
}

/** The question as a form: the exact text of what would run, VARA's facts, and two answers with none chosen before. */
function form(r: ApprovalRequest, lang: 'en' | 'ar'): Json {
  return {
    message: [`VARA: ${r.title}`, '', r.detail, '', ...factLines(r, lang)].join('\n'),
    requestedSchema: {
      type: 'object',
      properties: { decision: { type: 'string', title: lang === 'ar' ? 'قرارك' : 'Your decision', oneOf: [{ const: 'decline', title: lang === 'ar' ? 'ارفض' : 'Decline' }, { const: 'allow', title: lang === 'ar' ? 'اسمح مرة واحدة' : 'Allow once' }] } },
      required: ['decision'],
    },
  }
}

/** Only a sent form that says "allow" is a yes. A closed dialog is no answer: the question then waits in VARA itself. */
function said(v: unknown): ProgramSays {
  const r = obj(v)
  if (r['action'] === 'accept') return { allow: obj(r['content'])['decision'] === 'allow' }
  if (r['action'] === 'decline') return { allow: false }
  return 'dismissed'
}

const failed = (text: string): unknown => ({ content: [{ type: 'text', text }], isError: true })

/** What is wrong with a call's arguments, in words a model can act on, or null. */
function badArgument(schema: { properties: Json; required: string[] }, a: Json): string | null {
  for (const k of schema.required) if (typeof a[k] !== 'string' || !String(a[k]).trim()) return `${k} is needed`
  for (const [k, v] of Object.entries(a)) {
    const p = obj(schema.properties[k])
    if (!p['type']) return `there is no argument ${k}`
    if (p['type'] === 'string' ? typeof v !== 'string' : !Number.isInteger(v)) return `${k} must be a ${p['type'] === 'string' ? 'text' : 'whole number'}`
    if (Array.isArray(p['enum']) && !p['enum'].includes(v)) return `${k} must be one of: ${p['enum'].join(', ')}`
  }
  return null
}
