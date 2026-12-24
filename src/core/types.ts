/**
 * Core domain types for VARA.
 *
 * One execution engine; Task and Goal differ only in completion policy.
 */

export type SessionKind = 'task' | 'goal'

/** What the current conversation turn is about — see intent.ts. */
export type SessionIntent = 'chat' | 'question' | 'task' | 'goal'

/** User-facing operating mode. Enforced at the tool level, not by prompt alone. */
export type Mode = 'plan' | 'build'

/**
 * Session lifecycle.
 * - running:        engine loop active, accepts follow-ups at safe points
 * - waiting_user:   agent paused itself, needs a decision from the user
 * - paused:         user paused it (or app stopped mid-run); resumable
 * - interrupted:    process died mid-turn; state recovered, turn NOT assumed complete
 * - ready:          the agent answered (chat / question / finished a reply) and waits for the next message
 * - completed:      acceptance satisfied, evidence recorded
 * - failed:         gave up after retries/budget with reason
 * - stopped:        user aborted manually
 */
export type SessionState =
  | 'idle'
  | 'running'
  | 'waiting_user'
  | 'paused'
  | 'interrupted'
  | 'ready'
  | 'completed'
  | 'failed'
  | 'stopped'

export type Role = 'system' | 'user' | 'assistant' | 'tool'

export interface ToolCall {
  id: string
  name: string
  /** Raw JSON string of arguments as produced by the model. */
  arguments: string
}

export interface TranscriptMessage {
  role: Role
  content: string
  toolCalls?: ToolCall[]
  toolCallId?: string
  /** Name of the tool this message answers, when role === 'tool'. */
  toolName?: string
  /** ISO timestamp. */
  at: string
  /** Total characters of content; truncated copies keep this as the real size. */
  fullLength?: number
  /** Provider reasoning blocks (e.g. Anthropic thinking + signature) that must be sent back with tool turns. */
  reasoning?: unknown[]
  /** True once a tool result was shrunk by compaction (the full output stays in the audit log). */
  compacted?: boolean
  /** True once the message was folded into the session summary (the model no longer sees it; the history keeps it). */
  summarized?: boolean
  /**
   * The [STATE] note that was sent right after this message, kept so later
   * requests repeat it byte for byte. A request is then the previous one plus
   * new messages (append-only), which keeps provider caches and conversation-
   * bound thinking blocks (Claude 5.5) valid. Never shown in the transcript.
   */
  stateNote?: string
}

export interface FollowUp {
  id: string
  text: string
  at: string
  /** Turn number at which this instruction was injected into the model context. */
  appliedAtTurn?: number
  /** Arrived and saved, not yet shown to the model: a run that restarts after a crash delivers it. */
  queued?: boolean
  /** A guest wrote it in the owner's shared chat: from its delivery the run works at that guest's level. */
  guest?: { id: string; name: string; mode: Mode }
}

/** Limits of one run of work. 0 in any field = no limit for it (core/budget.ts). */
export interface Budget {
  maxTurns: number
  maxDurationMs: number
  /** Optional hard cap on model calls. */
  maxModelCalls: number
}

export interface Usage {
  turns: number
  modelCalls: number
  toolCalls: number
  startedAt: string
  elapsedMs: number
  /** Turns and model calls already spent when the current run of work began (budgets count from here; core/budget.ts). */
  runStartTurns?: number
  runStartModelCalls?: number
  /**
   * Cost Truth Foundation.
   *
   * Token totals are `null` when no call reported them — never 0, because
   * "nothing measured" and "nothing spent" are different facts. `costUsd` is
   * null when pricing is unknown for the model(s) used.
   */
  inputTokens: number | null
  outputTokens: number | null
  cachedInputTokens: number | null
  cacheWriteTokens: number | null
  /** Sum of per-call costs, or null when any contributing call had unknown cost. */
  costUsd: number | null
  /** True when at least one call's cost could not be computed. */
  costPartial: boolean
  /** Number of calls whose usage or cost was unknown. */
  unpricedCalls: number
}

/**
 * Auditable, per-call usage+cost record. This is the source of truth for cost:
 * session totals are derived from these, so replaying events or resuming a
 * session can never double-count.
 */
