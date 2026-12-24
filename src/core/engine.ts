import { mentionHint } from './capability-mentions.js'
import { agentsBlock, allAgents, mentioned } from './agents.js'
import { findOutside, outsideBlock, type OutsideAgent } from '../outside/agents.js'
import { OUTSIDE_TOOL } from '../tools/outside-tool.js'
import { bringLater, giveWork, type OutsideHooks } from '../outside/run.js'
import { disabledFeatures } from '../server/features.js'
import { randomUUID } from 'node:crypto'
import type { GithubAccount } from '../github/account.js'
import { pushedHere, type GithubBroker } from '../github/broker.js'
import { connectGithub, forModel, forPerson, type GithubDone } from '../github/connect.js'
import type { ToolNow } from './self.js'
import { fitArgs } from '../tools/fit-args.js'
import { githubWish } from '../github/intent.js'
import { browserOpen, browserWish } from '../browser/intent.js'
import type {
  Budget,
  EngineEvent,
  EvidenceRecord,
  FollowUp,
  Session,
  SessionIntent,
  SessionKind,
  SessionState,
  TranscriptMessage,
} from './types.js'
import { classifyIntent, isWorkIntent } from './intent.js'
import { budgetShare, budgetSpent, callsSpent } from './budget.js'
import { skillIndex, type Skill } from './skills.js'
import { describePolicy, type ModePolicy } from './modes.js'
import { resolveImages } from './attachments.js'
import type { AdminPort } from './selfmanage.js'
import { openThinking, type ModelMessage, type OpenThinking, type Provider } from '../llm/provider.js'
import type { NormalizedUsage } from '../llm/usage.js'
import { emptyUsage } from '../llm/usage.js'
import { computeCost, aggregateModelCalls, type AggregatedUsage } from '../llm/cost.js'
import { proofOf, staleChecks, weakPoints, wholeObjective, withPoints } from './proof.js'
import { FILE_TOOLS } from './proof-tools.js'
import type { SessionRules } from '../security/kinds.js'
import type { ApprovalAnswer, ApprovalAsk, ApprovalDecision, ApprovalDecisionRecord, ApprovalFact, ApprovalRequest, ModelCallRecord, PermissionMode } from './types.js'
import { matchApprovalRule, onceDecision, rememberApprovalRule, RULE_VALUE_MAX, ruleFromDecision, validateApprovalDecision, wholeValue } from './approval-rules.js'
import { buildStateNote, buildSystemPrompt } from './prompt.js'
import { approveShellCommand, authorize, publishes, riskyCommand, shellApprovalFor } from '../tools/permissions.js'
import { cleanHidden, OUTSIDE_TOOLS, outsideWords, sendsOut, type OutsideKind } from '../security/untrusted.js'
import { projectTrust, scanForOrders, trustProject } from '../security/project-trust.js'
import { readProjectInstructions } from './project.js'

const hostOfUrl = (u: string): string => {
  try {
    return new URL(u).host
  } catch {
    return u.slice(0, 60)
  }
}
import { ALL_TOOLS, findTool, offerTools, toolsFor } from '../tools/registry.js'
import { FIND_TOOL, openShelf, USE_TOOL } from '../tools/shelf.js'
import type { CompletionClaim, Tool, ToolResult } from '../tools/types.js'
import { createSession, CreateSessionInput } from './session.js'
import { clampLimits, planSwarm, runSwarm, type SwarmLimits, type SwarmTask, type SwarmTaskInput, type TaskStatus as SwarmStatus } from './swarm.js'
import { stat } from 'node:fs/promises'
import { OUTLINE_MARK } from '../tools/fs-tools.js'
import { resolve as resolvePath } from 'node:path'
import type { ThinkLevel } from '../llm/capabilities.js'
import { runVerificationCommand } from '../tools/shell-tool.js'
import type { ToolContext } from '../tools/types.js'
import { getSecretsForScope } from '../security/vault.js'
import { registerSecret, scrubAll, scrubDeep } from '../security/redact.js'
import { audit } from '../security/audit.js'
import { actionDigest, completeFacts, kindOf } from '../security/envelope.js'
import { buildShellEnv, VARA_OWN_NAMES } from '../security/shell-env.js'
import { saveSession } from './store.js'
import { sessionLog, type LogEvent } from './event-log.js'
import { contextStatus, estimateTokens, messageTokens, type ContextSettings } from './context.js'
import { DEFAULT_CONFIG } from '../config/config.js'
import { decideRoute, DEFAULT_ROUTER, tierRank, type RouteDecision, type RouterSettings, type Tier } from './router.js'
import { compressToolOutput, contentHash, OutputStore, shrinkForCompaction } from './outputs.js'
import { planSummary, renderForSummary, SUMMARY_SYSTEM, summaryMessage } from './summarize.js'
import { naiveInputTokens, recordFromCall, type LimitsConfig, type UsageMeter, DEFAULT_LIMITS, windowStart } from './usage-meter.js'
import { sleep } from '../llm/retry.js'
import { providerProblem } from './problem.js'
import { invalidateRepoMap } from './repomap.js'
import { wrapFollowUp } from './follow-up.js'
import { sessionDir } from '../config/paths.js'
import { join as joinPath } from 'node:path'

const MAX_TOOL_OUTPUT_CHARS = 12_000
const WHOLE_OUTPUT: ReadonlySet<string> = new Set(['vara_system', 'delegate', 'skill'])
/** Identical consecutive calls tolerated before the run is paused (the 3rd already warns the model). */
const LOOP_HARD_STOP = 5
/** Control tools that cannot change files, so they do not invalidate a verification result. */
/** A file change as a person reads it before saying yes: what goes, what comes. */
function fileCard(name: string, args: unknown): string {
  const a = (args ?? {}) as { path?: string; content?: string; oldString?: string; newString?: string }
  const mark = (t: string | undefined, m: string): string => (t ?? '').split('\n').slice(0, 60).map((l) => `${m} ${l}`).join('\n')
  if (name === 'delete_file') return `Delete ${a.path ?? ''}`
  if (a.content !== undefined) return mark(a.content, '+')
  return `${mark(a.oldString, '-')}\n${mark(a.newString, '+')}`
}

/** Their own code writes the record, with more than their arguments say. */
const SELF_REPORTING = new Set(['github_connect', 'outside_agent'])
const NON_MUTATING = new Set(['complete', 'ask_user', 'escalate', 'skill', 'todo', 'session_search'])
/** Read-only tools whose calls in one turn may run side by side (R4). */
const PARALLEL_SAFE = new Set(['read_file', 'list_dir', 'glob', 'grep', 'git_status', 'git_diff', 'git_log', 'repo_map', 'read_symbol', 'tool_output'])

/**
 * Some models emit tool arguments whose JSON is truncated mid-stream (a common
 * trait of small/fast models). Before giving up, try to salvage it by closing
 * any dangling string/object/array. Returns null when it cannot be repaired.
 */
