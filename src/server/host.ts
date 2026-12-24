import { openShelf } from '../tools/shelf.js'
import { disabledFeatures } from './features.js'
import { tooWide, listDir, rawFile, readText, searchTree, type TreeEntry } from './file-tree.js'
import { sameClient, type ClientInfo } from '../core/surfaces.js'
import type { ApprovalDecision, ApprovalRequest, ApprovalRule, EngineEvent, PermissionMode, Session } from '../core/types.js'
import type { GithubAccount } from '../github/account.js'
import type { GithubBroker } from '../github/broker.js'
import { audit } from '../security/audit.js'
import { typedSecrets } from '../security/typed-secrets.js'
import { listSecrets, setSecret } from '../security/vault.js'
import { approvalRules, folderKey, forgetApprovalRule, validateApprovalDecision } from '../core/approval-rules.js'
import { PERMISSION_MODES } from '../core/types.js'
import type { Provider } from '../llm/provider.js'
import type { VaraConfig } from '../config/config.js'
import { buildShellEnv, internalSecretNames } from '../security/shell-env.js'
import { existsSync, statSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { createSession, CreateSessionInput } from '../core/session.js'
import { contextStatus, estimateSessionTokens } from '../core/context.js'
import { limitOf, runUsage } from '../core/budget.js'
import { activeProviderName, chatConfig, chatModel, contextSettingsFor, visionFor } from '../config/providers.js'
import { latestPlan } from '../tools/todo-tool.js'
import { BrowserApi } from './browser-api.js'
import { ownFolderOn } from '../core/own-folders.js'
import type { Browsers } from '../browser/chats.js'
import { findModel } from '../llm/registry.js'
import { keySource } from '../runtime.js'
import { cleanTitle, expandMentions, withBlocks } from '../tui/mentions.js'
import { adoptStaged, attachmentsDir, dropFile, keptFiles, neutralize, readAttachment, type KeptFile } from '../core/attachments.js'
import { Uploads, type UploadInfo } from './uploads.js'
import { previews, type PreviewInfo } from '../preview/manager.js'
import { gitBranch } from '../core/git-branch.js'
import { proofOf, type Proof } from '../core/proof.js'
import { sessionChanges } from '../core/session-changes.js'
import { changedElsewhere, findSessionByUid, listSessions, loadSession, saveSession, seenSession, standing, type SessionSummary } from '../core/store.js'
import type { Card, OwnerDesk } from '../core/owner-desk.js'
import { runsElsewhere } from '../core/run-mark.js'
import { dropSessionLog, sessionLog, type LogEvent, type LogRecord } from '../core/event-log.js'
import { personWords } from '../core/follow-up.js'
import { isChatModel } from '../llm/prove.js'
import { sessionProblem, type ProblemCode } from '../core/problem.js'
import { cleanWorkspaceInput, createWorkspace, deleteWorkspace, getWorkspace, listWorkspaces, updateWorkspace, type Workspace } from '../core/workspaces.js'
import type { SharedNote } from '../core/chat-inbox.js'
import { SessionRunner } from '../core/runner.js'
import { makeSessionRunner } from '../core/runner-factory.js'
import type { McpHub } from '../mcp/hub.js'
import { registerSecret, scrubAll } from '../security/redact.js'
import { agentChips, allAgents, type AgentChip } from '../core/agents.js'
import { VERSION } from '../version.js'
import { modeNames, resolveModeChoice } from '../core/modes.js'
import { discoverAllSkills } from '../core/skills.js'
import { AccessStore, authorize, type Action, type Principal, type SessionRef, type Usage } from './access.js'
import { projectInputs, trustProject } from '../security/project-trust.js'
import { readProjectInstructions } from '../core/project.js'

/** What clients receive: engine events plus what only the host knows. */
export type HostEvent =
  | EngineEvent
  | { type: 'message'; author: { id: string; name: string; owner: boolean }; text: string; /** Names of what was attached. */ files?: string[]; clientMsgId?: string }
  | { type: 'revoked' }
  /** The client missed events it can no longer get (host restarted, or it was away longer than the buffer): reload the session. */
  | { type: 'resync' }
  | { type: 'grant'; grant: unknown }
  /** Another provider is in use now: this chat goes on with its model, since the old one is not there. */
  | { type: 'model_changed'; from: string; model: string; provider: string }
  /** The owner changed what this session may do without asking. */
  | { type: 'permissions'; permissions: PermissionMode }
  /** The session was moved here from a phone: its words came with it; its tool steps there are summarised. */
  | { type: 'imported'; from: 'phone'; messages: number; phoneCostUsd: number | null; phoneCostPartial: boolean; phoneFiles: string[] }

export interface StampedEvent {
  /**
   * The event's number in the session log (event-log.ts `seq`): increasing by one, stored, the same
   * across host restarts. Absent for live-only events (reasoning, `revoked`, `resync`), which carry no
   * place in the log.
   */
  id?: number
  at: string
  event: HostEvent
}

export type Result<T> = { ok: true; value: T } | { ok: false; status: 400 | 403 | 404 | 409 | 410 | 422; error: string }

/**
 * What the owner's phone is told about across every session (`GET /api/inbox/events`): the agent needs an answer,
 * an answer was given (on any device), or a run ended. Nothing else, so a phone can keep this open all day.
 */
export interface InboxItem {
  sessionId: string
  title: string
  at: string
  /** The event's number in that session's log. */
  seq?: number
  event:
    | { type: 'approval_request'; request: ApprovalRequest }
    | { type: 'approval_resolved'; id: string; approved: boolean; by?: string; expired?: boolean; waitedMs?: number; decision?: ApprovalDecision; editedDetail?: string; autoRule?: boolean }
    | { type: 'question'; question: { id: string; text: string; at: string } }
    | { type: 'question_answered'; id: string }
    | { type: 'state'; state: string; reason?: string }
}
/** Run states worth a notification. */
const INBOX_STATES = new Set(['waiting_user', 'completed', 'failed', 'paused', 'stopped', 'interrupted', 'ready'])
/** A client's own id for a request, so a retry after a lost answer does not do it twice. */
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/
const ONCE_TTL = 10 * 60_000
const fail = (status: 400 | 403 | 404 | 409 | 410 | 422, error: string): { ok: false; status: 400 | 403 | 404 | 409 | 410 | 422; error: string } => ({ ok: false, status, error })

/** The model was asked and has not answered yet, or the request goes out again by itself (the owner sees the reason). */
export interface Waiting {
  phase: 'asking' | 'again'
  since: string
  model: string
  code?: string
  reason?: string
  attempt?: number
  of?: number
  inMs?: number
}

interface Live {
  session: Session
  runner: SessionRunner
  /** Stops delivering this session's log to the listeners below. */
  unlog: () => void
  listeners: Set<{ principal: Principal; send: (e: StampedEvent) => void; close: () => void }>
  /** Provider generation the runner was built with. */
  pv: number
  /** What the run waits for right now, until the model says or does something. */
  waiting?: Waiting
  /** A guest's own session: model calls left under their grant, set before each run (absent = no cap). */
  callsLeft?: number
  /** A guest's session: its total cost may not reach this (what is left of their spending limit). */
  costCeiling?: number
}

/** The proof as a client may show it: every text cleaned, requirement prefixes removed. */
function proofView(s: Session): Proof {
  const p = proofOf(s)
  return {
    ...p,
    points: p.points.map((x) => ({ ...x, text: cleanTitle(scrubAll(x.text)), files: x.files.map(scrubAll), ...(x.check ? { check: { ...x.check, ...(x.check.command ? { command: scrubAll(x.check.command) } : {}) } } : {}) })),
  }
}

export interface HostOptions {
  config: () => VaraConfig
  provider: () => Provider
  hub: McpHub
  access: AccessStore
  /** The folder every session (guests' included) works in. */
  cwd: string
  /** A newer release, when the quiet check found one (owner only; never blocks anything). */
  update?: () => { current: string; latest: string; url: string } | undefined
  /** Bumps whenever the active provider/model/key changes, so idle runners are rebuilt. */
  providerVersion?: () => number
  /** Apply and save a changed config (what the owner's settings do). Lets the owner's agent manage itself, with approval. */
  applyConfig?: (next: VaraConfig) => Promise<VaraConfig | void>
  /** The owner's GitHub and the door git goes through (tests bring their own). */
  github?: GithubAccount
  githubDoor?: GithubBroker
  /** The agent's browsers (tests bring their own). */
  browsers?: Browsers
  /** What this host reports about itself to the owner's agent (never a token, an invite or a link). */
  hostStatus?: () => import('../core/systeminfo.js').HostStatus | undefined
  /** Approvals that wait in other VARA processes (an editor that started `vara acp`): shown and answered here (core/owner-desk.ts). */
  desk?: OwnerDesk
}

/** The inline proof receipt: decisions, evidence and the check, in one place a client can draw in the chat. */
export interface ProofReceipt {
  state: string
  /** Completed only: the command that checked the work, or null = done on the agent's own report. */
  checkedBy?: string | null
  verified: number
  requirements: number
  evidence: { total: number; ok: number; failed: number; latest?: { at: string; kind: string; ok: boolean; command?: string; exitCode?: number; files?: string[] } }
  /** Approvals still waiting for an answer. */
  waiting: number
  decisions: Array<{
    id: string
    action: string
    title: string
    approved: boolean
    by?: string
    at: string
    decidedAt: string
    waitedMs: number
    scope: string
    duration: string
    ruleKind: string
    rulePattern: string
    editedDetail?: string
    autoRule?: boolean
    expired?: boolean
  }>
  updatedAt: string
}

/** One provider's models, as the owner may choose from them. */
export interface ProviderChoice {
  name: string
  label: string
  models: string[]
}

/** A session as a client may see it: no reasoning blocks, everything scrubbed. */
export interface SessionView {
  id: string
  objective: string
  state: string
  stateReason?: string
  /** Why it stopped before it was done, as a kind every interface has words for (core/problem.ts); `detail` is the exact message. */
  problem?: { code: ProblemCode; detail?: string }
  kind: string
  mode: string
  /** Name of the custom mode, when the session runs in one (`mode` is then its base). */
  customMode?: string
  /** Every mode this principal may switch this session to (plan, build, custom names). */
  modeChoices: string[]
  /** What the session asks before acting: its own choice, or what the owner's agent.shellApproval means. */
  permissions: PermissionMode
  model?: string
  /** Owner only: the provider that model is asked from (this chat's own, or the default one). */
  provider?: string
  /** Owner only, while it runs: what it waits for. */
  waiting?: Waiting
  intent?: string
  shared: boolean
  participant?: { id: string; name: string }
  /** Owner only. */
  workspaceId?: string
  usage: { turns: number; modelCalls: number; toolCalls: number; costUsd: number | null; costPartial: boolean; inputTokens: number | null; outputTokens: number | null; cacheReadTokens?: number | null; cacheWriteTokens?: number | null }
  /** Skills and MCP servers switched off for this session only. */
  disabledSkills: string[]
  disabledMcp: string[]
  /** The owner's kept agents and this chat's own, for @ completion and coloured tags (names and colours only). */
  agents: AgentChip[]
  /** What outside text this chat has read (a web page, an MCP reply, a guest): guarded steps now ask a person. */
  outside?: string
  /** Where it came from, for clients to name in the person's language, and its host, server or guest name. */
  outsideKind?: 'web' | 'search' | 'chat' | 'mcp' | 'guest' | 'agent'
  outsideDetail?: string
  /** This chat runs without the folder's own files (not trusted as they are now): which ones (owner only). */
  projectOff?: string[]
  /** The folder this chat works in, and whether it is one VARA refuses to work in (owner only). */
  folder?: string
  folderRefused?: true
  /** Changes the agent asked to make to itself, waiting for the owner's yes or no (owner only). */
  pendingApprovals: ApprovalRequest[]
  /** Remembered approval choices that apply here: this chat's, this folder's, and everywhere (owner only). */
  approvalRules?: ApprovalRule[]
  /**
   * The proof receipt shown in the chat itself, not only in a side panel: what was decided, what evidence
   * backs the work, and whether a command checked it. Decisions are owner only.
   */
  proofReceipt?: ProofReceipt
  /** Point by point: what must be true, what changed for it, how it was checked (core/proof.ts). */
  proof?: Proof
  /** The checked-out git branch of the session's folder. */
  branch?: string
  /** The agent's `ask_user` question waiting for the next message. */
  pendingQuestion?: { id: string; text: string; at: string }
  plan: Array<{ text: string; status: 'pending' | 'in_progress' | 'done' }>
  requirements: string[]
  /** Requirement numbers ("1", "2"…) the last accepted completion covered. */
  verified: string[]
  /** What the REQUESTING principal may do here — the UI shows controls from this, never from guesses. */
  can: { send: boolean; pause: boolean; setMode: boolean; setModel: boolean; manage: boolean; setPermissions: boolean }
  updatedAt: string
  /** The number of the last event this view holds: take the view, then every event after it, and nothing is missing or doubled. */
  seq: number
  /** What the model has written so far in the message it is writing now (absent when it writes none). */
  draft?: string
  transcript: Array<{ role: string; content: string; toolCalls?: Array<{ id: string; name: string; arguments: string }>; toolName?: string; toolCallId?: string; queued?: boolean; at: string }>
}

function refOf(s: Pick<Session, 'id' | 'participant' | 'shared'>): SessionRef {
  return { id: s.id, ...(s.participant ? { participantId: s.participant.id } : {}), shared: s.shared === true }
}

/** An approval request as a client may see it: everything scrubbed, card grammar included. */
function approvalView(r: ApprovalRequest): ApprovalRequest {
  return {
    id: r.id,
    action: r.action,
    title: scrubAll(r.title),
    detail: scrubAll(r.detail),
    at: r.at,
    ...(r.expiresAt ? { expiresAt: r.expiresAt } : {}),
    ...(r.folder ? { folder: r.folder } : {}),
    ...(r.alwaysAsk ? { alwaysAsk: true } : {}),
    ...(r.kind ? { kind: r.kind } : {}),
    ...(r.to ? { to: scrubAll(r.to) } : {}),
    ...(r.digest ? { digest: r.digest } : {}),
    ...(r.packages?.length ? { packages: r.packages.map(scrubAll) } : {}),
    ...(r.facts?.length ? { facts: r.facts.map((f) => ({ label: f.label, text: scrubAll(f.text), ...(f.key ? { key: f.key } : {}) })) } : {}),
    ...(r.secret ? { secret: r.secret } : {}),
    ...(r.github ? { github: r.github } : {}),
    ...(r.browser ? { browser: { reason: scrubAll(r.browser.reason) } } : {}),
    ...(r.editable ? { editable: true, ...(r.editLabel ? { editLabel: r.editLabel } : {}), ...(r.editValue !== undefined ? { editValue: scrubAll(r.editValue) } : {}) } : {}),
    rule: r.rule ? { kind: r.rule.kind, pattern: scrubAll(r.rule.pattern), ...(r.rule.partial ? { partial: true } : {}) } : { kind: 'exact', pattern: scrubAll(r.detail).slice(0, 500) },
  }
}

/**
 * Hosts sessions for the owner and their guests. Every public method takes the
 * acting Principal and goes through `authorize()` — the HTTP layer adds
 * authentication, but permissions live here so no front end can bypass them.
 */
/** A folder that VARA made for this chat takes its uploads too; somebody's project does not get files put into it unasked. */
const uploadsFolder = (s: Session): string | undefined => (s.config.startedIn ? s.config.cwd : undefined)

/** The names in the blocks a message carries, for whoever shows it before reading the session again. */
const filesOf = (blocks: string[]): { files?: string[] } => {
  const names = blocks.map((b) => /^<(?:image|attachment|file)\b[^>]*? name="([^"<>]{1,200})"/.exec(b)?.[1] ?? 'file')
  return names.length ? { files: names } : {}
}

