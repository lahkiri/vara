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
  goals?: boolean
  workspaces?: boolean
  schedule?: boolean
  /** false: the simple hosted interface (no model, mode or cost controls; one short settings page). */
  expert?: boolean
}

export interface ModelsInfo {
  provider: string
  current: string
  allowed: string[] | 'any'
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
}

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

export interface SessionView {
  id: string
  /** Owner only. */
  workspaceId?: string
  objective: string
  state: string
  stateReason?: string
  kind: string
  mode: 'plan' | 'build'
  customMode?: string
  /** Every mode this person may switch the session to. */
  modeChoices: string[]
  model?: string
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
  outsideKind?: 'web' | 'search' | 'chat' | 'mcp' | 'guest'
  outsideDetail?: string
  /** This chat runs without the folder's own files (not trusted as they are now). */
  projectOff?: string[]
  pendingApprovals: PendingApproval[]
  approvalRules?: ApprovalRuleView[]
  proofReceipt?: ProofReceipt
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
  checkedAt?: string
  active: boolean
  contextTokens: number
  contextOrigin: 'manual' | 'api' | 'known' | 'assumed'
  maxOutputTokens?: number
  thinking: { levels: ThinkLevel[]; level: ThinkLevel; note: string } | null
}

export interface ProviderRow {
  name: string
  label: string
  type: 'openai' | 'anthropic'
  baseUrl: string
  keyless: boolean
  key: KeyState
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
}

export interface ProvidersState {
  active: { name: string; model: string }
  providers: ProviderRow[]
  presets: PresetRow[]
  found?: number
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
  agent: { autoIntent: boolean; defaultMode: 'plan' | 'build'; shellApproval: 'risky' | 'all' | 'off'; privacy?: 'ask' | 'block' | 'open'; approvalTimeoutMin?: number; otherChats?: 'off' | 'workspace' | 'all'; cheapModel: string; browser: boolean; desktop: boolean; webSearch: { enabled: boolean; fetch: boolean; providers: string[] } }
  defaultVerifyCommand: string
  allowPublish: boolean
  swarm: { maxTasks: number; maxParallel: number; maxModelCalls: number; maxCostUsd: number | null }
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
