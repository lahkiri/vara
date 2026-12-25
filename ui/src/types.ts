/** Shapes of the host API (mirrors src/server/host.ts and access.ts). */

export interface Grant {
  preset: 'viewer' | 'participant' | 'collaborator' | 'custom'
  watch: boolean
  sendShared: boolean
  ownSession: boolean
  modelPolicy: 'locked' | 'list' | 'any'
  allowedModels: string[]
  mode: 'plan' | 'build'
  canChangeMode: boolean
  canInterrupt: boolean
  maxModelCalls?: number
  maxCostUsd?: number
  expiresAt?: string
}

export interface HostInfo {
  version: string
  folder: string
  provider: string
  model: string
  update?: { current: string; latest: string; url: string }
}

export type Me =
  | ({ role: 'owner'; name: string; host: HostInfo; features?: HostFeatures; lang?: 'en' | 'ar'; share?: { url: string; expiresAt?: string } } & HostHints)
  | ({ role: 'guest'; id: string; name: string; grant: Grant; host: HostInfo; features?: HostFeatures; lang?: 'en' | 'ar' } & HostHints)

/** What a hosted operator suggests: a product name, a theme, and (simple interface) the ceiling of one task. */
export interface HostHints {
  brand?: string
  /** Hosted interfaces only: the open-source project this agent runs on. */
  project?: { name: string; version: string; repo: string }
  theme?: string
  caps?: { calls: number; turns: number; minutes: number }
}

/** What this host offers; false = the host's operator turned it off (VARA_DISABLE). Absent = everything. */
export interface HostFeatures {
  team: boolean
  gateways: boolean
  tunnel: boolean
  desktop: boolean
  browser: boolean
  providers?: boolean
  mcp?: boolean
  connectors?: boolean
  folder?: boolean
  subagents?: boolean
  outside?: boolean
  goals?: boolean
  workspaces?: boolean
  schedule?: boolean
  /** false: the simple hosted interface (no model, mode or cost controls; one short settings page). */
  expert?: boolean
}

export interface ModelsInfo {
  /** Those that see pictures. */
  sees?: string[]
  provider: string
  current: string
  /** The default provider's models. */
  allowed: string[] | 'any'
  /** Owner only: every provider that can answer, the default one first. */
  providers?: Array<{ name: string; label: string; models: string[] }>
}

export interface SessionSummary {
  id: string
  updatedAt: string
  objective: string
  state: string
  kind: string
  cwd: string
  costUsd: number | null
  unpricedCalls: number
  modelCalls: number
  turns: number
  mode: string
  model: string | undefined
  intent: string | undefined
  participant: { id: string; name: string } | undefined
  shared: boolean
  /** Owner only. */
  workspaceId?: string
  /** Finished work: how many of its points VARA proved. Older hosts send none. */
  proof?: { proven: number; total: number }
  /** Files and lines changed, as of the last run. */
  changed?: { files: number; adds: number; dels: number }
  /** Owner only: what it waits for. */
  asks?: { kind: 'approval' | 'question'; text: string }
}

/** A named group of chats with instructions they all follow (owner only). */
export interface Workspace {
  id: string
  name: string
  instructions: string
  folder?: string
  createdAt: string
  updatedAt: string
  sessions?: number
}

export interface ToolCall {
  id: string
  name: string
  arguments: string
}

export interface TranscriptItem {
  role: 'user' | 'assistant' | 'tool' | 'system'
  content: string
  toolCalls?: ToolCall[]
  toolName?: string
  toolCallId?: string
  at: string
}

export type ApprovalScope = 'action' | 'session' | 'folder' | 'all'
export type ApprovalDuration = 'once' | 'hour' | 'day' | 'always'
export type ApprovalRuleKind = 'exact' | 'prefix' | 'action'

/** The full grammar of an approval card answer. */
export interface ApprovalDecision {
  scope: ApprovalScope
  duration: ApprovalDuration
  ruleKind: ApprovalRuleKind
  rulePattern: string
  editedDetail?: string
}