export class VaraHost {
  private live = new Map<string, Live>()
  /** Files uploaded and waiting for their message. */
  private uploads = new Uploads()

  /** The folder new sessions work in. The owner can change it while the host runs. */
  private folder: string

  constructor(private readonly opts: HostOptions) {
    this.browser = new BrowserApi(opts.browsers)
    this.offBrowser = this.browser.all.onNews((id, n) => {
      const live = this.live.get(id)
      if (live) this.publish(live, { type: 'browser', ...n, url: scrubAll(n.url), title: scrubAll(n.title) })
    })
    this.folder = resolve(opts.cwd)
    opts.desk?.watch((came, went) => this.deskLook(came, went))
  }

  private sameFolder(a: string, b: string): boolean {
    const n = (x: string): string => (process.platform === 'win32' ? x.replace(/[\/]+$/, '').toLowerCase() : x.replace(/\/+$/, ''))
    return n(a) === n(b)
  }

  /** Owner: the working folder, and the other folders that have sessions. */
  async folderInfo(p: Principal): Promise<Result<{ current: string; recent: string[] }>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const seen = new Set<string>()
    const recent: string[] = []
    for (const r of await this.summaries()) {
      const k = process.platform === 'win32' ? r.cwd.toLowerCase() : r.cwd
      if (!seen.has(k) && !this.sameFolder(r.cwd, this.folder) && this.withinRoot(r.cwd) && existsSync(r.cwd)) (seen.add(k), recent.push(r.cwd))
      if (recent.length >= 8) break
    }
    return { ok: true, value: { current: this.folder, recent } }
  }

  /** Owner: switch the working folder for NEW sessions (existing sessions keep theirs). */
  async setFolder(p: Principal, path: string): Promise<Result<{ current: string }>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const target = this.workFolder(path)
    if (!target.ok) return target
    this.folder = target.value
    this.fileCache = null
    return { ok: true, value: { current: target.value } }
  }

  /** A folder a chat may work in: it exists, inside the area this host allows, and is not the whole machine. */
  private workFolder(path: string): Result<string> {
    const target = resolve(path.trim())
    if (!path.trim()) return fail(400, 'that folder does not exist')
    if (!this.withinRoot(target)) return fail(403, 'that folder is outside the area this host allows')
    if (!isDir(target)) return fail(400, 'that folder does not exist')
    if (tooWide(target)) return fail(400, 'that is a home, root or system folder: VARA never works there (the whole machine would be in reach). Choose a project folder.')
    return { ok: true, value: target }
  }

  /**
   * Owner: move one chat to another folder. An older chat that points at a home or system folder has its file tools
   * and shell refused; this is the way on, without starting again. The new folder's own instructions are used only
   * when it is trusted, like in a new chat.
   */
  async moveSession(p: Principal, id: string, path: string): Promise<Result<SessionView>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    if (p.kind !== 'owner') return fail(403, 'only the owner can change the folder of a chat')
    if (live.runner.isRunning) return fail(409, 'the agent is working: pause it first')
    const target = this.workFolder(path)
    if (!target.ok) return target
    const c = live.session.config
    c.cwd = target.value
    delete c.startedIn
    delete c.ownFolder
    delete c.instructions
    delete live.session.projectOff
    delete live.session.projectDeclined
    await saveSession(live.session)
    this.refresh(live)
    return { ok: true, value: this.view(live.session, p) }
  }

  /* ---------- workspaces (owner only) ---------- */

  /** Every workspace, with how many chats it has. */
  async workspaces(p: Principal): Promise<Result<Array<Workspace & { sessions: number }>>> {
    if (p.kind !== 'owner') return fail(403, 'only the owner can do that')
    const rows = await this.summaries()
    return { ok: true, value: (await listWorkspaces()).map((w) => ({ ...w, sessions: rows.filter((r) => r.workspaceId === w.id).length })) }
  }

  /** A workspace folder must exist and stay inside the area this host allows. */
  private checkWorkspaceFolder(folder: string | undefined): string | undefined | { error: string; status: 400 | 403 } {
    if (!folder) return undefined
    const target = resolve(folder)
    if (!this.withinRoot(target)) return { status: 403, error: 'that folder is outside the area this host allows' }
    if (!isDir(target)) return { status: 400, error: 'that folder does not exist' }
    if (tooWide(target)) return { status: 400, error: 'that is a home, root or system folder: VARA never works there. Choose a project folder.' }
    return target
  }

  async createWorkspace(p: Principal, body: Record<string, unknown>): Promise<Result<Workspace>> {
    if (p.kind !== 'owner') return fail(403, 'only the owner can do that')
    try {
      const input = cleanWorkspaceInput(body)
      const folder = this.checkWorkspaceFolder(input.folder)
      if (typeof folder === 'object') return fail(folder.status, folder.error)
      return { ok: true, value: await createWorkspace({ name: input.name!, ...(input.instructions !== undefined ? { instructions: input.instructions } : {}), ...(folder ? { folder } : {}) }) }
    } catch (err) {
      return fail(400, (err as Error).message)
    }
  }

  async updateWorkspace(p: Principal, id: string, body: Record<string, unknown>): Promise<Result<Workspace>> {
    if (p.kind !== 'owner') return fail(403, 'only the owner can do that')
    try {
      const patch = cleanWorkspaceInput(body, true)
      if (patch.folder !== undefined) {
        const folder = this.checkWorkspaceFolder(patch.folder)
        if (typeof folder === 'object') return fail(folder.status, folder.error)
        patch.folder = folder ?? ''
      }
      const ws = await updateWorkspace(id, patch)
      return ws ? { ok: true, value: ws } : fail(404, 'no such workspace')
    } catch (err) {
      return fail(400, (err as Error).message)
    }
  }

  /** Remove a workspace. Its chats are kept and belong to no workspace again. */
  async deleteWorkspace(p: Principal, id: string): Promise<Result<true>> {
    if (p.kind !== 'owner') return fail(403, 'only the owner can do that')
    if (!(await deleteWorkspace(id))) return fail(404, 'no such workspace')
    for (const live of this.live.values()) {
      if (live.session.workspaceId !== id) continue
      delete live.session.workspaceId
      if (!live.runner.isRunning) await saveSession(live.session)
    }
    return { ok: true, value: true }
  }

  /** Put a chat in a workspace, or take it out (null). The owner's chats only. */
  async moveToWorkspace(p: Principal, id: string, workspaceId: string | null): Promise<Result<true>> {
    if (p.kind !== 'owner') return fail(403, 'only the owner can do that')
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    if (live.session.participant) return fail(400, "a guest's chat cannot go into a workspace")
    if (workspaceId && !(await getWorkspace(workspaceId))) return fail(404, 'no such workspace')
    if (workspaceId) live.session.workspaceId = workspaceId
    else delete live.session.workspaceId
    if (!live.runner.isRunning) await saveSession(live.session)
    return { ok: true, value: true }
  }

  /** Before each run: the workspace's current name and instructions, or none if it was deleted. */
  private async syncWorkspace(s: Session): Promise<void> {
    const ws = s.participant ? undefined : await getWorkspace(s.workspaceId)
    if (ws) s.config.workspace = { id: ws.id, name: ws.name, instructions: ws.instructions }
    else {
      delete s.config.workspace
      if (s.workspaceId && !s.participant) delete s.workspaceId
    }
  }

  /**
   * Owner: the working folder of a session, to browse it (the Files view). Guests never browse: the folder can
   * hold anything on the machine the session works in.
   */
  private async treeRoot(p: Principal, id: string): Promise<Result<string>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const live = await this.load(id)
    if (!live || !authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    const cwd = live.session.config.cwd
    if (!this.withinRoot(cwd)) return fail(403, 'that folder is outside the area this host allows')
    if (tooWide(cwd)) return fail(403, 'this chat works in a home or system folder: the file browser only opens a project folder. Start the chat in a project folder (Settings → folder) to browse its files.')
    return { ok: true, value: cwd }
  }

  async treeList(p: Principal, id: string, path: string): Promise<Result<{ root: string; path: string; entries: TreeEntry[] }>> {
    const r = await this.treeRoot(p, id)
    if (!r.ok) return r
    const entries = await listDir(r.value, path).catch(() => null)
    if (!entries) return fail(404, 'no such folder in this session')
    return { ok: true, value: { root: r.value, path: path.replace(/^\/+|\/+$/g, ''), entries } }
  }

  async treeSearch(p: Principal, id: string, q: string): Promise<Result<{ entries: TreeEntry[] }>> {
    const r = await this.treeRoot(p, id)
    if (!r.ok) return r
    return { ok: true, value: { entries: await searchTree(r.value, q) } }
  }

  async treeRead(p: Principal, id: string, path: string): Promise<Result<{ text: string; truncated: boolean; size: number } | { binary: true; size: number }>> {
    const r = await this.treeRoot(p, id)
    if (!r.ok) return r
    const t = await readText(r.value, path).catch(() => null)
    return t ? { ok: true, value: t } : fail(404, 'no such file in this session')
  }

  async treeRaw(p: Principal, id: string, path: string): Promise<Result<{ path: string; name: string; size: number }>> {
    const r = await this.treeRoot(p, id)
    if (!r.ok) return r
    const f = await rawFile(r.value, path).catch(() => null)
    return f ? { ok: true, value: f } : fail(404, 'no such file in this session')
  }

  /** Owner: list sub-folders of a folder, so the interface can offer a folder picker. */
  async browse(p: Principal, path: string): Promise<Result<{ path: string; parent: string | null; dirs: string[] }>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const at = resolve(path.trim() || this.folder || homedir())
    if (!this.withinRoot(at)) return fail(403, 'that folder is outside the area this host allows')
    let entries
    try {
      entries = await readdir(at, { withFileTypes: true })
    } catch {
      return fail(400, 'cannot open that folder')
    }
    const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => e.name).sort((a, b) => a.localeCompare(b)).slice(0, 300)
    const up = dirname(at)
    const root = this.folderRoot()
    return { ok: true, value: { path: at, parent: up === at || (root !== null && !this.withinRoot(up)) ? null : up, dirs } }
  }

  /**
   * A hosting operator can fence every working folder inside one directory with `VARA_FOLDER_ROOT` (a hosted workspace
   * sets it to its data volume), so the folder picker cannot wander the rest of the machine and file tools cannot be
   * pointed at it. Unset = no fence (the owner's own computer).
   */
  private folderRoot(): string | null {
    const r = (process.env['VARA_FOLDER_ROOT'] ?? '').trim()
    return r ? resolve(r) : null
  }

  private withinRoot(path: string): boolean {
    const root = this.folderRoot()
    if (!root) return true
    const a = process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)
    const b = process.platform === 'win32' ? root.toLowerCase() : root
    return a === b || a.startsWith(b.endsWith('/') || b.endsWith('\\') ? b : b + (process.platform === 'win32' ? '\\' : '/'))
  }

  get access(): AccessStore {
    return this.opts.access
  }

  /* ---------- loading ---------- */

  private async load(id: string): Promise<Live | null> {
    const existing = this.live.get(id)
    if (existing) {
      // Another VARA process went on with it (an editor, a terminal): what is held here is old, and must not be saved over it.
      if (!existing.runner.isRunning && changedElsewhere(id)) await this.renew(existing)
      return existing
    }
    seenSession(id)
    const session = await loadSession(id)
    if (!session) return null
    return this.live.get(id) ?? this.adopt(session)
  }

  /** Take the session as another process left it. Whoever has it open reads it again. */
  private async renew(live: Live): Promise<void> {
    const id = live.session.id
    seenSession(id)
    const session = await loadSession(id).catch(() => null)
    if (!session || live.runner.isRunning) return
    this.settle(session)
    live.unlog()
    dropSessionLog(id)
    live.session = session
    live.waiting = undefined
    live.runner = this.newRunner(live)
    this.follow(live)
    this.deliver(live, { at: new Date().toISOString(), event: { type: 'resync' } })
  }

  /** Null, or the refusal for a session that another VARA process is running at this moment. */
  private elsewhere(live: Live): ReturnType<typeof fail> | null {
    const other = live.runner.isRunning ? null : runsElsewhere(live.session.id)
    return other ? fail(409, `This session is working in ${other.by ?? 'another VARA'} right now. Wait until it stops, or stop it there.`) : null
  }

  private settle(session: Session): void {
    // At work in another VARA process: its requests are real there, and come here over the owner's desk.
    if (runsElsewhere(session.id)) return
    // Asked by a run that is gone (VARA was restarted, the phone stopped it): nobody waits for the answer, so there is
    // no card to show. Only here, in memory: another VARA may still be at work on the same file.
    if (session.pendingApprovals?.length) {
      session.pendingApprovals = undefined
      if (session.state === 'waiting_user') {
        session.state = 'interrupted'
        session.stateReason = 'VARA was restarted while it waited for your answer. Nothing was run. Continue, and it asks again.'
      }
    }
  }

  private adopt(session: Session): Live {
    this.settle(session)
    const live: Live = { session, runner: null as never, unlog: () => {}, listeners: new Set(), pv: this.opts.providerVersion?.() ?? 0 }
    live.runner = this.newRunner(live)
    this.follow(live)
    this.live.set(session.id, live)
    return live
  }

  private follow(live: Live): void {
    live.unlog = sessionLog(live.session.id).subscribe((r) => {
      const e = r.event as HostEvent
      if (e.type === 'model_wait') {
        const { type: _t, ...w } = e
        live.waiting = { ...w, since: r.at }
      } else if (e.type === 'thinking' || e.type === 'text' || e.type === 'tool_start' || e.type === 'state' || e.type === 'completed') live.waiting = undefined
      this.deliver(live, { ...(r.seq !== undefined ? { id: r.seq } : {}), at: r.at, event: r.event as HostEvent })
      this.toInbox(live, r.seq, r.at, r.event as HostEvent)
    })
  }

  /* ---------- approvals of other VARA processes ---------- */

  private async deskLook(came: Card[], went: Card[]): Promise<void> {
    for (const c of came) this.cardEvent(c, { type: 'approval_request', request: approvalView(c.request) })
    for (const c of went) this.cardEvent(c, { type: 'approval_resolved', id: c.request.id, approved: false, expired: true, by: 'timeout' })
    // A chat somebody is looking at follows the work another process does in it.
    for (const live of this.live.values()) if (live.listeners.size && !live.runner.isRunning && changedElsewhere(live.session.id)) await this.renew(live).catch(() => {})
  }

  private cardEvent(c: Card, event: HostEvent & InboxItem['event']): void {
    const at = new Date().toISOString()
    const live = this.live.get(c.session)
    if (live) this.deliver(live, { at, event })
    this.sayInbox({ sessionId: c.session, title: cleanTitle(scrubAll(c.title)), at, event })
  }

  private newRunner(live: Live): SessionRunner {
    return makeSessionRunner({
      session: live.session,
      provider: this.opts.provider,
      config: this.opts.config,
      hub: this.opts.hub,
      ...(this.opts.github ? { github: this.opts.github } : {}),
      ...(this.opts.githubDoor ? { githubDoor: this.opts.githubDoor } : {}),
      ...(this.opts.browsers ? { browsers: this.opts.browsers } : {}),
      // The engine writes every event to the session log; listeners get them from there (adopt).
      onEvent: () => {},
      // A guest's call cap bounds each run, not only the next message (the engine resets the budget at run start).
      callCap: () => live.callsLeft,
      costCeiling: () => live.costCeiling,
      // Only the owner's own sessions may change the host's setup — never a guest's agent.
      ...(this.opts.applyConfig && !live.session.participant
        ? { applyConfig: this.opts.applyConfig, onShared: (target: string, note: SharedNote) => this.noteShared(target, note), ...(this.opts.update ? { update: () => (this.opts.config().updates.check ? this.opts.update?.() : undefined) } : {}), ...(this.opts.hostStatus ? { host: this.opts.hostStatus } : {}) }
        : {}),
    })
  }

  /** Another chat's agent left a note here: whoever has this chat open sees it now; the model sees it with the next message. */
  private noteShared(target: string, note: SharedNote): void {
    const live = this.live.get(target)
    if (!live) return
    this.publish(live, { type: 'message', author: { id: `chat:${note.fromId}`, name: `Shared from chat ${note.fromId}`, owner: false }, text: scrubAll(note.text) })
  }

  /** An idle session picks up a provider/model/key change before its next turn. */
  private refresh(live: Live): void {
    const v = this.opts.providerVersion?.() ?? 0
    if (live.pv === v || live.runner.isRunning) return
    const cfg = this.opts.config()
    // A model chosen from inside the chat (`model_use`) is of the provider that is the default since then.
    if (live.session.nextModel) delete live.session.config.provider
    const model = live.session.nextModel ?? chatModel(cfg, live.session.config).model
    live.session.nextModel = undefined
    if (model !== live.session.config.model) {
      // A chat that began before there was any provider has no model to come from.
      if (live.session.config.model) this.publish(live, { type: 'model_changed', from: live.session.config.model, model, provider: activeProviderName(cfg) })
      live.session.config.model = model
    }
    live.runner = this.newRunner(live)
    live.pv = v
  }

  /** What only the host knows (who wrote a message, a stop) goes into the session log like the engine's events. */
  private publish(live: Live, event: HostEvent): void {
    sessionLog(live.session.id).append(event as LogEvent)
  }

  private readonly inbox = new Set<(item: InboxItem) => void>()
  private readonly once = new Map<string, { at: number; result: Promise<Result<unknown>> }>()

  private toInbox(live: Live, seq: number | undefined, at: string, e: HostEvent): void {
    if (!this.inbox.size) return
    const item = inboxEvent(e)
    if (!item) return
    this.sayInbox({ sessionId: live.session.id, title: cleanTitle(scrubAll(live.session.config.objective)), at, ...(seq !== undefined ? { seq } : {}), event: item })
  }

  private sayInbox(out: InboxItem): void {
    for (const fn of this.inbox) {
      try {
        fn(out)
      } catch {
        this.inbox.delete(fn)
      }
    }
  }

  /** The owner's inbox across sessions: what waits now (`pending`), then every new item through `listen` until it is closed. */
  inboxSubscribe(p: Principal, listen: (item: InboxItem) => void): Result<{ pending: InboxItem[]; close: () => void }> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    this.inbox.add(listen)
    return { ok: true, value: { pending: this.pendingAll(), close: () => this.inbox.delete(listen) } }
  }

  /** Where new chats work (the person may have moved it since the start). */
  get workingFolder(): string {
    return this.folder
  }

  /** How many chats are at work right now. */
  working(): number {
    return [...this.live.values()].filter((l) => l.runner.isRunning).length
  }

  /** Every approval and question waiting in a running session (owner only; `GET /api/approvals`). */
  pending(p: Principal): Result<InboxItem[]> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    return { ok: true, value: this.pendingAll() }
  }

  /** The requests a run here is really waiting on. */
  private asked(s: Session): ApprovalRequest[] {
    const live = this.live.get(s.id)
    return [...(s.pendingApprovals ?? []).filter((r) => live?.runner.waitsFor(r.id)), ...(this.opts.desk?.waiting(s.id) ?? []).map((c) => c.request)]
  }

  private pendingAll(): InboxItem[] {
    const out: InboxItem[] = []
    for (const live of this.live.values()) {
      const s = live.session
      const title = cleanTitle(scrubAll(s.config.objective))
      for (const r of (s.pendingApprovals ?? []).filter((x) => live.runner.waitsFor(x.id))) out.push({ sessionId: s.id, title, at: r.at, event: { type: 'approval_request', request: approvalView(r) } })
      if (s.pendingQuestion) out.push({ sessionId: s.id, title, at: s.pendingQuestion.at, event: { type: 'question', question: { id: s.pendingQuestion.id, text: scrubAll(s.pendingQuestion.text), at: s.pendingQuestion.at } } })
    }
    for (const c of this.opts.desk?.waiting() ?? []) out.push({ sessionId: c.session, title: cleanTitle(scrubAll(c.title)), at: c.request.at, event: { type: 'approval_request', request: approvalView(c.request) } })
    return out.sort((a, b) => a.at.localeCompare(b.at))
  }

  /**
   * Run `fn` once per client id: a retry with the same id (the phone lost the answer, a double tap) gets the
   * first result instead of a second message or session. Failed tries may be retried. Kept 10 minutes in memory.
   */
  private idempotent<T>(p: Principal, scope: string, clientId: string | undefined, fn: () => Promise<Result<T>>): Promise<Result<T>> {
    if (clientId === undefined) return fn()
    if (!CLIENT_ID.test(clientId)) return Promise.resolve(fail(400, 'clientMsgId must be 8-64 letters, digits, - or _'))
    const t = Date.now()
    if (this.once.size > 2000) for (const [k, v] of this.once) if (t - v.at > ONCE_TTL || this.once.size > 2000) this.once.delete(k)
    const key = `${this.whoKey(p)}|${scope}|${clientId}`
    const hit = this.once.get(key)
    if (hit && t - hit.at <= ONCE_TTL) return hit.result as Promise<Result<T>>
    const result = fn()
    this.once.set(key, { at: t, result })
    void result.then(
      (r) => {
        if (!r.ok) this.once.delete(key)
      },
      () => this.once.delete(key),
    )
    return result
  }

  private deliver(live: Live, stamped: StampedEvent): void {
    const event = stamped.event
    for (const l of live.listeners) {
      // The model's private reasoning stream is for the owner only.
      // So is the reason a request did not get through: it may name the owner's account.
      if ((event.type === 'thinking' || event.type === 'model_wait' || event.type === 'browser') && l.principal.kind !== 'owner') continue
      try {
        l.send(stamped)
      } catch {
        live.listeners.delete(l)
      }
    }
  }

  /* ---------- usage ---------- */

  /** What a guest has consumed across everything they ran. Unknown costs stay unknown. */
  async guestUsage(guestId: string): Promise<Usage> {
    const rows = await this.summaries()
    let calls = 0
    let cost: number | null = 0
    for (const r of rows) {
      if (r.participant?.id !== guestId) continue
      calls += r.modelCalls
      if (r.modelCalls > 0 && r.costUsd === null) cost = null
      else if (cost !== null) cost += r.costUsd ?? 0
    }
    return { modelCalls: calls, costUsd: cost }
  }

  private async summaries(): Promise<SessionSummary[]> {
    const stored = await listSessions()
    // Live sessions are fresher than their last snapshot on disk, unless another process wrote that snapshot.
    return stored.map((row) => {
      const l = this.live.get(row.id)
      if (!l || (!l.runner.isRunning && changedElsewhere(row.id))) return row
      const s = l.session
      return {
        ...row,
        state: s.state,
        costUsd: s.usage.costUsd ?? null,
        unpricedCalls: s.usage.unpricedCalls ?? 0,
        modelCalls: s.usage.modelCalls,
        turns: s.usage.turns,
        mode: s.config.mode,
        model: s.config.model,
        intent: s.intent,
        shared: s.shared === true,
        ...(s.workspaceId ? { workspaceId: s.workspaceId } : { workspaceId: undefined }),
        proof: undefined,
        asks: undefined,
        ...standing(s),
      }
    })
  }

  private async usageFor(p: Principal): Promise<Usage | undefined> {
    return p.kind === 'guest' ? this.guestUsage(p.id) : undefined
  }

  /* ---------- queries ---------- */

  /** Sessions of the current folder; the owner may ask for every folder. */
  async list(p: Principal, everyFolder = false, workspaceId?: string): Promise<Result<SessionSummary[]>> {
    const d = authorize(p, 'session.list')
    if (!d.ok) return fail(403, d.reason)
    const every = everyFolder && p.kind === 'owner'
    // A workspace shows its chats from every folder; only the owner has workspaces.
    const inWorkspace = p.kind === 'owner' && workspaceId ? workspaceId : undefined
    const known = p.kind === 'owner' ? new Set((await listWorkspaces()).map((w) => w.id)) : new Set<string>()
    const all = (await this.summaries()).filter((r) => (inWorkspace ? r.workspaceId === inWorkspace : every || this.sameFolder(r.cwd, this.folder) || (!!r.startedIn && this.sameFolder(r.startedIn, this.folder))))
    const rows = all.filter((r) => authorize(p, 'session.read', { id: r.id, ...(r.participant ? { participantId: r.participant.id } : {}), shared: r.shared }).ok)
    return {
      ok: true,
      value: rows.map((r) => {
        const { workspaceId: w, asks, ...rest } = r
        // Guests never learn the owner's workspaces; a deleted workspace is simply none.
        return { ...rest, ...(w && known.has(w) ? { workspaceId: w } : {}), ...(asks && p.kind === 'owner' ? { asks: { kind: asks.kind, text: cleanTitle(scrubAll(asks.text)) } } : {}), objective: cleanTitle(scrubAll(r.objective)) }
      }),
    }
  }

  async get(p: Principal, id: string): Promise<Result<SessionView>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const d = authorize(p, 'session.read', refOf(live.session))
    // Do not reveal that another guest's session exists.
    if (!d.ok) return fail(404, 'no such session')
    return { ok: true, value: this.view(live.session, p) }
  }

  private view(s: Session, p: Principal): SessionView {
    const ref = refOf(s)
    const { seq, draft } = sessionLog(s.id).position()
    // The finished message joins the transcript a moment before the next event says so: never show it twice.
    const stopped = sessionProblem(s.state, s.stateReason)
    const written = [...s.transcript].reverse().find((m) => m.role === 'assistant')?.content ?? ''
    const branch = gitBranch(s.config.cwd)
    return {
      id: s.id,
      objective: cleanTitle(scrubAll(s.config.objective)),
      state: s.state,
      ...(s.stateReason ? { stateReason: scrubAll(s.stateReason) } : {}),
      ...(stopped ? { problem: { code: stopped.code, ...(stopped.detail ? { detail: scrubAll(stopped.detail) } : {}) } } : {}),
      kind: s.config.kind,
      mode: s.config.mode,
      ...(s.config.customMode ? { customMode: s.config.customMode } : {}),
      modeChoices: this.modeChoices(p, s),
      permissions: s.config.permissions ?? ({ all: 'ask', risky: 'risky', off: 'auto' } as const)[this.opts.config().agent.shellApproval],
      ...(p.kind === 'owner' ? { folder: s.config.cwd, ...(tooWide(s.config.cwd) ? { folderRefused: true as const } : {}) } : {}),
      ...(p.kind === 'owner' && s.projectOff ? { projectOff: projectInputs(s.config.cwd).map((i) => i.file) } : {}),
      ...(s.taint ? { outside: scrubAll(s.taint.by), outsideKind: s.taint.kind ?? 'web', ...(s.taint.detail ? { outsideDetail: scrubAll(s.taint.detail) } : {}) } : {}),
      // The model the next message goes to: another provider may be in use since the last one.
      ...(s.config.model ? { model: s.state === 'running' ? s.config.model : s.nextModel ?? chatModel(this.opts.config(), s.config).model } : {}),
      ...(p.kind === 'owner' ? { provider: s.nextModel ? activeProviderName(this.opts.config()) : chatModel(this.opts.config(), s.config).provider } : {}),
      ...(p.kind === 'owner' && s.state === 'running' && this.live.get(s.id)?.waiting ? { waiting: this.live.get(s.id)!.waiting! } : {}),
      ...(s.intent ? { intent: s.intent } : {}),
      shared: s.shared === true,
      ...(s.participant ? { participant: s.participant } : {}),
      ...(p.kind === 'owner' && s.workspaceId ? { workspaceId: s.workspaceId } : {}),
      usage: {
        turns: s.usage.turns,
        modelCalls: s.usage.modelCalls,
        toolCalls: s.usage.toolCalls,
        costUsd: s.usage.costUsd,
        costPartial: s.usage.costPartial,
        inputTokens: s.usage.inputTokens,
        outputTokens: s.usage.outputTokens,
        cacheReadTokens: s.usage.cachedInputTokens ?? null,
        cacheWriteTokens: s.usage.cacheWriteTokens ?? null,
      },
      disabledSkills: s.config.disabledSkills ?? [],
      disabledMcp: s.config.disabledMcp ?? [],
      // The same rule as the engine's: a guest's own session gets no kept agents.
      agents: [
        ...agentChips(allAgents(s.participant ? {} : this.opts.config().swarm.roles, s.config.agents)),
        // The owner's outside agents, for @ completion: only the owner can give them work, so only the owner sees them.
        ...(p.kind === 'owner' && !s.participant && !disabledFeatures().has('outside') ? Object.entries(this.opts.config().outside.agents).map(([name, a]) => ({ name, color: 'gray' as const, description: a.title || a.command, kind: 'work' as const, scope: 'kept' as const, outside: true as const })) : []),
      ],
      pendingApprovals: p.kind === 'owner' ? this.asked(s).map(approvalView) : [],
      ...(p.kind === 'owner'
        ? {
            approvalRules: [
              ...(s.approvalRules ?? []),
              ...approvalRules().filter((r) => r.scope === 'all' || r.folder === folderKey(s.config.cwd)),
            ].map((r) => ({ ...r, pattern: scrubAll(r.pattern) })),
          }
        : {}),
      proofReceipt: this.proofReceipt(s, p),
      proof: proofView(s),
      ...(branch ? { branch } : {}),
      ...(s.pendingQuestion ? { pendingQuestion: { id: s.pendingQuestion.id, text: scrubAll(s.pendingQuestion.text), at: s.pendingQuestion.at } } : {}),
      plan: latestPlan(s.transcript) ?? [],
      requirements: (s.activeRequirements ?? []).map((r) => cleanTitle(scrubAll(r))),
      verified: s.state === 'completed' ? (s.completionClaim?.verifiedRequirements ?? []) : [],
      // Done and checked by a command, or done on the model's own report (null): never shown as the same thing.
      ...(s.state === 'completed' ? { checkedBy: s.completionClaim?.checkedBy ? scrubAll(s.completionClaim.checkedBy) : null } : {}),
      can: {
        send: authorize(p, 'session.send', ref).ok,
        pause: authorize(p, 'session.pause', ref).ok,
        setMode: authorize(p, 'session.setMode', ref, { mode: 'plan' }).ok,
        setModel: p.kind === 'owner' || authorize(p, 'session.setModel', ref, { model: p.grant.allowedModels[0] ?? '' }).ok,
        manage: p.kind === 'owner',
        setPermissions: p.kind === 'owner',
      },
      updatedAt: s.updatedAt,
      seq,
      ...(draft && scrubAll(written) !== draft ? { draft } : {}),
      transcript: s.transcript
        .flatMap((m) => {
          const words = m.role === 'user' ? personWords(m.content) : m.content
          return words === null ? [] : [{ ...m, content: words }]
        })
        // Sent while the agent works and not read by it yet: the person sees their message at once, marked as waiting.
        .concat(s.followUps.filter((f) => f.queued && f.appliedAtTurn === undefined).map((f) => ({ role: 'user' as const, content: f.text, at: f.at, queued: true })))
        // What the engine keeps where a model answered nothing (the provider failed): the reason is in `stateReason`.
        .filter((m) => !(m.role === 'assistant' && m.content === '(no output)' && !m.toolCalls?.length))
        .map((m) => ({
          role: m.role,
          content: scrubAll(m.content),
          ...(m.toolCalls ? { toolCalls: m.toolCalls.map(openShelf).map((c) => ({ ...c, arguments: scrubAll(c.arguments) })) } : {}),
          ...(m.toolName ? { toolName: m.toolName } : {}),
          ...(m.toolCallId ? { toolCallId: m.toolCallId } : {}),
          ...((m as { queued?: boolean }).queued ? { queued: true } : {}),
          at: m.at,
        })),
    }
  }

  /** The inline proof receipt for this session (decisions owner only; the check and evidence counts for all). */
  private proofReceipt(s: Session, p: Principal): ProofReceipt {
    const latest = s.evidence[s.evidence.length - 1]
    return {
      state: s.state,
      ...(s.state === 'completed' ? { checkedBy: s.completionClaim?.checkedBy ? scrubAll(s.completionClaim.checkedBy) : null } : {}),
      verified: s.state === 'completed' ? (s.completionClaim?.verifiedRequirements ?? []).length : 0,
      requirements: (s.activeRequirements ?? []).length,
      evidence: {
        total: s.evidence.length,
        ok: s.evidence.filter((e) => e.ok).length,
        failed: s.evidence.filter((e) => !e.ok).length,
        ...(latest
          ? {
              latest: {
                at: latest.at,
                kind: latest.kind,
                ok: latest.ok,
                ...(latest.command ? { command: scrubAll(latest.command) } : {}),
                ...(latest.exitCode !== undefined ? { exitCode: latest.exitCode } : {}),
                ...(latest.files?.length ? { files: latest.files.slice(0, 10) } : {}),
              },
            }
          : {}),
      },
      waiting: this.asked(s).length,
      decisions:
        p.kind === 'owner'
          ? (s.approvalDecisions ?? []).slice(-10).map((d) => ({
              id: d.id,
              action: d.action,
              title: scrubAll(d.title),
              approved: d.approved,
              ...(d.by ? { by: d.by } : {}),
              at: d.at,
              decidedAt: d.decidedAt,
              waitedMs: d.waitedMs,
              scope: d.scope,
              duration: d.duration,
              ruleKind: d.ruleKind,
              rulePattern: scrubAll(d.rulePattern),
              ...(d.editedDetail ? { editedDetail: scrubAll(d.editedDetail) } : {}),
              ...(d.autoRule ? { autoRule: true } : {}),
              ...(d.expired ? { expired: true } : {}),
            }))
          : [],
      updatedAt: s.updatedAt,
    }
  }

  /** What the page header shows: version, folder name (not the full path for guests), provider. */
  info(p: Principal): { version: string; folder: string; provider: string; model: string; update?: { current: string; latest: string; url: string } } {
    const cfg = this.opts.config()
    const folder = this.folder.split(/[\\/]/).filter(Boolean).pop() ?? ''
    // Only the owner can act on a new version, so only the owner is told about it.
    const update = p.kind === 'owner' && cfg.updates.check ? this.opts.update?.() : undefined
    return { version: VERSION, folder, provider: activeProviderName(cfg), model: cfg.provider.model, ...(update ? { update } : {}) }
  }

  /** Models a principal may choose (names only — never keys). */
  async models(p: Principal): Promise<{ provider: string; current: string; allowed: string[] | 'any'; sees: string[]; providers?: ProviderChoice[] }> {
    const r = this.modelChoice(p)
    const cfg = this.opts.config()
    const sees = [...new Set([r.current, ...(r.allowed === 'any' ? [] : r.allowed)])].filter((m) => visionFor(cfg, m))
    if (p.kind !== 'owner' || disabledFeatures().has('expert')) return { ...r, sees }
    // The owner chooses from every provider that can answer, the default one first.
    const providers: ProviderChoice[] = []
    for (const [name, e] of Object.entries(cfg.providers).sort(([a], [b]) => Number(b === r.provider) - Number(a === r.provider))) {
      const ids = name === r.provider ? (r.allowed as string[]) : Object.keys(e.models).filter(isChatModel)
      if (!ids.length || (name !== r.provider && (await keySource(e)) === 'none')) continue
      providers.push({ name, label: e.label ?? name, models: ids })
      if (name !== r.provider) sees.push(...ids.filter((m) => !sees.includes(m) && visionFor(cfg, m, name)))
    }
    return { ...r, sees, providers }
  }
  private modelChoice(p: Principal): { provider: string; current: string; allowed: string[] | 'any' } {
    const cfg = this.opts.config()
    const entry = cfg.providers[activeProviderName(cfg)]
    // What cannot hold a conversation (embeddings, speech, pictures) is no choice here; Settings lists it, marked.
    const all = Object.keys(entry?.models ?? {}).filter((id) => isChatModel(id) || id === cfg.provider.model)
    if (p.kind === 'owner' || p.grant.modelPolicy === 'any') return { provider: activeProviderName(cfg), current: cfg.provider.model, allowed: p.kind === 'owner' ? all : 'any' }
    return { provider: activeProviderName(cfg), current: cfg.provider.model, allowed: p.grant.modelPolicy === 'list' ? p.grant.allowedModels : [cfg.provider.model] }
  }

  /* ---------- commands ---------- */

  /** The mode names this principal can pick: a guest never gets one whose base is above their ceiling. */
  private modeChoices(p: Principal, s: Session): string[] {
    const ref = refOf(s)
    return modeNames(this.opts.config().modes).filter((n) => {
      const c = resolveModeChoice(this.opts.config().modes, n)
      return c.ok && authorize(p, 'session.setMode', ref, { mode: c.mode }).ok
    })
  }

  async create(p: Principal, input: { message: string; mode?: string; kind?: 'task' | 'goal' | 'auto'; model?: string; provider?: string; attachments?: string[]; workspaceId?: string; clientMsgId?: string; permissions?: string; client?: ClientInfo; keepSecrets?: boolean }): Promise<Result<SessionView>> {
    return this.idempotent(p, 'create', input.clientMsgId, () => this.createOnce(p, input))
  }

  /**
   * A key typed into a message stops here, before a session, the log or a model has it. With `keep` (the owner's choice
   * on the card that says so) it goes to the vault and its name stands in the message instead.
   */
  private async withoutSecrets(p: Principal, text: string, keep?: boolean): Promise<Result<string>> {
    const found = typedSecrets(text)
    if (!found.length) return { ok: true, value: text }
    if (!keep || p.kind !== 'owner') return fail(422, `That message holds a key or a password (${[...new Set(found.map((f) => f.name))].join(', ')}). It was not sent, and nobody has it. ${p.kind === 'owner' ? 'VARA can keep it in the vault and send the message with only its name in it.' : 'Take it out and send the message again.'}`)
    const taken = new Set((await listSecrets()).map((s) => s.name))
    let out = text
    for (const f of found) {
      let name = f.name
      for (let i = 2; taken.has(name); i++) name = `${f.name}_${i}`
      taken.add(name)
      await setSecret(name, f.value)
      registerSecret(f.value, name)
      audit({ who: 'owner', what: 'secret', text: `${name} typed in a chat, kept in the vault`, result: 'done' })
      out = out.split(f.value).join(`$${name}`)
    }
    return { ok: true, value: out }
  }

  private async createOnce(p: Principal, input: { message: string; mode?: string; kind?: 'task' | 'goal' | 'auto'; model?: string; provider?: string; attachments?: string[]; workspaceId?: string; clientMsgId?: string; permissions?: string; client?: ClientInfo; keepSecrets?: boolean }): Promise<Result<SessionView>> {
    const said = await this.withoutSecrets(p, input.message, input.keepSecrets)
    if (!said.ok) return said
    const typed = neutralize(said.value.trim())
    if (!typed && !input.attachments?.length) return fail(400, 'write a message first')
    if (input.permissions !== undefined) {
      if (p.kind !== 'owner') return fail(403, 'only the owner can choose what a session may do without asking')
      if (!(PERMISSION_MODES as readonly string[]).includes(input.permissions)) return fail(400, `permissions must be one of: ${PERMISSION_MODES.join(', ')}`)
    }
    // Workspaces are the owner's: a guest cannot start a chat in one, or learn that one exists.
    const ws = input.workspaceId && p.kind === 'owner' ? await getWorkspace(input.workspaceId) : undefined
    if (input.workspaceId && p.kind === 'owner' && !ws) return fail(404, 'no such workspace')
    const folder = ws?.folder && this.withinRoot(ws.folder) && isDir(ws.folder) ? resolve(ws.folder) : this.folder
    // Only the owner may pull host files into a prompt with @path.
    const mentioned = p.kind === 'owner' ? (await expandMentions(typed, folder, { dropped: false })).text : typed
    const claimed = this.claimUploads(p, input.attachments)
    if (!Array.isArray(claimed)) return claimed
    const text = withBlocks(mentioned || '(see the attached files)', claimed)
    const cfg = this.opts.config()
    // A guest limited to a model list starts on the first allowed model, not the owner's pick.
    const model = input.model ?? (p.kind === 'guest' && p.grant.modelPolicy === 'list' ? p.grant.allowedModels[0] : undefined) ?? cfg.provider.model
    // Guests: mode capped by their grant, model by policy, folder is always the host's.
    const wanted = resolveModeChoice(cfg.modes, input.mode ?? (p.kind === 'guest' ? p.grant.mode : cfg.agent.defaultMode))
    if (!wanted.ok) return fail(400, wanted.error)
    const wantMode = wanted.mode
    const modelAsked = input.model !== undefined || (p.kind === 'guest' && p.grant.modelPolicy === 'list')
    const from = this.providerOf(p, input.provider, input.model)
    if (!from.ok) return from
    const usage = await this.usageOf(p)
    const d = authorize(p, 'session.create', undefined, { mode: wantMode, ...(modelAsked ? { model } : {}), ...usage })
    if (!d.ok) return fail(403, d.reason)

    const auto = (input.kind ?? 'auto') === 'auto'
    const parsed = CreateSessionInput.parse({
      kind: auto || (input.kind === 'goal' && disabledFeatures().has('goals')) ? 'task' : input.kind,
      mode: wantMode,
      objective: text,
      cwd: folder,
      verifyCommand: cfg.defaultVerifyCommand || undefined,
      model,
      auto,
      allowPublish: p.kind === 'owner' ? undefined : false,
    })
    // Work in a project the owner opened stays in that project; only where chats have folders of their own do they get one.
    const session = createSession(parsed, cfg, { ownFolder: ownFolderOn(cfg) && this.sameFolder(folder, this.opts.cwd) })
    if (from.value) session.config.provider = from.value
    if (wanted.customMode) session.config.customMode = wanted.customMode
    if (input.permissions && p.kind === 'owner') session.config.permissions = input.permissions as PermissionMode
    if (input.client) session.config.client = input.client
    if (p.kind === 'guest') session.participant = { id: p.id, name: p.name }
    if (ws) session.workspaceId = ws.id
    await adoptStaged(session.id, text, undefined, uploadsFolder(session))
    await saveSession(session)
    const live = this.adopt(session)
    if (p.kind === 'guest') this.enforceGrant(live, p, usage.usage)
    this.publish(live, { type: 'message', author: authorOf(p), text: typed, ...filesOf(claimed), ...(input.clientMsgId ? { clientMsgId: input.clientMsgId } : {}) })
    void this.run(live)
    return { ok: true, value: this.view(session, p) }
  }

  /**
   * A phone session moved to this computer (docs/MOBILE.md §4.3). Owner only. The bundle is checked first; the
   * phone gives up ownership only after this answers. The words become this session's transcript and it waits,
   * idle, for the owner's next message. Sending the same bundle again (same uid) returns the same session, so a
   * retry after a lost answer never makes a second copy.
   */
  async importSession(p: Principal, input: Record<string, unknown>): Promise<Result<SessionView & { duplicate?: boolean }>> {
    if (p.kind !== 'owner') return fail(403, 'only the owner can move a session here')
    const b = parseImport(input)
    if ('error' in b) return fail(400, b.error)
    const existing = await findSessionByUid(b.uid)
    if (existing) {
      const live = await this.load(existing)
      if (live) return { ok: true, value: { ...this.view(live.session, p), duplicate: true } }
    }
    const cfg = this.opts.config()
    const wanted = resolveModeChoice(cfg.modes, b.mode)
    if (!wanted.ok) return fail(400, wanted.error)
    const objective = b.history.filter((m) => m.role === 'user').at(-1)?.content ?? b.title
    // The app on the phone puts the session's files in a folder of its own Linux first, and names it here.
    const folder = b.folder === undefined ? ({ ok: true, value: this.folder } as const) : this.workFolder(b.folder)
    if (!folder.ok) return folder
    const session = createSession(CreateSessionInput.parse({ kind: 'task', mode: wanted.mode, objective, cwd: folder.value, auto: true }), cfg)
    session.uid = b.uid
    session.state = 'ready'
    const at = new Date().toISOString()
    session.transcript = b.history.map((m) => ({ role: m.role, content: m.content, at }))
    await saveSession(session)
    const live = this.adopt(session)
    this.publish(live, { type: 'imported', from: 'phone', messages: b.history.length, phoneCostUsd: b.costUsd, phoneCostPartial: b.costPartial, phoneFiles: b.phoneFiles })
    return { ok: true, value: this.view(session, p) }
  }

  /* ---------- attachments ---------- */

  private whoKey(p: Principal): string {
    return p.kind === 'owner' ? 'owner' : `guest:${p.id}`
  }

  /** Turn uploaded ids into message blocks, or say why not. */
  private claimUploads(p: Principal, ids: string[] | undefined): string[] | { ok: false; status: 400; error: string } {
    if (!ids?.length) return []
    try {
      return this.uploads.claim(this.whoKey(p), ids)
    } catch (err) {
      return fail(400, (err as Error).message) as { ok: false; status: 400; error: string }
    }
  }

  /** What people attached to this chat: names, sizes, and where each is. The owner's. */
  async attachments(p: Principal, id: string): Promise<Result<Array<KeptFile & { there: boolean }>>> {
    const s = await this.previewGate(p, id)
    if (!s) return fail(404, 'no such session')
    return { ok: true, value: keptFiles(s.id).map((f) => ({ ...f, there: existsSync(join(attachmentsDir(s.id), f.id)) })) }
  }
  async removeAttachment(p: Principal, id: string, file: string): Promise<Result<true>> {
    const s = await this.previewGate(p, id)
    if (!s) return fail(404, 'no such session')
    return (await dropFile(s.id, file, s.config.cwd)) ? { ok: true, value: true } : fail(404, 'no such file')
  }

  /** Keep an uploaded file until its message is sent. Anyone who can write a message may attach to it. */
  async upload(p: Principal, name: string, file: Buffer | { path: string }): Promise<Result<UploadInfo>> {
    if (p.kind === 'guest' && !p.grant.sendShared && !p.grant.ownSession) return fail(403, 'your invite does not let you send messages')
    try {
      return { ok: true, value: await this.uploads.add(this.whoKey(p), name, file) }
    } catch (err) {
      return fail(400, (err as Error).message)
    }
  }

  /* ---------- the agent's browser, seen and held by the owner ---------- */

  readonly browser: BrowserApi
  private readonly offBrowser: () => void

  async browserCall(p: Principal, id: string, method: string, what: string | undefined, query: URLSearchParams, body: Record<string, unknown>, actor: string): Promise<Result<unknown>> {
    const s = await this.previewGate(p, id)
    if (!s) return fail(404, 'no such session')
    return this.browser.call(id, method, what, query, body, {
      folder: s.config.cwd,
      actor,
      answerHandover: async () => {
        for (const r of s.pendingApprovals ?? []) if (r.browser) await this.resolveApproval(p, id, r.id, true, actor)
      },
    })
  }

  /* ---------- live preview (owner only: it runs a command and exposes a loopback port) ---------- */

  private async previewGate(p: Principal, id: string): Promise<Session | null> {
    if (p.kind !== 'owner') return null
    return (await this.load(id))?.session ?? null
  }

  async previewState(p: Principal, id: string): Promise<Result<{ preview: PreviewInfo | null; logs: string }>> {
    if (!(await this.previewGate(p, id))) return fail(404, 'no such session')
    return { ok: true, value: { preview: previews.get(id), logs: previews.logs(id, 80) } }
  }

  async previewStart(p: Principal, id: string, command: string): Promise<Result<{ preview: PreviewInfo; logs: string }>> {
    const s = await this.previewGate(p, id)
    if (!s) return fail(404, 'no such session')
    const cmd = command.trim()
    if (!cmd) return fail(400, 'write the command that starts your dev server, e.g. npm run dev')
    try {
      // The owner's own command, but still without VARA's credentials in its environment (security/shell-env.ts).
      const env = buildShellEnv(process.env, {}, { internal: internalSecretNames(this.opts.config()), guest: false }).env
      const preview = await previews.start(id, { command: cmd, cwd: s.config.cwd, env })
      return { ok: true, value: { preview, logs: previews.logs(id, 80) } }
    } catch (err) {
      return fail(400, scrubAll((err as Error).message))
    }
  }

  /** May this person read the running preview of this session? The owner only, from any of their devices. */
  async previewReadable(p: Principal, id: string): Promise<boolean> {
    return (await this.previewGate(p, id)) !== null
  }

  async previewStop(p: Principal, id: string): Promise<Result<true>> {
    if (!(await this.previewGate(p, id))) return fail(404, 'no such session')
    await previews.stop(id)
    return { ok: true, value: true }
  }

  /** A file attached to a session, for the people who can read that session. Only images serve inline. */
  async attachment(p: Principal, id: string, file: string): Promise<Result<{ mime: string; bytes: Buffer; inline: boolean; path?: string; size: number }>> {
    const live = await this.load(id)
    if (!live || !authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    const a = await readAttachment(live.session.id, file)
    return a ? { ok: true, value: a } : fail(404, 'no such file')
  }

  private async usageOf(p: Principal): Promise<{ usage?: Usage }> {
    const u = await this.usageFor(p)
    return u ? { usage: u } : {}
  }

  async send(p: Principal, id: string, text: string, attachments?: string[], clientMsgId?: string, client?: ClientInfo, keepSecrets?: boolean): Promise<Result<{ queued: boolean; duplicate?: boolean }>> {
    return this.idempotent(p, `send:${id}`, clientMsgId, () => this.sendOnce(p, id, text, attachments, clientMsgId, client, keepSecrets))
  }

  private async sendOnce(p: Principal, id: string, text: string, attachments: string[] | undefined, clientMsgId: string | undefined, client?: ClientInfo, keepSecrets?: boolean): Promise<Result<{ queued: boolean; duplicate?: boolean }>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const said = await this.withoutSecrets(p, text, keepSecrets)
    if (!said.ok) return said
    const typed = neutralize(said.value.trim())
    if (!typed && !attachments?.length) return fail(400, 'write a message first')
    const usage = await this.usageOf(p)
    const d = authorize(p, 'session.send', ref, usage)
    if (!d.ok) return fail(403, d.reason)
    const other = this.elsewhere(live)
    if (other) return other
    // The person may have moved (phone → browser): later turns name the screens of the client they write from.
    if (client && !sameClient(live.session.config.client, client)) live.session.config.client = client
    // Already delivered before a host restart (the in-memory record is gone, the log still has it): not again.
    if (clientMsgId && sessionLog(id).recent().some((r) => r.event.type === 'message' && r.event.clientMsgId === clientMsgId && (r.event.author as { id?: string } | undefined)?.id === authorOf(p).id)) return { ok: true, value: { queued: false, duplicate: true } }
    const mentioned = p.kind === 'owner' ? (await expandMentions(typed, this.folder, { dropped: false })).text : typed
    const claimed = this.claimUploads(p, attachments)
    if (!Array.isArray(claimed)) return claimed
    const message = withBlocks(mentioned || '(see the attached files)', claimed)
    await adoptStaged(live.session.id, message, undefined, uploadsFolder(live.session))
    this.refresh(live)

    if (p.kind === 'guest') this.enforceGrant(live, p, usage.usage)
    const inOwnersShared = p.kind === 'guest' && ref.shared && !ref.participantId
    if (inOwnersShared) {
      // A guest's words in the owner's chat: the run works at the guest's level until the owner writes again, and
      // the chat counts as having read outside text (security/untrusted.ts).
      // The level changes when the engine delivers the message (Engine.injectFollowUps), the mark at once.
      live.session.taint ??= { by: `a message from ${p.name} (a guest)`, kind: 'guest', detail: p.name, at: new Date().toISOString() }
    }
    const g = inOwnersShared && p.kind === 'guest' ? this.opts.access.getGuest(p.id)?.grant ?? p.grant : null
    const guestTurn = g && p.kind === 'guest' ? { id: p.id, name: p.name, mode: g.mode === 'plan' ? ('plan' as const) : ('build' as const) } : undefined
    // Others in a shared session must be able to tell who said what — the model too.
    const delivered = inOwnersShared ? `[from ${p.name}] ${message}` : message
    this.publish(live, { type: 'message', author: authorOf(p), text: typed, ...filesOf(claimed), ...(clientMsgId ? { clientMsgId } : {}) })
    const wasRunning = live.runner.isRunning
    live.runner.send(delivered, guestTurn)
    if (!wasRunning) void this.run(live)
    return { ok: true, value: { queued: wasRunning } }
  }

  /**
   * A grant can be tightened while a session exists: re-apply it before the next turn. The guest's call cap also
   * bounds the run itself (its budget), so one message cannot run past the cap; the check before sending only
   * stops the NEXT message.
   */
  private enforceGrant(live: Live, p: Principal & { kind: 'guest' }, usage?: Usage): void {
    const g = this.opts.access.getGuest(p.id)?.grant ?? p.grant
    const s = live.session
    if (s.participant?.id !== p.id) return
    if (g.maxModelCalls === undefined || !usage) live.callsLeft = undefined
    else {
      // Calls this run already made are in `usage` too; a run's budget counts from its start.
      live.callsLeft = Math.max(1, g.maxModelCalls - usage.modelCalls + (live.runner.isRunning ? runUsage(s).modelCalls : 0))
      // A run already going takes the message without restarting: cap it now.
      if (live.runner.isRunning) s.config.budget = { ...s.config.budget, maxModelCalls: Math.min(limitOf(s.config.budget.maxModelCalls), live.callsLeft) }
    }
    // The spending limit, checked before every model call of the run (not only between messages). `usage` already
    // holds this session's cost, so the ceiling is this session's cost plus what is left. Unknown cost: no room.
    if (g.maxCostUsd === undefined || !usage) live.costCeiling = undefined
    else live.costCeiling = usage.costUsd === null ? 0 : (s.usage.costUsd ?? 0) + Math.max(0, g.maxCostUsd - usage.costUsd)
    if (g.mode === 'plan' && s.config.mode === 'build') s.config.mode = 'plan'
    if (g.modelPolicy === 'list' && s.config.model && !g.allowedModels.includes(s.config.model)) {
      s.config.model = g.allowedModels[0]
      delete s.config.provider
      live.runner = this.newRunner(live)
    }
  }

  private async run(live: Live): Promise<void> {
    try {
      await this.syncWorkspace(live.session)
      await live.runner.start()
    } catch (err) {
      this.publish(live, { type: 'error', message: scrubAll((err as Error).message) })
    }
  }

  /** The owner trusts this chat's folder as it is now (after a no): its next run uses the folder's own files. */
  async trustFolder(p: Principal, id: string): Promise<Result<{ trusted: true }>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    if (p.kind !== 'owner') return fail(403, 'only the owner can trust a folder')
    trustProject(live.session.config.cwd)
    delete live.session.projectDeclined
    // The next run checks again and finds the folder trusted. Between runs the notice goes away now (and the kept
    // instructions become the file as trusted); during a run it stays until that run ends.
    if (!live.runner.isRunning) {
      delete live.session.projectOff
      const now = readProjectInstructions(live.session.config.cwd)
      if (now) live.session.config.instructions = now
      else delete live.session.config.instructions
      await saveSession(live.session)
    }
    this.refresh(live)
    return { ok: true, value: { trusted: true } }
  }

  async pause(p: Principal, id: string): Promise<Result<true>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.pause', ref)
    if (!d.ok) return fail(403, d.reason)
    const other = this.elsewhere(live)
    if (other) return other
    live.runner.pause()
    this.browser.all.has(live.session.id)?.interrupt()
    return { ok: true, value: true }
  }

  /** Cancel one running sub-agent (by its task id) or, with no id, the whole swarm — the session itself keeps going. */
  async cancelAgents(p: Principal, id: string, taskId?: string): Promise<Result<{ cancelled: boolean }>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.pause', ref)
    if (!d.ok) return fail(403, d.reason)
    return { ok: true, value: { cancelled: live.runner.cancelAgents(taskId) } }
  }

  /** `/undo [n]`: put back the last n file changes the agent made in this session. */
  async undo(p: Principal, id: string, count: number): Promise<Result<{ restored: Array<{ path: string; what: string }>; failed: Array<{ path: string; why: string }> }>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.send', ref, await this.usageOf(p))
    if (!d.ok) return fail(403, d.reason)
    const r = await live.runner.undo(count)
    if (r === 'busy') return fail(409, 'the agent is working: stop it first, then /undo')
    this.noteUndo(p, id, r.restored)
    return { ok: true, value: r }
  }

  private noteUndo(p: Principal, session: string, files: Array<{ path: string }>): void {
    if (files.length) audit({ who: p.kind === 'owner' ? 'owner' : `guest:${p.name}`, what: 'undone', kind: 'files', text: `Put back: ${files.map((f) => f.path).join(', ')}`, session, result: 'done' })
  }

  /** The files this session changed, as a real diff against what they were before it. */
  async changes(p: Principal, id: string): Promise<Result<Awaited<ReturnType<typeof sessionChanges>>>> {
    const live = await this.load(id)
    if (!live || !authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    return { ok: true, value: await sessionChanges(live.session.id) }
  }

  /** Put one file, or everything, back to how it was before the session. */
  async undoPath(p: Principal, id: string, path?: string): Promise<Result<{ restored: Array<{ path: string; what: string }>; failed: Array<{ path: string; why: string }> }>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.send', ref, await this.usageOf(p))
    if (!d.ok) return fail(403, d.reason)
    const r = await live.runner.undoPath(path)
    if (r === 'busy') return fail(409, 'the agent is working: stop it first, then undo')
    this.noteUndo(p, id, r.restored)
    return { ok: true, value: r }
  }

  /** `/compact [focus]`: fold the older conversation into a summary now. */
  async compact(p: Principal, id: string, focus?: string): Promise<Result<{ folded: number; savedTokens: number } | null>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.send', ref, await this.usageOf(p))
    if (!d.ok) return fail(403, d.reason)
    const r = await live.runner.compact(focus)
    if (r === 'busy') return fail(409, 'the agent is working: stop it first, then compact')
    return { ok: true, value: r }
  }

  async setMode(p: Principal, id: string, name: string): Promise<Result<true>> {
    const choice = resolveModeChoice(this.opts.config().modes, name)
    if (!choice.ok) return fail(400, choice.error)
    const mode = choice.mode
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.setMode', ref, { mode })
    if (!d.ok) return fail(403, d.reason)
    live.session.config.mode = mode
    if (choice.customMode) live.session.config.customMode = choice.customMode
    else delete live.session.config.customMode
    await saveSession(live.session)
    return { ok: true, value: true }
  }

  /**
   * Owner only: what this session may do without asking (ask / risky / auto / bypass). Enforced in the engine and
   * the shell tool, so no front end can widen it; a guest, even one invited into this session, cannot change it.
   */
  async setPermissions(p: Principal, id: string, mode: unknown): Promise<Result<true>> {
    if (p.kind !== 'owner') return fail(403, 'only the owner can change what a session may do without asking')
    if (typeof mode !== 'string' || !(PERMISSION_MODES as readonly string[]).includes(mode)) return fail(400, `permissions must be one of: ${PERMISSION_MODES.join(', ')}`)
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    live.session.config.permissions = mode as PermissionMode
    await saveSession(live.session)
    this.publish(live, { type: 'permissions', permissions: mode as PermissionMode })
    return { ok: true, value: true }
  }

  /**
   * The provider a model was chosen from, when it is not the default one. Only the owner names one; a guest's grant
   * lists models of the default provider and nothing else.
   */
  private providerOf(p: Principal, name: string | undefined, model: string | undefined): Result<string | undefined> {
    const cfg = this.opts.config()
    if (!name || !model || name === activeProviderName(cfg)) return { ok: true, value: undefined }
    if (p.kind !== 'owner') return fail(403, 'only the owner can choose another provider')
    if (disabledFeatures().has('expert')) return fail(403, 'the model is chosen by whoever runs this host')
    if (!cfg.providers[name]?.models[model]) return fail(400, `no provider "${name}" with the model "${model}" here`)
    return { ok: true, value: name }
  }

  async setModel(p: Principal, id: string, model: string, provider?: string): Promise<Result<true>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const ref = refOf(live.session)
    if (!authorize(p, 'session.read', ref).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.setModel', ref, { model })
    if (!d.ok) return fail(403, d.reason)
    const from = this.providerOf(p, provider, model)
    if (!from.ok) return from
    live.runner.pause()
    live.session.config.model = model
    live.session.nextModel = undefined
    if (from.value) live.session.config.provider = from.value
    else delete live.session.config.provider
    live.runner = this.newRunner(live)
    await saveSession(live.session)
    return { ok: true, value: true }
  }

  /** Owner: open or close a session to guests. */
  async share(p: Principal, id: string, shared: boolean): Promise<Result<true>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    live.session.shared = shared
    await saveSession(live.session)
    // Closing a session to guests cuts off everyone watching it, except its own participant.
    if (!shared) {
      for (const l of [...live.listeners]) {
        if (l.principal.kind === 'guest' && live.session.participant?.id !== l.principal.id) {
          l.close()
          live.listeners.delete(l)
        }
      }
    }
    return { ok: true, value: true }
  }

  /* ---------- live events ---------- */

  /**
   * Subscribe to a session's events. Returns the backlog after `after` and a
   * way to stop. Guests are re-checked by the HTTP layer on every connect.
   */
  async subscribe(
    p: Principal,
    id: string,
    after: number,
    handlers: { send: (e: StampedEvent) => void; close: () => void },
  ): Promise<Result<{ backlog: StampedEvent[]; unsubscribe: () => void; live: () => void }>> {
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    if (!authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    const log = sessionLog(id)
    log.flushText()
    const visible = (r: LogRecord): boolean => !(r.event.type === 'thinking' && p.kind !== 'owner')
    const stamp = (r: LogRecord): StampedEvent => ({ ...(r.seq !== undefined ? { id: r.seq } : {}), at: r.at, event: r.event as HostEvent })
    // Listen first and hold what arrives, so nothing between the backlog and the live stream is lost or doubled.
    const held: StampedEvent[] = []
    let open = false
    let lastSent = Math.max(after, 0)
    const pass = (e: StampedEvent): void => {
      if (e.id !== undefined) {
        if (e.id <= lastSent) return
        lastSent = e.id
      }
      handlers.send(e)
    }
    const listener = { principal: p, close: handlers.close, send: (e: StampedEvent) => (open ? pass(e) : void held.push(e)) }
    live.listeners.add(listener)
    let backlog: StampedEvent[]
    if (after < 0) {
      // From now on only (a gateway watching a chat): nothing from the past.
      backlog = []
      lastSent = log.lastSeq
    } else if (after > log.lastSeq) {
      // A number this log never handed out: a tab from before numbered logs (its ids were clock-based)
      // or from another host. It cannot resume from there; it must reload the session.
      backlog = [{ at: new Date().toISOString(), event: { type: 'resync' } }]
    } else if (after <= 0) {
      // No cursor: the recent tail kept in memory (what this host saw), as before; the saved session holds the rest.
      backlog = (log.fromMemory(Math.max(0, log.oldestInMemory - 1)) ?? []).filter(visible).map(stamp)
    } else {
      // A cursor: exactly what came after it, from memory or from disk, across restarts.
      backlog = (await log.since(after)).filter(visible).map(stamp)
    }
    for (const e of backlog) if (e.id !== undefined) lastSent = Math.max(lastSent, e.id)
    return {
      ok: true,
      value: {
        backlog,
        unsubscribe: () => live.listeners.delete(listener),
        // The caller has written the backlog: deliver what was held (minus what the backlog had), then go live.
        live: () => {
          if (open) return
          open = true
          for (const e of held.splice(0)) pass(e)
        },
      },
    }
  }

  /**
   * A page of the session's numbered log after `since` (at most `limit`), and the last number so far.
   * Guests never see the owner's private reasoning (it is not stored anyway).
   */
  async logPage(p: Principal, id: string, since: number, limit: number): Promise<Result<{ events: Array<{ seq: number; at: string } & Record<string, unknown>>; lastSeq: number; more: boolean }>> {
    const live = await this.load(id)
    if (!live || !authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    const log = sessionLog(id)
    const page = await log.since(since, limit + 1)
    const events = page.slice(0, limit).filter((r) => r.seq !== undefined).map((r) => ({ ...r.event, seq: r.seq!, at: r.at }))
    return { ok: true, value: { events, lastSeq: log.lastSeq, more: page.length > limit } }
  }

  /**
   * A guest revoked from another process (`vara guests revoke`) has no live
   * request to fail, so look for their agents and stop them.
   */
  sweepRevoked(): void {
    for (const live of this.live.values()) {
      const pid = live.session.participant?.id
      if (pid && !this.opts.access.getGuest(pid) && live.runner.isRunning) {
        live.runner.pause()
        this.disconnectGuest(pid)
      }
    }
  }

  /** Cut a revoked guest off every live stream right now. */
  disconnectGuest(guestId: string): void {
    for (const live of this.live.values()) {
      for (const l of [...live.listeners]) {
        if (l.principal.kind === 'guest' && l.principal.id === guestId) {
          try {
            l.send({ at: new Date().toISOString(), event: { type: 'revoked' } })
          } catch {
            /* already gone */
          }
          l.close()
          live.listeners.delete(l)
        }
      }
    }
    // A revoked guest's agents stop too.
    for (const live of this.live.values()) if (live.session.participant?.id === guestId) live.runner.pause()
  }

  /* ---------- owner overview ---------- */

  /** Everyone, with what they used and what they are doing — for the owner. */
  async overview(p: Principal): Promise<Result<{ guests: Array<{ id: string; name: string; preset: string; lastSeenAt: string; revoked: boolean; sessions: number; running: number; modelCalls: number; costUsd: number | null }>; sessions: SessionSummary[] }>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const sessions = await this.summaries()
    const guests = this.opts.access.listGuests().map((g) => {
      const mine = sessions.filter((s) => s.participant?.id === g.id)
      let cost: number | null = 0
      for (const s of mine) {
        if (s.modelCalls > 0 && s.costUsd === null) cost = null
        else if (cost !== null) cost += s.costUsd ?? 0
      }
      return {
        id: g.id,
        name: g.name,
        preset: g.grant.preset,
        lastSeenAt: g.lastSeenAt,
        revoked: g.revoked,
        sessions: mine.length,
        running: mine.filter((s) => s.state === 'running').length,
        modelCalls: mine.reduce((n, s) => n + s.modelCalls, 0),
        costUsd: cost,
      }
    })
    return { ok: true, value: { guests, sessions: sessions.map((s) => ({ ...s, objective: cleanTitle(scrubAll(s.objective)) })) } }
  }

  /* ---------- per-session extras (what /cost, /context, /status, /evidence, /export, /stop, /kind show) ---------- */

  async insights(p: Principal, id: string): Promise<Result<unknown>> {
    const live = await this.load(id)
    if (!live || !authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    const s = live.session
    const u = s.usage
    const sv = s.savings ?? { compactedChars: 0, dedupedReads: 0, cheapCalls: 0, subagents: 0 }
    const cached = u.cachedInputTokens
    const total = (u.inputTokens ?? 0) + (cached ?? 0)
    const pricing = findModel(s.config.model ?? '')?.pricing
    const cacheUsd = pricing && cached ? (cached / 1e6) * (pricing.inputPer1M - (pricing.cachedInputPer1M ?? pricing.inputPer1M)) : null
    const compactTokens = Math.round(sv.compactedChars / 4)
    const compactUsd = pricing ? (compactTokens / 1e6) * pricing.inputPer1M * Math.max(1, u.turns / 2) : null
    const cfg = chatConfig(this.opts.config(), s.config)
    const ctx = contextStatus(s, contextSettingsFor(cfg, s.config.model ?? cfg.provider.model))
    const used = estimateSessionTokens(s)
    return {
      ok: true,
      value: {
        cost: {
          costUsd: u.costUsd,
          costPartial: u.costPartial,
          modelCalls: u.modelCalls,
          toolCalls: u.toolCalls,
          inputTokens: u.inputTokens,
          cachedTokens: cached,
          outputTokens: u.outputTokens,
          cacheHitPercent: cached !== null && total > 0 ? Math.round(((cached ?? 0) / total) * 100) : null,
        },
        savings: { cacheUsd, compactedTokens: compactTokens, compactUsd, dedupedReads: sv.dedupedReads, cheapCalls: sv.cheapCalls, subagents: sv.subagents, compressedTokens: Math.round((sv.compressedChars ?? 0) / 4), dedupedOutputs: sv.dedupedOutputs ?? 0, summarizedTokens: sv.summarizedTokens ?? 0, skippedVerifications: sv.skippedVerifications ?? 0, loopStops: sv.loopStops ?? 0 },
        routing: s.routing ?? null,
        context: {
          windowTokens: ctx.windowTokens,
          source: ctx.source,
          requestBudgetTokens: ctx.requestBudgetTokens,
          reservedOutput: ctx.maxOutputTokens,
          usedTokens: used,
          percent: ctx.requestBudgetTokens ? Math.min(100, Math.round((used / ctx.requestBudgetTokens) * 100)) : 0,
        },
        // This run's spend against its limits; 0 = no limit (core/budget.ts).
        budget: {
          turns: runUsage(s).turns,
          maxTurns: s.config.budget.maxTurns,
          modelCalls: runUsage(s).modelCalls,
          maxModelCalls: s.config.budget.maxModelCalls,
          maxMinutes: Math.round(s.config.budget.maxDurationMs / 60_000),
          evidence: s.evidence.length,
        },
        evidence: s.evidence.slice(-20).map((e) => ({
          at: e.at,
          kind: e.kind,
          ok: e.ok,
          ...(e.command ? { command: scrubAll(e.command) } : {}),
          ...(e.exitCode !== undefined ? { exitCode: e.exitCode } : {}),
          ...(e.output ? { output: scrubAll(e.output).slice(0, 600) } : {}),
          ...(e.files ? { files: e.files.slice(0, 30) } : {}),
        })),
      },
    }
  }

  /** The conversation as a markdown document (no hidden reasoning, everything scrubbed). */
  async exportMarkdown(p: Principal, id: string): Promise<Result<{ filename: string; markdown: string }>> {
    const live = await this.load(id)
    if (!live || !authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    const s = live.session
    const md = [`# ${cleanTitle(scrubAll(s.config.objective))}`, '', `session ${s.id} · ${s.config.model ?? ''} · ${s.state}`, '']
    for (const m of s.transcript) {
      const words = m.role === 'user' ? personWords(m.content) : null
      if (m.role === 'user' && words === null) continue
      if (words !== null) md.push('## You', '', scrubAll(words.split('\n\n[attached files]')[0]!), '')
      else if (m.role === 'assistant' && m.content.trim()) md.push('## VARA', '', scrubAll(m.content), '')
      for (const c of (m.toolCalls ?? []).map(openShelf)) md.push(`> tool: \`${c.name}\` ${scrubAll(c.arguments).slice(0, 200)}`, '')
    }
    return { ok: true, value: { filename: `vara-${s.id}.md`, markdown: md.join('\n') } }
  }

  /** Owner: switch one skill or MCP server on/off for this session only (other sessions keep their own). */
  async setToggle(p: Principal, id: string, kind: 'skill' | 'mcp', name: string, enabled: boolean): Promise<Result<true>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    if (kind === 'mcp' && disabledFeatures().has('mcp')) return fail(403, 'MCP servers are managed by the host')
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const known = kind === 'mcp' ? Object.keys(this.opts.config().mcp.servers).includes(name) : (await discoverAllSkills(live.session.config.cwd, [])).some((s) => s.name === name)
    if (!known) return fail(404, `no such ${kind === 'mcp' ? 'MCP server' : 'skill'}`)
    const key = kind === 'mcp' ? 'disabledMcp' : 'disabledSkills'
    const off = new Set(live.session.config[key] ?? [])
    if (enabled) off.delete(name)
    else off.add(name)
    live.session.config[key] = [...off]
    await saveSession(live.session)
    return { ok: true, value: true }
  }

  /** Owner: answer a change the agent asked to make to itself. */
  async resolveApproval(p: Principal, id: string, approvalId: string, approved: boolean, by?: string, decision?: ApprovalDecision): Promise<Result<true>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const who = by ?? (p.kind === 'owner' ? 'owner' : p.name)
    const card = this.opts.desk?.waiting(id).find((c) => c.request.id === approvalId)
    if (card) {
      const why = decision ? validateApprovalDecision(card.request, decision) : null
      if (why) return fail(400, why)
      if (!(await this.opts.desk!.answer(card, { approved, by: who, ...(decision ? { decision } : {}) }))) return fail(410, 'This request has ended: its time ran out, or the program that asked was closed. Nothing was run.')
      this.cardEvent(card, { type: 'approval_resolved', id: approvalId, approved, by: who })
      return { ok: true, value: true }
    }
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    // A card answer that does not fit the request (a remembered rule for a private file, an edit where none is
    // offered, a rule that does not match) is refused as said, never silently turned into a plain yes.
    if (decision) {
      const req = (live.session.pendingApprovals ?? []).find((r) => r.id === approvalId)
      if (req) {
        const why = validateApprovalDecision(req, decision)
        if (why) return fail(400, why)
      }
    }
    // The first answer wins; a second one (another device, a late tap) is told it was already decided.
    if (!live.runner.resolveApproval(approvalId, approved, undefined, by ?? (p.kind === 'owner' ? 'owner' : p.name), decision)) {
      const done = sessionLog(id).recent().reverse().find((r) => r.event.type === 'approval_resolved' && r.event.id === approvalId)
      // The same answer from the same device again (a retry after a lost reply) is not a conflict.
      if (done && done.event.approved === approved && !done.event.expired && (done.event.by ?? 'owner') === (by ?? (p.kind === 'owner' ? 'owner' : p.name))) return { ok: true, value: true }
      if (done) return fail(409, `already ${done.event.approved ? 'approved' : 'declined'}${done.event.by ? ` by ${String(done.event.by)}` : ''}`)
      // Nobody waits for it: say so to every screen that still shows the card, and close it there.
      const asked = sessionLog(live.session.id).recent().some((r) => r.event.type === 'approval_request' && (r.event['request'] as { id?: string } | undefined)?.id === approvalId)
      live.session.pendingApprovals = (live.session.pendingApprovals ?? []).filter((r) => r.id !== approvalId)
      if (asked) sessionLog(live.session.id).append({ type: 'approval_resolved', id: approvalId, approved: false, expired: true, by: 'timeout' })
      return fail(410, 'This request has ended: its time ran out, or VARA was restarted. Nothing was run.')
    }
    return { ok: true, value: true }
  }

  /** Owner: forget one remembered approval choice (this chat's, this folder's, or an everywhere rule). */
  async forgetApprovalRule(p: Principal, id: string, ruleId: string): Promise<Result<true>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const kept = (live.session.approvalRules ?? []).filter((r) => r.id !== ruleId)
    if (kept.length !== (live.session.approvalRules ?? []).length) {
      live.session.approvalRules = kept
      await saveSession(live.session)
      return { ok: true, value: true }
    }
    return forgetApprovalRule(ruleId) ? { ok: true, value: true } : fail(404, 'no such rule')
  }

  /** End a session for good (the terminal's /stop, without quitting the host). */
  async stop(p: Principal, id: string): Promise<Result<true>> {
    const live = await this.load(id)
    if (!live || !authorize(p, 'session.read', refOf(live.session)).ok) return fail(404, 'no such session')
    const d = authorize(p, 'session.pause', refOf(live.session))
    if (!d.ok) return fail(403, d.reason)
    const other = this.elsewhere(live)
    if (other) return other
    live.runner.pause()
    await previews.stop(live.session.id)
    await this.browser.all.close(live.session.id)
    live.session.state = 'stopped'
    live.session.stateReason = 'Stopped by the user.'
    await saveSession(live.session)
    this.publish(live, { type: 'state', state: 'stopped', reason: 'Stopped by the user.' })
    return { ok: true, value: true }
  }

  /** Owner: switch a session between a bounded task and an ongoing goal. */
  async setKind(p: Principal, id: string, kind: 'task' | 'goal'): Promise<Result<true>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    if (kind === 'goal' && disabledFeatures().has('goals')) return fail(403, 'goals are turned off on this host')
    const live = await this.load(id)
    if (!live) return fail(404, 'no such session')
    const cfg = this.opts.config()
    live.session.config.auto = false
    live.session.config.kind = kind
    live.session.config.budget = kind === 'task' ? cfg.budgets.task : cfg.budgets.goal
    await saveSession(live.session)
    return { ok: true, value: true }
  }

  private fileCache: { at: number; files: string[] } | null = null

  /** Owner: project files matching a fragment, for @-mentions. Skips dependency and build folders. */
  async files(p: Principal, query: string): Promise<Result<string[]>> {
    const d = authorize(p, 'admin')
    if (!d.ok) return fail(403, d.reason)
    if (!this.fileCache || Date.now() - this.fileCache.at > 15_000) {
      const out: string[] = []
      const skip = new Set(['node_modules', 'dist', 'build', 'out', 'target', '__pycache__', 'coverage', 'venv'])
      const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
        if (out.length >= 20_000 || depth > 8) return
        let entries
        try {
          entries = await readdir(dir, { withFileTypes: true })
        } catch {
          return
        }
        for (const e of entries) {
          if (out.length >= 20_000) return
          if (e.isDirectory()) {
            if (!skip.has(e.name) && !e.name.startsWith('.')) await walk(join(dir, e.name), `${rel}${e.name}/`, depth + 1)
          } else if (e.isFile()) out.push(`${rel}${e.name}`)
        }
      }
      await walk(this.folder, '', 0)
      this.fileCache = { at: Date.now(), files: out }
    }
    const q = query.trim().toLowerCase().slice(0, 100)
    const all = this.fileCache.files
    const base = (f: string): string => f.slice(f.lastIndexOf('/') + 1).toLowerCase()
    const hits = q ? all.filter((f) => f.toLowerCase().includes(q)) : [...all]
    const rank = (f: string): number => {
      const i = base(f).indexOf(q)
      return i < 0 ? 999 : i
    }
    hits.sort((a, b) => rank(a) - rank(b) || a.length - b.length)
    return { ok: true, value: hits.slice(0, 30) }
  }

  async closeAll(): Promise<void> {
    this.offBrowser()
    await this.browser.all.closeAll()
    this.opts.desk?.close()
    await previews.stopAll()
    for (const live of this.live.values()) {
      live.runner.pause()
      for (const l of live.listeners) l.close()
      live.unlog()
      const log = sessionLog(live.session.id)
      log.flushText()
      await log.drain()
      try {
        // What another process wrote since stays: this copy is older.
        if (live.runner.isRunning || !changedElsewhere(live.session.id)) await saveSession(live.session)
      } catch {
        /* shutting down */
      }
    }
    this.live.clear()
  }
}