export function repairTruncatedJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim()
  if (!trimmed) return {}
  try {
    const direct = JSON.parse(trimmed) as unknown
    return direct && typeof direct === 'object' && !Array.isArray(direct)
      ? (direct as Record<string, unknown>)
      : null
  } catch {
    /* fall through to repair */
  }

  // Strip markdown code fences if the model wrapped it in ```json ... ```
  let cleaned = trimmed
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    try {
      const parsed = JSON.parse(cleaned) as unknown
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      /* continue */
    }
  }

  if (!cleaned.startsWith('{')) {
    return null
  }

  const stack: string[] = []
  let inString = false
  let escaped = false
  for (const ch of cleaned) {
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') stack.push('}')
    else if (ch === '[') stack.push(']')
    else if (ch === '}' || ch === ']') {
      if (stack.length && stack[stack.length - 1] === ch) stack.pop()
      else if (stack.length) stack.pop()
    }
  }

  let candidate = cleaned
  if (inString) candidate += '"'

  candidate = candidate.trimEnd()
  // Clean dangling comma outside strings: e.g. {"a": 1, -> {"a": 1
  candidate = candidate.replace(/,\s*$/, '')
  // Clean dangling key or colon: e.g. {"a": 1, "b": -> {"a": 1, "b": ""
  if (/:\s*$/.test(candidate)) {
    candidate += '""'
  }

  while (stack.length) candidate += stack.pop()

  try {
    const repaired = JSON.parse(candidate) as unknown
    return repaired && typeof repaired === 'object' && !Array.isArray(repaired)
      ? (repaired as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}
/** Consecutive turns that produce neither tool calls nor evidence before we pause (goal stall detection). */
const STALL_LIMIT = 5
/** The engine refuses a completion claim at most this many times before pausing for the user. */
const MAX_FAILED_CLAIMS = 3
/** Messages at the end of the conversation that are never compacted. */
const KEEP_RECENT_MESSAGES = 16
/** The connection, not the request, failed: undici and Node's own words, and what gateways answer. */
const LOST = /\bterminated\b|fetch failed|socket hang up|other side closed|premature close|ECONN(?:RESET|REFUSED|ABORTED)|EPIPE|ETIMEDOUT|EAI_AGAIN|network error|connection (?:lost|reset|closed|error)|stream (?:ended|closed)|UND_ERR|\boverloaded\b|temporarily unavailable|bad gateway|gateway time-?out|\b(?:HTTP|status|error)(?: code)?:? ?5(?:0[0234]|2\d)\b/i
const TOO_LONG = /context[_ ](?:length|window|size)|maximum context|prompt is too long|input is too long|too many (?:input )?tokens|reduce the length|exceeds? (?:the )?(?:model'?s? )?(?:maximum|max|limit).{0,40}tokens?|n_ctx/i
/** What a plan waits for. */
export const PLAN_READY = 'The plan is ready. Switch to build to have it carried out, or say what to change.'
/** Waits before a request that the connection dropped is sent again. */
const RECONNECT_MS = [2_000, 8_000, 20_000]
/** What stays of the model's old thinking when the conversation is shortened. */
const OLD_THOUGHT_CHARS = 600
/** Tool outputs shorter than this are not worth compacting. */
const COMPACT_THRESHOLD_CHARS = 1_200
/** Rough context cost of one attached image (providers charge ~1-2k tokens). */
const IMAGE_TOKENS = 1_600

export interface EngineOptions {
  session: Session
  provider: Provider
  model?: string
  /** Live context settings for the model in use (re-read every turn). */
  contextSettings?: () => ContextSettings
  /** Tests: the wait before a dropped request goes out again. */
  reconnectMs?: number
  /** Skills the agent may load (resolved once per run). */
  loadSkills?: () => Promise<Skill[]>
  /** Budget for a kind, from the user's config (defaults otherwise). */
  budgetFor?: (kind: SessionKind) => Budget
  /**
   * The session's total cost (USD) may not reach this: what is left of a guest's spending limit, added to what the
   * session had already cost. Checked before every model call, so one call can pass it by its own price. With a
   * ceiling and a cost that cannot be known (a model with no prices), the run stops: a limit is never skipped.
   */
  costCeiling?: () => number | undefined
  /** Cheaper model for a kind of turn (chat / question / sub-agent); undefined = the session model. */
  routeModel?: (kind: 'chat' | 'question' | 'subagent') => string | undefined
  /** Reasoning level for the model about to be used; only consulted on work turns. */
  thinkingLevel?: (model: string) => ThinkLevel | undefined
  /** Restrictions of the session's custom mode (read live each turn; only ever narrows plan/build). */
  modePolicy?: () => ModePolicy | undefined
  /** Whether a model can view images; without it attached images are described as not viewable. */
  vision?: (model: string) => boolean
  /** Models with a key here that see pictures, to name to a person whose model does not. */
  visionModels?: () => string[]
  /** Swarm limits from the user's config (read live; can only lower the built-in ceilings). */
  swarm?: () => Partial<SwarmLimits> | undefined
  /** The agent may change its own setup through this port, after the user approves each change. */
  admin?: AdminPort
  /** Which shell commands wait for the owner's yes (config agent.shellApproval). Absent = risky. */
  shellApproval?: () => 'risky' | 'all' | 'off'
  /** The owner's rules, kind by kind (security/kinds.ts), for this session's mode. Absent = the older settings alone. */
  rules?: (mode: PermissionMode | undefined, bypass: boolean) => SessionRules
  /** Nobody is watching, but the owner answered some commands beforehand (a scheduled work's own list). Absent = refused. */
  standing?: (req: ApprovalAsk) => boolean
  /** Private files and the agent's tools (config agent.privacy, security/private-access.ts). Absent = ask. */
  privacy?: () => 'ask' | 'block' | 'open'
  /** How long an approval waits before it is declined on its own (config agent.approvalTimeoutMin; 0 = as long as the run lives). Absent = 15 min. */
  approvalTimeoutMs?: () => number
  /** Agents of other makers the owner added (read live). Absent = the tool for them is not offered. */
  outside?: () => Record<string, OutsideAgent>
  /** A person is watching and can answer approval requests (false for headless runs). */
  interactive?: boolean
  /** Tools from connected MCP servers (read live each turn). */
  extraTools?: () => Tool<never>[]
  /** The owner's GitHub (github/account.ts). Absent: guests, headless runs, hosts without connectors. */
  github?: GithubAccount
  /** Open the chat's browser; false = it cannot be opened just now (the tool says why). Absent: no browser here. */
  openBrowser?: () => Promise<{ window: boolean } | false>
  /** The way git gets there without the key (github/broker.ts). */
  githubDoor?: GithubBroker
  /** Secret and variable names VARA uses for its own connections, kept out of the shell's environment (R17). */
  internalSecretNames?: () => string[]
  /** The memory block for the system prompt (core/memory.ts); empty when memory is off or has no notes. Owner sessions only: sub-agents do not get it. */
  memoryBlock?: (opts?: { project: boolean }) => string
  /** One line per connected MCP server, for the prompt. */
  mcpSummary?: () => string
  /** Do not persist this session or its events (sub-agents). */
  ephemeral?: boolean
  /** Sub-agent depth: 0 = the user's session. Sub-agents cannot delegate. */
  depth?: number
  /** Run exactly this intent (sub-agents). */
  forceIntent?: SessionIntent
  /** Model router settings, read live every turn (see core/router.ts). Absent = v0.4.0 behaviour. */
  router?: () => RouterSettings
  /** A provider other than the session's, by name (tiers may live on another provider). */
  providerFor?: (name: string) => Provider | undefined
  /** Usage meter: every call is recorded; limits and eco mode read from it. */
  meter?: UsageMeter
  /** The user's limit (read live). */
  limits?: () => LimitsConfig
  /** Cost-engine switches (read live). */
  costSettings?: () => { summarize: boolean; toolOutputChars: number; smartRead: boolean; /** false = keep the v0.4.0 cut (benchmarks/ablation) */ compress?: boolean }
  onEvent?: (event: EngineEvent) => void
}

/**
 * The single execution engine. Task and Goal differ only in completion policy
 * and budget; the loop, tools, permissions, persistence and verification are shared.
 */
export class Engine {
  readonly session: Session
  private readonly provider: Provider
  private readonly model?: string
  private readonly contextSettings?: () => ContextSettings
  private readonly loadSkills?: () => Promise<Skill[]>
  private readonly budgetFor?: (kind: SessionKind) => Budget
  private skills: Skill[] = []
  private lastModelUsed = ''
  private readonly routeModel?: EngineOptions['routeModel']
  private readonly thinkingLevel?: EngineOptions['thinkingLevel']
  private readonly vision?: EngineOptions['vision']
  private readonly extraTools?: EngineOptions['extraTools']
  private readonly mcpSummary?: EngineOptions['mcpSummary']
  private readonly ephemeral: boolean
  private readonly depth: number
  private readonly forceIntent?: SessionIntent
  private readonly options: EngineOptions
  private children: Engine[] = []
  /** `delegate` calls so far in this session (numbers a swarm for the UI). */
  private swarmCount = 0
  /** Running sub-agents by task id, so the user can cancel one. */
  private childByTask = new Map<string, { stop(): void }>()
  private cancelledTasks = new Set<string>()
  private swarmCancelled = false
  /** Approvals waiting for the user: id → how to answer. */
  private approvals = new Map<string, (a: ApprovalAnswer & { decision: ApprovalDecision }) => void>()
  /** Files already read in full: path → mtime + the tool call that holds the content. */
  private readCache = new Map<string, { mtimeMs: number; callId: string }>()
  /** What the current run is about; decides prompt, tools and when a turn ends. */
  private intent: SessionIntent = 'task'
  private readonly emit: (event: EngineEvent) => void
  private abort: AbortController | null = null
  /** Set by stop(): a pause between two model calls (a tool running) must not be forgotten when the next call starts. */
  private stopped = false
  private env: Record<string, string> = {}
  private guestEnv: Record<string, string> = {}
  private followUpsToInject: FollowUp[] = []
  private failedClaims = 0
  private turnsWithoutProgress = 0
  /** Consecutive failures per tool — two in a row forces a strategy change, not a retry. */
  private toolFailureStreak = new Map<string, number>()
  /** Signature of the last tool call to detect repetitive loops. */
  private lastToolSignature = ''
  private identicalToolStreak = 0
  /** Highest budget warning percent already fired (70/80/90). */
  private lastBudgetWarning = 0
  /** Full text of shortened tool outputs, retrievable with the tool_output tool. */
  private readonly outputStore: OutputStore
  private readonly outputHashes = new Map<string, string>()
  /** Router memory. */
  private previousTier?: Tier
  private recentDesired: Tier[] = []
  private lastTurnTools: { tools: string[]; allOk: boolean } | null = null
  private verificationFailedNext = false
  private freshObjective = true
  private currentProvider: Provider
  private lastRoute?: { tier: Tier; phase: string }
  private lastReasoningModel?: string
  private lastOverheadChars = 0
  /** Bumped when a tool that can change things succeeds; verification is skipped while it is unchanged. */
  private mutationEpoch = 0
  private lastVerify?: { epoch: number; command: string; run: { exitCode: number | null; output: string } }
  private lastLimitLevel = 0
  private ecoActive = false

  constructor(options: EngineOptions) {
    this.session = options.session
    this.provider = options.provider
    this.model = options.model
    this.contextSettings = options.contextSettings
    this.loadSkills = options.loadSkills
    this.budgetFor = options.budgetFor
    this.routeModel = options.routeModel
    this.thinkingLevel = options.thinkingLevel
    this.vision = options.vision
    this.extraTools = options.extraTools
    this.mcpSummary = options.mcpSummary
    this.ephemeral = options.ephemeral ?? false
    this.depth = options.depth ?? 0
    this.forceIntent = options.forceIntent
    this.options = options
    this.currentProvider = options.provider
    this.outputStore = new OutputStore(options.ephemeral ? null : joinPath(sessionDir(options.session.id), 'outputs'))
    // Wrap the frontend callback so every event also lands in the append-only,
    // numbered log (events.jsonl). Log failures are swallowed: accounting must
    // never break execution.
    this.emit = (event: EngineEvent) => {
      options.onEvent?.(event)
      // The numbered session log (event-log.ts): stored in order, text grouped, reasoning live only.
      // Sub-agents' sessions are ephemeral: their parent reports them.
      if (!this.ephemeral) sessionLog(this.session.id).append(event as unknown as LogEvent)
    }
  }

  /** Queue a follow-up. Applied at the start of the next turn (a safe point). */
  queueFollowUp(text: string, guest?: FollowUp['guest']): void {
    const followUp: FollowUp = { id: randomUUID(), text, at: new Date().toISOString(), queued: true, ...(guest ? { guest } : {}) }
    this.session.followUps.push(followUp)
    this.followUpsToInject.push(followUp)
    // Saved at once: a crash before the next safe point must not lose what the user said.
    void this.save().catch(() => {})
  }

  /**
   * Bypass at full strength, for the owner only: the session is in bypass mode AND the words being acted on are
   * the owner's — not a guest's own session (`participant`) and not a guest's message in the owner's shared chat
   * (`guestTurn`). A guest never gains bypass power beyond their grant, whatever the session's mode says.
   */
  private ownerBypass(): boolean {
    return this.session.config.permissions === 'bypass' && !this.session.participant && !this.session.guestTurn
  }

  /**
   * Ask the user to approve a change to the agent's own setup. The run waits
   * (state `waiting_user`) until someone answers; stopping the run declines it.
   */
  private requestApproval(req: ApprovalAsk, opts: { human?: boolean } = {}): Promise<ApprovalAnswer> {
    // Bypass is the highest permission the owner can give, at their own responsibility: nothing waits for an
    // approval — not commands, not publishing, not private files, not changes to VARA itself or memory, and not
    // the guarded steps after outside text (`human` only locks a card to this action and bars remembered rules
    // in the other modes). The step is still in the transcript as the tool call it is.
    // A card that has to be filled in (a key, a sign-in, a turn in the browser) is no question: a yes without what it asks for connects nothing.
    const kind = kindOf(req)
    // A setting is changed by a yes to that card, never by one that was remembered.
    const everyTime = !!opts.human || req.action === 'setting_change' || req.action === 'undo_change'
    // Two different texts must have two different numbers, so it is made from the whole text, before anything is hidden or cut.
    const digest = actionDigest(req.action, req.detail, req.to, this.session.config.cwd)
    const note = (what: 'asked' | 'allowed' | 'declined', by?: string, text = req.title): void =>
      void audit({ who: what === 'asked' ? 'agent' : (by ?? 'owner'), what, kind, text: what === 'asked' || !req.detail ? text : `${text}: ${req.detail}`, ...(req.to ? { to: req.to } : {}), session: this.session.id, digest, ...(by ? { by } : {}) })
    if (this.ownerBypass() && !req.secret && !req.github && !req.browser) {
      note('allowed', 'bypass')
      return Promise.resolve({ approved: true, note: 'bypass mode' })
    }
    const detail = scrubAll(req.detail).slice(0, 20_000)
    const matchValue = scrubAll(req.rulePattern ?? (req.detail.length <= RULE_VALUE_MAX ? req.detail : req.title)).slice(0, RULE_VALUE_MAX)
    // Cut or scrubbed text can stand for more than one action: no exact or prefix rule answers for it.
    const whole = wholeValue(req.rulePattern ?? req.detail)
    // A remembered choice (scope/duration/rule from an earlier card) decides without asking again. Never for
    // human-only approvals, never for a guest's turn, never inside a sub-agent.
    // A card that asks for a key is a form: no earlier choice can fill it in.
    if (!everyTime && !req.secret && !req.github && !req.browser && this.depth === 0 && !this.session.participant && !this.session.guestTurn) {
      const rule = matchApprovalRule(this.session.approvalRules, this.session.config.cwd, req.action, matchValue, Date.now(), whole, req.to)
      if (rule) {
        const approved = rule.effect === 'allow'
        const decision: ApprovalDecision = { scope: rule.scope, duration: rule.duration, ruleKind: rule.kind, rulePattern: rule.pattern }
        const at = new Date().toISOString()
        const record: ApprovalDecisionRecord = {
          id: randomUUID().slice(0, 8),
          action: req.action,
          title: scrubAll(req.title),
          detail: detail.slice(0, 2_000),
          approved,
          by: 'rule',
          at,
          decidedAt: at,
          waitedMs: 0,
          ...decision,
          autoRule: true,
        }
        this.recordApprovalDecision(record)
        note(approved ? 'allowed' : 'declined', 'rule')
        this.emit({ type: 'approval_resolved', id: record.id, approved, by: 'rule', waitedMs: 0, decision, autoRule: true })
        void this.save().catch(() => {})
        return Promise.resolve({
          approved,
          by: 'rule',
          decision,
          note: approved
            ? `allowed by your remembered rule (${rule.scope}, ${rule.kind}: ${rule.pattern})`
            : `declined by your remembered rule (${rule.scope}, ${rule.kind}: ${rule.pattern})`,
        })
      }
    }
    if (!this.options.interactive || this.depth > 0) {
      note('declined', 'nobody here')
      return Promise.resolve({ approved: false, note: 'nobody is here to approve' })
    }
    // Nobody answering is a "no", after a while: the agent never waits forever (0 = wait as long as the run lives).
    const timeoutMs = Math.max(0, this.options.approvalTimeoutMs?.() ?? 15 * 60_000)
    const at = new Date()
    const request: ApprovalRequest = {
      id: randomUUID().slice(0, 8),
      action: req.action,
      title: scrubAll(req.title),
      detail,
      at: at.toISOString(),
      ...(timeoutMs ? { expiresAt: new Date(at.getTime() + timeoutMs).toISOString() } : {}),
      folder: this.session.config.cwd,
      ...(everyTime ? { alwaysAsk: true } : {}),
      ...(req.editable ? { editable: true, ...(req.editLabel ? { editLabel: req.editLabel } : {}), ...(req.editValue !== undefined ? { editValue: scrubAll(req.editValue).slice(0, 20_000) } : {}) } : {}),
      kind,
      digest,
      ...(req.to ? { to: req.to } : {}),
      ...(req.packages?.length ? { packages: req.packages.slice(0, 10) } : {}),
      ...this.factsFor(req),
      ...(req.secret ? { secret: req.secret, alwaysAsk: true } : {}),
      ...(req.github ? { github: req.github, alwaysAsk: true } : {}),
      ...(req.browser ? { browser: req.browser, alwaysAsk: true } : {}),
      rule: { kind: 'exact', pattern: matchValue, ...(whole ? {} : { partial: true }) },
    }
    this.session.pendingApprovals = [...(this.session.pendingApprovals ?? []), request]
    this.setState('waiting_user', `Approval needed: ${request.title}`)
    this.emit({ type: 'approval_request', request })
    note('asked')
    // Saved now, so a client that connects later (or a restarted gateway) still sees what is waiting.
    void this.save().catch(() => {})
    return new Promise((resolve) => {
      const timer = timeoutMs
        ? setTimeout(() => this.resolveApproval(request.id, false, `nobody answered within ${Math.round(timeoutMs / 60_000) || 1} min, so it was declined`, 'timeout'), timeoutMs)
        : null
      timer?.unref?.()
      this.approvals.set(request.id, (a) => {
        if (timer) clearTimeout(timer)
        this.approvals.delete(request.id)
        this.session.pendingApprovals = (this.session.pendingApprovals ?? []).filter((r) => r.id !== request.id)
        if (this.session.state === 'waiting_user') this.setState('running')
        const decidedAt = new Date()
        const waitedMs = Math.max(0, decidedAt.getTime() - at.getTime())
        const edited = a.editedDetail !== undefined && a.editedDetail !== (req.editValue ?? req.detail) ? a.editedDetail : undefined
        const record: ApprovalDecisionRecord = {
          id: request.id,
          action: request.action,
          title: request.title,
          detail: request.detail.slice(0, 2_000),
          approved: a.approved,
          ...(a.by ? { by: a.by } : {}),
          at: request.at,
          decidedAt: decidedAt.toISOString(),
          waitedMs,
          ...a.decision,
          rulePattern: scrubAll(a.decision.rulePattern).slice(0, 500),
          ...(edited !== undefined ? { editedDetail: scrubAll(edited).slice(0, 2_000) } : {}),
          ...(a.by === 'timeout' ? { expired: true } : {}),
        }
        this.recordApprovalDecision(record)
        note(a.approved ? 'allowed' : 'declined', a.by ?? 'owner', edited !== undefined ? `${req.title} (changed on the card to: ${edited})` : undefined)
        // Remember the choice where the card said: this chat, this folder, or everywhere.
        const rule = a.approved || a.by !== 'timeout' && a.by !== 'stop' ? ruleFromDecision(a.decision, request, a.approved, a.by, decidedAt) : null
        if (rule && !request.alwaysAsk) {
          if (rule.scope === 'session') {
            const kept = (this.session.approvalRules ?? []).filter(
              (r) => !(r.action === rule.action && r.kind === rule.kind && r.pattern === rule.pattern),
            )
            this.session.approvalRules = [...kept, rule].slice(-100)
          } else {
            try {
              rememberApprovalRule(rule)
            } catch {
              /* a rule that could not be saved must not lose the answer itself */
            }
          }
        }
        this.emit({
          type: 'approval_resolved',
          id: request.id,
          approved: a.approved,
          ...(a.by ? { by: a.by } : {}),
          ...(a.by === 'timeout' ? { expired: true } : {}),
          waitedMs,
          decision: { ...a.decision, rulePattern: record.rulePattern },
          ...(edited !== undefined ? { editedDetail: record.editedDetail } : {}),
        })
        void this.save().catch(() => {})
        resolve({
          approved: a.approved,
          ...(a.note ? { note: a.note } : {}),
          ...(a.by ? { by: a.by } : {}),
          decision: a.decision,
          ...(edited !== undefined ? { editedDetail: edited } : {}),
        })
      })
    })
  }

  /** Keep the last decisions for the proof receipt (newest last). */
  private recordApprovalDecision(record: ApprovalDecisionRecord): void {
    this.session.approvalDecisions = [...(this.session.approvalDecisions ?? []), record].slice(-100)
  }

  /**
   * Answer a waiting approval. `by` names who decided (shown to every client); `decision` is the card's
   * scope/duration/rule/edit (absent = this action only). False when nothing is waiting under that id, or
   * when the decision does not fit the request (the host turns that into a 400 before calling).
   */
  resolveApproval(id: string, approved: boolean, note?: string, by?: string, decision?: ApprovalDecision): boolean {
    const answer = this.approvals.get(id)
    if (!answer) return false
    const request = (this.session.pendingApprovals ?? []).find((r) => r.id === id)
    const full: ApprovalDecision = decision ?? (request ? onceDecision(request) : { scope: 'action', duration: 'once', ruleKind: 'exact', rulePattern: '' })
    if (request && validateApprovalDecision(request, full)) return false
    const editedDetail = approved && full.editedDetail !== undefined ? full.editedDetail : undefined
    answer({
      approved,
      ...(note ? { note } : {}),
      ...(by ? { by } : {}),
      decision: full,
      ...(editedDetail !== undefined ? { editedDetail } : {}),
    })
    return true
  }

  /** Whether a run here is really waiting for the answer to this request. */
  waitsFor(id: string): boolean {
    return this.approvals.has(id)
  }

  /** Follow-ups that arrived but were never shown to the model (the run ended first): handed back so they are not lost. */
  takeUninjected(): Array<{ text: string; guest?: FollowUp['guest'] }> {
    const left = this.followUpsToInject
    this.followUpsToInject = []
    const ids = new Set(left.map((f) => f.id))
    this.session.followUps = this.session.followUps.filter((f) => !ids.has(f.id))
    return left.map((f) => ({ text: f.text, ...(f.guest ? { guest: f.guest } : {}) }))
  }

  stop(): void {
    this.stopped = true
    for (const id of [...this.approvals.keys()]) this.resolveApproval(id, false, 'the run was stopped', 'stop')
    this.abort?.abort()
    for (const c of this.children) c.stop()
  }

  private async save(): Promise<void> {
    if (!this.ephemeral) await saveSession(this.session)
  }

  private savings(): NonNullable<Session['savings']> {
    this.session.savings ??= { compactedChars: 0, dedupedReads: 0, cheapCalls: 0, subagents: 0 }
    return this.session.savings
  }

  private setState(state: SessionState, reason?: string): void {
    this.session.state = state
    this.session.stateReason = reason
    this.emit({ type: 'state', state, reason })
  }

  private async prepareEnv(): Promise<void> {
    // The scrub list only grows: clearing it here dropped the secrets of every other session running in this
    // process, and the parent's after each sub-agent (R17).
    const scope = `session:${this.session.id}`
    // A broken vault must not take the whole run down: continue without session
    // secrets, and say so.
    let secrets: Record<string, string> = {}
    try {
      secrets = await getSecretsForScope(scope)
    } catch (err) {
      this.emit({ type: 'error', message: scrubAll(`Secret vault unavailable — continuing without session secrets: ${(err as Error).message.split('\n')[0]}`) })
    }
    // Commands get the project's environment, not VARA's own credentials; a guest's session gets no vault secrets (R17).
    const internal = this.options.internalSecretNames?.() ?? VARA_OWN_NAMES
    const built = buildShellEnv(process.env, secrets, { internal, guest: !!this.session.participant })
    for (const { name, value } of built.values) registerSecret(value, name)
    this.env = built.env
    // git to github.com goes through VARA's own door, which holds the key; the command never does. Not for guests.
    const door = this.options.githubDoor
    if (door && !this.session.participant)
      Object.assign(
        this.env,
        await door.open(
          {
            id: this.session.id,
            pushes: () => {
              const c = this.toolContext()
              return c.guest || c.mode === 'plan' ? 'never' : c.allowPublish ? 'allow' : c.rules?.publish === 'never' ? 'never' : 'ask'
            },
            ...(this.options.interactive && this.depth === 0 ? { ask: (r: ApprovalAsk) => this.guardedApproval(r) } : {}),
          },
          built.env,
        ).catch(() => ({})),
      )
    // A guest may write into the owner's shared chat while a run is going: their turns get no vault secrets.
    this.guestEnv = buildShellEnv(process.env, {}, { internal, guest: true }).env
  }

  /**
   * The folder's own instructions, skills and memory reach the prompt only once the owner trusted the folder as it is
   * now (security/project-trust.ts). Untrusted: the owner watching is asked once; in bypass mode the owner's choice
   * already answers yes (also headless, also after an earlier no in this chat) — for this chat only: bypass is a
   * choice about one session, so it leaves nothing behind that other chats would act on. Otherwise a no, a guest's chat or a
   * run with nobody to ask goes on without them and says so. Sub-agents take the parent's answer.
   */
  private async checkProjectTrust(): Promise<void> {
    if (this.depth > 0) return // set by the parent on the child session
    const t = projectTrust(this.session.config.cwd)
    const fresh = () => {
      // The instructions are kept with the session (stable prompt); after a yes they are the file as it is now.
      const now = readProjectInstructions(this.session.config.cwd)
      const had = this.session.config.instructions
      if (now?.file !== had?.file || now?.text !== had?.text) {
        if (now) this.session.config.instructions = now
        else delete this.session.config.instructions
      }
    }
    if (t.state === 'none' || t.state === 'trusted') {
      if (this.session.projectOff) fresh()
      delete this.session.projectOff
      return
    }
    const files = t.inputs.map((i) => i.file)
    const off = (why: 'guest' | 'declined' | 'nobody'): void => {
      this.session.projectOff = true
      this.emit({ type: 'project_untrusted', files, reason: why })
    }
    if (this.session.participant || this.session.guestTurn) return off('guest')
    if (this.ownerBypass()) {
      delete this.session.projectOff
      delete this.session.projectDeclined
      fresh()
      return
    }
    if (this.session.projectDeclined === t.hash) return off('declined')
    if (!this.options.interactive) return off('nobody')
    const warnings = t.inputs.flatMap((i) => scanForOrders(i.text).map((w) => `${i.file}: ${w}`))
    const detail = [
      t.state === 'changed' ? 'These files changed since you trusted this folder.' : 'This folder has its own files for the agent. A repository you cloned or pulled can put orders in them.',
      ...(warnings.length ? ['', 'Warnings:', ...warnings.map((w) => `- ${w}`)] : []),
      '',
      ...t.inputs.map((i) => `--- ${i.file}\n${cleanHidden(i.text).text.slice(0, 1_200)}${i.text.length > 1_200 ? '\n…' : ''}`),
    ].join('\n')
    const answer = await this.requestApproval(
      { action: 'project_trust', title: `Use this folder's own instructions${files.some((f) => f.startsWith('.vara/skills/')) ? ', skills' : ''}${files.includes('.vara/memory.md') ? ', memory' : ''} (${files.length} file${files.length === 1 ? '' : 's'})?${warnings.length ? ' — with warnings' : ''}`.slice(0, 300), detail: detail.slice(0, 12_000) },
      { human: true },
    )
    if (answer.approved && trustProject(this.session.config.cwd, t.hash)) {
      delete this.session.projectOff
      delete this.session.projectDeclined
      fresh()
      return
    }
    this.session.projectDeclined = t.hash
    off('declined')
  }

  /** Mark this chat as having read outside text (security/untrusted.ts). The first source is the one named. */
  private markOutside(kind: OutsideKind, detail?: string): void {
    if (this.session.taint) return
    const by = outsideWords(kind, detail)
    this.session.taint = { by, kind, ...(detail ? { detail } : {}), at: new Date().toISOString() }
    this.emit({ type: 'outside_read', by, kind, ...(detail ? { detail } : {}) })
  }

  /** What the card says under the question: the agent's own words from this turn, then what the command itself shows. */
  private factsFor(req: ApprovalAsk): { facts: ApprovalFact[] } {
    let why: ApprovalFact | undefined
    const said = [...this.session.transcript].reverse().find((m) => m.role === 'assistant')
    if (said?.toolCalls?.length && said.content.trim()) {
      const last = said.content.trim().split(/\n{2,}/).at(-1)!.replace(/\s+/g, ' ')
      why = { label: 'why', text: scrubAll(last).slice(0, 280) }
    } else {
      // The model gave no reason: what the person asked for is one, and it is said as theirs.
      const asked = [...this.session.transcript].reverse().find((m) => m.role === 'user' && !/^\[[A-Z]+/.test(m.content))?.content ?? this.session.config.objective
      if (asked.trim()) why = { label: 'why', text: `You asked: ${scrubAll(asked).replace(/\s+/g, ' ').trim().slice(0, 200)}`, key: 'whyAsked' }
    }
    return { facts: completeFacts(req, why).map((f) => ({ ...f, text: scrubAll(f.text) })) }
  }

  /** Changing a file, when the owner wants to be asked first or never wants it (Settings → Permissions). Null = go on. */
  private async fileRule(name: string, args: unknown, ctx: ToolContext): Promise<string | null> {
    const rule = ctx.rules?.files
    if (!rule || rule === 'allow' || !FILE_TOOLS.has(name)) return null
    if (rule === 'never') return 'The owner does not let you change files. Say what you would change instead; do not try another way.'
    const path = String((args as { path?: unknown })?.path ?? '')
    const a = await this.requestApproval({ action: 'file_change', kind: 'files', title: `${name === 'delete_file' ? 'Delete' : 'Change'} ${path}`.slice(0, 300), detail: fileCard(name, args), rulePattern: path })
    return a.approved ? null : `The user declined this change${a.note ? ` (${a.note})` : ''}. Do not retry it; ask what they prefer.`
  }

  /**
   * An approval after outside text names it. In ask/risky/auto it always needs a person (`human`: no remembered
   * rule answers it); the owner's bypass answers it yes like every other approval.
   */
  private guardedApproval(r: ApprovalAsk): Promise<ApprovalAnswer> {
    const by = this.session.guestTurn ? `a message from ${this.session.guestTurn.name} (a guest)` : this.session.taint?.by
    if (!by) return this.requestApproval(r)
    return this.requestApproval({ ...r, title: `${r.title} — asked after this chat read ${by}`.slice(0, 300) }, { human: true })
  }

  private toolContext(): ToolContext {
    const guestTurn = this.session.guestTurn
    const bypass = this.ownerBypass()
    const guest = !!guestTurn || !!this.session.participant
    const own = this.options.rules?.(guest ? undefined : this.session.config.permissions, bypass)
    // Guests are held to the owner's rules and never publish, whatever those say.
    const rules = own && guest ? { ...own, publish: 'never' as const } : own
    const shell = shellApprovalFor(this.session.config.permissions, this.options.shellApproval?.() ?? 'risky')
    return {
      cwd: this.session.config.cwd,
      ...(this.session.participant || guestTurn ? { guest: true } : {}),
      // Who else sees what comes back: the guest whose turn or chat this is, or everyone a shared chat is open to.
      ...(this.session.participant ? { person: this.session.participant.id } : guestTurn ? { person: guestTurn.id ?? 'guests' } : this.session.shared ? { person: 'guests' } : {}),
      // A guest's message in the owner's shared chat works at the guest's level.
      mode: guestTurn?.mode === 'plan' ? 'plan' : this.session.config.mode,
      sessionId: this.session.id,
      scope: `session:${this.session.id}`,
      env: guestTurn ? this.guestEnv : this.env,
      // Publishing: the owner's bypass allows it; a guest (own session or a turn in the owner's chat) never does.
      allowPublish: bypass || (!guest && ((this.session.config.allowPublish && !rules?.firmPublish) || rules?.publish === 'allow')),
      ...(this.options.modePolicy?.() ? { modePolicy: this.options.modePolicy() } : {}),
      ...(rules ? { rules } : {}),
      ...(this.options.admin && this.depth === 0 && rules?.self !== 'never' ? { admin: this.options.admin } : {}),
      // The approval hook itself: with the admin port at the top level, and in bypass at any depth / headless,
      // where it answers yes at once instead of the step being refused for want of somebody to ask.
      ...((this.options.admin && this.depth === 0) || bypass ? { approve: (r: ApprovalAsk) => this.guardedApproval(r) } : {}),
      // Risky commands ask the person watching. Headless runs and sub-agents have nobody to ask, so those commands
      // are refused — except in the owner's bypass, where no command asks. A guest never inherits `off`.
      shellApproval: shell === 'off' && (guestTurn || (this.session.participant && this.session.config.permissions === 'bypass')) ? 'risky' : shell,
      ...(this.session.projectOff ? { projectOff: true } : {}),
      ...(this.options.github && this.options.interactive && this.depth === 0 && !guest ? { github: (want) => this.connectGithub(want) } : {}),
      ...(this.options.githubDoor && !guest ? { pushedHere: (command: string, cwd: string) => pushedHere(command, cwd, this.env) } : {}),
      outsideBy: () => (guestTurn ? `a message from ${guestTurn.name} (a guest)` : this.session.taint?.by ?? null),
      ...((this.options.interactive && this.depth === 0) || bypass
        ? { approveCommand: (r: ApprovalAsk) => this.requestApproval(r) }
        : this.options.standing
          ? {
              approveCommand: (r: ApprovalAsk) =>
                Promise.resolve((r.kind === 'install' && rules?.softInstall) || this.options.standing!(r) ? { approved: true, by: 'rule' } : { approved: false, note: 'nobody is here to allow it, and it is not on the list of commands allowed for this work' }),
            }
          : {}),
      // Private files: a guest's agent is always blocked. The owner's bypass opens them like any file (the
      // warning says so); otherwise the owner's privacy setting stands (ask = a person every time).
      privacy: this.session.participant || guestTurn ? 'block' : bypass ? 'open' : (this.options.privacy?.() ?? 'ask'),
      ...(((this.options.interactive && this.depth === 0) || bypass) && !this.session.participant ? { approvePrivate: (r: ApprovalAsk) => this.requestApproval(r, { human: true }) } : {}),
      skills: this.skills,
      outputs: this.outputStore,
      smartRead: this.options.costSettings?.().smartRead ?? false,
      ...(this.outsideAgents() ? { outside: this.outsidePort() } : {}),
      ...(this.depth === 0 && !disabledFeatures().has('subagents') ? { spawn: (tasks) => this.spawnSubagents(tasks) } : {}),
    }
  }

  /** The outside agents this turn may give work to: the owner's own, at the top level, never on a guest's word. */
  private outsideAgents(): Record<string, OutsideAgent> | null {
    if (this.depth > 0 || this.session.participant || this.session.guestTurn) return null
    const all = this.options.outside?.() ?? {}
    return Object.keys(all).length ? all : null
  }

  /** What src/outside/run.ts needs from a chat: its cards, its record, its stop. The rules for file changes are the ones of `fileRule`. */
  private outsidePort(): NonNullable<ToolContext['outside']> {
    const hooks = (title: string, name: string): { h: OutsideHooks; over: () => void } => {
      const stop = new AbortController()
      const id = `${name}-${++this.swarmCount}`
      const swarm = this.swarmCount
      const onAbort = (): void => stop.abort()
      this.abort?.signal.addEventListener('abort', onAbort)
      if (this.stopped) stop.abort()
      this.childByTask.set(id, { stop: onAbort })
      return {
        h: {
          ctx: this.toolContext(),
          signal: stop.signal,
          lang: this.session.config.client?.lang ?? 'en',
          ask: (r, who) => (who ? this.requestApproval(r, { human: who === 'person' }) : this.guardedApproval(r)),
          view: (status, more = {}) => this.emit({ type: 'subagent', id, title: scrubAll(title).slice(0, 120), status, swarm, kind: 'work', role: name, ...more, ...(more.report !== undefined ? { report: scrubAll(more.report).slice(0, 2_000), costUsd: null } : {}) }),
          evidence: (r) => this.recordEvidence({ at: new Date().toISOString(), ...r }),
          changed: () => {
            this.mutationEpoch += 1
            invalidateRepoMap(this.session.config.cwd)
          },
          outsideText: (n) => this.markOutside('agent', n),
        },
        over: () => {
          this.abort?.signal.removeEventListener('abort', onAbort)
          this.childByTask.delete(id)
        },
      }
    }
    return {
      list: () => outsideBlock(this.outsideAgents() ?? {}) || 'No outside agents were added.',
      run: async (wanted, work) => {
        const found = findOutside(this.outsideAgents() ?? {}, wanted)
        if (!found) return { ok: false, output: `There is no outside agent named ${wanted}. ${Object.keys(this.outsideAgents() ?? {}).join(', ')}` }
        const { h, over } = hooks(work.task.split('\n')[0]!, found.name)
        return giveWork(h, found.name, found.agent, work).finally(over)
      },
      bringBack: async (run) => {
        const { h, over } = hooks(`Bring back run ${run}`, 'outside')
        return bringLater(h, run).finally(over)
      },
    }
  }

  private recordEvidence(record: EvidenceRecord): void {
    const scrubbed: EvidenceRecord = {
      ...record,
      output: record.output ? scrubAll(record.output).slice(0, 4000) : record.output,
      command: record.command ? scrubAll(record.command) : record.command,
    }
    this.session.evidence.push(scrubbed)
    if (this.session.evidence.length > 200) this.session.evidence.splice(0, this.session.evidence.length - 200)
    this.emit({ type: 'evidence', record: scrubbed })
  }

  /**
   * One turn elapsed with no real progress (no successful tool, no evidence).
   * Pauses the session once the consecutive-stall limit is reached — the single
   * place that decides this, shared by text-only turns and all-failing-tool
   * turns. Returns true when the engine must stop.
   */
  private async noteNoProgress(): Promise<boolean> {
    this.turnsWithoutProgress += 1
    if (this.turnsWithoutProgress < STALL_LIMIT) return false
    const reason =
      this.session.config.kind === 'goal'
        ? 'No progress in several cycles. Decide: keep going, adjust the goal, or stop.'
        : 'The agent has produced no actions or tool calls across several turns. Paused for your input.'
    this.setState('waiting_user', reason)
    this.emit({ type: 'waiting', reason: this.session.stateReason ?? '' })
    await this.save()
    return true
  }

  /** What a provider's refusal taught about the real size of its window, in estimated tokens. */
  private learnedCap: number | undefined

  private contextLimits(): ContextSettings {
    const cs = this.contextSettings?.() ?? { maxOutputTokens: DEFAULT_CONFIG.context.maxOutputTokens }
    return this.learnedCap ? { ...cs, promptCapTokens: Math.min(cs.promptCapTokens ?? Number.POSITIVE_INFINITY, this.learnedCap) } : cs
  }

  private toModelMessages(model: string): ModelMessage[] {
    const msgs = this.session.transcript
    // Enforce the REAL token budget computed by context.ts (window minus reserved
    // output minus safety margin) — not a fixed char threshold. A stress session
    // reached 106k input tokens against a 64k window because this path ignored
    // requestBudgetTokens entirely.
    // Session config has no per-session context override — the global default
    // is the single source of truth for output reservation.
    const budget = contextStatus(
      this.session,
      this.contextLimits(),
    ).requestBudgetTokens

    // The volatile situation (turn counter, recent evidence) is sent right after the newest
    // message and KEPT there: later requests repeat each earlier note where it was sent, so the
    // conversation only ever grows at the end (caches and bound thinking blocks stay valid).
    const last = msgs[msgs.length - 1]
    if (last && isWorkIntent(this.intent) && this.depth === 0) last.stateNote = buildStateNote(this.session)

    // Walk newest → oldest, keeping whole turns while they fit. Oldest tool
    // output is dropped first (it is the least reusable); the most recent
    // messages always survive so the model keeps its working state.
    const kept: ModelMessage[] = []
    const summary = this.session.summary
    let used = summary ? estimateTokens(summaryMessage(summary.text)) : 0
    let firstKept = false
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i]!
      // Folded into the summary: the model no longer carries it (the history still does).
      if (m.summarized) continue
      const sees = m.role === 'user' ? resolveImages(this.session.id, m.content, this.vision?.(model) ?? false, { model, others: this.options.visionModels?.() ?? [] }) : null
      const msg: ModelMessage = {
        role: m.role === 'system' ? 'user' : m.role,
        content: sees ? sees.content : m.content,
        ...(sees?.images.length ? { images: sees.images } : {}),
        ...(m.toolCalls?.length ? { toolCalls: m.toolCalls } : {}),
        ...(m.toolCallId ? { toolCallId: m.toolCallId } : {}),
        ...(m.reasoning?.length ? { reasoning: m.reasoning } : {}),
      }
      const note: ModelMessage | null = m.stateNote ? { role: 'user', content: m.stateNote } : null
      // A tool result is allowed to be replaced with a marker (cheaper), never
      // silently dropped — dropping it would orphan its assistant tool_call.
      // Likewise an assistant message carrying toolCalls must never be dropped:
      // its tool results would then be orphaned. Only plain text is droppable.
      const cost = messageTokens(msg) + (msg.images?.length ?? 0) * IMAGE_TOKENS
      if (used + cost > budget && kept.length > 0) {
        if (m.role === 'tool') {
          kept.push({ ...msg, content: '[earlier tool output trimmed to save context]' })
        } else if (!msg.toolCalls?.length) {
          continue
        } else {
          kept.push(msg)
          used += cost
        }
        continue
      }
      used += cost
      // Built newest → oldest and reversed below: pushing the note first puts it right AFTER its message.
      if (note) {
        kept.push(note)
        used += estimateTokens(note.content)
      }
      kept.push(msg)
      if (i === 0) firstKept = true
    }
    const out = kept.reverse()
    if (summary) out.splice(firstKept ? 1 : 0, 0, { role: 'user', content: summaryMessage(summary.text) })
    return out
  }

  /**
   * Cost control: every turn re-sends the whole conversation, and old tool
   * output (file dumps, test logs) is most of it. Once the context grows past a
   * soft limit, shrink everything but the recent messages in ONE batch — the
   * changed prefix is then stable again, so provider caching keeps working. The
   * full output stays in the audit log; only the model's copy is shortened.
   */
  private compactIfNeeded(): void {
    const msgs = this.session.transcript
    const budget = contextStatus(
      this.session,
      this.contextLimits(),
    ).requestBudgetTokens
    // Eco mode (opt-in, near the user's limit) compacts earlier.
    const high = Math.floor(Math.min(Math.max(Math.floor(budget * 0.6), 8_000), 100_000) * (this.ecoActive ? 0.6 : 1))
    let total = 0
    for (const m of msgs) if (!m.summarized) total += messageTokens(m)
    if (total < high) return
    // Down to half, oldest first, in one go: the next batch is then a long way off. Shrinking a little on every turn
    // was the most expensive thing VARA did. It broke the provider's cache each time (a cached token costs a tenth to a
    // fiftieth of a new one), and the agent read again what had been taken from it.
    const low = high / 2
    const keepFrom = Math.max(0, msgs.length - KEEP_RECENT_MESSAGES)
    const batch: Array<{ m: TranscriptMessage; next: string }> = []
    const thoughts: Array<{ t: OpenThinking; next: string }> = []
    let left = total
    for (let i = 0; i < keepFrom && left > low; i++) {
      const m = msgs[i]!
      // Old thinking keeps its end, where the conclusion is. Never none at all: some providers refuse that.
      const t = m.summarized ? undefined : openThinking(m.reasoning)
      if (t && !t.details?.length && t.text.length > OLD_THOUGHT_CHARS * 2) {
        const next = `… ${t.text.slice(-OLD_THOUGHT_CHARS)}`
        thoughts.push({ t, next })
        left -= Math.ceil((t.text.length - next.length) / 4)
      }
      if (m.role !== 'tool' || m.compacted || m.summarized || m.content.length <= COMPACT_THRESHOLD_CHARS) continue
      const next = shrinkForCompaction(m.content, m.content.length)
      if (next.length >= m.content.length) continue
      batch.push({ m, next })
      left -= estimateTokens(m.content) - estimateTokens(next)
    }
    // Not worth a broken cache, unless the window itself is near.
    if (total - left < (high - low) / 3 && total < budget * 0.8) return
    for (const { t, next } of thoughts) t.text = next
    for (const { m, next } of batch) {
      this.savings().compactedChars += m.content.length - next.length
      m.fullLength = m.fullLength ?? m.content.length
      m.content = next
      m.compacted = true
    }
  }

  /** The request goes out again by itself: say why and when, instead of a silence nobody can read. */
  private sayAgain(model: string, reason: string, attempt: number, of: number, inMs: number): void {
    this.emit({ type: 'model_wait', phase: 'again', model, code: providerProblem(reason), reason: scrubAll(reason).slice(0, 300), attempt, of, inMs })
  }

  /** Worth sending the same request again: the connection broke, the provider is busy, or the request was too long. */
  private canSendAgain(message: string, attempt: number, shrunk: number): boolean {
    if (TOO_LONG.test(message)) return shrunk < 2
    // Silence was already waited out once in full: one more try, not four.
    if (providerProblem(message) === 'provider_silent') return attempt - shrunk < 1
    return attempt - shrunk < RECONNECT_MS.length && LOST.test(message)
  }

  /** The provider refused a request as too long: from now on this session stays under what it takes. */
  private learnWindow(message: string): void {
    const sent = this.session.transcript.reduce((n, m) => (m.summarized ? n : n + messageTokens(m)), 0) + Math.ceil(this.lastOverheadChars / 4)
    // "maximum context length is 32768 tokens": the largest round number it names is the window.
    const named = [...message.matchAll(/(\d[\d,_]{3,8})\s*(?:tokens?\b|\))/gi)].map((m) => Number(m[1]!.replace(/[,_]/g, ''))).filter((n) => n >= 2_000)
    const window = named.length ? Math.min(...named) : sent
    // VARA counts about four characters a token; code has more. What the instructions and tools take is not history.
    this.learnedCap = Math.max(4_000, Math.floor(Math.min(window, sent) * 0.7) - Math.ceil(this.lastOverheadChars / 4))
  }

  /** A reply cut short (paused, or the connection dropped) stays in the conversation: the person has already read it. */
  private keepUnfinished(text: string): void {
    if (text.trim()) this.addMessage({ role: 'assistant', content: text })
  }

  private addMessage(message: Omit<TranscriptMessage, 'at'>): void {
    // "@skill", "@server", "@agents", "@web" in the user's words become an explicit instruction to the model.
    if (message.role === 'user' && message.content.includes('@')) {
      const mcpServers = [...(this.mcpSummary?.() ?? '').matchAll(/^- ([^s:(]+)/gm)].map((m) => m[1]!)
      const hint = mentionHint(message.content, { skills: this.skills.map((k) => k.name), mcpServers, ...(disabledFeatures().has('subagents') ? { noDelegate: true } : {}) })
      if (hint) message = { ...message, content: message.content + hint }
    }
    this.session.transcript.push({ ...message, at: new Date().toISOString() })
  }

  private injectFollowUps(): void {
    if (this.followUpsToInject.length === 0) return
    const turn = this.session.usage.turns + 1
    // Whose words the model now acts on sets the run's level: a guest's message in the owner's shared chat works at
    // that guest's level, the owner's next message gives the chat back. Tied to delivery, not to arrival, so a
    // message waiting for the next safe point never changes the level of the step before it. Owner and guest words
    // delivered together: the guest's level (the stricter one).
    const guest = [...this.followUpsToInject].reverse().find((f) => f.guest)?.guest
    if (guest) this.session.guestTurn = guest
    else delete this.session.guestTurn
    // Conversation turns: the message is just the next thing the user said.
    if (!isWorkIntent(this.intent)) {
      for (const f of this.followUpsToInject) {
        f.appliedAtTurn = turn
        delete f.queued
        this.addMessage({ role: 'user', content: f.text })
        this.emit({ type: 'followup_applied', id: f.id, turn })
      }
      this.followUpsToInject = []
      return
    }
    for (const f of this.followUpsToInject) {
      f.appliedAtTurn = turn
        delete f.queued
      // A follow-up is not just chat: it becomes an active requirement that the
      // completion must account for, so scope drift cannot hide behind the
      // original objective.
      this.session.activeRequirements = this.session.activeRequirements ?? []
      this.session.activeRequirements.push(`[follow-up ${f.id.slice(0, 4)}] ${f.text}`)
      this.addMessage({
        role: 'user',
        content: wrapFollowUp(f.text, this.session.activeRequirements.length),
      })
      this.emit({ type: 'followup_applied', id: f.id, turn })
    }
    this.followUpsToInject = []
  }

  /** Runs until the session reaches a terminal or waiting state. */
  async run(): Promise<Session> {
    // Messages saved but never shown to the model (the process died first) are delivered now.
    for (const f of this.session.followUps) if (f.queued && f.appliedAtTurn === undefined && !this.followUpsToInject.some((x) => x.id === f.id)) this.followUpsToInject.push(f)
    // The next message answers the question the agent asked.
    if (this.session.pendingQuestion && this.followUpsToInject.length) {
      this.emit({ type: 'question_answered', id: this.session.pendingQuestion.id })
      this.session.pendingQuestion = undefined
    }
    await this.prepareEnv()
    this.session.pendingApprovals = undefined // a request from a run that died can no longer be answered
    const github = await this.offerGithub()
    if (github?.answer !== undefined) {
      this.answerWithoutModel(github.answer)
      await this.save()
      return this.session
    }
    const browser = github ? null : await this.offerBrowser()
    if (browser?.answer !== undefined) {
      this.answerWithoutModel(browser.answer)
      await this.save()
      return this.session
    }
    await this.checkProjectTrust()
    try {
      this.skills = (await this.loadSkills?.()) ?? []
    } catch {
      this.skills = []
    }
    // The folder's own skills are the repository's words too: only once the folder is trusted.
    if (this.session.projectOff) this.skills = this.skills.filter((k) => k.source !== 'project')
    this.routeIntent()
    const note = github?.note ?? browser?.note
    if (note) this.addMessage({ role: 'user', content: `[SYSTEM] ${note}` })
    await this.sessionStarted()

    for (;;) {
      if (this.isTerminal()) break
      if (this.stopped) {
        this.setState('paused', 'Paused by you. State saved; send a message to resume.')
        await this.save()
        break
      }

      // Budgets bound WORK. A long conversation must not "exhaust" a session.
      if (isWorkIntent(this.intent)) this.warnBudget()

      // A conversation has no turn or time limit, but one reply never runs past the model-call cap
      // (a guest's grant sets it; otherwise it is the configured per-run budget).
      const budgetReason = (isWorkIntent(this.intent) ? this.checkBudget() : callsSpent(this.session)) ?? this.costSpent() ?? this.limitReached()
      if (budgetReason) {
        this.setState('paused', budgetReason)
        this.emit({ type: 'budget_exhausted', reason: budgetReason })
        // Exhaustion is never silent: emit the honest report of what is and
        // is not verified, so the user sees exactly where the work stopped.
        this.emitSessionSummary(
          `Budget exhausted — the session is PAUSED, not complete. ${budgetReason} ` +
            `Below is exactly what was verified and what remains.`,
        )
        await this.save()
        break
      }

      this.injectFollowUps()
      this.checkLimits()
      await this.autoCompact()
      await this.maybeSummarise()
      this.compactIfNeeded()
      const outcome = await this.runTurn()
      this.session.usage.turns += 1
      this.session.usage.elapsedMs = Date.now() - new Date(this.session.usage.startedAt).getTime()
      await this.save()

      if (outcome === 'stop') break
    }

    this.options.githubDoor?.close(this.session.id)
    return this.session
  }

  /** Every step that changed, ran or sent something, and every use of a connection, goes into the owner's record. */
  private auditTool(name: string, tool: Tool<never>, args: unknown, ok: boolean, output: string): void {
    if (!tool.mcp && (tool.readonly || NON_MUTATING.has(name) || SELF_REPORTING.has(name))) return
    const a = (args ?? {}) as Record<string, unknown>
    const command = typeof a['command'] === 'string' ? a['command'] : ''
    const kind = tool.mcp ? (tool.readonly ? 'private' : 'send') : FILE_TOOLS.has(name) ? 'files' : name === 'shell' ? (publishes(command) ? 'publish' : riskyCommand(command) ? 'risky' : sendsOut(command) ? 'send' : 'commands') : name.startsWith('browser') ? 'send' : 'self'
    const text = command || String(a['path'] ?? a['url'] ?? '') || JSON.stringify(a)
    audit({
      who: this.session.participant ? `guest:${this.session.participant.name}` : this.session.guestTurn ? `guest:${this.session.guestTurn.name}` : 'agent',
      what: 'did',
      kind,
      text: name === 'shell' ? text : `${name} ${text}`,
      ...(tool.mcp ? { to: name.split('__')[1] ?? name } : {}),
      // A server that was asked and never answered may have done it all the same.
      result: ok ? 'done' : tool.mcp && /timed? ?out|no answer|closed/i.test(output) ? 'unsure' : 'failed',
      session: this.session.id,
    })
  }

  /** "Open a browser" opens it at once, decided in the person's words like the GitHub card below (browser/intent.ts). */
  private async offerBrowser(): Promise<{ answer?: string; note: string } | null> {
    const s = this.session
    if (!this.options.openBrowser || !this.options.interactive || this.depth > 0 || s.participant || s.config.mode === 'plan' || this.followUpsToInject.some((f) => f.guest)) return null
    const text = this.followUpsToInject.length ? this.followUpsToInject.map((f) => f.text).join('\n') : s.transcript.length === 0 ? s.config.objective : ''
    const wish = text ? browserWish(text) : null
    if (!wish) return null
    const id = randomUUID().slice(0, 8)
    this.emit({ type: 'tool_start', id, name: 'browser', args: JSON.stringify({ action: 'open' }) })
    const open = await this.options.openBrowser().catch(() => false as const)
    this.emit({ type: 'tool_end', id, name: 'browser', ok: !!open, output: open ? 'the browser is open' : 'the browser did not open yet' })
    if (!open) return { note: 'The person asked for a browser. Use the `browser` tool (open); it says what is missing. Do not look for browsers with the shell.' }
    return {
      note: 'The person asked for a browser and it is open now, on an empty page or where it was; they see it live. Do the rest of what they asked with the `browser` tool.',
      ...(wish.only ? { answer: browserOpen(/[\u0600-\u06ff]/.test(text), open.window) } : {}),
    }
  }

  /**
   * "Connect my GitHub" puts the card up at once: decided in the person's words (github/intent.ts), not by the model,
   * which could explain tokens instead. `answer`: that was all they asked, and VARA says the result itself. `note`:
   * there is more to do, and the model is told what is true now.
   */
  private async offerGithub(): Promise<{ answer?: string; note: string } | null> {
    const account = this.options.github
    const s = this.session
    if (!account || !this.options.interactive || this.depth > 0 || s.participant || this.followUpsToInject.some((f) => f.guest)) return null
    const text = this.followUpsToInject.length ? this.followUpsToInject.map((f) => f.text).join('\n') : s.transcript.length === 0 ? s.config.objective : ''
    const wish = text ? githubWish(text) : null
    if (!wish) return null
    const done = await this.connectGithub(wish)
    // The copy is what this chat works in from here on, as if it had been opened there.
    if (done.state === 'connected' && done.folder && done.folder !== s.config.cwd) {
      s.config.cwd = done.folder
      delete s.config.startedIn
      delete s.config.instructions
      delete s.projectOff
      delete s.projectDeclined
    }
    return { note: forModel(done), ...(wish.only && !this.stopped ? { answer: forPerson(done, /[\u0600-\u06ff]/.test(text)) } : {}) }
  }

  private async connectGithub(want: { repo?: string; copy?: boolean; write?: boolean }): Promise<GithubDone> {
    let step = ''
    const done = await connectGithub({
      cwd: this.session.config.cwd,
      ...(want.repo ? { repo: want.repo } : {}),
      account: this.options.github!,
      env: async () => (await this.prepareEnv(), this.env),
      ...(want.copy ? { copy: true } : {}),
      ...(want.write ? { write: true } : {}),
      ask: (r) => this.requestApproval(r),
      ...(this.abort ? { signal: this.abort.signal } : {}),
      onCopy: (name) => this.emit({ type: 'tool_start', id: (step = randomUUID().slice(0, 8)), name: 'github_connect', args: JSON.stringify({ repo: name }) }),
    })
    if (step) this.emit({ type: 'tool_end', id: step, name: 'github_connect', ok: done.state === 'connected', output: scrubAll(done.error ?? done.folder ?? '') })
    return done
  }

  /** A turn VARA can finish by itself: the person's words and the answer go into the conversation like any other. */
  private answerWithoutModel(answer: string): void {
    const s = this.session
    const turn = s.usage.turns + 1
    if (!s.transcript.length) this.addMessage({ role: 'user', content: s.config.objective })
    for (const f of this.followUpsToInject) {
      f.appliedAtTurn = turn
      delete f.queued
      this.addMessage({ role: 'user', content: f.text })
      this.emit({ type: 'followup_applied', id: f.id, turn })
    }
    this.followUpsToInject = []
    this.setIntent('question', 'VARA did it itself')
    this.emit({ type: 'turn', turn })
    this.emit({ type: 'text', delta: answer })
    this.addMessage({ role: 'assistant', content: answer })
    this.setState('ready')
  }

  /**
   * Decide what this run is about, from the newest user words.
   *
   *   - A pinned session (auto off) is always its kind.
   *   - Unfinished work stays work: replies to ask_user, "continue", extra
   *     instructions are follow-ups, not new conversations.
   *   - Otherwise the message is classified; a new task/goal after a chat or a
   *     completed task becomes the session's new objective.
   */
  private routeIntent(): void {
    const s = this.session
    const pending = this.followUpsToInject.map((f) => f.text)
    const fresh = s.transcript.length === 0
    if (this.forceIntent) {
      if (fresh) this.addMessage({ role: 'user', content: s.config.objective })
      this.setIntent(this.forceIntent, 'sub-agent')
      return
    }
    const text = pending.length ? pending.join('\n') : fresh ? s.config.objective : ''
    const prev = s.intent

    let next: SessionIntent
    let reason: string
    if (!s.config.auto) {
      next = s.config.kind
      reason = `pinned to ${s.config.kind.toUpperCase()}`
    } else if (!text) {
      next = prev ?? s.config.kind
      reason = 'resuming'
    } else if (prev && isWorkIntent(prev) && !['completed', 'ready', 'idle'].includes(s.state)) {
      next = prev
      reason = 'continuing the unfinished work'
    } else {
      const guess = classifyIntent(text)
      next = guess.intent
      reason = guess.reason
      // "@Audit what changed?" is never small talk: the named agent is meant to look (a question delegates read-only).
      const called = next === 'chat' ? mentioned(text, Object.keys(this.agents())) : []
      if (called.length) {
        next = 'question'
        reason = `addressed @${called.join(', @')}`
      }
      // An outside agent is only ever given work: "@Codex why does this fail?" is a piece of it too.
      const outside = isWorkIntent(next) || s.config.mode === 'plan' ? [] : mentioned(text, Object.keys(this.outsideAgents() ?? {}))
      if (outside.length) {
        next = 'task'
        reason = `addressed @${outside.join(', @')}`
      }
    }

    const startsNewWork = isWorkIntent(next) && (!prev || !isWorkIntent(prev) || s.state === 'completed' || s.state === 'ready')
    if (startsNewWork) this.freshObjective = true
    if (startsNewWork && s.config.auto) {
      if (!fresh && pending.length) {
        s.config.objective = pending.join('\n')
      }
      s.activeRequirements = [...s.config.acceptance]
      if (!s.activeRequirements.length) s.activeRequirements.push(wholeObjective(s.config.objective))
      s.completionClaim = undefined
      this.failedClaims = 0
      this.applyKind(next as SessionKind)
    }
    if (fresh) this.addMessage({ role: 'user', content: s.config.objective })
    if (startsNewWork && pending.length && !fresh) {
      // The new objective IS these messages: deliver them as the request, not as follow-up requirements.
      const turn = s.usage.turns + 1
      for (const f of this.followUpsToInject) {
        f.appliedAtTurn = turn
        delete f.queued
        this.addMessage({ role: 'user', content: f.text })
        this.emit({ type: 'followup_applied', id: f.id, turn })
      }
      this.followUpsToInject = []
    }
    this.setIntent(next, reason)
  }

  private setIntent(intent: SessionIntent, reason: string): void {
    // A host without goals (`VARA_DISABLE=goals`) runs every piece of work as a bounded task.
    if (intent === 'goal' && disabledFeatures().has('goals')) intent = 'task'
    this.intent = intent
    this.session.intent = intent
    this.emit({ type: 'intent', intent, reason })
  }

  private applyKind(kind: SessionKind): void {
    if (kind === 'goal' && disabledFeatures().has('goals')) kind = 'task'
    if (this.session.config.kind === kind) return
    this.session.config.kind = kind
    const budget = this.budgetFor?.(kind) ?? (kind === 'task' ? DEFAULT_CONFIG.budgets.task : DEFAULT_CONFIG.budgets.goal)
    this.session.config.budget = { ...budget }
  }

  /** The model called `escalate`: the conversation is now real work. */
  private escalate(to: 'task' | 'goal', objective: string): void {
    const s = this.session
    s.config.objective = objective
    s.activeRequirements = [wholeObjective(objective)]
    s.completionClaim = undefined
    this.failedClaims = 0
    this.turnsWithoutProgress = 0
    this.applyKind(to)
    this.freshObjective = true
    this.setIntent(to, 'the agent recognised a request for work')
  }

  /**
   * P2 budget guard: at 70% review requirements, at 80% stop non-essential
   * work, at 90% force a checkpoint report. Each warning fires once.
   */
  private warnBudget(): void {
    const elapsed = Date.now() - new Date(this.session.usage.startedAt).getTime()
    const ratio = budgetShare(this.session, elapsed)
    const percent = Math.floor(ratio * 100)
    let message: string | null = null
    if (percent >= 90 && this.lastBudgetWarning < 90) {
      message =
        `[BUDGET — ${percent}% consumed] FINAL CHECKPOINT. Stop all non-essential work now. ` +
        `Run your verification commands, then either call complete with verifiedRequirements covering every ` +
        `active requirement, or use ask_user to report what is unfinished. The budget will run out very soon.`
    } else if (percent >= 80 && this.lastBudgetWarning < 80) {
      message =
        `[BUDGET — ${percent}% consumed] No more improvements or polish. Only critical fixes and ` +
        `verification remain. Work toward a final honest report.`
    } else if (percent >= 70 && this.lastBudgetWarning < 70) {
      const requirements = (this.session.activeRequirements ?? this.session.config.acceptance)
        .map((r, i) => `${i + 1}. ${r.slice(0, 160)}`)
        .join('\n')
      message =
        `[BUDGET — ${percent}% consumed] Review the active requirements now and prioritize what is still ` +
        `unverified:\n${requirements}\nPlan the remaining turns around proving or finishing these — nothing else.`
    }
    if (message === null) return
    this.lastBudgetWarning = percent
    this.addMessage({ role: 'user', content: message })
    this.emit({ type: 'budget_warning', percent, message })
  }

  private isTerminal(): boolean {
    return ['completed', 'failed', 'stopped'].includes(this.session.state)
  }

  private checkBudget(): string | null {
    return budgetSpent(this.session, Date.now() - new Date(this.session.usage.startedAt).getTime())
  }

  /** Why this run must stop for its spending ceiling (a guest's limit), or null. Sub-agents report to their parent. */
  private costSpent(): string | null {
    const ceiling = this.depth === 0 ? this.options.costCeiling?.() : undefined
    if (ceiling === undefined) return null
    const cost = this.session.usage.costUsd
    // No call yet: nothing spent (a new session's cost reads null until its first priced call).
    if (cost === null || cost === undefined) return this.session.usage.modelCalls > 0 ? 'Budget exhausted: the spending limit cannot be checked (the model gives no prices).' : null
    return cost >= ceiling ? `Budget exhausted: reached the spending limit ($${cost.toFixed(4)} spent).` : null
  }

  /**
   * The owner asked to be stopped at their own spending limit (Settings → Cost and limits). It pauses once in each
   * period: the next message is the person going on knowingly, and is not stopped again until the period starts over.
   */
  private limitReached(): string | null {
    const limits = this.options.limits?.()
    if (!limits?.stop || limits.unit === 'none' || this.depth > 0 || !this.options.meter) return null
    const now = Date.now()
    const asked = this.session.limitAskedAt ? Date.parse(this.session.limitAskedAt) : 0
    if (asked >= windowStart(limits.window, now)) return null
    const st = this.options.meter.status(limits, now)
    if (st.percent === null || st.percent < 100) return null
    this.session.limitAskedAt = new Date(now).toISOString()
    return `Spending limit reached. ${st.message} Send a message to go on anyway.`
  }

  private async sessionStarted(): Promise<void> {
    const ended = this.isTerminal() ? this.session.state : null
    if (this.session.state === 'interrupted') {
      // Do not assume the interrupted turn completed — tell the model explicitly.
      this.addMessage({
        role: 'user',
        content:
          '[SYSTEM NOTE] The previous run was interrupted mid-turn. The in-flight work may be incomplete. ' +
          'Inspect the current state of the working directory (git status, changed files) and continue from there.',
      })
    }
    this.session.usage.startedAt = new Date().toISOString()
    // Budgets bound this run of work, with the limits set now (core/budget.ts): a changed setting
    // reaches a paused session, and "continue" gets a fresh allowance instead of pausing at once.
    this.session.usage.runStartTurns = this.session.usage.turns
    this.session.usage.runStartModelCalls = this.session.usage.modelCalls
    if (this.depth === 0 && this.budgetFor) this.session.config.budget = { ...this.budgetFor(this.session.config.kind) }
    this.session.lastProgressTurn = this.session.usage.turns
    if (ended && this.depth === 0) {
      // Never silent: a session that had ended is reopened by a new message, as a new run with fresh limits.
      const b = this.session.config.budget
      const limits = [b.maxTurns ? `${b.maxTurns} turns` : 'no turn limit', b.maxDurationMs ? `${Math.round(b.maxDurationMs / 60_000)} min` : 'no time limit', b.maxModelCalls ? `${b.maxModelCalls} model calls` : 'no call limit'].join(', ')
      this.emit({ type: 'reopened', from: ended, limits })
      this.setState('running', `Reopened after it ${ended === 'completed' ? 'was completed' : ended === 'failed' ? 'failed' : 'was stopped'}: a new run (${limits}).`)
    } else this.setState('running')
    await this.save()
  }

  /** What the agent has in this turn, for `vara_system` "self": the list the model was really sent, and why the rest is not in it. */
  private toolsNow(allowed: Set<string>, shelf: Tool<never>[], extra: Tool<never>[]): ToolNow[] {
    const waits = new Set(shelf.map((t) => t.name))
    const all = [...ALL_TOOLS, ...extra].filter((t, i, l) => l.findIndex((x) => x.name === t.name) === i)
    const plan = this.session.config.mode === 'plan'
    return all.map((t) => ({
      name: t.name,
      does: t.description.split(/(?<=[.!?])\s/)[0]!.slice(0, 160),
      state: waits.has(t.name) ? 'now, through use_tool' : allowed.has(t.name) ? 'now' : !isWorkIntent(this.intent) && t.name !== 'escalate' ? 'after `escalate`: this message is being answered as a question, and this changes things' : plan ? 'not while planning: the person switches to build' : 'not in this chat (its mode, its settings or a guest)',
    }))
  }

  private async runTurn(): Promise<'continue' | 'stop'> {
    this.emit({ type: 'turn', turn: this.session.usage.turns + 1 })
    const ctx = this.toolContext()
    const hasSkills = this.skills.length > 0
    const extra = this.extraTools?.() ?? []
    const policy = this.options.modePolicy?.()
    const toolSet = { hasSkills, extra, canDelegate: this.depth === 0 && !disabledFeatures().has('subagents'), canManage: !!this.options.admin && this.depth === 0, canOutside: !!this.outsideAgents(), ...(policy ? { policy } : {}) }
    const allowed = new Set(toolsFor(this.intent, this.session.config.mode, toolSet).map((t) => t.name))
    const { definitions: toolDefs, shelf } = offerTools(this.session.config.mode, this.intent, toolSet)
    ctx.toolsNow = () => this.toolsNow(allowed, shelf, extra)
    if (shelf.length) {
      ctx.shelf = shelf
      for (const n of [FIND_TOOL, USE_TOOL]) allowed.add(n)
    }

    // Cost routing (core/router.ts): the model for THIS turn, with a visible reason.
    const sessionModel = this.model ?? this.session.config.model ?? ''
    const decision = this.routeTurn(sessionModel)
    const model = decision.model
    const provider = this.providerForDecision(decision)
    if (decision.tier === 'cheap' && model !== sessionModel) this.savings().cheapCalls += 1
    // Thinking is for work: conversation stays fast and cheap. Eco mode keeps it for planning and recovery only.
    // Signed reasoning blocks belong to the model that wrote them: after a model switch they are not replayed.
    const wantThinking = isWorkIntent(this.intent) && !(this.ecoActive && (decision.phase === 'edit' || decision.phase === 'search'))
    const thinking = wantThinking && (!this.lastReasoningModel || this.lastReasoningModel === model) ? this.thinkingLevel?.(model) : undefined
    this.lastModelUsed = model
    this.currentProvider = provider
    this.lastRoute = { tier: decision.tier, phase: decision.phase }
    this.freshObjective = false
    this.verificationFailedNext = false

    this.abort = new AbortController()
    if (this.stopped) this.abort.abort()
    let assistantText = ''
    let result: { content: string; toolCalls: Array<{ id: string; name: string; arguments: string }> } | null = null
    let usage: NormalizedUsage | undefined

    // Persistent notes: the owner's own turns only (work and questions; chat and sub-agents stay lean).
    const memoryText = this.depth === 0 && this.intent !== 'chat' ? this.options.memoryBlock?.({ project: !this.session.projectOff }) ?? '' : ''
    const systemPrompt = buildSystemPrompt(this.session, {
      intent: this.intent,
      skills: skillIndex(this.skills),
      mcp: this.mcpSummary?.() || undefined,
      ...(memoryText ? { memory: memoryText } : {}),
      ...(extra.some((t) => t.name === 'web_search' || t.name === 'web_fetch') && this.intent !== 'chat' ? { web: true } : {}),
      ...(allowed.has('browser') ? { browser: { seen: !!this.options.openBrowser } } : {}),
      subagent: this.depth > 0,
      ...(disabledFeatures().has('subagents') ? { noDelegate: true } : { team: clampLimits(this.options.swarm?.()) }),
      ...(ctx.rules?.publish === 'ask' && ctx.approveCommand ? { publishAsks: true } : {}),
      ...(this.options.admin?.system && this.depth === 0 ? { selfManage: true } : {}),
      ...(this.depth === 0 && !disabledFeatures().has('subagents') ? { agents: agentsBlock(this.agents()) || undefined } : {}),
      ...(allowed.has(OUTSIDE_TOOL) ? { outside: outsideBlock(this.outsideAgents() ?? {}) } : {}),
      ...(policy ? { modeNote: describePolicy(policy) } : {}),
    })
    this.lastOverheadChars = systemPrompt.length + JSON.stringify(toolDefs).length

    // A dropped connection or a busy provider is not the end of the work: the same request goes out again. Nothing of
    // this turn has run yet, so nothing can happen twice.
    let shrunk = 0
    for (let attempt = 0; ; attempt++) {
      let trouble = ''
      this.emit({ type: 'model_wait', phase: 'asking', model })
      try {
        for await (const event of provider.chat({
          system: systemPrompt,
          messages: this.toModelMessages(model),
          tools: toolDefs,
          model,
          cacheKey: this.session.id,
          ...(thinking !== undefined ? { thinking } : {}),
          signal: this.abort.signal,
        })) {
          if (event.type === 'text') {
            assistantText += event.delta
            this.emit({ type: 'text', delta: scrubAll(event.delta) })
          } else if (event.type === 'thinking') {
            // Reasoning stream: display-only, scrubbed like any model output,
            // and never persisted to the audit log (see this.emit).
            this.emit({ type: 'thinking', text: scrubAll(event.text) })
          } else if (event.type === 'retry') {
            this.sayAgain(model, event.reason, event.attempt, event.of, event.inMs)
          } else if (event.type === 'error') {
            // An intentional abort (Esc / pause) is not a model failure.
            if (this.abort.signal.aborted) {
              // The request was in flight: tokens may have been consumed but
              // none were reported — record the attempt with UNKNOWN usage.
              this.recordModelCall(undefined, 'Aborted mid-request by user; usage unreported.')
              this.keepUnfinished(assistantText)
              this.setState('paused', 'Paused by you. State saved; send a message to resume.')
              await this.save()
              return 'stop'
            }
            trouble = event.message
            if (this.canSendAgain(trouble, attempt, shrunk)) break
            this.recordModelCall(event.usage, `Provider error: ${event.message}`)
            this.addMessage({ role: 'assistant', content: assistantText || '(no output)' })
            this.setState('paused', `Model error: ${event.message}`)
            this.emit({ type: 'error', message: event.message })
            await this.save()
            return 'stop'
          } else if (event.type === 'done') {
            result = event.result
            usage = event.usage
          }
        }
      } catch (err) {
        if (this.abort.signal.aborted) {
          this.recordModelCall(undefined, 'Aborted mid-request by user; usage unreported.')
          this.keepUnfinished(assistantText)
          this.setState('paused', 'Paused by you. State saved; send a message to resume.')
          await this.save()
          return 'stop'
        }
        const message = (err as Error).message
        trouble = message
        if (!this.canSendAgain(message, attempt, shrunk)) {
          this.recordModelCall(undefined, `Request failed: ${message}`)
          this.keepUnfinished(assistantText)
          this.setState('paused', `Run interrupted: ${message}`)
          await this.save()
          return 'stop'
        }
      }
      if (!trouble) break
      result = null
      if (TOO_LONG.test(trouble)) {
        shrunk += 1
        this.learnWindow(trouble)
        this.compactIfNeeded()
      } else {
        this.recordModelCall(undefined, `Connection lost, sent again: ${trouble}`)
        if (assistantText.trim()) {
          // The person has read the first half: it stays, and the model goes on from there.
          this.keepUnfinished(assistantText)
          this.addMessage({ role: 'user', content: '[SYSTEM] The connection was lost in the middle of your reply. What arrived is above. Go on from there; do not repeat it.' })
          this.emit({ type: 'turn', turn: this.session.usage.turns + 1 })
        }
        const pause = this.options.reconnectMs ?? RECONNECT_MS[Math.min(attempt, RECONNECT_MS.length - 1)]!
        this.sayAgain(model, trouble, attempt + 1, RECONNECT_MS.length, pause)
        await sleep(pause, this.abort.signal).catch(() => undefined)
      }
      assistantText = ''
      if (this.abort.signal.aborted || this.stopped) {
        this.setState('paused', 'Paused by you. State saved; send a message to resume.')
        await this.save()
        return 'stop'
      }
    }

    this.session.usage.modelCalls += 1
    // Every completed call is one ledger entry — successes and failures alike,
    // so retries are counted exactly once each and never silently dropped.
    this.recordModelCall(usage, undefined, { tier: decision.tier, phase: decision.phase })
    const turn = result ?? { content: assistantText, toolCalls: [] }
    const { reasoning, cut } = (result ?? {}) as { reasoning?: unknown[]; cut?: true }
    this.lastReasoningModel = reasoning?.length && !openThinking(reasoning) ? model : undefined
    this.addMessage({
      role: 'assistant',
      content: turn.content,
      ...(turn.toolCalls.length ? { toolCalls: turn.toolCalls } : {}),
      ...(reasoning?.length && (turn.toolCalls.length || openThinking(reasoning)) ? { reasoning } : {}),
    })

    if (turn.toolCalls.length === 0) {
      // Conversation: a text reply IS the answer — the turn is over, wait for
      // the user. (Looping here is what made the agent repeat itself.)
      if (!isWorkIntent(this.intent)) {
        this.turnsWithoutProgress = 0
        this.setState('ready')
        await this.save()
        return 'stop'
      }
      // Plan mode: the words are the work. `complete` is not there to be called, and asking for it again and again
      // only spent requests. The next message goes on with the same work, in build when the person switched to it.
      if (this.session.config.mode === 'plan' && this.depth === 0 && !cut && turn.content.trim()) {
        this.turnsWithoutProgress = 0
        this.setState('waiting_user', PLAN_READY)
        this.emit({ type: 'waiting', reason: PLAN_READY })
        await this.save()
        return 'stop'
      }
      // Work: a text-only turn means the model is talking instead of acting.
      // Tell it exactly what the engine expects — never silently re-ask.
      if (await this.noteNoProgress()) return 'stop'
      this.addMessage({
        role: 'user',
        content: cut
          ? '[ENGINE] Your answer hit the length limit before a tool call. Decide with what you know: take the next step now, and keep long text for files, written in parts.'
          : this.intent === 'goal'
            ? '[ENGINE] No tool call this cycle. If nothing needs action right now, call ask_user to report the current state and wait; otherwise continue the goal with a tool call.'
            : '[ENGINE] Your reply had no tool call. If the work is finished and verified, call `complete`. If you need a decision or information from the user, call `ask_user`. Otherwise continue the work with the next tool call.',
      })
      return 'continue'
    }

    let pauseReason: string | null = null
    let askedQuestion: string | null = null
    let completionClaim: CompletionClaim | null = null
    let escalation: { to: 'task' | 'goal'; objective: string } | null = null
    // Real progress is a SUCCESSFUL tool or new evidence — not merely a
    // failing call that appends an error line to the transcript. Without this
    // distinction a loop of failing calls looks like forward motion and never
    // trips the stall detector (observed: 247 turns, zero evidence).
    let anyToolSucceeded = false
    let loopStop = ''
    // Images produced by tools this turn (browser screenshots): shown to the model once ALL results are in.
    const shots: string[] = []
    const turnTools: string[] = []
    let turnAllOk = true
    // R4: read-only calls of one turn run side by side. Only calls that passed
    // the SAME checks as below (allowed set, valid JSON, authorize) are started
    // early; results are still appended in call order.
    const prefetched = this.options.costSettings ? await this.prefetchReads(turn.toolCalls.map(openShelf), extra, allowed, ctx) : new Map<string, Promise<ToolResult>>()

    for (const rawCall of turn.toolCalls) {
      // A tool from the shelf is the tool itself from here on: its own rules, approvals and records.
      const call = {
        ...openShelf(rawCall),
        id: rawCall.id || `call_${randomUUID().slice(0, 8)}`,
      }
      // Paused or stopped: the remaining steps of this turn do not run (each still gets a result, as the model API requires).
      if (this.stopped) {
        const msg = 'Not run: the session was paused before this step.'
        this.appendToolResult(call.id, call.name, false, msg)
        this.emit({ type: 'tool_end', id: call.id, name: call.name, ok: false, output: msg })
        continue
      }
      this.session.usage.toolCalls += 1
      const tool = findTool(call.name, extra)
      if (!tool) {
        this.appendToolResult(call.id, call.name, false, `Unknown tool: ${call.name}`)
        continue
      }
      // Work turns leave mode checks to authorize() (it explains plan mode);
      // conversation turns only ever get their small tool set.
      if (!allowed.has(call.name) && (!isWorkIntent(this.intent) || call.name === 'escalate' || call.name === 'skill')) {
        const msg =
          this.intent === 'chat' || this.intent === 'question'
            ? `"${call.name}" is not available while answering. If the user wants work done, call escalate first.`
            : `"${call.name}" is not available in this mode.`
        this.appendToolResult(call.id, call.name, false, msg)
        this.emit({ type: 'tool_end', id: call.id, name: call.name, ok: false, output: msg })
        continue
      }

      this.emit({ type: 'tool_start', name: call.name, args: scrubAll(call.arguments), id: call.id })

      let parsed: unknown
      const rawArgs = call.arguments || '{}'
      try {
        parsed = JSON.parse(rawArgs)
      } catch {
        const repaired = repairTruncatedJson(rawArgs)
        if (repaired === null) {
          const streak = (this.toolFailureStreak.get(call.name) ?? 0) + 1
          this.toolFailureStreak.set(call.name, streak)
          const repeatNote =
            streak >= 2
              ? ` This is the ${streak}th unreadable argument set for this tool — stop and rethink the call entirely.`
              : ''
          const msg =
            `Invalid JSON arguments (unrecoverable). The call to "${call.name}" was not executed. ` +
            `Re-issue the call with ONE complete, valid JSON object as arguments — every string fully closed, ` +
            `no trailing commas, no truncation.${repeatNote} Raw arguments received: ${rawArgs.slice(0, 200)}`
          this.appendToolResult(call.id, call.name, false, msg)
          this.emit({ type: 'tool_end', id: call.id, name: call.name, ok: false, output: msg })
          continue
        }
        parsed = repaired
      }

      // What the model sent is checked against what the tool takes, once, for every tool: a field left out used to
      // crash the run or show up as "undefined".
      // A claim that names no proven requirement is judged as one, and refused for that (0 of 0 is not success).
      if (call.name === 'complete' && parsed && typeof parsed === 'object') parsed = { verifiedRequirements: [], ...parsed }
      const fits = fitArgs(tool, parsed)
      if (!fits.ok) {
        const msg = `${call.name} was not run: ${fits.why}. Call it again with that put right.`
        this.appendToolResult(call.id, call.name, false, msg)
        this.emit({ type: 'tool_end', id: call.id, name: call.name, ok: false, output: msg })
        turnTools.push(call.name)
        turnAllOk = false
        continue
      }
      parsed = fits.args

      const decision = authorize(tool, parsed, ctx)
      if (!decision.allowed) {
        this.appendToolResult(call.id, call.name, false, `Denied: ${decision.reason}`)
        this.emit({ type: 'tool_end', id: call.id, name: call.name, ok: false, output: `Denied: ${decision.reason}` })
        continue
      }

      const declined = await this.fileRule(call.name, parsed, ctx)
      if (declined) {
        this.appendToolResult(call.id, call.name, false, `Denied: ${declined}`)
        this.emit({ type: 'tool_end', id: call.id, name: call.name, ok: false, output: `Denied: ${declined}` })
        continue
      }

      let output = ''
      let ok = false
      const dedupe = await this.tryDedupeRead(call.name, parsed, call.id)
      if (dedupe) {
        this.savings().dedupedReads += 1
        ok = true
        output = dedupe
      } else {
        try {
          const result2 = await (prefetched.get(call.id) ?? (tool.execute as (a: unknown, c: ToolContext) => Promise<{
            ok: boolean
            output: string
            pauseForUser?: string
            completeClaim?: CompletionClaim
            escalate?: { to: 'task' | 'goal'; objective: string }
            mustBeTrue?: string[]
            images?: string[]
          }>)(parsed, ctx))
          ok = result2.ok
          output = scrubAll(result2.output)
          if (result2.images?.length) shots.push(...result2.images)
          if (result2.pauseForUser) {
            pauseReason = result2.pauseForUser
            if (call.name === 'ask_user') askedQuestion = scrubAll(result2.pauseForUser)
          }
          if (result2.completeClaim) completionClaim = scrubDeep(result2.completeClaim)
          if (result2.escalate) escalation = result2.escalate
          if (result2.mustBeTrue && isWorkIntent(this.intent) && !this.session.completionClaim) {
            this.session.activeRequirements = withPoints(this.session.activeRequirements ?? [], result2.mustBeTrue.map(scrubAll))
            output += `\nThe active requirements are now:\n${this.session.activeRequirements.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
          }
        } catch (err) {
          ok = false
          output = `Tool crashed: ${(err as Error).message}`
        }
      }
      if (ok && !dedupe && call.name === 'read_file' && !output.includes(OUTLINE_MARK) && !output.includes('\n[stopped at line ')) await this.rememberRead(parsed, call.id)
      // Outside text entered the conversation: from now on the chat's guarded steps ask a person (security/untrusted.ts).
      if (tool.mcp || OUTSIDE_TOOLS[call.name]) {
        const detail = call.name === 'web_fetch' && typeof (parsed as { url?: unknown }).url === 'string' ? hostOfUrl((parsed as { url: string }).url) : tool.mcp ? call.name : undefined
        this.markOutside(tool.mcp ? 'mcp' : OUTSIDE_TOOLS[call.name]!, detail || undefined)
      }
      if (ok && !tool.readonly && !NON_MUTATING.has(call.name)) {
        this.mutationEpoch += 1
        invalidateRepoMap(this.session.config.cwd)
      }
      this.auditTool(call.name, tool, parsed, ok, output)
      turnTools.push(call.name)
      if (!ok) turnAllOk = false

      // Loop detection: identical tool call repeated consecutively
      const callSignature = `${call.name}:${call.arguments}`
      if (callSignature === this.lastToolSignature) {
        this.identicalToolStreak += 1
      } else {
        this.lastToolSignature = callSignature
        this.identicalToolStreak = 1
      }
      if (this.options.costSettings && this.identicalToolStreak >= LOOP_HARD_STOP && isWorkIntent(this.intent)) loopStop = call.name
      if (this.identicalToolStreak >= 3) {
        output += `\n[engine] Loop detected: "${call.name}" was called with identical arguments ${this.identicalToolStreak} times in a row. Stop repeating this action. Inspect the result or change strategy.`
      }

      // P0: consecutive-failure limit. Two failures of the same tool in a row
      // means the approach itself is wrong — tell the model to change it
      // instead of burning turns on near-identical retries.
      if (ok) {
        this.toolFailureStreak.delete(call.name)
      } else {
        const streak = (this.toolFailureStreak.get(call.name) ?? 0) + 1
        this.toolFailureStreak.set(call.name, streak)
        if (streak >= 2) {
          output +=
            `\n[engine] This tool has failed ${streak} times in a row. Do NOT retry the same call. ` +
            `Change strategy: inspect the current state (read_file/list_dir/shell dir), ` +
            `verify your paths and quoting, or use a different tool. If the task is blocked, use ask_user.`
        }
      }

      const shaped = this.shapeOutput(call.id, call.name, output)
      output = shaped.text
      this.appendToolResult(call.id, call.name, ok, output, shaped.fullLength)
      this.emit({ type: 'tool_end', id: call.id, name: call.name, ok, output })
      if (ok) anyToolSucceeded = true
    }

    this.lastTurnTools = { tools: turnTools, allOk: turnAllOk }

    // Tool-made images ride in one hidden engine message after the tool results (providers need the results first).
    if (shots.length) this.addMessage({ role: 'user', content: ['[ENGINE] Image(s) from your last tool call:', ...shots.slice(0, 4)].join(String.fromCharCode(10)) })

    // Only genuine progress resets the stall counter: a successful tool or a
    // completed claim. A run of failing calls keeps counting toward the limit.
    if (escalation) {
      this.escalate(escalation.to, escalation.objective)
      await this.save()
      return 'continue'
    }

    if (loopStop) {
      // Every result is already in the transcript, so the conversation stays valid; the user decides what next.
      this.savings().loopStops = (this.savings().loopStops ?? 0) + 1
      const why = `The agent called "${loopStop}" with identical arguments ${this.identicalToolStreak} times in a row and is not making progress. Paused so no more of your limit is spent on the loop — tell it what to do differently, or stop.`
      this.setState('waiting_user', why)
      this.emit({ type: 'waiting', reason: why })
      await this.save()
      return 'stop'
    }

    if (anyToolSucceeded || completionClaim) {
      this.turnsWithoutProgress = 0
      this.session.lastProgressTurn = this.session.usage.turns
    } else if (await this.noteNoProgress()) {
      return 'stop'
    }

    if (completionClaim) {
      const verified = await this.verify(completionClaim)
      this.session.completionClaim = { ...completionClaim, at: new Date().toISOString(), checkedBy: verified.checkedBy }
      const weak = verified.ok ? this.askForProof(completionClaim) : []
      if (weak.length) {
        this.addMessage({
          role: 'user',
          content:
            `[SYSTEM — PROOF]\nThe work may well be done, but VARA's own record does not show it yet:\n${weak.map((w) => `- ${w}`).join('\n')}\n` +
            'For each: what would you see if it were false? Run the smallest check that would show it, plainly, and name exactly that command in proof[].check. ' +
            'If something cannot be checked here, put it in notChecked with the reason: that is an honest answer. Then call `complete` again. You are asked this once.',
        })
        await this.save()
        return 'continue'
      }
      if (verified.ok) {
        this.setState('completed', completionClaim.summary)
        this.emit({ type: 'completed', summary: completionClaim.summary, checkedBy: verified.checkedBy })
        this.emitSessionSummary(completionClaim.summary)
        await this.save()
        return 'stop'
      }
      this.failedClaims += 1
      this.verificationFailedNext = true
      this.emit({ type: 'verification', ok: false, detail: verified.detail })
      this.addMessage({
        role: 'user',
        content: `[SYSTEM — VERIFICATION FAILED]\nThe engine could not accept the completion claim. Fix these, then verify again and only then claim completion:\n${verified.detail.slice(0, 6000)}`,
      })
      if (this.failedClaims >= MAX_FAILED_CLAIMS) {
        this.setState(
          'failed',
          `Completion claimed ${this.failedClaims} times but verification kept failing: ${verified.detail.slice(0, 500)}`,
        )
        await this.save()
        return 'stop'
      }
      return 'continue'
    }

    if (pauseReason) {
      if (askedQuestion && this.depth === 0) {
        // A question is an event of its own, so every client (browser, phone, gateway) can show it and answer.
        this.session.pendingQuestion = { id: randomUUID().slice(0, 8), text: askedQuestion, at: new Date().toISOString() }
        this.emit({ type: 'question', question: this.session.pendingQuestion })
      }
      this.setState('waiting_user', pauseReason)
      this.emit({ type: 'waiting', reason: pauseReason })
      await this.save()
      return 'stop'
    }

    return 'continue'
  }

  /** A full read of a file we already hold, unchanged on disk: answer from context. */
  private async tryDedupeRead(name: string, args: unknown, _callId: string): Promise<string | null> {
    if (name !== 'read_file') return null
    const a = args as { path?: string; offset?: number; limit?: number }
    if (!a?.path || a.offset || a.limit) return null
    const abs = resolvePath(this.session.config.cwd, a.path)
    const prev = this.readCache.get(abs)
    if (!prev) return null
    try {
      const st = await stat(abs)
      if (st.mtimeMs !== prev.mtimeMs) return null
    } catch {
      return null
    }
    // Only if that earlier output is still in the conversation in full.
    const holder = this.session.transcript.find((m) => m.role === 'tool' && m.toolCallId === prev.callId)
    if (!holder || holder.compacted) return null
    return `[unchanged since you read it earlier — the full content is already in this conversation (tool call ${prev.callId.slice(0, 8)}). Use it, or read a slice with offset/limit.]`
  }

  private async rememberRead(args: unknown, callId: string): Promise<void> {
    const a = args as { path?: string; offset?: number; limit?: number }
    if (!a?.path || a.offset || a.limit) return
    const abs = resolvePath(this.session.config.cwd, a.path)
    try {
      this.readCache.set(abs, { mtimeMs: (await stat(abs)).mtimeMs, callId })
    } catch {
      /* not a regular file: nothing to remember */
    }
  }

  /**
   * Run a swarm of sub-agents (see swarm.ts): named roles, a shared task list
   * with dependencies, a cap on concurrency and on model calls / cost, and one
   * merged report. Each agent is an ephemeral session with the parent's mode
   * AND custom-mode policy, the cheaper routed model, and no right to delegate.
   * Their model calls are merged into the parent's ledger so cost stays true.
   */
  /** The user's agents this session can call: kept ones and this chat's own (core/agents.ts). */
  /** Kept agents are the owner's: a guest's own session gets none (their roles are the owner's words), only its chat's. */
  private agents(): ReturnType<typeof allAgents> {
    return allAgents(this.session.participant ? {} : (this.options.swarm?.()?.roles ?? {}), this.session.config.agents)
  }

  private async spawnSubagents(inputs: SwarmTaskInput[]): Promise<string> {
    const base = clampLimits(this.options.swarm?.())
    // The chat's own agents run like kept ones (they never shadow a kept agent or a built-in role).
    const limits = { ...base, roles: { ...(this.session.participant ? {} : base.roles), ...Object.fromEntries(Object.entries(this.agents()).filter(([, a]) => a.scope === 'chat')) } }
    // A question never changes anything, even in a build session: its sub-agents only read, like plan mode's (R16).
    const readOnly = this.session.config.mode === 'plan' || this.intent === 'question'
    const parentMode = readOnly ? 'plan' : this.session.config.mode
    const planned = planSwarm(inputs, limits, { readOnly })
    if (!planned.ok) return `Swarm plan rejected: ${planned.error}`
    const swarm = ++this.swarmCount
    this.swarmCancelled = false
    this.cancelledTasks.clear()
    type Extra = { detail?: string; steps?: number; calls?: number; costUsd?: number | null; report?: string; cancelled?: boolean }
    const view = (t: SwarmTask, status: SwarmStatus, extra: Extra = {}): void =>
      this.emit({ type: 'subagent', id: t.id, title: t.title, status, swarm, kind: t.kind, ...(t.role ? { role: t.role } : {}), ...(t.dependsOn.length ? { dependsOn: t.dependsOn } : {}), ...extra })
    const out = await runSwarm({
      tasks: planned.tasks,
      limits,
      shouldStop: () => (this.swarmCancelled ? 'cancelled by the user' : null),
      onStatus: (t, status, detail, o) =>
        view(t, status, {
          ...(detail ? { detail } : {}),
          ...(o ? { calls: o.modelCalls, costUsd: o.costUsd, report: scrubAll(o.report).slice(0, 2_000) } : {}),
          ...(this.cancelledTasks.has(t.id) ? { cancelled: true } : {}),
        }),
      run: async (task, ctx) => {
        const child = createSession(
          CreateSessionInput.parse({ kind: 'task', mode: parentMode, objective: task.prompt, cwd: this.session.config.cwd, auto: false }),
          DEFAULT_CONFIG,
        )
        if (this.session.config.customMode) child.config.customMode = this.session.config.customMode
        // The owner's bypass reaches the helper too (nothing waits there either). A guest's markers are handed
        // over below too, so a guest's helper gains nothing from the mode (ownerBypass).
        if (this.session.config.permissions === 'bypass') child.config.permissions = 'bypass'
        // A guest's sub-agents are the guest's too: no vault secrets in their shell either (R17).
        if (this.session.participant) child.participant = this.session.participant
        // A chat that read outside text, or works at a guest's level, hands both to its sub-agents: a poisoned
        // page cannot have a helper do what the chat itself would have to ask for (and a helper has nobody to ask).
        if (this.session.taint) child.taint = { ...this.session.taint }
        if (this.session.projectOff) child.projectOff = true
        if (this.session.guestTurn) child.guestTurn = { ...this.session.guestTurn }
        child.config.disabledSkills = this.session.config.disabledSkills
        child.config.disabledMcp = this.session.config.disabledMcp
        // The sub-agent sees the shared plan and what the tasks it waits for found.
        const deps = Object.entries(ctx.deps).map(([id, r]) => `## Report of ${id}\n${r.slice(0, Math.max(600, Math.min(3000, Math.floor(24_000 / Object.keys(ctx.deps).length))))}`).join('\n\n')
        child.config.objective = [task.roleNote, `Team plan (you are ${task.id}):\n${ctx.peers}`, deps, `Your task: ${task.prompt}`].filter(Boolean).join('\n\n')
        child.config.budget = { maxTurns: task.kind === 'work' ? 25 : 12, maxDurationMs: 10 * 60_000, maxModelCalls: Math.min(60, ctx.callsLeft) }
        // The child routes itself (depth 1: research stays cheap, editing sub-agents follow the floor).
        const childModel = this.model || this.session.config.model
        child.config.model = childModel
        let lastTool = ''
        let steps = 0
        const engine = new Engine({
          ...this.options,
          session: child,
          model: childModel,
          ephemeral: true,
          depth: this.depth + 1,
          forceIntent: task.kind === 'explore' ? 'question' : 'task',
          onEvent: (e) => {
            if (e.type === 'tool_start') {
              steps++
              lastTool = e.name
              view(task, 'running', { detail: e.name, steps })
            }
          },
        })
        this.children.push(engine)
        this.childByTask.set(task.id, engine)
        try {
          await engine.run()
        } finally {
          this.children = this.children.filter((c) => c !== engine)
          this.childByTask.delete(task.id)
        }
        // A helper that read outside text marks the chat that asked for it.
        if (child.taint && !this.session.taint) this.markOutside(child.taint.kind, child.taint.detail)
        // Cost: the child's calls belong to this session's bill.
        this.session.modelCalls ??= []
        for (const rec of child.modelCalls ?? []) this.session.modelCalls.push({ ...rec, turn: this.session.usage.turns + 1 })
        this.applyUsageTotals(aggregateModelCalls(this.session.modelCalls))
        this.savings().subagents += 1
        const lastText = [...child.transcript].reverse().find((m) => m.role === 'assistant' && m.content.trim())?.content.trim()
        const cancelled = this.cancelledTasks.has(task.id) || this.swarmCancelled
        // A child that ended paused / stopped / interrupted (a provider error, its budget) did NOT finish its job, whatever text it left.
        const failed = cancelled || ['failed', 'paused', 'stopped', 'interrupted'].includes(child.state) || (child.state !== 'ready' && child.state !== 'completed' && !lastText)
        const own = aggregateModelCalls(child.modelCalls ?? [])
        const report = child.completionClaim?.summary ?? lastText ?? '(the sub-agent produced no report)'
        return {
          report: cancelled ? `CANCELLED by the user.${lastText ? ` What it had so far:\n${report}` : ''}` : failed ? `FAILED (${child.stateReason ?? child.state})\n${report}` : report,
          failed,
          modelCalls: child.usage.modelCalls,
          costUsd: own.costPartial || own.unpricedCalls > 0 ? null : own.costUsd,
        }
      },
    })
    const count = (s: string): number => out.results.filter((r) => r.status === s).length
    this.emit({ type: 'swarm_report', swarm, merged: scrubAll(out.merged).slice(0, 12_000), modelCalls: out.modelCalls, costUsd: out.costUsd, done: count('done'), failed: count('failed'), skipped: count('skipped') })
    return out.merged
  }

  /**
   * Cancel one running sub-agent (`id`) or the whole swarm (no id): running ones are stopped, waiting ones are
   * skipped, and whatever depends on a cancelled task is skipped by the swarm's normal rule. Returns false when
   * nothing was running.
   */
  cancelSubagents(id?: string): boolean {
    if (id) {
      const child = this.childByTask.get(id)
      if (!child) return false
      this.cancelledTasks.add(id)
      child.stop()
      return true
    }
    if (!this.childByTask.size && !this.children.length) return false
    this.swarmCancelled = true
    for (const [tid, child] of this.childByTask) {
      this.cancelledTasks.add(tid)
      child.stop()
    }
    return true
  }

  /* ---------- cost engine v2 (see docs/COST.md) ---------- */

  private routerSettings(): RouterSettings {
    return { ...(this.options.router?.() ?? DEFAULT_ROUTER), eco: this.ecoActive }
  }

  /** The model for one turn, with the reason the user can read. */
  private routeTurn(sessionModel: string): RouteDecision {
    const settings = this.routerSettings()
    const failureStreak = Math.max(0, ...this.toolFailureStreak.values())
    let d = decideRoute({
      settings,
      intent: this.intent,
      depth: this.depth,
      sessionModel,
      legacyCheap: this.routeModel?.('chat') || undefined,
      planMode: this.session.config.mode === 'plan',
      objective: this.session.config.objective,
      freshObjective: this.freshObjective,
      lastTurn: this.lastTurnTools,
      verificationFailed: this.verificationFailedNext,
      failureStreak,
      ...(this.previousTier ? { previousTier: this.previousTier } : {}),
      recentDesired: this.recentDesired,
      subagentKind: this.forceIntent === 'question' ? 'explore' : 'work',
      contextTokens: this.liveContextTokens(),
    })
    // A tier on a provider we cannot reach falls back to the session model, and says so.
    if (d.provider && !this.options.providerFor?.(d.provider)) {
      d = { ...d, model: sessionModel, provider: undefined, reason: `${d.reason} · provider "${d.provider}" is not available — using the session model` } as RouteDecision
    }
    this.previousTier = d.tier
    this.recentDesired = [...this.recentDesired, d.desired].slice(-4)
    const stats = (this.session.routing ??= { calls: { strong: 0, standard: 0, cheap: 0 }, escalations: 0 })
    stats.calls[d.tier] += 1
    if (d.escalated) stats.escalations += 1
    stats.last = { tier: d.tier, model: d.model, phase: d.phase, reason: d.reason }
    this.emit({ type: 'route', tier: d.tier, model: d.model, phase: d.phase, reason: d.reason })
    return d
  }

  /** Tokens the model would have to read fresh: what is not folded into a summary. */
  private liveContextTokens(): number {
    let n = this.session.summary ? estimateTokens(this.session.summary.text) : 0
    for (const m of this.session.transcript) if (!m.summarized) n += messageTokens(m)
    return n
  }

  private providerForDecision(d: RouteDecision): Provider {
    return (d.provider ? this.options.providerFor?.(d.provider) : undefined) ?? this.provider
  }

  /** Soft warnings and the opt-in eco mode, from the shared usage meter. */
  private checkLimits(): void {
    const meter = this.options.meter
    const limits = this.options.limits?.()
    if (!meter || !limits || limits.unit === 'none' || this.depth > 0) {
      this.ecoActive = false
      return
    }
    const st = meter.status(limits)
    const wasEco = this.ecoActive
    this.ecoActive = limits.autoEco && st.percent !== null && st.percent >= limits.ecoAt
    const rank = st.level === 'critical' ? 3 : st.level === 'high' ? 2 : st.level === 'warn' ? 1 : 0
    if ((rank > this.lastLimitLevel || (this.ecoActive && !wasEco)) && st.percent !== null && rank > 0) {
      this.lastLimitLevel = Math.max(rank, this.lastLimitLevel)
      const tail = this.ecoActive
        ? ' Eco mode is on (you opted in): routine turns use a lighter tier, never below your quality floor.'
        : limits.autoEco
          ? ''
          : ' You can turn on auto-eco in Settings to stretch what is left.'
      this.emit({ type: 'usage_limit', percent: Math.round(st.percent), level: st.level === 'ok' || st.level === 'unknown' ? 'warn' : st.level, message: st.message + tail, eco: this.ecoActive })
    }
  }

  /**
   * Keep what a reader needs of a tool result, store the rest where the model
   * can ask for it, and point at an identical earlier result instead of
   * repeating it. Without cost settings (older callers) the v0.4.0 cut applies.
   */
  private shapeOutput(callId: string, name: string, output: string): { text: string; fullLength: number } {
    // Texts that are already cut to size where they are made, and useless with a hole in the middle: every agent's
    // report, and the steps of a skill.
    if (WHOLE_OUTPUT.has(name)) return { text: output, fullLength: output.length }
    // read_file cuts itself, at a line, and says where to read on.
    if (name === 'read_file') return { text: output, fullLength: output.length }
    const fullLength = Math.min(output.length, MAX_TOOL_OUTPUT_CHARS)
    const cs = this.options.costSettings?.()
    if (!cs || cs.compress === false) {
      const text = output.length > MAX_TOOL_OUTPUT_CHARS ? output.slice(0, MAX_TOOL_OUTPUT_CHARS) + '\n…[output truncated]' : output
      return { text, fullLength }
    }
    const cap = Math.floor(cs.toolOutputChars * (this.ecoActive ? 0.6 : 1))
    const c = compressToolOutput(output, cap, callId)
    let text = c.text
    if (c.compressed) {
      this.outputStore.put(callId, output)
      this.savings().compressedChars = (this.savings().compressedChars ?? 0) + c.omittedChars
    } else if (text.length >= 400 && name !== 'tool_output') {
      const key = `${name}:${contentHash(text)}`
      const prev = this.outputHashes.get(key)
      const alive = prev ? this.session.transcript.find((m) => m.toolCallId === prev && !m.compacted && !m.summarized) : undefined
      if (prev && alive) {
        text = `[identical to the output of tool call ${prev.slice(0, 8)} earlier in this conversation — nothing changed]`
        this.savings().dedupedOutputs = (this.savings().dedupedOutputs ?? 0) + 1
      } else this.outputHashes.set(key, callId)
    }
    return { text, fullLength }
  }

  /** R4: start the independent read-only calls of one turn together. Same checks as the sequential path. */
  private async prefetchReads(
    calls: Array<{ id: string; name: string; arguments: string }>,
    extra: Tool<never>[],
    allowed: Set<string>,
    ctx: ToolContext,
  ): Promise<Map<string, Promise<ToolResult>>> {
    const out = new Map<string, Promise<ToolResult>>()
    const todo: Array<{ id: string; tool: Tool<never>; args: unknown }> = []
    for (const c of calls) {
      if (!c.id || !PARALLEL_SAFE.has(c.name)) continue
      const tool = findTool(c.name, extra)
      if (!tool || !tool.readonly) continue
      if (!allowed.has(c.name) && !isWorkIntent(this.intent)) continue
      let args: unknown
      try {
        args = JSON.parse(c.arguments || '{}')
      } catch {
        continue
      }
      const fits = fitArgs(tool, args)
      if (!fits.ok) continue
      args = fits.args
      if (!authorize(tool, args, ctx).allowed) continue
      if (await this.tryDedupeRead(c.name, args, c.id)) continue
      todo.push({ id: c.id, tool, args })
    }
    if (todo.length < 2) return out
    for (const t of todo) {
      out.set(
        t.id,
        (t.tool.execute as (a: unknown, c: ToolContext) => Promise<ToolResult>)(t.args, ctx).catch((err: unknown) => ({ ok: false, output: `Tool crashed: ${(err as Error).message}` })),
      )
    }
    return out
  }

  /** R5: fold old turns into one cheap-model summary (only when a cheaper model exists). */
  /**
   * Fold the older conversation into a summary NOW, with the session's own model when no cheaper one is set up.
   * Used by `/compact [focus]` and by auto-compact; the cost engine's quiet summaries go through the same path.
   */
  async compactNow(focus?: string, auto = false): Promise<{ folded: number; savedTokens: number } | null> {
    this.compactFocus = focus?.trim() || undefined
    try {
      const before = this.session.summary?.foldedTokens ?? 0
      const beforeMsgs = this.session.summary?.foldedMessages ?? 0
      await this.maybeSummarise({ force: true, auto })
      const s = this.session.summary
      if (!s || (s.foldedMessages === beforeMsgs && s.foldedTokens === before)) return null
      return { folded: s.foldedMessages, savedTokens: Math.max(0, s.foldedTokens - before) }
    } finally {
      this.compactFocus = undefined
    }
  }

  /** Auto-compact: when the history nears the window, fold it before the provider has to refuse the request. */
  private async autoCompact(): Promise<void> {
    const cs = this.contextLimits()
    if (cs.autoCompact === false || this.depth > 0 || this.ephemeral) return
    const budget = contextStatus(this.session, cs).requestBudgetTokens
    let total = 0
    for (const m of this.session.transcript) if (!m.summarized) total += messageTokens(m)
    if (total < budget * (cs.autoCompactAt ?? 0.8)) return
    const r = await this.compactNow(undefined, true)
    if (r) this.emit({ type: 'compacted', folded: r.folded, savedTokens: r.savedTokens, auto: true })
  }

  private compactFocus: string | undefined

  private async maybeSummarise(opts: { force?: boolean; auto?: boolean } = {}): Promise<void> {
    const cs = this.options.costSettings?.()
    if (!opts.force && (!cs?.summarize || this.depth > 0 || this.ephemeral)) return
    const sessionModel = this.model ?? this.session.config.model ?? ''
    const d = decideRoute({
      settings: this.routerSettings(),
      intent: this.intent,
      depth: 0,
      sessionModel,
      legacyCheap: this.routeModel?.('chat') || undefined,
      planMode: false,
      objective: '',
      freshObjective: false,
      lastTurn: null,
      verificationFailed: false,
      failureStreak: 0,
      purpose: 'summary',
    })
    const provider = d.provider ? this.options.providerFor?.(d.provider) : this.provider
    if (!opts.force && (!provider || (d.model === sessionModel && !d.provider))) return // no cheaper model: compaction does the job
    const useProvider = provider ?? this.provider
    const budget = contextStatus(this.session, this.contextLimits()).requestBudgetTokens
    const msgs = this.session.transcript
    const plan = planSummary(msgs, opts.force ? { keepRecent: 6, minTokens: 1 } : { keepRecent: KEEP_RECENT_MESSAGES, minTokens: Math.min(Math.max(12_000, Math.floor(budget * 0.4)), 60_000) })
    if (!plan) return
    const previous = this.session.summary?.text
    let text = ''
    let usage: NormalizedUsage | undefined
    this.abort = new AbortController()
    try {
      for await (const ev of useProvider.chat({
        system: SUMMARY_SYSTEM,
        messages: [{ role: 'user', content: renderForSummary(msgs, plan, previous) + (this.compactFocus ? `

The user asked to keep special attention on: ${this.compactFocus.slice(0, 300)}` : '') }],
        tools: [],
        model: d.model,
        maxTokens: 900,
        signal: this.abort.signal,
      })) {
        if (ev.type === 'text') text += ev.delta
        else if (ev.type === 'done') usage = ev.usage
        else if (ev.type === 'error') return // keep compaction as the fallback
      }
    } catch {
      return
    }
    this.session.usage.modelCalls += 1
    this.lastModelUsed = d.model
    this.currentProvider = useProvider
    this.recordModelCall(usage, 'summary of older turns', { tier: d.tier, phase: 'summarise', overhead: true })
    const summary = scrubAll(text).trim()
    if (!summary) return
    for (let i = plan.from; i < plan.to; i++) msgs[i]!.summarized = true
    this.session.summary = { text: summary.slice(0, 4_000), upTo: plan.to, at: new Date().toISOString(), foldedMessages: plan.to - plan.from, foldedTokens: plan.tokens }
    this.savings().summarizedTokens = (this.savings().summarizedTokens ?? 0) + Math.max(0, plan.tokens - estimateTokens(summary))
    this.emit({ type: 'route', tier: d.tier, model: d.model, phase: 'summarise', reason: d.reason })
  }

  private appendToolResult(callId: string, name: string, ok: boolean, output: string, fullLength?: number): void {
    this.addMessage({ role: 'tool', content: `[${ok ? 'OK' : 'FAIL'}] ${output}`, toolCallId: callId, toolName: name, ...(fullLength !== undefined ? { fullLength: fullLength + 5 } : {}) })
  }

  private proofAsked = false

  /**
   * Work that changed files and is claimed with less than the record shows: asked for once, never twice, and never when
   * the agent offered no proof at all (a script, an older client) or there is nothing on disk to prove.
   */
  private askForProof(claim: CompletionClaim): string[] {
    if (this.proofAsked || this.depth > 0 || !claim.proof?.length) return []
    const s = this.session
    if (!s.transcript.some((m) => m.toolCalls?.some((c) => FILE_TOOLS.has(c.name))) && !s.evidence.some((e) => e.kind === 'files_changed')) return []
    const weak = weakPoints(proofOf({ ...s, completionClaim: { ...claim, at: '', checkedBy: s.completionClaim?.checkedBy ?? null }, state: 'completed' }))
    if (weak.length) this.proofAsked = true
    return weak
  }

  /**
   * Independent verification. The engine — not the model — gathers the evidence:
   * changed files, git state, and the configured verification command's exit code.
   */
  private async verify(claim: CompletionClaim): Promise<{ ok: boolean; detail: string; checkedBy: string | null }> {
    const ctx = this.toolContext()
    const details: string[] = []
    let ok = true

    // 1) Requirement coverage: every active requirement (original acceptance
    //    conditions + applied follow-ups) must be explicitly accounted for.
    const requirements = this.session.activeRequirements ?? this.session.config.acceptance
    if (!requirements.length) {
      // 0/0 is NOT success: an empty requirement list means the engine has
      // nothing to hold the claim against, so the claim must be rejected.
      ok = false
      details.push(
        'No active requirements are recorded, so this completion cannot be accepted. ' +
          'This is a recording problem, not a pass: report it via ask_user instead of claiming success.',
      )
    } else {
      const claimed = new Set((claim.verifiedRequirements ?? []).map((s) => s.trim()))
      const missing: string[] = []
      requirements.forEach((requirement, i) => {
        if (!claimed.has(String(i + 1))) missing.push(`${i + 1}. ${requirement.slice(0, 200)}`)
      })
      if (missing.length) {
        ok = false
        details.push(
          `The completion claim does not cover ${missing.length} active requirement(s):\n` +
            missing.map((m) => `  - ${m}`).join('\n') +
            `\nEither finish that work and re-claim with every requirement number in verifiedRequirements, ` +
            `or ask the user to drop the requirement.`,
        )
      }
    }

    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const run = promisify(execFile)

    try {
      const { stdout } = await run('git', ['status', '--porcelain'], { cwd: ctx.cwd, windowsHide: true })
      this.recordEvidence({
        at: new Date().toISOString(),
        kind: 'git_status',
        ok: true,
        output: stdout.trim() || 'clean tree',
      })
      if (!stdout.trim()) {
        details.push('Note: the git working tree is clean — either nothing changed here or changes were committed.')
      }
    } catch {
      this.recordEvidence({ at: new Date().toISOString(), kind: 'git_status', ok: false, output: 'not a git repository' })
      details.push('Note: the working directory is not a git repository, so file-change evidence is limited.')
    }

    const verifyCommand = this.session.config.verifyCommand
    if (verifyCommand) {
      // Nothing that can change files succeeded since the last run of this very command: its result still holds.
      const reuse = this.options.costSettings && this.lastVerify && this.lastVerify.epoch === this.mutationEpoch && this.lastVerify.command === verifyCommand
      const run2 = reuse ? this.lastVerify!.run : await runVerificationCommand(verifyCommand, ctx.cwd, this.env)
      if (reuse) this.savings().skippedVerifications = (this.savings().skippedVerifications ?? 0) + 1
      else this.lastVerify = { epoch: this.mutationEpoch, command: verifyCommand, run: { exitCode: run2.exitCode, output: run2.output } }
      this.recordEvidence({
        at: new Date().toISOString(),
        kind: 'command',
        command: verifyCommand,
        exitCode: run2.exitCode ?? -1,
        ok: run2.exitCode === 0,
        output: (reuse ? '(unchanged since the previous run — result reused, command not re-run) ' : '') + run2.output.slice(-6000),
      })
      if (run2.exitCode !== 0) {
        ok = false
        details.push(`Verification command \`${verifyCommand}\` exited with ${run2.exitCode}:\n${run2.output.slice(-3000)}`)
      }
    } else {
      this.recordEvidence({
        at: new Date().toISOString(),
        kind: 'note',
        ok: true,
        output: 'No verification command configured for this session; automated checks skipped.',
      })
      details.push('No verification command configured — acceptance relies on the model-reported checks below.')
    }

    // 3) The agent's own checks that passed before its last change: run them again here, on the final files. Only what
    //    ran before in this session and needs nobody's yes under the rules in force now: whoever is asked answers no.
    if (ok) {
      const no = async (): Promise<{ approved: false }> => ({ approved: false })
      const quiet = { ...ctx, approve: no, approveCommand: no, approvePrivate: no }
      for (const command of staleChecks(this.session, claim)) {
        if ((await approveShellCommand(command, ctx.cwd, quiet)).denied) continue
        const again = await runVerificationCommand(command, ctx.cwd, ctx.env ?? this.env, 180_000)
        this.recordEvidence({ at: new Date().toISOString(), kind: 'command', command, exitCode: again.exitCode ?? -1, ok: again.exitCode === 0, output: '(run again by VARA on the final files)\n' + again.output.slice(-6000) })
        if (again.exitCode !== 0) {
          ok = false
          details.push(`\`${command}\` passed earlier, but files changed after it, and now it exits with ${again.exitCode}:\n${again.output.slice(-3000)}`)
        }
      }
    }

    const requirementTexts = this.session.activeRequirements?.length
      ? this.session.activeRequirements
      : this.session.config.acceptance
    const acceptanceNote = requirementTexts.length
      ? `Active requirements:\n${requirementTexts.map((c, i) => `${i + 1}. ${c}`).join('\n')}`
      : ''
    const detail = [ok ? 'Automated checks passed.' : 'Automated checks FAILED.', ...details, acceptanceNote]
      .filter(Boolean)
      .join('\n\n')

    this.recordEvidence({
      at: new Date().toISOString(),
      kind: 'verification',
      ok,
      output: `Model's verification report: ${claim.verificationPlan.slice(0, 2000)}\n\nEngine detail:\n${detail.slice(0, 3000)}`,
    })

    if (ok) this.emit({ type: 'verification', ok: true, detail })
    return { ok, detail, checkedBy: verifyCommand && ok ? verifyCommand : null }
  }

  /**
   * Append one auditable per-call record to the ledger, re-derive the session
   * totals from the whole ledger, and emit the record for live display.
   *
   * `usage === undefined` means "the call happened but the endpoint reported
   * nothing" — every token field stays `null` (UNKNOWN), never 0. Cost is
   * computed only from the model registry's explicit pricing; otherwise it is
   * null with a note explaining why.
   */
  private recordModelCall(usage: NormalizedUsage | undefined, note?: string, meta?: { tier?: Tier; phase?: string; overhead?: boolean }): void {
    const normalized = usage ?? emptyUsage('provider')
    const model = this.lastModelUsed || (this.model ?? this.session.config.model ?? 'unknown')
    const cost = computeCost(normalized, null, model, this.currentProvider.id)
    const notes = [note, cost.reason].filter((n): n is string => Boolean(n))
    this.session.modelCalls ??= []
    // Defense in depth: cost notes can carry provider error text — scrub them
    // with the same pipeline as transcripts before anything is persisted.
    const record: ModelCallRecord = {
      at: new Date().toISOString(),
      model,
      providerId: this.currentProvider.id,
      turn: this.session.usage.turns + 1,
      inputTokens: normalized.inputTokens,
      outputTokens: normalized.outputTokens,
      cachedInputTokens: normalized.cachedInputTokens,
      cacheWriteTokens: normalized.cacheWriteTokens,
      usageSource: normalized.source,
      costUsd: cost.totalUsd,
      costPartial: cost.partial,
      costNote: notes.length ? scrubAll(notes.join(' — ')).slice(0, 500) : undefined,
      ...(meta?.tier ? { tier: meta.tier } : {}),
      ...(meta?.phase ? { phase: meta.phase } : {}),
    }
    // The savings baseline: what a plain loop would have sent for the same conversation.
    const baseIn = meta?.overhead ? 0 : naiveInputTokens(this.session, this.lastOverheadChars)
    record.baselineInputTokens = baseIn
    this.session.modelCalls.push(record)
    if (this.options.meter) {
      const baseModel = this.model ?? this.session.config.model ?? model
      const rec = recordFromCall(this.session.id, record, baseModel, baseIn)
      if (meta?.overhead) {
        rec.baseUsd = 0
        rec.ovh = true
      }
      this.options.meter.add(rec)
    }
    this.applyUsageTotals(aggregateModelCalls(this.session.modelCalls))
    this.emit({ type: 'model_usage', record })
  }

  /** Totals are always DERIVED from the ledger — never incremented in place. */
  private applyUsageTotals(totals: AggregatedUsage): void {
    const usage = this.session.usage
    usage.inputTokens = totals.inputTokens
    usage.outputTokens = totals.outputTokens
    usage.cachedInputTokens = totals.cachedInputTokens
    usage.cacheWriteTokens = totals.cacheWriteTokens
    usage.costUsd = totals.costUsd
    usage.costPartial = totals.costPartial
    usage.unpricedCalls = totals.unpricedCalls
  }

  /** Emit a final, self-contained report so the user always sees what ended and why. */
  private emitSessionSummary(summary: string): void {
    const claim = this.session.completionClaim
    const covered = new Set((claim?.verifiedRequirements ?? []).map((s) => s.trim()))
    const texts = this.session.activeRequirements?.length
      ? this.session.activeRequirements
      : this.session.config.acceptance.length
        ? this.session.config.acceptance
        : [wholeObjective(this.session.config.objective)]
    const requirements = texts.map((text, i) => ({
      id: String(i + 1),
      text,
      verified: claim ? covered.has(String(i + 1)) : false,
    }))
    this.emit({
      type: 'session_summary',
      summary,
      requirements,
      evidence: this.session.evidence,
      turns: this.session.usage.turns,
      toolCalls: this.session.usage.toolCalls,
      elapsedMs: Date.now() - new Date(this.session.usage.startedAt).getTime(),
      costUsd: this.session.usage.costUsd,
      costPartial: this.session.usage.costPartial || this.session.usage.unpricedCalls > 0,
      ...(this.session.state === 'completed' ? { checkedBy: claim?.checkedBy ?? null } : {}),
    })
  }
}
