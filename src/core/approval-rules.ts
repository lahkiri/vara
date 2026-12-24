import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { scrubAll } from '../security/redact.js'
import type { ApprovalDecision, ApprovalDuration, ApprovalRequest, ApprovalRule, ApprovalRuleKind, ApprovalScope } from './types.js'

/**
 * Remembered approval choices: the scope/duration/rule a person picked on an approval card.
 *
 * - scope `session`: kept on the session itself, ends with the chat;
 * - scope `folder` / `all`: kept in `approval-rules.json` in VARA_HOME (0600, like trusted-projects.json);
 * - duration `hour` / `day` expire on their own, `always` lasts until forgotten;
 * - a matching deny beats a matching allow, whatever the scope: a remembered "no" is never overridden silently;
 * - human-only approvals (private files, sending out after outside text, trusting a folder) never reach this
 *   module: outside bypass the engine asks every time and saves nothing (the owner's bypass answers yes itself).
 *
 * A rule remembers exactly what the person saw. A `prefix` rule covers more arguments, never a second command
 * (`git reset --hard` does not cover `git reset --hard; sudo …`). A value that was cut (over 500 characters) or
 * held a secret is not whole (`wholeValue`): two different actions would look the same, so an exact or prefix
 * allow neither remembers nor covers it. A deny still applies: over-matching a "no" is safe.
 */

export const APPROVAL_SCOPES: readonly ApprovalScope[] = ['action', 'session', 'folder', 'all']
export const APPROVAL_DURATIONS: readonly ApprovalDuration[] = ['once', 'hour', 'day', 'always']
export const APPROVAL_RULE_KINDS: readonly ApprovalRuleKind[] = ['exact', 'prefix', 'action']

const DURATION_MS: Record<Exclude<ApprovalDuration, 'once' | 'always'>, number> = {
  hour: 60 * 60_000,
  day: 24 * 60 * 60_000,
}

const storeFile = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'approval-rules.json')

export function folderKey(cwd: string): string {
  try {
    return realpathSync(cwd)
  } catch {
    return resolve(cwd)
  }
}

function isRule(v: unknown): v is ApprovalRule {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return (
    typeof r['id'] === 'string' &&
    typeof r['action'] === 'string' &&
    (r['effect'] === 'allow' || r['effect'] === 'deny') &&
    (r['scope'] === 'folder' || r['scope'] === 'all') &&
    APPROVAL_RULE_KINDS.includes(r['kind'] as ApprovalRuleKind) &&
    typeof r['pattern'] === 'string' &&
    typeof r['createdAt'] === 'string'
  )
}

function load(): ApprovalRule[] {
  try {
    const raw = JSON.parse(readFileSync(storeFile(), 'utf8')) as unknown
    return Array.isArray(raw) ? raw.filter(isRule) : []
  } catch {
    return []
  }
}

function save(rules: ApprovalRule[]): void {
  const file = storeFile()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(rules, null, 2), { mode: 0o600 })
  renameSync(tmp, file)
}

const alive = (r: ApprovalRule, now: number): boolean => !r.expiresAt || Date.parse(r.expiresAt) > now

/** The most text a rule remembers and compares. */
export const RULE_VALUE_MAX = 500

/** Whether a rule can stand for this text: short enough to compare in full, and holding no secret that is stored scrubbed. */
export const wholeValue = (raw: string): boolean => raw.length <= RULE_VALUE_MAX && scrubAll(raw) === raw

