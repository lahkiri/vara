import type { Session } from './types.js'
import { FILE_TOOLS } from './proof-tools.js'

/**
 * The proof, point by point: what must be true, what changed for it, and how it was checked. The agent says which
 * command checks which point; whether that command really ran, passed, and ran on the final files is VARA's own
 * record, never the agent's word. A point is proven only by that record.
 */
export type CheckState =
  /** The command ran here, passed, and nothing changed since. */
  | 'passed'
  /** It passed, but files changed after it. */
  | 'before-last-change'
  | 'failed'
  /** The agent names a command VARA has no record of. */
  | 'not-run'
  /** Only the agent's own report. */
  | 'reported'

export interface ProofPoint {
  n: number
  text: string
  /** The agent claimed it at the end. */
  claimed: boolean
  proven: boolean
  files: string[]
  check?: { state: CheckState; command?: string; at?: string; /** The same command failed before the files were changed, and passes now. */ failedBefore?: true }
}

export interface Proof {
  points: ProofPoint[]
  proven: number
  total: number
  notChecked: string[]
  outside: Array<{ what: string; files: string[] }>
  example?: { title: string; before: string; after: string }
}

/** The one requirement a session starts with when nobody listed any: the request itself. */
const WHOLE = 'The stated objective is achieved and verified: '
export const wholeObjective = (objective: string): string => WHOLE + objective
/** A requirement as a person reads it, without the engine's own words around it. */
export const pointText = (r: string): string => r.replace(WHOLE, '').replace(/^\[follow-up \w+\]\s*/, '')

/**
 * The agent says what must be true at the end, in points a person can read and VARA can check one by one. They take
 * the place of the single "the objective is met" requirement; what the user listed or asked for later is never
 * touched, and a point once stated can only be joined by others, not dropped.
 */
export function withPoints(requirements: string[], points: string[]): string[] {
  const key = (x: string): string => pointText(x).trim().toLowerCase()
  const kept = requirements.filter((r) => !r.startsWith(WHOLE))
  const fresh = points.map((p) => p.trim().replace(/\s+/g, ' ')).filter((p, i, all) => p && all.findIndex((x) => key(x) === key(p)) === i && !kept.some((r) => key(r) === key(p)))
  // The points come first: they are about the request itself; follow-ups came after it.
  const at = kept.findIndex((r) => /^\[follow-up /.test(r))
  const next = at < 0 ? [...kept, ...fresh] : [...kept.slice(0, at), ...fresh, ...kept.slice(at)]
  return next.length && next.length <= 24 ? next : requirements
}

interface Run { command: string; ok: boolean; at: string }

const same = (s: string): string => s.trim().replace(/\s+/g, ' ')

/** Commands that really ran, and when files last changed, read from the transcript and the evidence. */
export function runsOf(s: Pick<Session, 'transcript' | 'evidence'>): { runs: Run[]; firstChange?: string; lastChange?: string } {
  const results = new Map<string, { ok: boolean; at: string }>()
  for (const m of s.transcript) if (m.role === 'tool' && m.toolCallId) results.set(m.toolCallId, { ok: m.content.startsWith('[OK]'), at: m.at })
  const runs: Run[] = []
  let firstChange: string | undefined
  let lastChange: string | undefined
  for (const m of s.transcript) {
    for (const c of m.toolCalls ?? []) {
      const r = results.get(c.id)
      if (!r) continue
      if (FILE_TOOLS.has(c.name) && r.ok) ((firstChange ??= r.at), (lastChange = r.at))
      if (c.name !== 'shell') continue
      try {
        const command = (JSON.parse(c.arguments) as { command?: unknown }).command
        if (typeof command === 'string') runs.push({ command: same(command), ok: r.ok, at: r.at })
      } catch {
        /* unreadable arguments prove nothing */
      }
    }
  }
  for (const e of s.evidence) if (e.kind === 'command' && e.command) runs.push({ command: same(e.command), ok: e.ok, at: e.at })
  runs.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return { runs, ...(firstChange ? { firstChange } : {}), ...(lastChange ? { lastChange } : {}) }
}

export function proofOf(s: Pick<Session, 'transcript' | 'evidence' | 'activeRequirements' | 'completionClaim' | 'state'>): Proof {
  const claim = s.completionClaim
  const { runs, firstChange, lastChange } = runsOf(s)
  const claimed = new Set((claim?.verifiedRequirements ?? []).map((x) => x.trim()))
  const judge = (command: string): NonNullable<ProofPoint['check']> => {
    const mine = runs.filter((r) => r.command === same(command))
    const last = mine.at(-1)
    if (!last) return { state: 'not-run', command }
    const state: CheckState = !last.ok ? 'failed' : lastChange && last.at < lastChange ? 'before-last-change' : 'passed'
    const failedBefore = state === 'passed' && firstChange !== undefined && mine.some((r) => !r.ok && r.at < (lastChange ?? firstChange))
    return { state, command, at: last.at, ...(failedBefore ? { failedBefore: true as const } : {}) }
  }
  const points = (s.activeRequirements ?? []).map((text, i): ProofPoint => {
    const n = i + 1
    const mine = claim?.proof?.find((p) => p.requirement.trim() === String(n))
    // The check the agent named for this point, else the session's own verification command.
    let check = mine?.check ? judge(mine.check) : undefined
    if (claim?.checkedBy && (!check || check.state === 'not-run')) check = { ...judge(claim.checkedBy), command: claim.checkedBy }
    if (!check && claimed.has(String(n))) check = { state: 'reported' }
    return { n, text: pointText(text), claimed: claimed.has(String(n)), proven: s.state === 'completed' && claimed.has(String(n)) && check?.state === 'passed', files: mine?.files ?? [], ...(check ? { check } : {}) }
  })
  return {
    points,
    proven: points.filter((p) => p.proven).length,
    total: points.length,
    notChecked: claim?.notChecked ?? [],
    outside: (claim?.outside ?? []).map((o) => ({ what: o.what, files: o.files ?? [] })),
    ...(claim?.example ? { example: claim.example } : {}),
  }
}
