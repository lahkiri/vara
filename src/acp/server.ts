import type { Readable } from 'node:stream'
import { spawn, type ChildProcess } from 'node:child_process'
import { isAbsolute, resolve } from 'node:path'
import { prepareAttachment, stage } from '../core/attachments.js'
import { contextStatus, estimateSessionTokens } from '../core/context.js'
import { sessionEngineLines } from '../core/cost-report.js'
import { isWorkIntent } from '../core/intent.js'
import { listSessions, type SessionSummary } from '../core/store.js'
import type { ApprovalRequest, EngineEvent } from '../core/types.js'
import { activeProviderName, chatConfig, chatModel, contextSettingsFor, visionFor } from '../config/providers.js'
import { isChatModel } from '../llm/prove.js'
import type { McpServerConfig } from '../mcp/client.js'
import { scrubAll } from '../security/redact.js'
import { cleanTitle } from '../tui/mentions.js'
import { VERSION } from '../version.js'
import { DrivenSession, NotSetUp, OwnerSide, programName, Refused, workFolder, type Drive, type ProgramSays, type TurnEnd } from '../embed/session.js'
import { INTERNAL_ERROR, INVALID_PARAMS, INVALID_REQUEST, JsonLines, METHOD_NOT_FOUND, RpcError, type RpcId } from '../embed/stdio.js'
import { proofText, SAY } from '../embed/words.js'
import { linkedPath, Updates, type Update } from './updates.js'

/**
 * VARA as an agent of the Agent Client Protocol, version 1 (https://agentclientprotocol.com), over stdio: any editor or
 * program that speaks it can use VARA. The work itself, and who may answer what, is in src/embed/session.ts.
 *
 * The client's `fs` and `terminal` methods are not used. VARA's own file tools keep the version before each change (Undo),
 * refuse private files and links that leave the folder, and are what the proof is read from; its shell gets an
 * environment without VARA's keys and leaves a record of what ran and how it ended. A file or a command that went
 * through the client would have none of that. The price: VARA reads what is saved on disk, not an unsaved buffer.
 */
export const ACP_VERSION = 1
const AUTH_REQUIRED = -32000
const NOT_FOUND = -32002
const PAGE = 50

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})

const COMMANDS = [
  { name: 'proof', description: "VARA's proof for this session: each point, and the check that proves it" },
  { name: 'undo', description: 'Put back the last file changes VARA made here', input: { hint: 'how many (default 1)' } },
  { name: 'compact', description: 'Shorten the older part of the conversation', input: { hint: 'what to keep in mind (optional)' } },
  { name: 'cost', description: 'What this session has cost so far' },
]
const MODES = [
  { id: 'plan', name: 'Plan', description: 'Reads and plans; changes nothing' },
  { id: 'build', name: 'Build', description: 'Changes files and runs commands, and asks first where your rules say so' },
]

interface Open {
  s: DrivenSession
  u: Updates
  /** Said once, before the first answer. */
  first: boolean
  titled: boolean
}

export interface AcpOptions {
  owner?: OwnerSide
  /** Standard error, for the client's log. */
  log?: (line: string) => void
  /** Open VARA's own setup page; the answer closes it (tests bring their own). */
  setupPage?: () => () => void
  /** Where a running VARA can be opened, or null. */
  where?: () => string | null
}

export class AcpAgent {
  readonly rpc: JsonLines
  private readonly owner: OwnerSide
  private readonly sessions = new Map<string, Open>()
  /** Prompts being worked on: the request and its session. */
  private readonly prompts = new Map<RpcId, string>()
  private ready = false
  private program = 'another program'
  private client = { plan: false, notices: false, terminalAuth: false }
  private closeSetup: (() => void) | null = null

  constructor(
    input: Readable,
    write: (line: string) => void,
    private readonly o: AcpOptions = {},
  ) {
    this.owner = o.owner ?? new OwnerSide()
    this.rpc = new JsonLines(input, write, { request: (m, p, id) => this.request(m, p, id), notification: (m, p) => this.notification(m, p) }, o.log)
  }

  /** Until the client goes away; then every session stops, with its state saved. */
  async run(): Promise<void> {
    await this.rpc.closed
    this.closeSetup?.()
    await Promise.all([...this.sessions.values()].map((x) => x.s.close().catch(() => {})))
    this.owner.close()
  }