/** Anything after a prefix that starts another command, substitutes one, or redirects: not "the same command with more arguments". */
const MORE_THAN_ARGUMENTS = /[;&|<>`\r\n]|\$\(/

/** Does this rule cover a request of `action` whose match value is `value`? */
export function ruleMatches(rule: Pick<ApprovalRule, 'action' | 'kind' | 'pattern' | 'to' | 'effect'> | Pick<ApprovalRule, 'action' | 'kind' | 'pattern'>, action: string, value: string, to?: string): boolean {
  if (rule.action !== action) return false
  // A yes to one place is no yes to another. A request that names a place is not answered by a rule that names none.
  const place = 'to' in rule ? rule.to : undefined
  if (place !== to && !('effect' in rule && rule.effect === 'deny' && place === undefined)) return false
  if (rule.kind === 'action') return true
  if (rule.kind === 'exact') return rule.pattern === value
  // Prefix: the pattern, then a word boundary, so `npm test` does not cover `npm testify` — and only arguments
  // after it, so it does not cover `npm test; rm -rf src` either.
  if (!value.startsWith(rule.pattern)) return false
  const rest = value.slice(rule.pattern.length)
  return rest === '' || (/^\s/.test(rest) && !MORE_THAN_ARGUMENTS.test(rest))
}

/**
 * The remembered choice that covers this request, or null. Session rules are passed in; folder/all rules are
 * read from disk. Expired rules are pruned from the file when found. Deny beats allow.
 */
export function matchApprovalRule(
  sessionRules: ApprovalRule[] | undefined,
  cwd: string,
  action: string,
  value: string,
  now = Date.now(),
  /** False when `value` is cut or scrubbed: only a rule for the whole action, or a deny, may answer. */
  whole = true,
  to?: string,
): ApprovalRule | null {
  const folder = folderKey(cwd)
  const stored = load()
  const liveStored = stored.filter((r) => alive(r, now))
  if (liveStored.length !== stored.length) {
    try {
      save(liveStored)
    } catch {
      /* pruning is housekeeping; a read-only home must not break the run */
    }
  }
  const candidates = [
    ...(sessionRules ?? []).filter((r) => r.scope === 'session' && alive(r, now)),
    ...liveStored.filter((r) => r.scope === 'all' || (r.scope === 'folder' && r.folder === folder)),
  ].filter((r) => ruleMatches(r, action, value, to) && (whole || r.kind === 'action' || r.effect === 'deny'))
  return candidates.find((r) => r.effect === 'deny') ?? candidates[0] ?? null
}

/** Build the rule a decision asks to remember, or null for scope `action` (nothing remembered). */
export function ruleFromDecision(
  decision: ApprovalDecision,
  req: Pick<ApprovalRequest, 'action' | 'folder' | 'to'>,
  approved: boolean,
  by: string | undefined,
  now = new Date(),
): ApprovalRule | null {
  if (decision.scope === 'action' || decision.duration === 'once') return null
  const expiresAt =
    decision.duration === 'always' ? undefined : new Date(now.getTime() + DURATION_MS[decision.duration]).toISOString()
  return {
    id: randomUUID().slice(0, 8),
    action: req.action,
    effect: approved ? 'allow' : 'deny',
    scope: decision.scope,
    duration: decision.duration,
    kind: decision.ruleKind,
    pattern: scrubAll(decision.ruleKind === 'action' ? req.action : decision.rulePattern).slice(0, 500),
    ...(req.to ? { to: req.to } : {}),
    ...(decision.scope === 'folder' && req.folder ? { folder: folderKey(req.folder) } : {}),
    createdAt: now.toISOString(),
    ...(expiresAt ? { expiresAt } : {}),
    ...(by ? { by } : {}),
  }
}

/** Remember a folder/all rule on disk. Session rules are kept by the caller on the session. */
export function rememberApprovalRule(rule: ApprovalRule): void {
  if (rule.scope === 'session') return
  const now = Date.now()
  const rules = load().filter(
    (r) =>
      alive(r, now) &&
      !(r.action === rule.action && r.scope === rule.scope && r.folder === rule.folder && r.kind === rule.kind && r.pattern === rule.pattern && r.to === rule.to),
  )
  rules.push(rule)
  save(rules.slice(-200))
}

/** Every folder/all rule still in force (for settings screens and tests). */
export function approvalRules(now = Date.now()): ApprovalRule[] {
  return load().filter((r) => alive(r, now))
}

/** Forget one folder/all rule by id. False when there was no such rule. */
export function forgetApprovalRule(id: string): boolean {
  const rules = load()
  const kept = rules.filter((r) => r.id !== id)
  if (kept.length === rules.length) return false
  save(kept)
  return true
}

/**
 * Why this decision cannot be taken for this request, or null when it can. The host checks before resolving,
 * so a bad card answer is a 400 the person sees, not a silently different approval.
 */
export function validateApprovalDecision(req: ApprovalRequest, d: ApprovalDecision): string | null {
  if (!APPROVAL_SCOPES.includes(d.scope)) return 'scope must be action, session, folder or all'
  if (!APPROVAL_DURATIONS.includes(d.duration)) return 'duration must be once, hour, day or always'
  if (!APPROVAL_RULE_KINDS.includes(d.ruleKind)) return 'ruleKind must be exact, prefix or action'
  if (req.alwaysAsk && d.scope !== 'action') return 'this approval must be answered every time; it cannot be remembered'
  if (d.scope === 'action' && d.duration !== 'once') return 'a one-time answer has no duration; choose a wider scope to remember it'
  if (d.scope !== 'action' && d.duration === 'once') return 'choose how long the remembered choice lasts'
  if (d.editedDetail !== undefined) {
    if (!req.editable) return 'this action cannot be edited before approving'
    if (!d.editedDetail.trim()) return 'the edited action is empty'
    if (d.editedDetail.length > 20_000) return 'the edited action is too long'
  }
  if (d.scope !== 'action') {
    const pattern = d.ruleKind === 'action' ? req.action : (d.rulePattern ?? '').trim()
    if (!pattern) return 'the rule pattern is empty'
    if (pattern.length > 500) return 'the rule pattern is too long'
    if (d.ruleKind === 'prefix' && pattern.length < 3) return 'a prefix rule needs at least 3 characters'
    // The rule must cover the thing being approved now (as edited), or the card would remember something else.
    const value = d.editedDetail !== undefined && req.editable ? d.editedDetail : req.rule.pattern
    const whole = d.editedDetail !== undefined && req.editable ? wholeValue(d.editedDetail) : !req.rule.partial
    if (d.ruleKind !== 'action' && !whole) return 'this action is too long, or holds a secret, to be remembered word for word; allow it once'
    const probe: Pick<ApprovalRule, 'action' | 'kind' | 'pattern'> = { action: req.action, kind: d.ruleKind, pattern }
    if (!ruleMatches(probe, req.action, value)) return 'the rule does not match this action'
  }
  return null
}

/** The decision a plain yes/no means (terminal, gateways, older clients): this action only, nothing remembered. */
export function onceDecision(req: Pick<ApprovalRequest, 'rule'>): ApprovalDecision {
  return { scope: 'action', duration: 'once', ruleKind: req.rule.kind, rulePattern: req.rule.pattern }
}