export interface ModelCallRecord {
  at: string
  model: string
  providerId: string
  /** Which turn this call belonged to. */
  turn: number
  inputTokens: number | null
  outputTokens: number | null
  cachedInputTokens: number | null
  cacheWriteTokens: number | null
  /** 'provider' when the endpoint reported numbers; 'estimated' when we did. */
  usageSource: 'provider' | 'estimated'
  costUsd: number | null
  costPartial: boolean
  /** Why the cost is unknown/partial, when applicable. */
  costNote?: string
  /** Router tier used for this call (strong / standard / cheap). Absent on old records. */
  tier?: 'strong' | 'standard' | 'cheap'
  /** Router phase (plan, edit, search, recover, verify, chat, summarise…). */
  phase?: string
  /** Estimated input tokens of the same request in a plain agent loop (no cache, no trimming): the savings baseline. */
  baselineInputTokens?: number
}

/** Independent, machine-recorded proof of work. The model never writes these. */
export interface EvidenceRecord {
  at: string
  kind: 'files_changed' | 'command' | 'git_status' | 'verification' | 'note'
  /** For commands: the exact command string. */
  command?: string
  exitCode?: number
  /** Short, secret-scrubbed output. */
  output?: string
  files?: string[]
  ok: boolean
  /** `note` only: the words of an outside agent, kept as its report. They prove nothing (core/proof.ts). */
  reportedBy?: string
  /** `files_changed` only: what these changes do to the tests. */
  doubts?: import('./proof.js').ProofDoubt[]
}

/** How much a session may do without asking (owner's choice per session). */
export type PermissionMode = 'ask' | 'risky' | 'auto' | 'bypass'
export const PERMISSION_MODES: readonly PermissionMode[] = ['ask', 'risky', 'auto', 'bypass']

export interface SessionConfig {
  /** This chat's own provider (a name in `config.providers`), when its model was chosen from another one than the default. */
  provider?: string
  kind: SessionKind
  mode: Mode
  /** Name of a user-defined mode this session runs in; `mode` is then its base. */
  customMode?: string
  /** Skills switched off for THIS session only (names). */
  disabledSkills?: string[]
  /** MCP servers switched off for THIS session only (names). */
  disabledMcp?: string[]
  /** Agents made for THIS chat only (core/agents.ts); kept ones are in config.swarm.roles. */
  agents?: Record<string, { kind: 'explore' | 'work'; instructions: string; color: import('../config/config.js').AgentColor; description: string }>
  objective: string
  /** Acceptance conditions. Free text; the engine forces evidence per condition. */
  acceptance: string[]
  budget: Budget
  /** Optional repo-level verification command (e.g. `npm test`). */
  verifyCommand?: string
  /** The project's own agent instructions (VARA.md / AGENTS.md / CLAUDE.md), read when the session was created. */
  instructions?: { file: string; text: string }
  cwd: string
  /** The home, root or system folder the chat was started in; it got a folder of its own instead (security/wide-folders.ts). */
  startedIn?: string
  /** Every chat has a folder of its own here (core/own-folders.ts); `startedIn` is the one they all lie in. */
  ownFolder?: true
  /** Model to use; falls back to config default. */
  model?: string
  /** Whether the agent may push / publish (gh, git push). Default false. */
  allowPublish: boolean
  /**
   * What this session asks before acting (owner only; absent = the owner's agent.shellApproval setting).
   * ask: every command; risky: commands that can lose work; auto: no command asks; bypass: the highest
   * permission, at the owner's own responsibility — nothing asks at all (publishing, private files, changes to
   * VARA itself and memory, and the guarded steps after outside text are all answered yes). A guest's session
   * or turn never gains bypass power. See tools/permissions.ts and Engine.ownerBypass.
   */
  permissions?: PermissionMode
  /** The client the person sees this session in (core/surfaces.ts): what screens they have, in which language. A hint for wording, never a permission. */
  client?: import('./surfaces.js').ClientInfo
  /** The workspace this session belongs to, as it was when the current run started (core/workspaces.ts). */
  workspace?: { id: string; name: string; instructions: string }
  /**
   * True when the user did not force TASK/GOAL: every message is routed (chat /
   * question / task / goal) by intent. False pins the session to `kind`.
   */
  auto?: boolean
}