function authorOf(p: Principal): { id: string; name: string; owner: boolean } {
  return p.kind === 'owner' ? { id: 'owner', name: 'owner', owner: true } : { id: p.id, name: p.name, owner: false }
}

export type { Action }

/** Is this path an existing directory? */
function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** The inbox form of a session event, or null when it is not one the phone is told about. */
function inboxEvent(e: HostEvent): InboxItem['event'] | null {
  switch (e.type) {
    case 'approval_request':
      return { type: 'approval_request', request: approvalView(e.request) }
    case 'approval_resolved':
      return { type: 'approval_resolved', id: e.id, approved: e.approved, ...(e.by ? { by: e.by } : {}), ...(e.expired ? { expired: true } : {}), ...(e.waitedMs !== undefined ? { waitedMs: e.waitedMs } : {}), ...(e.decision ? { decision: { ...e.decision, rulePattern: scrubAll(e.decision.rulePattern), ...(e.decision.editedDetail ? { editedDetail: scrubAll(e.decision.editedDetail) } : {}) } } : {}), ...(e.editedDetail ? { editedDetail: scrubAll(e.editedDetail) } : {}), ...(e.autoRule ? { autoRule: true } : {}) }
    case 'question':
      return { type: 'question', question: { id: e.question.id, text: scrubAll(e.question.text), at: e.question.at } }
    case 'question_answered':
      return { type: 'question_answered', id: e.id }
    case 'state':
      return INBOX_STATES.has(e.state) ? { type: 'state', state: e.state, ...(e.reason ? { reason: scrubAll(e.reason) } : {}) } : null
    default:
      return null
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IMPORT_MAX_MESSAGES = 400
const IMPORT_MAX_CHARS = 100_000

type ImportBundle = {
  uid: string
  title: string
  mode: string
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  costUsd: number | null
  costPartial: boolean
  phoneFiles: string[]
  /** Where the session goes on working, when its files are already there. */
  folder?: string
}

/**
 * The phone's bundle, checked field by field. Only words cross: user and assistant text, never tool calls,
 * system prompts or provider reasoning, so an imported session cannot carry instructions dressed as the agent's
 * own past tool results.
 */
export function parseImport(input: Record<string, unknown>): ImportBundle | { error: string } {
  const uid = input['uid']
  if (typeof uid !== 'string' || !UUID.test(uid)) return { error: 'uid must be a UUID' }
  const title = typeof input['title'] === 'string' ? input['title'].trim().slice(0, 200) : ''
  const mode = input['mode'] === 'plan' ? 'plan' : 'build'
  const raw = input['history']
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'history must be a non-empty list' }
  if (raw.length > IMPORT_MAX_MESSAGES) return { error: `history is longer than ${IMPORT_MAX_MESSAGES} messages` }
  const history: ImportBundle['history'] = []
  for (const m of raw) {
    if (!m || typeof m !== 'object') return { error: 'each history entry must be an object' }
    const role = (m as Record<string, unknown>)['role']
    const content = (m as Record<string, unknown>)['content']
    if (role !== 'user' && role !== 'assistant') return { error: 'history roles must be user or assistant' }
    if (typeof content !== 'string') return { error: 'history content must be text' }
    if (content.length > IMPORT_MAX_CHARS) return { error: `a history message is longer than ${IMPORT_MAX_CHARS} characters` }
    history.push({ role, content: neutralize(scrubAll(content)) })
  }
  if (!history.some((m) => m.role === 'user')) return { error: 'history has no user message' }
  const cost = input['costUsd']
  const costUsd = typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null
  const files = Array.isArray(input['phoneFiles']) ? input['phoneFiles'].filter((f): f is string => typeof f === 'string').slice(0, 500).map((f) => f.slice(0, 300)) : []
  return { uid: uid.toLowerCase(), title: title || history[0]!.content.slice(0, 80), mode, history, costUsd, costPartial: input['costPartial'] === true, phoneFiles: files, ...(typeof input['folder'] === 'string' ? { folder: input['folder'].slice(0, 1000) } : {}) }
}
