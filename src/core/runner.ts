import { sessionChanges } from './session-changes.js'
import { sessionLog, type LogEvent } from './event-log.js'
import type { ApprovalDecision, EngineEvent, FollowUp, Session } from './types.js'
import { Engine, type EngineOptions } from './engine.js'
import type { Provider } from '../llm/provider.js'
import { loadSession, saveSession } from './store.js'
import { markRunning } from './run-mark.js'
import type { ContextSettings } from './context.js'
import { killDesktop } from '../tools/desktop-tool.js'
import { undo as undoChanges, undoFile, type UndoResult } from '../tools/file-guard.js'
import { notesPointer, waitingNotes } from './chat-inbox.js'

/**
 * SessionRunner owns the engine lifecycle across pauses and resumes.
 * Each resume creates a fresh Engine over the same persisted Session, so a
 * restarted process picks up exactly where the state snapshot left off.
 */
export class SessionRunner {
  private engine: Engine | null = null
  private running = false
  private pendingFollowUps: Array<{ text: string; guest?: FollowUp['guest'] }> = []
  /** pause() was pressed and the run has not finished unwinding yet. */
  private stopping = false
  /** A message arrived while stopping: the session must run again instead of silently dropping it. */
  private restart = false

  constructor(
    readonly session: Session,
    private readonly provider: Provider,
    private readonly model: string | undefined,
    private readonly onEvent: (event: EngineEvent) => void,
    private readonly contextSettings?: () => ContextSettings,
    private readonly extras: Pick<EngineOptions, 'loadSkills' | 'budgetFor' | 'routeModel' | 'thinkingLevel' | 'shellApproval' | 'rules' | 'privacy' | 'approvalTimeoutMs' | 'modePolicy' | 'swarm' | 'outside' | 'vision' | 'visionModels' | 'admin' | 'interactive' | 'extraTools' | 'internalSecretNames' | 'memoryBlock' | 'mcpSummary' | 'router' | 'providerFor' | 'meter' | 'limits' | 'costSettings'> = {},
  ) {}

  get isRunning(): boolean {
    return this.running
  }

  /**
   * Whether this chat may be told about notes other chats left (agent.otherChats is on and it is the owner's own chat).
   * Set by runner-factory.ts; absent = never.
   */
  notesAllowed?: () => boolean

  /** Queue text to be delivered at the next safe point (or on next start). */
  send(text: string, guest?: FollowUp['guest']): void {
    // Notes from other chats: one line saying they wait, never their text, and never in a chat guests can see.
    if (this.notesAllowed?.() && !this.session.participant && !this.session.shared) text += notesPointer(waitingNotes(this.session.id))
    if (this.running && this.engine && !this.stopping) {
      this.engine.queueFollowUp(text, guest)
      return
    }
    this.pendingFollowUps.push({ text, ...(guest ? { guest } : {}) })
    if (this.running) this.restart = true
  }

  /** Answer an approval the agent is waiting on. */
  resolveApproval(id: string, approved: boolean, note?: string, by?: string, decision?: ApprovalDecision): boolean {
    return this.engine?.resolveApproval(id, approved, note, by, decision) ?? false
  }

  /** False for a request that nobody waits for any more: its time ran out, or the run that asked is gone. */
  waitsFor(id: string): boolean {
    return this.engine?.waitsFor(id) ?? false
  }

  /** Cancel one running sub-agent (by its task id) or, with no id, the whole swarm. False when none is running. */
  cancelAgents(id?: string): boolean {
    return this.engine?.cancelSubagents(id) ?? false
  }

  pause(): void {
    // The desktop kill switch: whatever the agent was about to do on the screen is cancelled at once.
    killDesktop(this.session.id)
    if (this.engine && this.running) {
      this.stopping = true
      this.engine.stop()
      this.session.state = 'paused'
      this.session.stateReason = 'Paused by the user.'
    }
  }

  /** `/undo [n]`: put back the last n file changes the agent made (newest first). Refused while a run is going. */
  async undo(count = 1): Promise<UndoResult | 'busy'> {
    if (this.running) return 'busy'
    return undoChanges(this.session.id, count)
  }

  /** Put one file (or, with no path, every file) back to how it was before this session. Refused while a run is going. */
  async undoPath(path?: string): Promise<UndoResult | 'busy'> {
    if (this.running) return 'busy'
    return path ? undoFile(this.session.id, path) : undoChanges(this.session.id, Number.MAX_SAFE_INTEGER)
  }

  /** `/compact [focus]`: fold the older conversation into a summary now. Refused while a run is going. */
  async compact(focus?: string): Promise<{ folded: number; savedTokens: number } | null | 'busy'> {
    if (this.running) return 'busy'
    const engine = new Engine({ session: this.session, provider: this.provider, model: this.model, contextSettings: this.contextSettings, ...this.extras, onEvent: this.onEvent })
    const result = await engine.compactNow(focus)
    await saveSession(this.session)
    if (result) {
      const event: EngineEvent = { type: 'compacted', folded: result.folded, savedTokens: result.savedTokens, auto: false }
      this.onEvent(event)
      sessionLog(this.session.id).append(event as unknown as LogEvent)
    }
    return result
  }

  /** How much this session changed so far, kept with it so a list of sessions can say so without reading files. */
  private async measure(): Promise<void> {
    const c = await sessionChanges(this.session.id).catch(() => null)
    if (c?.files.length) this.session.changed = { files: c.files.length, adds: c.adds, dels: c.dels }
    else if (c) delete this.session.changed
  }

  async start(): Promise<Session> {
    if (this.running) return this.session
    this.running = true
    const unmark = markRunning(this.session.id, this.session.config.client?.program)
    try {
      do {
        this.restart = false
        this.stopping = false
        this.engine = new Engine({
          session: this.session,
          provider: this.provider,
          model: this.model,
          contextSettings: this.contextSettings,
          ...this.extras,
          onEvent: this.onEvent,
        })
        const engine = this.engine
        const given = new Set(this.pendingFollowUps.map((f) => engine.queueFollowUp(f.text, f.guest)))
        this.pendingFollowUps = []
        try {
          await this.engine.run()
        } finally {
          // What the stopped run never got to show the model waits for the next start.
          const late = this.engine.takeUninjected()
          this.pendingFollowUps.unshift(...late)
          this.engine = null
          await this.measure()
          await saveSession(this.session)
          // A message that came in as the run was ending (it had stopped looking) runs now, not at the person's next
          // message; a person who answers fast can hit that moment several times in a row. Not after a pause (they
          // stopped it), and not for what this run was started with and could not take (a spent budget): that would loop.
          if (!this.stopping && late.some((f) => !given.has(f.id))) this.restart = true
        }
        // A message sent while the run was stopping starts the session again (it used to be dropped).
      } while (this.restart)
    } finally {
      unmark()
      this.running = false
      this.stopping = false
    }
    return this.session
  }

  /** Reloads the session from disk (e.g. after an external edit). */
  static async reload(id: string): Promise<Session | null> {
    return loadSession(id)
  }
}