export interface Session {
  /**
   * The model chosen from inside this chat while it runs (`model_use`): it takes over with the next message. A run keeps
   * the provider it started with, and must not ask that one for another provider's model.
   */
  nextModel?: string
  /** How many times heavier this chat's requests are than four characters a token, as its provider last measured one. */
  tokenScale?: number
  /** Short id: shown to people, the folder name, the key in URLs. */
  id: string
  /** Full UUID, unique across devices (absent on sessions saved before 0.6; given on the next save). */
  uid?: string
  createdAt: string
  updatedAt: string
  state: SessionState
  /**
   * Every currently-active requirement the completion must cover: the original
   * acceptance conditions plus each applied follow-up. `complete` is rejected
   * unless the model accounts for all of them by number.
   */
  activeRequirements?: string[]
  /** Why the session is in its current state (e.g. "waiting for decision on X"). */
  stateReason?: string
  /** Workspace it belongs to (core/workspaces.ts); absent = none. */
  workspaceId?: string
  config: SessionConfig
  transcript: TranscriptMessage[]
  followUps: FollowUp[]
  evidence: EvidenceRecord[]
  usage: Usage
  /**
   * Per-call usage+cost ledger. The auditable source of truth: session totals
   * in `usage` are derived from these, so resume/replay cannot double-count.
   * Optional so sessions saved before this milestone still load.
   */
  modelCalls?: ModelCallRecord[]
  /** Set when the model claimed completion; engine then runs verification. */
  completionClaim?: {
    summary: string
    verificationPlan: string
    /** Requirement numbers (as strings) the model claims to have verified. */
    verifiedRequirements?: string[]
    /** The agent's map from each requirement to the files changed for it and the command that checks it (core/proof.ts judges it). */
    proof?: Array<{ requirement: string; files?: string[]; check?: string }>
    /** What the agent says it did not check. */
    notChecked?: string[]
    /** Changes made that nobody asked for. */
    outside?: Array<{ what: string; files?: string[] }>
    /** One small before and after a person can understand. */
    example?: { title: string; before: string; after: string }
    at: string
    /**
     * The command that checked the claim and passed, or null when no verification command was set: the
     * completion then rests on the model's own report ("done, not checked"), never shown as verified.
     */
    checkedBy?: string | null
  }
  /** Approvals the agent is waiting on right now (cleared when the run ends). */
  pendingApprovals?: ApprovalRequest[]
  /** Remembered approval choices for THIS chat only (scope `session` on the card). */
  approvalRules?: ApprovalRule[]
  /** The last approval decisions, for the proof receipt (newest last, capped by the engine). */
  approvalDecisions?: ApprovalDecisionRecord[]
  /**
   * This chat has read outside text (a web page, search results, an MCP server, another chat, a guest's message).
   * From then on changes to VARA itself, publishing and sending data out need a person's yes — except in the
   * owner's bypass mode, where nothing waits (security/untrusted.ts).
   */
  taint?: { by: string; kind: 'web' | 'search' | 'chat' | 'mcp' | 'guest' | 'agent'; detail?: string; at: string }
  /**
   * A guest wrote the latest message in the owner's shared chat: the run works at that guest's level (their mode,
   * no private files, no vault secrets, no publishing) until the owner writes again.
   */
  guestTurn?: { id: string; name: string; mode: Mode }
  /** Files and lines changed with the file tools, as of the end of the last run. */
  changed?: { files: number; adds: number; dels: number }
  /** When this session last stopped at the owner's spending limit (once per period: the next message goes on). */
  limitAskedAt?: string
  /**
   * This run does not use the folder's own instructions, skills and memory: the owner has not trusted the folder as
   * it is now (security/project-trust.ts). Set at the start of every run.
   */
  projectOff?: boolean
  /** The fingerprint of the folder's files the owner said no to in this chat: not asked again until they change. */
  projectDeclined?: string
  /** The `ask_user` question still waiting for an answer (cleared by the next message). */
  pendingQuestion?: PendingQuestion
  /** The intent of the latest turn (set by the router; absent on old sessions). */
  intent?: SessionIntent
  /** What the cost engine avoided — shown by /cost. */
  savings?: Savings
  /** Router counters (see core/router.ts). */
  routing?: RoutingStats
  /** The folded history of older turns (see core/summarize.ts). */
  summary?: { text: string; upTo: number; at: string; foldedMessages: number; foldedTokens: number }
  /** Who runs this session when it is not the host owner (shared sessions). */
  participant?: { id: string; name: string }
  /** The owner opened this session to guests with watch / send permission. */
  shared?: boolean
  /** Last turn index that produced a tool call or text — used for no-progress detection. */
  lastProgressTurn: number
}

