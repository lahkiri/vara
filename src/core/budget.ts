import type { Budget, Session } from './types.js'

/**
 * Work budgets (turns, minutes, model calls) as the person set them: a number, or 0 for "no limit".
 * The 0 stays 0 in the config and in saved sessions (Infinity would turn into null in JSON, and
 * `turns >= null` is true); it becomes Infinity only here, at the point of use.
 *
 * A budget bounds ONE run of work — from the message that started it until it pauses, stops or
 * completes — not the whole life of a session. Otherwise a long conversation that does a little
 * work now and then would hit "Budget exhausted" on a fresh request, and "continue" would pause
 * again at once.
 */

export const limitOf = (n: number | undefined): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : Infinity)

export const isUnlimited = (b: Budget): boolean => limitOf(b.maxTurns) === Infinity && limitOf(b.maxModelCalls) === Infinity && limitOf(b.maxDurationMs) === Infinity

/** Turns and model calls spent since this run began. Sessions saved before runs were counted: the whole session. */
export function runUsage(s: Session): { turns: number; modelCalls: number } {
  return {
    turns: Math.max(0, s.usage.turns - (s.usage.runStartTurns ?? 0)),
    modelCalls: Math.max(0, s.usage.modelCalls - (s.usage.runStartModelCalls ?? 0)),
  }
}

/** The largest share of any budget used so far in this run (0 when every budget is off). */
export function budgetShare(s: Session, elapsedMs: number): number {
  const b = s.config.budget
  const u = runUsage(s)
  return Math.max(u.turns / limitOf(b.maxTurns), elapsedMs / limitOf(b.maxDurationMs), u.modelCalls / limitOf(b.maxModelCalls))
}

/** Why this run must stop now, or null. */
export function budgetSpent(s: Session, elapsedMs: number): string | null {
  const b = s.config.budget
  const u = runUsage(s)
  if (u.turns >= limitOf(b.maxTurns)) return `Budget exhausted: reached ${b.maxTurns} turns.`
  if (elapsedMs >= limitOf(b.maxDurationMs)) return `Budget exhausted: reached ${Math.round(b.maxDurationMs / 60_000)} minutes.`
  if (u.modelCalls >= limitOf(b.maxModelCalls)) return `Budget exhausted: reached ${b.maxModelCalls} model calls.`
  return null
}

/** "7/60", or "7" when there is no limit. */
export const ofLimit = (used: number, max: number): string => (limitOf(max) === Infinity ? String(used) : `${used}/${max}`)

/** Only the model-call limit (a conversation's reply has no turn or time limit, but never unbounded calls). */
export function callsSpent(s: Session): string | null {
  const b = s.config.budget
  return runUsage(s).modelCalls >= limitOf(b.maxModelCalls) ? `Budget exhausted: reached ${b.maxModelCalls} model calls.` : null
}
