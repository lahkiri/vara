import type { ApprovalDecision, PendingApproval } from './types'

/** A waiting time as a counter: 0:07, 12:34, 1:02:03. Latin digits in both languages, like the rest of the UI. */
export function formatWait(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`
}

/** The decision the card starts with: this action only, the exact rule the host proposed. */
export function defaultDecision(r: PendingApproval): ApprovalDecision {
  return {
    scope: 'action',
    duration: 'once',
    ruleKind: r.rule?.kind ?? 'exact',
    rulePattern: r.rule?.pattern ?? r.detail.slice(0, 500),
  }
}

/** Does the chosen rule cover the action as it would run (edited text included)? Mirrors the host's check. */
export function ruleCovers(r: PendingApproval, d: ApprovalDecision): boolean {
  if (d.scope === 'action') return true
  if (d.ruleKind === 'action') return true
  const pattern = d.rulePattern.trim()
  if (!pattern) return false
  if (d.ruleKind === 'prefix' && pattern.length < 3) return false
  const value = d.editedDetail !== undefined && r.editable ? d.editedDetail : (r.rule?.pattern ?? r.detail)
  if (d.ruleKind === 'exact') return pattern === value
  if (!value.startsWith(pattern)) return false
  const next = value[pattern.length]
  return next === undefined || /[\s;&|]/.test(next)
}