  private async request(method: string, p: Json, id: RpcId): Promise<unknown> {
    if (method === 'initialize') return this.initialize(p)
    if (!this.ready) throw new RpcError(INVALID_REQUEST, 'Invalid request: send initialize first')
    try {
      switch (method) {
        case 'authenticate':
          return await this.authenticate(p)
        case 'session/new':
          return await this.newSession(p)
        case 'session/load':
          return await this.openSession(p, true)
        case 'session/resume':
          return await this.openSession(p, false)
        case 'session/list':
          return await this.list(p)
        case 'session/close':
          await this.close(p)
          return {}
        case 'session/prompt':
          this.prompts.set(id, String(p['sessionId']))
          return await this.prompt(p).finally(() => this.prompts.delete(id))
        case 'session/set_mode':
          await this.setMode(this.known(p), p['modeId'])
          return {}
        case 'session/set_config_option':
          return await this.setOption(p)
        default:
          throw new RpcError(METHOD_NOT_FOUND, 'Method not found', { method })
      }
    } catch (err) {
      if (err instanceof NotSetUp) throw new RpcError(AUTH_REQUIRED, 'Authentication required: VARA has no working model yet. Set it up with `vara setup`.', { reason: scrubAll(err.message) })
      if (err instanceof Refused) throw new RpcError(INVALID_PARAMS, `Invalid params: ${err.message}`)
      throw err
    }
  }

  private notification(method: string, p: Json): void {
    if (method === 'session/cancel') this.sessions.get(String(p['sessionId']))?.s.cancel()
    // The same said about the request instead of the session. Other requests are quick and simply finish.
    else if (method === '$/cancel_request') this.sessions.get(this.prompts.get(p['requestId'] as RpcId) ?? '')?.s.cancel()
  }

  /* ---------------- the connection ---------------- */