export type { GithubAccess, GithubRepo, GithubStatus } from '../../src/core/github-status'
export type { ConnectionAnswer, ConnectionView } from '../../src/core/connections'
/** The owner's standing rules (GET /api/sharing). */
export interface SharingView {
  matters: Partial<Record<string, import('../../src/core/connections').ConnectionAnswer>>
  people: Record<string, Partial<Record<string, import('../../src/core/connections').ConnectionAnswer>>>
  all: string[]
  personal: string[]
}
export interface SecretRow { name: string; service: string; own?: true; scope?: string; savedAt?: string; lastUsed?: string }
export interface AuditLine { seq: number; at: string; who: string; what: string; kind?: string; text: string; to?: string; result?: 'done' | 'failed' | 'waiting' | 'unsure'; session?: string }

export interface PendingApproval {
  id: string
  action: string
  title: string
  detail: string
  at?: string
  expiresAt?: string
  folder?: string
  /** Must be answered by a person every time: scope is locked to this action. */
  alwaysAsk?: boolean
  editable?: boolean
  editLabel?: string
  editValue?: string
  rule?: { kind: ApprovalRuleKind; pattern: string; partial?: true }
  /** Short facts for the card, each with a known label. */
  facts?: Array<{ label: 'why' | 'touches' | 'network' | 'leaves' | 'undo'; text: string; key?: string }>
  /** Where it goes. A yes is for this place, this text and this folder. */
  to?: string
  digest?: string
  /** The GitHub card (components/Github.tsx). */
  github?: { repo?: string; write?: boolean; here?: boolean }
  /** "Your turn in the browser": why, in the agent's words (components/Browser.tsx). */
  browser?: { reason: string }
  kind?: PermissionKind
  packages?: string[]
  /** A key the change needs: typed on the card, sent once, kept only in the host's vault. */
  secret?: { name: string; label: string; help: string }
}

/** An outside agent the owner added (server/outside-api.ts). */
export interface OutsideRow {
  name: string
  title: string
  command: string
  how: 'npx' | 'uvx' | 'binary' | 'custom'
  isolation: 'copy' | 'container'
  image?: string
  by: string
  license: string
  url: string
  version: string
  newer?: string
  missing?: string
  busy?: 'checking' | 'signing_in'
  said?: string
  checked?: { state: 'ready' | 'sign_in' | 'error'; message?: string; says?: string; methods: Array<{ id: string; name: string; description: string; type: 'agent' | 'terminal' }>; at: string }
}
export interface OutsideState { agents: OutsideRow[]; containers: boolean; list: { at: string; count: number } | null; fetching: Array<{ id: string; done: number; total: number }> }
export interface OutsideListed { id: string; name: string; version: string; description: string; by: string; license: string; licenseUrl: string; url: string; how: string[]; added: boolean }
export interface OutsideList { at: string | null; skipped: number; agents: OutsideListed[] }
export interface OutsidePreview { name: string; title: string; command: string; how: string; isolation: string; image?: string; download?: { from: string; checksum: boolean }; missing?: string; by: string; license: string; licenseUrl: string; url: string; version: string; stale?: boolean }

export interface ApprovalRuleView {
  id: string
  action: string
  effect: 'allow' | 'deny'
  scope: 'session' | 'folder' | 'all'
  duration: 'hour' | 'day' | 'always'
  kind: ApprovalRuleKind
  pattern: string
  folder?: string
  createdAt: string
  expiresAt?: string
  by?: string
}