/** Where a remembered approval choice applies. `action` = this one only, nothing is remembered. */
export type ApprovalScope = 'action' | 'session' | 'folder' | 'all'
/** How long a remembered choice lasts. `always` = until it is forgotten; a session rule still ends with its chat. */
export type ApprovalDuration = 'once' | 'hour' | 'day' | 'always'
/** How a remembered rule matches later requests of the same action. */
export type ApprovalRuleKind = 'exact' | 'prefix' | 'action'

/** The full grammar of an approval card answer: scope, duration, matching rule, and an optional edit. */
export interface ApprovalDecision {
  scope: ApprovalScope
  duration: ApprovalDuration
  ruleKind: ApprovalRuleKind
  /** What the rule matches (the exact command, a command prefix, or the action name). */
  rulePattern: string
  /** The edited action text (only where the card offers editing; the edited text is what runs). */
  editedDetail?: string
}

/** A remembered approval choice. Session rules live on the session; folder/all rules in `approval-rules.json`. */
export interface ApprovalRule {
  id: string
  action: string
  effect: 'allow' | 'deny'
  scope: Exclude<ApprovalScope, 'action'>
  duration: Exclude<ApprovalDuration, 'once'>
  kind: ApprovalRuleKind
  pattern: string
  /** The place the person said yes to: the rule answers for no other. */
  to?: string
  /** Folder scope only: the folder the rule belongs to. */
  folder?: string
  createdAt: string
  /** Absent = until forgotten (duration `always`). */
  expiresAt?: string
  by?: string
}

/** One decided approval, kept for the proof receipt. Detail and pattern are secret-scrubbed. */
export interface ApprovalDecisionRecord {
  id: string
  action: string
  title: string
  detail: string
  approved: boolean
  by?: string
  /** When it was asked, and when it was decided. */
  at: string
  decidedAt: string
  waitedMs: number
  scope: ApprovalScope
  duration: ApprovalDuration
  ruleKind: ApprovalRuleKind
  rulePattern: string
  /** The person edited the action before approving; this scrubbed text is what ran. */
  editedDetail?: string
  /** Decided by a remembered rule, without asking again. */
  autoRule?: boolean
  expired?: boolean
}

/** What a tool asks the engine to put on an approval card. */
export interface ApprovalAsk {
  action: string
  title: string
  detail: string
  /** The card offers editing the detail, and the caller runs the edited text instead. */
  editable?: boolean
  /** What the edit box is called, e.g. `Command`. */
  editLabel?: string
  /** What the edit box starts with (default: the detail). The caller runs the edited text. */
  editValue?: string
  /** The value a remembered rule matches (default: the detail, or the title when the detail is long). */
  rulePattern?: string
  /** Which kind of permission this is (security/kinds.ts); clients say it in the person's language. */
  kind?: 'files' | 'commands' | 'risky' | 'install' | 'send' | 'publish' | 'private' | 'self' | 'connect'
  /** Where it goes: a host, a repository, a person. The yes is for this place; a remembered one too. */
  to?: string
  /** The packages an install names. */
  packages?: string[]
  facts?: ApprovalFact[]
  /**
   * A key this change needs and does not have. The card asks for it, and it goes from the card to the encrypted
   * vault: never into the conversation, the log or the model.
   */
  secret?: { name: string; label: string; help: string }
  /** The agent asks the person to take the browser (browser/chats.ts): the card has "Take control" on it. */
  browser?: { reason: string }
  /** The GitHub card: signing in and picking a repository happen on it (GET /api/github); the answer's edited text is owner/name. */
  github?: { repo?: string; /** The work needs to push. */ write?: boolean; /** The folder is a git project already: nothing can be copied into it. */ here?: boolean }
}
/** One line under the question: why, what it touches, where it connects to. `key` lets a client say it in its own language. */
export interface ApprovalFact {
  /** `leaves`: what goes out of this machine. `undo`: whether it can be taken back. */
  label: 'why' | 'touches' | 'network' | 'leaves' | 'undo'
  text: string
  key?: string
}