  private async initialize(p: Json): Promise<unknown> {
    if (typeof p['protocolVersion'] !== 'number') throw new RpcError(INVALID_PARAMS, 'Invalid params: protocolVersion must be a number')
    const c = obj(p['clientCapabilities'])
    const info = obj(p['clientInfo'])
    this.program = programName(info['title'] ?? info['name'])
    this.client = { plan: !!c['plan'], notices: !!obj(c['session'])['notices'], terminalAuth: obj(c['auth'])['terminal'] === true }
    // Settings only: whether a model works is said when a session starts, not here.
    await this.owner.reread().catch(() => {})
    this.ready = true
    const cfg = this.owner.config
    return {
      // One version is spoken here; a client that wants another one is told which.
      protocolVersion: ACP_VERSION,
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: cfg ? visionFor(cfg, cfg.provider.model) : false, audio: false, embeddedContext: true },
        mcpCapabilities: { http: true, sse: false },
        sessionCapabilities: { list: {}, resume: {}, close: {} },
      },
      agentInfo: { name: 'vara', title: 'VARA', version: VERSION },
      authMethods: [
        { id: 'vara-setup-page', name: "Set up VARA in the browser", description: 'Opens VARA’s own page on this computer, where you add a model provider and its key' },
        ...(this.client.terminalAuth ? [{ id: 'vara-setup-terminal', name: 'Set up VARA in a terminal', description: 'Runs `vara setup`, where you add a model provider and its key', type: 'terminal', args: ['--setup'] }] : []),
      ],
    }
  }

  /** VARA's keys are typed into VARA and stay there: its page is opened, and this waits until a model works. */
  private async authenticate(p: Json): Promise<unknown> {
    if (p['methodId'] !== 'vara-setup-page') throw new RpcError(INVALID_PARAMS, 'Invalid params: unknown methodId')
    const works = (): Promise<boolean> => this.owner.refresh().then(() => true, () => false)
    if (await works()) return {}
    this.closeSetup?.()
    this.closeSetup = (this.o.setupPage ?? openSetupPage)()
    for (const until = Date.now() + 15 * 60_000; Date.now() < until; ) {
      await new Promise((r) => setTimeout(r, 1_000))
      if (await works()) {
        this.closeSetup?.()
        this.closeSetup = null
        return {}
      }
    }
    throw new RpcError(AUTH_REQUIRED, 'Authentication required: VARA was not set up in time. Run `vara setup` and try again.')
  }

  /* ---------------- sessions ---------------- */

  private known(p: Json): Open {
    const id = String(p['sessionId'] ?? '')
    const x = this.sessions.get(id)
    if (!x) throw new RpcError(NOT_FOUND, 'Resource not found: no such session on this connection', { sessionId: id })
    return x
  }

  /** `bind`: the session the engine's words belong to, which exists only after this. */
  private drive(): Drive & { bind: (x: Open) => void } {
    let x: Open | null = null
    return {
      program: this.program,
      door: 'acp',
      owner: this.owner,
      onEvent: (e) => x && this.event(x, e),
      ask: (r, gone) => (x ? this.ask(x, r, gone) : Promise.resolve('cannot')),
      onWait: (r, why) => x && this.waits(x, r, why),
      bind: (open) => (x = open),
    }
  }

  private async newSession(p: Json): Promise<unknown> {
    const cwd = workFolder(p['cwd'])
    const servers = mcpServers(p['mcpServers'])
    await this.owner.refresh()
    const d = this.drive()
    const s = await DrivenSession.create(d, { cwd, servers, mode: this.owner.config.agent.defaultMode === 'plan' ? 'plan' : 'build' })
    this.opened(s, d.bind)
    return { sessionId: s.id, ...this.state(s) }
  }

  private async openSession(p: Json, replay: boolean): Promise<unknown> {
    const id = String(p['sessionId'] ?? '')
    const cwd = workFolder(p['cwd'])
    const servers = mcpServers(p['mcpServers'])
    await this.owner.refresh()
    if (this.sessions.get(id)?.s.busy) throw new RpcError(INVALID_REQUEST, 'Invalid request: this session is working; cancel it first')
    const d = this.drive()
    const s = await DrivenSession.open(d, id, servers)
    if (!s) throw new RpcError(NOT_FOUND, 'Resource not found: no such session', { sessionId: id })
    const at = s.session.config
    if (resolve(at.cwd) !== cwd && resolve(at.startedIn ?? at.cwd) !== cwd) {
      await s.close()
      throw new RpcError(INVALID_PARAMS, `Invalid params: this session works in ${at.cwd}, not in ${cwd}`)
    }
    await this.sessions.get(id)?.s.close()
    const x = this.opened(s, d.bind)
    x.titled = true
    if (replay) for (const u of x.u.replay(s.session.transcript)) this.update(s.id, u)
    return this.state(s)
  }

  private opened(s: DrivenSession, bind: (x: Open) => void): Open {
    const x: Open = { s, u: new Updates(() => s.session.config.cwd, this.client), first: true, titled: false }
    this.sessions.set(s.id, x)
    bind(x)
    // After the answer that names the session.
    setImmediate(() => this.update(s.id, { sessionUpdate: 'available_commands_update', availableCommands: COMMANDS }))
    return x
  }

  private async close(p: Json): Promise<void> {
    const id = String(p['sessionId'] ?? '')
    const x = this.sessions.get(id)
    this.sessions.delete(id)
    await x?.s.close()
  }

  private async list(p: Json): Promise<unknown> {
    const cwd = p['cwd'] === undefined || p['cwd'] === null ? null : String(p['cwd'])
    if (cwd !== null && !isAbsolute(cwd)) throw new RpcError(INVALID_PARAMS, 'Invalid params: cwd must be an absolute path')
    const from = p['cursor'] === undefined || p['cursor'] === null ? 0 : Number(/^p(\d{1,6})$/.exec(String(p['cursor']))?.[1] ?? NaN)
    if (!Number.isInteger(from)) throw new RpcError(INVALID_PARAMS, 'Invalid params: unknown cursor')
    const mine = (r: SessionSummary): boolean => !r.participant && isAbsolute(r.cwd) && (cwd === null || resolve(r.cwd) === resolve(cwd))
    const all = (await listSessions()).filter(mine)
    return {
      sessions: all.slice(from, from + PAGE).map((r) => ({ sessionId: r.id, cwd: r.cwd, title: cleanTitle(scrubAll(r.objective)), updatedAt: r.updatedAt })),
      ...(all.length > from + PAGE ? { nextCursor: `p${from + PAGE}` } : {}),
    }
  }

  /** Modes both ways: as config options, which newer clients use, and as the older `modes`. */
  private state(s: DrivenSession): Json {
    return { modes: { currentModeId: s.session.config.mode, availableModes: MODES }, configOptions: this.options(s) }
  }

  private options(s: DrivenSession): unknown[] {
    const cfg = this.owner.config
    const { provider, model: now } = chatModel(cfg, s.session.config)
    const models = [...new Set([now, ...Object.keys(cfg.providers[provider]?.models ?? {}).filter(isChatModel)])]
    return [
      { id: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue: s.session.config.mode, options: MODES.map((m) => ({ value: m.id, name: m.name, description: m.description })) },
      { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: now, options: models.map((m) => ({ value: m, name: m })) },
    ]
  }

  private async setMode(x: Open, mode: unknown): Promise<void> {
    // The owner's levels of asking (ask, risky, auto, bypass) are no modes and are not offered here at all.
    if (mode !== 'plan' && mode !== 'build') throw new RpcError(INVALID_PARAMS, 'Invalid params: the mode is plan or build. What VARA does without asking, bypass included, is chosen only in VARA itself.')
    await x.s.setMode(mode)
  }

  private async setOption(p: Json): Promise<unknown> {
    const x = this.known(p)
    if (p['configId'] === 'mode') {
      await this.setMode(x, p['value'])
      this.update(x.s.id, { sessionUpdate: 'current_mode_update', currentModeId: x.s.session.config.mode })
    } else if (p['configId'] === 'model') {
      const all = (this.options(x.s)[1] as { options: Array<{ value: string }> }).options
      if (!all.some((m) => m.value === p['value'])) throw new RpcError(INVALID_PARAMS, 'Invalid params: that model is not set up in VARA')
      x.s.setModel(String(p['value']))
    } else throw new RpcError(INVALID_PARAMS, 'Invalid params: unknown configId')
    return { configOptions: this.options(x.s) }
  }

  /* ---------------- a turn ---------------- */

  private async prompt(p: Json): Promise<unknown> {
    const x = this.known(p)
    const { text, blocks } = await readPrompt(p['prompt'], x.s.session.config.cwd)
    const id = x.s.id
    const command = /^\/([a-z]+)(?:\s+([\s\S]*))?$/.exec(text.trim())
    if (command && COMMANDS.some((c) => c.name === command[1])) {
      if (x.s.busy) throw new RpcError(INVALID_REQUEST, 'Invalid request: VARA is working; cancel it first')
      x.u.spoken = false
      this.update(id, x.u.say(await this.command(x, command[1]!, command[2]?.trim() ?? '')))
      return { stopReason: 'end_turn' }
    }
    const keys = DrivenSession.keysIn(text)
    if (keys) {
      this.update(id, x.u.say(SAY.secret(x.s.lang, keys)))
      return { stopReason: 'refusal' }
    }
    if (!x.s.busy) x.u.spoken = false
    const turn = x.s.prompt(text, blocks)
    if (x.first) {
      x.first = false
      const c = x.s.session.config
      if (c.startedIn) this.update(id, x.u.say(SAY.moved(x.s.lang, c.startedIn, c.cwd)))
      if (x.s.wasBypass) this.update(id, x.u.say(SAY.bypass(x.s.lang)))
      for (const b of x.s.brokenServers()) this.update(id, x.u.say(SAY.server(x.s.lang, b.name, b.error)))
    }
    const end = await turn
    this.wentBy(x)
    if (end.cancelled) return { stopReason: 'cancelled' }
    if (end.error) throw new RpcError(INTERNAL_ERROR, end.error, { state: end.state })
    this.finish(x, end)
    return { stopReason: end.limit ? 'max_turn_requests' : 'end_turn' }
  }

  /** The last words of a turn: why it stopped when that was not said, and the proof when it was work. */
  private finish(x: Open, end: TurnEnd): void {
    const s = x.s.session
    if (end.limit) this.update(s.id, x.u.say(scrubAll(end.limit)))
    else if (end.state === 'failed' && s.stateReason) this.update(s.id, x.u.say(scrubAll(s.stateReason)))
    else if (end.state === 'waiting_user' && !s.pendingQuestion && s.stateReason) this.update(s.id, x.u.say(scrubAll(s.stateReason)))
    const over = end.state === 'completed' || end.state === 'failed' || !!end.limit
    const proof = over && isWorkIntent(s.intent ?? 'chat') ? proofText(s, x.s.lang) : null
    if (proof) this.update(s.id, x.u.say(proof))
  }

  /** What the client's status line shows, from what is known: an unknown price is left out, never shown as nothing. */
  private wentBy(x: Open): void {
    const s = x.s.session
    if (!x.titled) {
      x.titled = true
      this.update(s.id, { sessionUpdate: 'session_info_update', title: x.s.title })
    }
    const c = contextStatus(s, contextSettingsFor(chatConfig(this.owner.config, s.config), s.config.model ?? this.owner.config.provider.model))
    this.update(s.id, { sessionUpdate: 'usage_update', used: Math.min(estimateSessionTokens(s), c.windowTokens), size: c.windowTokens, ...(s.usage.costUsd !== null && !s.usage.costPartial ? { cost: { amount: s.usage.costUsd, currency: 'USD' } } : {}) })
  }

  private async command(x: Open, name: string, arg: string): Promise<string> {
    const { s } = x
    const ar = s.lang === 'ar'
    if (name === 'proof') return proofText(s.session, s.lang) && s.session.transcript.length ? proofText(s.session, s.lang)! : ar ? 'لا شيء يُثبت بعد' : 'Nothing to prove yet'
    if (name === 'cost') return sessionEngineLines(s.session).join('\n')
    if (name === 'undo') {
      const r = await s.undo(Math.max(1, Math.min(200, Math.floor(Number(arg)) || 1)))
      if (r === 'busy') return ar ? 'VARA يعمل الآن.' : 'VARA is working.'
      const lines = [...r.restored.map((f) => `${f.path}: ${f.what}`), ...r.failed.map((f) => `${f.path}: ${f.why}`)]
      return lines.length ? scrubAll(lines.join('\n')) : ar ? 'لا شيء للتراجع عنه.' : 'Nothing to undo.'
    }
    const r = await s.compact(arg || undefined)
    return r && r !== 'busy' ? (ar ? `اختُصرت ${r.folded} رسالة.` : `${r.folded} messages were folded into a summary.`) : ar ? 'لا شيء يُختصر بعد.' : 'Nothing to shorten yet.'
  }

  /* ---------------- what the engine says ---------------- */

  private update(sessionId: string, update: Update): void {
    this.rpc.notify('session/update', { sessionId, update })
  }

  private event(x: Open, e: EngineEvent): void {
    for (const u of x.u.from(e)) this.update(x.s.id, u)
    if (e.type === 'project_untrusted') this.update(x.s.id, x.u.say(SAY.untrusted(x.s.lang, e.files)))
  }

  private waits(x: Open, r: ApprovalRequest, why: string): void {
    this.update(x.s.id, x.u.say(SAY.waits(x.s.lang, r.title, why, this.o.where?.() ?? null, r.expiresAt)))
  }

  private async ask(x: Open, r: ApprovalRequest, gone: AbortSignal): Promise<ProgramSays> {
    const always = r.rule.partial ? [] : [{ optionId: 'allow-session', name: 'Allow exactly this for the rest of this session', kind: 'allow_always' }]
    const q = this.rpc.ask('session/request_permission', {
      sessionId: x.s.id,
      toolCall: x.u.permission(r, x.s.lang),
      options: [{ optionId: 'allow', name: 'Allow once', kind: 'allow_once' }, ...always, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }],
    })
    // It was decided another way (time ran out, the turn was stopped): the client need not show it any more.
    const over = (): void => (this.rpc.notify('$/cancel_request', { requestId: q.id }), q.drop())
    gone.addEventListener('abort', over, { once: true })
    const outcome = obj(obj(await q.answer.finally(() => gone.removeEventListener('abort', over)))['outcome'])
    if (outcome['outcome'] === 'selected' && outcome['optionId'] === 'allow') return { allow: true }
    if (outcome['outcome'] === 'selected' && outcome['optionId'] === 'allow-session' && always.length) return { allow: true, remember: true }
    // "cancelled", an option that was never offered, an answer in another shape: none of them is a yes.
    return { allow: false }
  }
}