export interface ProofReceipt {
  state: string
  checkedBy?: string | null
  verified: number
  requirements: number
  evidence: {
    total: number
    ok: number
    failed: number
    latest?: { at: string; kind: string; ok: boolean; command?: string; exitCode?: number; files?: string[] }
  }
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

export type CheckState = 'passed' | 'before-last-change' | 'failed' | 'not-run' | 'reported'
/** The proof, point by point (src/core/proof.ts). */
export interface Proof {
  points: Array<{ n: number; text: string; claimed: boolean; proven: boolean; files: string[]; check?: { state: CheckState; command?: string; at?: string; failedBefore?: true } }>
  proven: number
  total: number
  notChecked: string[]
  outside: Array<{ what: string; files: string[] }>
  example?: { title: string; before: string; after: string }
  /** What makes a green check worth less (core/proof.ts). */
  doubts?: Array<{ kind: 'tests-changed' | 'tests-off' | 'nothing-ran'; files?: string[]; command?: string }>
}
export interface DiffLine { t: ' ' | '-' | '+'; a?: number; b?: number; s: string }
export interface ChangedFile {
  path: string
  status: 'added' | 'modified' | 'deleted'
  adds: number
  dels: number
  hunks: Array<{ skipped: number; lines: DiffLine[] }>
  tail: number
  note?: 'private' | 'binary' | 'large' | 'unsaved'
  coarse?: true
}
export interface Changes { files: ChangedFile[]; adds: number; dels: number }

/** The kinds of failure the host names (src/core/problem.ts), and `offline`: no answer at all. */
export type ProblemCode = import('../../src/core/problem').ProblemCode | 'offline'

/** The model was asked, or the request goes out again by itself (src/server/host.ts). */
export interface Waiting {
  phase: 'asking' | 'again'
  since: string
  model: string
  code?: ProblemCode
  reason?: string
  attempt?: number
  of?: number
  inMs?: number
}

export interface SessionView {
  id: string
  /** The number of the last event this view holds. */
  seq?: number
  /** What the model has written so far in the message it is writing now. */
  draft?: string
  /** Owner only. */
  workspaceId?: string
  objective: string
  state: string
  stateReason?: string
  problem?: { code: ProblemCode; detail?: string }
  waiting?: Waiting
  kind: string
  mode: 'plan' | 'build'
  customMode?: string
  /** Every mode this person may switch the session to. */
  modeChoices: string[]
  model?: string
  /** Owner only: the provider that model is asked from. */
  provider?: string
  intent?: string
  shared: boolean
  participant?: { id: string; name: string }
  usage: { turns: number; modelCalls: number; toolCalls: number; costUsd: number | null; costPartial: boolean; inputTokens: number | null; outputTokens: number | null; cacheReadTokens?: number | null; cacheWriteTokens?: number | null }
  disabledSkills: string[]
  disabledMcp: string[]
  /** Your agents (kept, and this chat's own). Older hosts send none. */
  agents?: AgentChip[]
  /** What outside text this chat has read: changes to VARA and sending out now ask (security/untrusted.ts). */
  outside?: string
  outsideKind?: 'web' | 'search' | 'chat' | 'mcp' | 'guest' | 'agent'
  outsideDetail?: string
  /** This chat runs without the folder's own files (not trusted as they are now). */
  projectOff?: string[]
  /** Where this chat works, and whether VARA refuses to work there (a home or system folder): owner only. */
  folder?: string
  folderRefused?: boolean
  pendingApprovals: PendingApproval[]
  approvalRules?: ApprovalRuleView[]
  proofReceipt?: ProofReceipt
  proof?: Proof
  branch?: string
  pendingQuestion?: { id: string; text: string; at: string }
  plan?: Array<{ text: string; status: 'pending' | 'in_progress' | 'done' }>
  requirements: string[]
  verified: string[]
  /** Completed only: the command that checked the work, or null = done on the agent's own report. */
  checkedBy?: string | null
  /** How freely the agent acts: ask | risky | auto | bypass. Enforced by the host, not this page. */
  permissions?: PermissionMode
  can: { send: boolean; pause: boolean; setMode: boolean; setModel: boolean; manage: boolean; setPermissions?: boolean }
  updatedAt: string
  transcript: TranscriptItem[]
}

/** An event as streamed by the host. */
export interface HostEvent {
  type: string
  at?: string
  [key: string]: unknown
}

export interface GuestRow {
  id: string
  name: string
  preset: string
  lastSeenAt: string
  revoked: boolean
  sessions: number
  running: number
  modelCalls: number
  costUsd: number | null
}

export interface GuestRecord {
  id: string
  name: string
  grant: Grant
  createdAt: string
  lastSeenAt: string
  revoked: boolean
}

export interface InviteRecord {
  id: string
  label: string
  grant: Grant
  expiresAt: string
  uses: number
  maxUses: number
  revoked: boolean
}

export interface Overview {
  guests: GuestRow[]
  sessions: SessionSummary[]
}

/** How people reach this host now (GET /api/admin/reach). */
export type ReachStatus = import('../../src/core/reach-status').ReachStatus

export interface CreatedInvite {
  id: string
  expiresAt: string
  /** The link as a QR code: rows of '1' (dark) and '0'. The phone app draws it; the browser makes its own. */
  qr?: string[]
  token: string
  link: string
  grant: Grant
}

/* ---------- owner management (providers, models, settings, skills, MCP) ---------- */

export type ThinkLevel = 'off' | 'low' | 'medium' | 'high'
export type KeyState = 'vault' | 'env' | 'none' | 'not needed'

export interface ModelRow {
  id: string
  status: 'ok' | 'fail' | 'unknown'
  statusDetail?: string
  /** Why it does not work, when it does not. */
  problem?: ProblemCode
  checkedAt?: string
  active: boolean
  /** False: it answers with something else than words (vectors, speech, pictures). */
  chat?: false
  contextTokens: number
  contextOrigin: 'manual' | 'api' | 'known' | 'assumed'
  maxOutputTokens?: number
  /** Dollars per million tokens, when VARA knows the published price. */
  price?: { input: number; output: number }
  thinking: { levels: ThinkLevel[]; level: ThinkLevel; note: string } | null
}

export interface ProviderRow {
  name: string
  label: string
  type: 'openai' | 'anthropic'
  baseUrl: string
  keyless: boolean
  key: KeyState
  /** With an account instead of a key. */
  signedIn?: { who?: string }
  active: boolean
  models: ModelRow[]
}

export interface PresetRow {
  name: string
  label: string
  type: 'openai' | 'anthropic'
  baseUrl: string
  keyless: boolean
  note: string
  added: boolean
  /** Used with an account; for OpenRouter that is a second way beside the key. */
  signIn?: 'chatgpt' | 'openrouter'
}

/** One sign-in the person is in the middle of (src/signin/attempts.ts). */
export interface SignInView {
  id: string
  state: 'waiting' | 'done' | 'failed'
  url: string
  note?: string
  paste?: 'address' | 'code'
  error?: string
}

export interface OpenCodeState {
  found: boolean
  own: boolean
  version?: string
  mb?: number
  fetching?: { done: number; total: number }
  error?: string
}
export interface OpenCodeWay {
  type: 'oauth' | 'api'
  label: string
  index: number
  asks: Array<{ key: string; message: string; placeholder?: string; options?: Array<{ label: string; value: string; hint?: string }>; when?: { key: string; op: 'eq' | 'neq'; value: string } }>
}
export interface OpenCodeAccount {
  id: string
  name: string
  connected: boolean
  models: number
  env: string[]
  ways: OpenCodeWay[]
}

export interface ProvidersState {
  active: { name: string; model: string }
  providers: ProviderRow[]
  presets: PresetRow[]
  found?: number
  /** The provider just added answered: with which model, and what still stands in the way. */
  proven?: { name: string; model?: string; note?: ProblemCode; baseUrl?: string }
}

export interface BudgetRow {
  maxTurns: number
  maxMinutes: number
  maxModelCalls: number
}

export type AgentColor = 'blue' | 'green' | 'purple' | 'orange' | 'red' | 'teal' | 'pink' | 'yellow' | 'gray'
/** An agent this chat can call with @Name (no instructions: a guest sees these too). */
export interface AgentChip {
  name: string
  color: AgentColor
  description: string
  kind: 'explore' | 'work'
  scope: 'kept' | 'chat'
}
/** A kept agent, as the owner's Settings edits it. */
export interface AgentRow {
  name: string
  color: AgentColor
  description: string
  instructions: string
  kind: 'explore' | 'work'
}

/** One key a change touched (values only for plain settings). */
export interface ChangeItem {
  path: string[]
  verb: 'added' | 'removed' | 'changed'
  before?: string
  after?: string
}
/** A change the agent made to VARA itself, as Settings lists it. */
/** A folder whose own instructions, skills and memory the owner trusted (security/project-trust.ts). */
export interface TrustedFolder {
  path: string
  at: string
  files: string[]
  /** False when the files changed since: the next chat there asks again. */
  current: boolean
}

export interface ChangeRow {
  id: string
  at: string
  sessionId: string
  scope: 'config' | 'chat'
  title: string
  items: ChangeItem[]
  more: number
  undoneAt?: string
  canUndo: boolean
  why?: string
}

export interface ModeRow {
  name: string
  description: string
  base: 'plan' | 'build'
  allowTools: string[]
  denyTools: string[]
  allowCommands: string[]
  denyCommands: string[]
}

export interface SettingsState {
  agent: { autoIntent: boolean; defaultMode: 'plan' | 'build'; shellApproval: 'risky' | 'all' | 'off'; privacy?: 'ask' | 'block' | 'open'; approvalTimeoutMin?: number; otherFiles?: boolean; ownFolder?: boolean; otherChats?: 'off' | 'workspace' | 'all'; cheapModel: string; browser: boolean; desktop: boolean; webSearch: { enabled: boolean; fetch: boolean; providers: string[] } }
  defaultVerifyCommand: string
  allowPublish: boolean
  swarm: { maxTasks: number; maxParallel: number; maxModelCalls: number; maxCostUsd: number | null; /** The most this VARA carries; older hosts do not say. */ most?: { tasks: number; parallel: number } }
  updates: { check: boolean; channel: 'stable' | 'beta' }
  budgets: { task: BudgetRow; goal: BudgetRow }
  context: { windowTokens: number | null; maxOutputTokens: number }
}

export interface SkillRow {
  name: string
  description: string
  source: 'builtin' | 'user' | 'project'
  enabled: boolean
  body: string
  editable: boolean
  /** Signs of hidden orders in a skill that is not built in. */
  warnings?: ScanFinding[]
}

export interface ScanFinding {
  code: 'hidden' | 'override' | 'sends' | 'private'
  detail?: string
}

export interface McpServerRow {
  name: string
  status: 'disabled' | 'connecting' | 'ready' | 'error'
  tools: number
  error: string
  problem?: ProblemCode
  /** Refused for want of a key or a sign-in (HTTP 401/403, or the key is not in the vault). */
  needsAuth?: boolean
  auth?: 'none' | 'key' | 'oauth'
  keyHeader?: string
  enabled: boolean
  kind: 'remote' | 'local'
  target: string
  toolList: Array<{ name: string; description: string; readOnly: boolean }>
  /** Added by a connector: changed under Connectors, not here. */
  connector?: boolean
}

export interface McpState {
  servers: McpServerRow[]
  presets: Array<{ name: string; label: string; note: string; added: boolean }>
}

export interface Insights {
  cost: {
    costUsd: number | null
    costPartial: boolean
    modelCalls: number
    toolCalls: number
    inputTokens: number | null
    cachedTokens: number | null
    outputTokens: number | null
    cacheHitPercent: number | null
  }
  savings: { cacheUsd: number | null; compactedTokens: number; compactUsd: number | null; dedupedReads: number; cheapCalls: number; subagents: number }
  context: { windowTokens: number; source: 'configured' | 'detected' | 'fallback'; requestBudgetTokens: number; reservedOutput: number; usedTokens: number; percent: number }
  budget: { turns: number; maxTurns: number; modelCalls: number; maxModelCalls: number; maxMinutes: number; evidence: number }
  evidence: Array<{ at: string; kind: string; ok: boolean; command?: string; exitCode?: number; output?: string; files?: string[] }>
}

/* ---------- memory and skill proposals ---------- */

export interface MemoryFile {
  file: string
  notes: string[]
}

export interface MemoryState {
  enabled: boolean
  agentWrites: 'ask' | 'auto' | 'off'
  maxTokens: number
  user: MemoryFile
  project: MemoryFile
  /** Only from /api/manage/memory/<chat id>: that chat's own notes. */
  session?: MemoryFile
}

export interface ProposalRow {
  id: string
  name: string
  scope: 'user' | 'project'
  description: string
  reason: string
  body: string
  replaces: 'none' | 'builtin' | 'user' | 'project'
  cwd: string
  createdAt: string
  warnings?: ScanFinding[]
}

export type PermissionMode = 'ask' | 'risky' | 'auto' | 'bypass'
export const PERMISSION_MODES: readonly PermissionMode[] = ['ask', 'risky', 'auto', 'bypass']

/* ---------- permissions, cost, schedule, health ---------- */

export type PermissionKind = 'files' | 'commands' | 'risky' | 'install' | 'send' | 'publish' | 'private' | 'self'
export type PermissionRule = 'allow' | 'ask' | 'never'
/** GET /api/manage/permissions (src/server/permissions-api.ts). */
export interface PermissionsView {
  rules: Record<PermissionKind, PermissionRule>
  preset: 'careful' | 'balanced' | 'handsoff' | 'custom'
  presets: Record<'careful' | 'balanced' | 'handsoff', Record<PermissionKind, PermissionRule>>
  /** The last seven days: what ran, how often it asked, how often you said yes. */
  week: Record<PermissionKind, { done: number; asked: number; allowed: number }>
}

/** GET /api/manage/cost (src/server/cost-api.ts). */
export interface CostView {
  limits: { unit: 'none' | 'tokens' | 'usd' | 'percent'; amount: number; window: { kind: 'rolling' | 'day' | 'week' | 'month'; hours: number }; stop?: boolean; autoEco: boolean; ecoAt: number; readings: Array<{ at: string; percent: number }> }
  status: { used: number; limit: number | null; percent: number | null; level: 'ok' | 'warn' | 'high' | 'critical' | 'unknown'; resetsAt: string | null; message: string }
  savings: { all: { method: string } }
  month: { days: number[]; today: number; spent: number; forecast: number | null; sessionsToday: number; unpriced: number; models: Array<{ model: string; turns: number; usd: number | null }>; sessions: Array<{ id: string; usd: number }>; saved: number | null }
  routing: { enabled: boolean; floor: 'cheap' | 'standard' | 'strong'; escalateOnFailure: boolean; tiers: Record<'strong' | 'standard' | 'cheap', { model: string; provider?: string } | null>; cheapModelLegacy: string }
  context: { summarize: boolean; toolOutputChars: number; smartRead: boolean }
}

export interface JobRow {
  id: string
  name: string
  spec: string
  prompt: string
  cwd: string
  mode: 'plan' | 'build'
  paused: boolean
  running: boolean
  nextAt: string
  /** Its last moment, when it has an end; `over`: that has passed. */
  until?: string
  over?: true
  lastFinishedAt?: string
  lastStatus?: 'ok' | 'failed' | 'skipped'
  lastNote?: string
  lastSession?: string
  lastCostUsd?: number | null
  lastProof?: { proven: number; total: number }
  refused?: Array<{ command: string; why: string }>
  allowed?: string[]
}
/** GET /api/manage/schedule. */
export interface ScheduleView { enabled: boolean; maxJobs: number; maxRunMinutes: number; minIntervalMinutes: number; canRun: boolean; jobs: JobRow[]; next?: Array<{ id: string; name: string; at: string }> }

export interface HealthLine { key: 'node' | 'git' | 'keys' | 'browser' | 'rg'; ok: boolean; value: string }

/** One chat's browser (GET /api/sessions/:id/browser). The agent or a person holds it, never both. */
export interface BrowserState {
  rev: number
  /** missing: there is no Chrome, Edge or Chromium on that computer. */
  status: 'none' | 'missing' | 'opening' | 'open'
  holder: 'agent' | 'person'
  by?: string
  /** The agent waits for the person: why, in its own words. */
  ask?: string
  tabs: Array<{ id: number; title: string; url: string; loading: boolean }>
  active: number
  account: string
  accounts: string[]
  size: import('./browser-live').Size
  /** Laid out as on a phone or a computer: chosen by the person, kept until chosen again. */
  view?: 'phone' | 'computer'
  dialog?: { type: 'alert' | 'confirm' | 'prompt' | 'beforeunload'; message: string; value?: string }
  /** A menu of the page, shown here because Chrome draws it outside the page. x and y are shares of the page. */
  menu?: { id: number; x: number; y: number; options: Array<{ n: number; text: string; on: boolean; off: boolean }> }
  /** Bytes of the browser that is being downloaded. */
  fetching?: { done: number; total: number }
  /** VARA can download one of about this size (megabytes); absent: it cannot. */
  fetchMb?: number
  unsandboxed?: true
  error?: string
}
/** What the chat's stream says about it. */
export interface BrowserNow { open: boolean; holder: 'agent' | 'person'; url: string; title: string; ask?: string }
export interface BrowserAccount { name: string; open: boolean }