/** What the caller of an approval gets back. */
export interface ApprovalAnswer {
  approved: boolean
  note?: string
  by?: string
  decision?: ApprovalDecision
  /** Set when the person edited the action: run this instead of the original detail. */
  editedDetail?: string
}

/** A change the agent asked to make to its own setup, waiting for the user's yes or no. */
export interface ApprovalRequest {
  id: string
  /** Machine name of the action, e.g. `skill_write`, `mcp_add`, `switch_mode`. */
  action: string
  title: string
  /** The exact thing that would happen (full command line, full skill text…). */
  detail: string
  at: string
  /** When it is declined on its own if nobody answers (absent: waits as long as the run lives). */
  expiresAt?: string
  /** The folder this chat works in: what scope `folder` would mean. */
  folder?: string
  /**
   * True when this must be answered by a person every time (private files, sending out after outside text,
   * trusting a folder): the card locks scope to this action only and no rule is ever saved or applied.
   */
  alwaysAsk?: boolean
  /** The card offers editing, and the edited text is what runs. */
  editable?: boolean
  editLabel?: string
  /** What the edit box starts with (absent = the detail). */
  editValue?: string
  kind?: ApprovalAsk['kind']
  packages?: string[]
  facts?: ApprovalFact[]
  to?: string
  /** The number of this exact action, text, place and folder (security/envelope.ts); it stands in the record too. */
  digest?: string
  /**
   * A key this change needs and does not have. The card asks for it, and it goes from the card to the encrypted
   * vault: never into the conversation, the log or the model.
   */
  secret?: { name: string; label: string; help: string }
  /** The GitHub card: signing in and picking a repository happen on it (GET /api/github); the answer's edited text is owner/name. */
  browser?: ApprovalAsk['browser']
  github?: { repo?: string; /** The work needs to push. */ write?: boolean; /** The folder is a git project already: nothing can be copied into it. */ here?: boolean }
  /** The rule the card starts with; the person may widen or narrow it before answering. */
  rule: { kind: ApprovalRuleKind; pattern: string; partial?: true }
}

/** The question the agent asked with `ask_user`, waiting for the user's next message. */
export interface PendingQuestion {
  id: string
  text: string
  at: string
}

/** What the router did in this session. */
export interface RoutingStats {
  calls: { strong: number; standard: number; cheap: number }
  escalations: number
  last?: { tier: 'strong' | 'standard' | 'cheap'; model: string; phase: string; reason: string }
}

/** Counters for work the cost engine did NOT send to the model. */
export interface Savings {
  /** Tool-output characters removed by compaction. */
  compactedChars: number
  /** read_file calls answered from context instead of the disk. */
  dedupedReads: number
  /** Model calls served by the cheaper routed model. */
  cheapCalls: number
  /** Sub-agent runs. */
  subagents: number
  /** Tool-output characters kept out of the conversation by relevance compression (full text stays retrievable). */
  compressedChars?: number
  /** Tool results replaced by a pointer because they were identical to an earlier one. */
  dedupedOutputs?: number
  /** Re-verifications skipped because nothing had changed. */
  skippedVerifications?: number
  /** Old turns folded into a summary (tokens removed from every later request, estimated). */
  summarizedTokens?: number
  /** Runs stopped early by the runaway-loop guard. */
  loopStops?: number
}

