import { existsSync, statSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'
import type { VaraConfig } from '../config/config.js'
import { loadConfig } from '../config/config.js'
import { chatModel, ensureProviders } from '../config/providers.js'
import { adoptStaged, neutralize } from '../core/attachments.js'
import { sessionLog } from '../core/event-log.js'
import { layCard, type CardAnswer } from '../core/owner-desk.js'
import { wholeObjective } from '../core/proof.js'
import { runsElsewhere } from '../core/run-mark.js'
import { makeSessionRunner } from '../core/runner-factory.js'
import type { SessionRunner } from '../core/runner.js'
import { createSession, CreateSessionInput } from '../core/session.js'
import { changedElsewhere, loadSession, saveSession, seenSession } from '../core/store.js'
import type { ApprovalDecision, ApprovalRequest, EngineEvent, Mode, Session, SessionState } from '../core/types.js'
import type { Provider } from '../llm/provider.js'
import type { McpServerConfig } from '../mcp/client.js'
import { McpHub, sanitizeName } from '../mcp/hub.js'
import { previews } from '../preview/manager.js'
import { buildProvider } from '../runtime.js'
import { registerSecret, scrubAll } from '../security/redact.js'
import { buildShellEnv, internalSecretNames } from '../security/shell-env.js'
import { typedSecrets } from '../security/typed-secrets.js'
import { disabledFeatures } from '../server/features.js'
import { stopCommands } from '../tools/shell-tool.js'
import type { Tool } from '../tools/types.js'
import { cleanTitle, withBlocks } from '../tui/mentions.js'
import { ownerOnly } from './approvals.js'
import { langOf, type Lang } from './words.js'

/**
 * A VARA session that another program drives: an editor over the Agent Client Protocol (src/acp), an agent over the
 * Model Context Protocol (src/mcp/serve.ts). It is the same engine, tools, permissions, record and stored session as
 * everywhere else. What differs is who is at the other end, and so:
 *
 * - the program may answer ordinary approvals only (approvals.ts); the others go to the owner's desk;
 * - bypass is never on here, and publishing always asks, whatever the owner's settings allow elsewhere;
 * - VARA's own settings are not changed from here: the agent does not get those tools.
 */

/** No model provider works yet: the client is told to sign in, which here means setting VARA up. */
export class NotSetUp extends Error {}
/** Something the client asked for that cannot be. */
export class Refused extends Error {}

/** The owner's settings, provider and MCP servers, read again while the work goes on: what is made stricter in VARA counts here too. */
export class OwnerSide {
  config!: VaraConfig
  provider!: Provider
  readonly hub = new McpHub()
  private servers = ''
  private connecting: Promise<unknown> = Promise.resolve()

  constructor(private readonly make: (c: VaraConfig) => Promise<Provider> = async (c) => (await buildProvider(c)).provider) {}

  async reread(): Promise<void> {
    this.config = ensureProviders(await loadConfig())
  }

  /** For a new session or a new turn. Throws `NotSetUp` when no model can be reached. */
  async refresh(): Promise<void> {
    await this.reread()
    try {
      // Always anew: the key in the vault may be another one, which the settings do not show.
      this.provider = await this.make(this.config)
    } catch (err) {
      throw new NotSetUp((err as Error).message)
    }
    const s = JSON.stringify(this.config.mcp.servers)
    if (s === this.servers) return
    this.servers = s
    this.connecting = this.hub.sync(this.config.mcp.servers as never)
  }

  /** Slow or broken servers must not hold up the work: their tools are there from the turn after they answer. */
  async connected(): Promise<void> {
    await settled(this.connecting, 10_000)
  }

  close(): void {
    this.hub.closeAll()
  }
}

const settled = (p: Promise<unknown>, ms: number): Promise<unknown> => {
  let t: ReturnType<typeof setTimeout> | undefined
  return Promise.race([p.catch(() => {}), new Promise((r) => (t = setTimeout(r, ms)))]).finally(() => clearTimeout(t))
}

/** The owner's servers and the ones this program brought along, seen as one. */
class Both extends McpHub {
  constructor(
    private readonly own: McpHub,
    private readonly theirs: McpHub,
  ) {
    super()
  }
  override tools(exclude?: ReadonlySet<string>): Tool<never>[] {
    return [...this.own.tools(exclude), ...this.theirs.tools(exclude)]
  }
  override summary(exclude?: ReadonlySet<string>): string {
    return [this.own.summary(exclude), this.theirs.summary(exclude)].filter(Boolean).join('\n')
  }
}

/** The name a server of the program gets here. Apart from the owner's: a rule made for their "github" is not for this one. */
const brought = (name: string): string => `client_${sanitizeName(name).slice(0, 40)}`

/** What the program says to a question it may answer. `cannot`: it has no way to show one. */
export type ProgramSays = { allow: boolean; remember?: boolean } | 'dismissed' | 'cannot'

export interface Drive {
  /** The program's own name, as it gave it. Shown and recorded, never trusted. */
  program: string
  door: 'acp' | 'mcp'
  owner: OwnerSide
  onEvent: (e: EngineEvent) => void
  /** Show an ordinary approval. Aborted when it is no longer waiting. Absent: it cannot. */
  ask?: (r: ApprovalRequest, gone: AbortSignal) => Promise<ProgramSays>
  /** This one waits in VARA's own interface, and why. */
  onWait: (r: ApprovalRequest, why: string) => void
}

/** How a turn ended. */
export interface TurnEnd {
  state: SessionState
  cancelled: boolean
  /** A limit of this run was reached. */
  limit?: string
  /** The model or the provider failed, in its own words. */
  error?: string
}

/** A name a program gave itself, safe to show and to keep. */
export const programName = (v: unknown): string => (typeof v === 'string' ? scrubAll(v).replace(/[^\p{L}\p{N} ._()-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40) : '') || 'another program'

/** A folder a program may name: absolute, there, and inside the fence of a hosted VARA. */
export function workFolder(path: unknown): string {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new Refused('cwd must be an absolute path')
  const at = resolve(path)
  const fence = (process.env['VARA_FOLDER_ROOT'] ?? '').trim()
  if (fence && at !== resolve(fence) && !at.startsWith(resolve(fence) + sep)) throw new Refused('that folder is outside the area this VARA allows')
  if (!existsSync(at) || !statSync(at).isDirectory()) throw new Refused('cwd is not a folder that exists')
  return at
}

export class DrivenSession {
  lang: Lang = 'en'
  /** Said once, when the session was opened. */
  wasBypass = false
  private runner: SessionRunner | null = null
  private readonly theirs: McpHub
  /** Messages are numbered; every one up to `cut` was cancelled. A message sent right after a cancel is a new one. */
  private sent = 0
  private cut = 0
  private turns: Promise<unknown> = Promise.resolve()
  private queued = 0
  /** Approvals waiting now: how to take each one back. */
  private readonly waiting = new Map<string, () => void>()
  private limit: string | undefined
  private error: string | undefined

  private constructor(
    public session: Session,
    /** False until the first message: an empty session is not stored. */
    private stored: boolean,
    private readonly d: Drive,
    readonly servers: Record<string, McpServerConfig>,
  ) {
    const c = d.owner.config
    this.theirs = new McpHub(buildShellEnv(process.env, {}, { internal: internalSecretNames(c), guest: false }).env)
    this.lang = langOf(session.transcript.filter((m) => m.role === 'user').at(-1)?.content ?? '')
  }

  static async create(d: Drive, o: { cwd: string; mode?: Mode; servers?: Record<string, McpServerConfig> }): Promise<DrivenSession> {
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: o.mode ?? 'build', objective: 'New session', cwd: o.cwd, auto: true, allowPublish: false }), d.owner.config)
    const s = new DrivenSession(session, false, d, o.servers ?? {})
    await s.connect()
    return s
  }

  static async open(d: Drive, id: string, servers: Record<string, McpServerConfig> = {}): Promise<DrivenSession | null> {
    if (!/^[\w-]{4,64}$/.test(id)) return null
    seenSession(id)
    const session = await loadSession(id).catch(() => null)
    // A guest's own session is not the owner's to hand on, and this program is no guest of theirs.
    if (!session || session.participant) return null
    const s = new DrivenSession(session, true, d, servers)
    s.lower()
    await s.connect()
    return s
  }

  get id(): string {
    return this.session.id
  }
  get busy(): boolean {
    return this.queued > 0
  }
  get title(): string {
    return cleanTitle(scrubAll(this.session.config.objective)).slice(0, 100)
  }

  /** Bypass and a standing permission to publish were given to VARA's own screens, not to a program. */
  private lower(): void {
    if (this.session.config.permissions === 'bypass') {
      delete this.session.config.permissions
      this.wasBypass = true
    }
    this.session.config.allowPublish = false
    this.session.config.client = { surface: 'program', program: this.d.program, door: this.d.door, lang: this.lang }
  }

  /** The owner's settings as they are now, except that publishing asks. */
  private config(): VaraConfig {
    return { ...this.d.owner.config, allowPublish: false }
  }

  private async connect(): Promise<void> {
    if (!Object.keys(this.servers).length || disabledFeatures().has('mcp')) return
    // What they carry in are credentials: they must not come back out in what a tool prints.
    for (const c of Object.values(this.servers)) {
      for (const [k, v] of Object.entries(c.env ?? {})) if (/key|token|secret|pass|auth|cred|cookie/i.test(k)) registerSecret(v, k)
      for (const [k, v] of Object.entries(c.headers ?? {})) if (/key|token|secret|auth|cookie/i.test(k)) registerSecret(v.replace(/^(Bearer|Basic) /i, ''), k)
    }
    const named = Object.fromEntries(Object.entries(this.servers).map(([n, c]) => [brought(n), c]))
    await settled(this.theirs.sync(named), 8_000)
  }

  /** The program's own servers that did not start, with what they said. */
  brokenServers(): Array<{ name: string; error: string }> {
    if (Object.keys(this.servers).length && disabledFeatures().has('mcp')) return Object.keys(this.servers).map((name) => ({ name, error: 'MCP servers are turned off on this VARA' }))
    const names = Object.keys(this.servers)
    return this.theirs.view(Object.fromEntries(names.map((n) => [brought(n), this.servers[n]!]))).flatMap((v, i) => (v.status === 'error' ? [{ name: names[i]!, error: scrubAll(v.error).slice(0, 300) }] : []))
  }

  /* ---------------- a turn ---------------- */

  /**
   * Send a message and work until VARA stops. Turns follow one another; `cancel` ends the one that runs and those that
   * wait. `blocks` are prepared attachments (core/attachments.ts).
   */
  prompt(text: string, blocks: string[] = []): Promise<TurnEnd> {
    this.queued++
    if (text.trim()) this.lang = langOf(text)
    const n = ++this.sent
    const turn = this.turns.then(async () => {
      try {
        return await this.turn(text, blocks, () => n <= this.cut)
      } finally {
        this.queued--
      }
    })
    this.turns = turn.catch(() => {})
    return turn
  }

  /** Tell the work that is going on something more: it hears it at its next step. False when nothing is going on. */
  steer(text: string): boolean {
    if (!this.runner?.isRunning || this.sent <= this.cut) return false
    this.runner.send(neutralize(text.trim()))
    return true
  }

  /** The names of the keys or passwords in a message, if there are any: such a message is not sent. */
  static keysIn(text: string): string | null {
    const found = typedSecrets(text)
    return found.length ? [...new Set(found.map((f) => f.name))].join(', ') : null
  }

  private async turn(text: string, blocks: string[], cancelled: () => boolean): Promise<TurnEnd> {
    if (cancelled()) return { state: this.session.state, cancelled: true }
    if (this.stored && changedElsewhere(this.id)) {
      // The owner went on with it in VARA itself.
      seenSession(this.id)
      const now = await loadSession(this.id)
      if (now) this.session = now
      this.lower()
    }
    const other = this.stored ? runsElsewhere(this.id) : null
    if (other) throw new Refused(`this session is working in ${other.by ?? 'another VARA'} right now`)
    await this.d.owner.refresh()
    await this.d.owner.connected()
    const s = this.session
    const typed = neutralize(text.trim()) || '(see the attached files)'
    const message = withBlocks(typed, blocks)
    await adoptStaged(s.id, message)
    this.limit = this.error = undefined
    s.config.model = chatModel(this.d.owner.config, s.config).model
    s.config.client = { surface: 'program', program: this.d.program, door: this.d.door, lang: this.lang }
    // These words were written by a program, not by a person at VARA: steps that send something out ask a person.
    if (this.d.door === 'mcp') s.taint ??= { by: `instructions from ${this.d.program}`, kind: 'mcp', detail: this.d.program, at: new Date().toISOString() }
    const runner = makeSessionRunner({
      session: s,
      provider: () => this.d.owner.provider,
      config: () => this.config(),
      hub: new Both(this.d.owner.hub, this.theirs),
      onEvent: (e) => this.event(e),
      interactive: true,
    })
    if (!this.stored) {
      s.config.objective = message
      s.activeRequirements = [wholeObjective(message)]
      this.stored = true
      await saveSession(s)
    } else runner.send(message)
    sessionLog(s.id).append({ type: 'message', author: { id: 'owner', name: this.d.program, owner: true }, text: typed })
    if (cancelled()) return { state: s.state, cancelled: true }
    this.runner = runner
    try {
      await runner.start()
    } finally {
      this.runner = null
      for (const end of [...this.waiting.values()]) end()
      sessionLog(s.id).flushText()
      await sessionLog(s.id).drain()
    }
    return { state: s.state, cancelled: cancelled(), ...(this.limit ? { limit: this.limit } : {}), ...(this.error && s.state === 'paused' ? { error: this.error } : {}) }
  }

  /** Stop the work now, the command that is running included. What was done stays, and the next message goes on from it. */
  cancel(): void {
    if (!this.queued) return
    this.cut = this.sent
    this.runner?.pause()
    stopCommands(this.id)
  }

  undo(count: number): ReturnType<SessionRunner['undo']> {
    return this.idle().undo(count)
  }
  compact(focus?: string): ReturnType<SessionRunner['compact']> {
    return this.idle().compact(focus)
  }
  private idle(): SessionRunner {
    return makeSessionRunner({ session: this.session, provider: () => this.d.owner.provider, config: () => this.config(), hub: this.d.owner.hub, onEvent: () => {}, interactive: true })
  }

  async setMode(mode: Mode): Promise<void> {
    this.session.config.mode = mode
    delete this.session.config.customMode
    if (this.stored && !this.busy) await saveSession(this.session)
  }
  /** For the next turn: a run keeps the model it started with. */
  setModel(model: string): void {
    this.session.config.model = model
  }

  async close(): Promise<void> {
    this.cancel()
    await this.turns
    this.theirs.closeAll()
    await previews.stop(this.id)
  }

  /* ---------------- approvals ---------------- */

  private event(e: EngineEvent): void {
    if (e.type === 'turn') void this.d.owner.reread().catch(() => {})
    else if (e.type === 'budget_exhausted') this.limit = e.reason
    else if (e.type === 'error') this.error = scrubAll(e.message)
    else if (e.type === 'approval_resolved') this.waiting.get(e.id)?.()
    this.d.onEvent(e)
    // After the engine has written it down as waiting: an answer before that would find nothing.
    if (e.type === 'approval_request') setImmediate(() => void this.route(e.request))
  }

  private async route(asked: ApprovalRequest): Promise<void> {
    // "You asked: …" would be untrue on this card: a program wrote these words.
    const r: ApprovalRequest = this.d.door === 'mcp' && asked.facts ? { ...asked, facts: asked.facts.map((f) => (f.key === 'whyAsked' ? { label: f.label, text: f.text.replace(/^You asked:/, `${this.d.program} asked:`) } : f)) } : asked
    const runner = this.runner
    if (!runner?.waitsFor(r.id)) return
    // Trusting a folder is the owner's, and waiting for it would hold up every first message: the work goes on without
    // the folder's own instructions, which is what a "no" means there.
    if (r.action === 'project_trust') return void runner.resolveApproval(r.id, false, 'a folder is trusted in VARA itself', 'nobody here')
    const why = ownerOnly(r, (to) => to.startsWith('client_'))
    const gone = new AbortController()
    this.waiting.set(r.id, () => (this.waiting.delete(r.id), gone.abort()))
    if (!why && this.d.ask) {
      const says = await this.d.ask(r, gone.signal).catch((): ProgramSays => 'cannot')
      if (gone.signal.aborted) return
      if (typeof says === 'object') {
        const decision: ApprovalDecision | undefined = says.remember && !r.rule.partial ? { scope: 'session', duration: 'always', ruleKind: 'exact', rulePattern: r.rule.pattern } : undefined
        // A decision that does not fit is not taken: then it is this one time only.
        const by = `client:${this.d.program}`
        if (!runner.resolveApproval(r.id, says.allow, undefined, by, decision)) runner.resolveApproval(r.id, says.allow, undefined, by)
        return
      }
    }
    try {
      const takeBack = await layCard({ session: this.id, title: this.title, program: this.d.program, request: r }, (a: CardAnswer) => {
        if (!runner.resolveApproval(r.id, a.approved, undefined, a.by, a.decision)) runner.resolveApproval(r.id, false, 'the answer did not fit the request', a.by)
      })
      if (gone.signal.aborted) return takeBack()
      this.waiting.set(r.id, () => (this.waiting.delete(r.id), gone.abort(), takeBack()))
      this.d.onWait(r, why ?? 'this program cannot show the question')
    } catch (err) {
      // No vault, a full disk: nobody could ever answer, so it is a no, with the reason.
      runner.resolveApproval(r.id, false, `it needs your yes in VARA itself, and the question could not be put there (${scrubAll((err as Error).message)})`, 'nobody here')
    }
  }
}