/* ---------------- what a client sends ---------------- */

/**
 * The servers a client brings for one session. They are used as written, for this session only, and never saved. Their
 * tools pass the same rules as the owner's own (src/mcp/hub.ts): a tool that changes something asks, what comes back is
 * outside text, and after it every step that sends something out waits for the owner.
 */
function mcpServers(v: unknown): Record<string, McpServerConfig> {
  if (v === undefined || v === null) return {}
  if (!Array.isArray(v) || v.length > 32) throw new Refused('mcpServers must be a list of at most 32 servers')
  const out: Record<string, McpServerConfig> = {}
  const pairs = (list: unknown): Record<string, string> => Object.fromEntries((Array.isArray(list) ? list : []).map((e) => [String(obj(e)['name']), String(obj(e)['value'])]))
  for (const one of v) {
    const s = obj(one)
    const name = s['name']
    if (typeof name !== 'string' || !name.trim()) throw new Refused('every MCP server needs a name')
    if (out[name]) throw new Refused(`two MCP servers have the name ${name}`)
    if (s['type'] === 'http') {
      if (typeof s['url'] !== 'string' || !/^https?:\/\//i.test(s['url'])) throw new Refused(`the MCP server ${name} has no http address`)
      out[name] = { url: s['url'], headers: pairs(s['headers']) }
    } else if (s['type'] === undefined || s['type'] === 'stdio') {
      if (typeof s['command'] !== 'string' || !s['command']) throw new Refused(`the MCP server ${name} has no command`)
      out[name] = { command: s['command'], args: Array.isArray(s['args']) ? s['args'].map(String) : [], env: pairs(s['env']) }
    } else throw new Refused(`the MCP server ${name} uses a transport VARA does not support (${String(s['type'])}); use stdio or http`)
  }
  return out
}

/** A prompt's blocks: the words, and the attachments ready for the session. */
async function readPrompt(v: unknown, cwd: string): Promise<{ text: string; blocks: string[] }> {
  if (!Array.isArray(v) || !v.length) throw new Refused('prompt must be a list of content blocks')
  const words: string[] = []
  const blocks: string[] = []
  const attach = async (name: string, bytes: Buffer): Promise<void> => {
    if (blocks.length >= 20) throw new Refused('at most 20 attachments in one message')
    try {
      blocks.push((await stage(prepareAttachment(name, bytes))).block)
    } catch (err) {
      throw new Refused((err as Error).message)
    }
  }
  const nameOf = (uri: unknown, fallback: string): string => (typeof uri === 'string' && uri ? linkedPath(uri, cwd) : fallback)
  for (const one of v) {
    const b = obj(one)
    if (b['type'] === 'text') words.push(String(b['text'] ?? ''))
    // Only named: the agent opens it itself, through its own rules (a private file asks the owner).
    else if (b['type'] === 'resource_link') words.push(`[linked: ${linkedPath(String(b['uri'] ?? ''), cwd)}]`)
    else if (b['type'] === 'resource') {
      const r = obj(b['resource'])
      const name = nameOf(r['uri'], 'resource')
      if (typeof r['text'] === 'string') await attach(name, Buffer.from(r['text'], 'utf8'))
      else if (typeof r['blob'] === 'string') await attach(name, Buffer.from(r['blob'], 'base64'))
      else throw new Refused('a resource needs text or blob')
      words.push(`[attached: ${name}]`)
    } else if (b['type'] === 'image') await attach(nameOf(b['uri'], `image.${/^image\/(\w+)/.exec(String(b['mimeType']))?.[1] ?? 'png'}`), Buffer.from(String(b['data'] ?? ''), 'base64'))
    else throw new Refused(`VARA does not take ${String(b['type'])} content`)
  }
  const text = words.join('\n').trim()
  if (!text && !blocks.length) throw new Refused('the prompt is empty')
  return { text, blocks }
}

/** VARA's own page in a process of its own, for the time the person needs it. */
function openSetupPage(): () => void {
  const page: ChildProcess = spawn(process.execPath, [...process.execArgv, process.argv[1]!, 'ui', '--local'], { stdio: 'ignore', windowsHide: true })
  page.on('error', () => {})
  return () => void page.kill()
}