/** Emitted by the engine so any frontend (TUI today, GUI later) can render. */
export type EngineEvent =
  | { type: 'state'; state: SessionState; reason?: string }
  | { type: 'text'; delta: string }
  | { type: 'thinking'; text: string }
  /**
   * What the run waits for when nothing else is said: the model was asked (`asking`), or the request did not get
   * through and goes out again after `inMs` (`again`, with the kind and the words of the failure). Live only, like
   * `thinking`: the session view carries the current one (`waiting`), the log does not keep them.
   */
  | { type: 'model_wait'; phase: 'asking' | 'again'; model: string; code?: string; reason?: string; attempt?: number; of?: number; inMs?: number }
  /** The agent's browser opened, moved or changed hands. Live only; the owner's alone. */
  | { type: 'browser'; open: boolean; holder: 'agent' | 'person'; url: string; title: string; ask?: string }
  | { type: 'tool_start'; name: string; args: string; id: string }
  | { type: 'tool_end'; id: string; name: string; ok: boolean; output: string; truncated?: boolean }
  | { type: 'turn'; turn: number }
  | { type: 'intent'; intent: SessionIntent; reason: string }
  | {
      type: 'subagent'
      id: string
      title: string
      status: 'waiting' | 'running' | 'done' | 'failed' | 'skipped'
      detail?: string
      role?: string
      dependsOn?: string[]
      /** Which `delegate` call this belongs to (1, 2, …): a UI groups one swarm by it. */
      swarm?: number
      kind?: 'explore' | 'work'
      /** Tool calls the agent has made so far. */
      steps?: number
      /** Finished only: model calls it used, its cost (null = unknown, never 0), its final report (scrubbed, clipped). */
      calls?: number
      costUsd?: number | null
      report?: string
      cancelled?: boolean
    }
  | { type: 'swarm_report'; swarm: number; merged: string; modelCalls: number; costUsd: number | null; done: number; failed: number; skipped: number }
  | { type: 'followup_applied'; id: string; turn: number }
  /** A message reopened a session that had ended (completed / failed / stopped): a new run, with these limits. */
  | { type: 'reopened'; from: SessionState; limits: string }
  | { type: 'evidence'; record: EvidenceRecord }
  | { type: 'verification'; ok: boolean; detail: string }
  | { type: 'completed'; summary: string; checkedBy?: string | null }
  | { type: 'compacted'; folded: number; savedTokens: number; auto: boolean }
  | {
      type: 'session_summary'
      summary: string
      requirements: Array<{ id: string; text: string; verified: boolean }>
      evidence: EvidenceRecord[]
      turns: number
      toolCalls: number
      elapsedMs: number
      /** Session cost in USD, or null when pricing/usage was unavailable. */
      costUsd?: number | null
      costPartial?: boolean
      /** Completed sessions only: the command that checked the work, or null = done but not checked automatically. */
      checkedBy?: string | null
    }
  | { type: 'model_usage'; record: ModelCallRecord }
  | { type: 'error'; message: string }
  | { type: 'waiting'; reason: string }
  | { type: 'budget_exhausted'; reason: string }
  | { type: 'budget_warning'; percent: number; message: string }
  | { type: 'route'; tier: 'strong' | 'standard' | 'cheap'; model: string; phase: string; reason: string }
  | { type: 'usage_limit'; percent: number; level: 'warn' | 'high' | 'critical'; message: string; eco: boolean }
  | { type: 'approval_request'; request: ApprovalRequest }
  /** The chat read outside text: from now on changes to VARA and sending out ask a person (security/untrusted.ts). */
  | { type: 'outside_read'; by: string; kind: 'web' | 'search' | 'chat' | 'mcp' | 'guest' | 'agent'; detail?: string }
  /** This run goes on without the folder's own instructions, skills and memory (not trusted as it is now). */
  | { type: 'project_untrusted'; files: string[]; reason: 'guest' | 'declined' | 'nobody' }
  /**
   * `by`: who decided (a person, a device, `timeout` when nobody answered in time, or `rule` when a remembered
   * choice decided without asking). `decision` is the card's scope/duration/rule; `editedDetail` (scrubbed) is
   * what ran when the person edited the action first.
   */
  | {
      type: 'approval_resolved'
      id: string
      approved: boolean
      by?: string
      expired?: boolean
      waitedMs?: number
      decision?: ApprovalDecision
      editedDetail?: string
      autoRule?: boolean
    }
  /** The agent asked the user something (`ask_user`); every client shows it, gateways included. */
  | { type: 'question'; question: PendingQuestion }
  /** The user's next message answered the pending question. */
  | { type: 'question_answered'; id: string }
