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

/**
 * What makes a green check worth less, seen by VARA itself in what the agent did. Never hidden, never a verdict: the
 * person decides whether changing that test was right.
 */
export interface ProofDoubt {
  kind:
    /** Lines that asserted something were taken out of tests that were there, or changed. */
    | 'tests-changed'
    /** Tests were switched off, or a failure was told to be ignored. */
    | 'tests-off'
    /** The command ended well and ran no test at all. */
    | 'nothing-ran'
  files?: string[]
  command?: string
}

export interface Proof {
  points: ProofPoint[]
  proven: number
  total: number
  notChecked: string[]
  outside: Array<{ what: string; files: string[] }>
  example?: { title: string; before: string; after: string }
  /** Absent when there is nothing to doubt. */
  doubts?: ProofDoubt[]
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

/** `ok` is null when nobody can tell: the exit code belongs to another program and the output says nothing. */
interface Run { command: string; ok: boolean | null; at: string;   /** The change was put away while this ran (`git stash`): it says how the OLD code did. */
  old?: true
}

const same = (s: string): string => s.trim().replace(/\s+/g, ' ')

/** What only shortens or keeps the output, at the end of a command: `2>&1 | tail -30`. */
const VIEW = /\s*(?:2>&1|\|&?\s*(?:tail|head|cat|tee|grep|sed|awk|less|sort)\b[^|&;]*|;\s*echo\b[^|&;]*)\s*$/
/** The command itself, as an agent names it later: without the folder it moved to first and without how it was shown. */
export function bare(command: string): string {
  let c = same(command).replace(/^(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)+/, '')
  for (let next = c.replace(VIEW, ''); next !== c && next; next = c.replace(VIEW, '')) c = next
  return c.trim()
}

const FAILED = /\b[1-9]\d* (?:failed|failing|failures?|errors?)\b|^\W*fail(?:ed)?:? [1-9]|^not ok\b|\berror TS\d+|\bFAIL\b|\bAssertionError\b|^✖ /m
const PASSED = /\b[1-9]\d* (?:passed|passing|pass)\b|^\W*pass(?:ed)?:? [1-9]|^ok \d+|\btest result: ok\b|^OK\b/m
const ranNothing = (output: string): boolean => /^\W*tests?:? +0\b|\bno tests? (?:found|ran|to run)\b|\bcollected 0 items\b|\b0 (?:tests|passing)\b/im.test(output) && !PASSED.test(output)
/**
 * Did it pass? The exit code says so, except behind a pipe or an `echo`, where it is the code of the last program and
 * `npm test | tail` succeeds whatever the tests did. There the output has to show tests that passed and none that failed.
 */
function passed(command: string, ok: boolean, output: string): boolean | null {
  // "0 tests", all of them green.
  if (ok && ranNothing(output)) return null
  // `curl … | grep -q Total`: here the last program IS the check. Not behind a test run, whose words for failure match too.
  if (ok && /\|\s*grep\s+(?:-\w+\s+)*-\w*q/.test(command) && !CHECKS.test(bare(command))) return true
  if (!ok || bare(command) === same(command).replace(/\s*2>&1\s*$/, '').replace(/^(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)+/, '') || /pipefail/.test(command)) return ok
  return FAILED.test(output) ? false : PASSED.test(output) ? true : null
}

/** Commands that check something. Only these can be found in an agent's prose: "I looked with ls" proves nothing. */
const CHECKS = /\b(?:test|tests|spec|vitest|jest|mocha|pytest|unittest|tsc|typecheck|lint|eslint|check|verify|build|clippy|ctest|phpunit|rspec)\b/i

/** The programs that run checks. `rm -rf build` has a word in it that looks like one: VARA repeats only these. */
const RUNNERS = /^(?:npm|npx|pnpm|yarn|bun|bunx|node|deno|tsc|tsx|vitest|jest|mocha|eslint|python3?|pytest|tox|ruff|mypy|uv|poetry|cargo|go|make|just|cmake|ctest|gradle|mvn|dotnet|ruby|bundle|rake|rspec|php|composer|phpunit|swift|flutter|dart|mix|\.{0,2}\/\S+)\s/
const TESTS = /\b(?:tests?|spec|vitest|jest|mocha|pytest|unittest|ctest|phpunit|rspec)\b/i
/** The pieces of `a && b; c`, each with what follows it. Empty when the line is one command, or more than a plain list. */
function pieces(command: string): Array<{ text: string; then: '&&' | ';' | '' }> {
  if (/<<|\|\||pipefail|(?:^|[;&|]\s*)(?:for|while|until|if|case|function)\b|\n/.test(command.trim())) return []
  const out: Array<{ text: string; then: '&&' | ';' | '' }> = []
  let quote = ''
  let depth = 0
  let from = 0
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!
    if (c === '\\' && quote !== "'") i++
    else if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '(' || c === '{') depth++
    else if (c === ')' || c === '}') depth--
    else if (!depth && (c === ';' || (c === '&' && command[i + 1] === '&'))) {
      out.push({ text: command.slice(from, i).trim(), then: c === ';' ? ';' : '&&' })
      from = i + (c === ';' ? 1 : 2)
      i = from - 1
    }
  }
  if (quote || depth) return []
  out.push({ text: command.slice(from).trim(), then: '' })
  return out.filter((p) => p.text).length > 1 ? out.filter((p) => p.text) : []
}

/** `git stash` puts the change away, `git stash pop` brings it back. */
const stashed = (text: string, before: boolean): boolean => {
  for (const m of text.matchAll(/\bgit stash\b(?:\s+(\w+))?/g)) before = m[1] === 'pop' || m[1] === 'apply' ? false : /^(?:list|show|drop|clear|branch|create|store)$/.test(m[1] ?? '') ? before : true
  return before
}

/** A line of checks by its name: every piece without how it was shown. `npm test | tail && npm run lint | tail` is both. */
function name(command: string): string {
  const all = pieces(bare(command)).map((p) => bare(p.text)).filter((c) => !/^echo\b/.test(c))
  return all.length > 1 ? all.join(' && ') : bare(command)
}

/**
 * `npm test | tail && npm run lint; echo "lint=$?"` is two checks in one line, and an agent names them one by one. Each
 * gets its own result, and null where the line does not tell: what one piece printed is never credited to another.
 */
function partsOf(command: string, ok: boolean, output: string, away: boolean): Array<Omit<Run, 'at'>> {
  const all = pieces(command)
  const out: Array<Omit<Run, 'at'>> = []
  const tests = all.filter((p) => TESTS.test(p.text) && !/^(?:echo|cat|ls|grep|cd)\b/.test(p.text)).length
  let folder = ''
  all.forEach((p, i) => {
    if (/^cd\s/.test(p.text)) {
      folder += `${p.text} && `
      return
    }
    away = stashed(p.text, away)
    if (!CHECKS.test(p.text) || /^(?:git|echo|cat|ls|grep|sed|head|tail)\b/.test(p.text)) return
    const piped = bare(p.text) !== same(p.text).replace(/\s*2>&1\s*$/, '')
    // Everything after it hangs on it: with `&&` to the end and a line that worked, it worked.
    const reached = ok && all.slice(i, -1).every((x) => x.then === '&&')
    const said = /^echo\s+["']?([^"'$]*)\$\?/.exec(all[i + 1]?.text ?? '')?.[1]
    const code = p.then === ';' && said ? new RegExp(`${said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)`).exec(output)?.[1] : undefined
    let result: boolean | null = null
    if (!piped && code !== undefined) result = code === '0'
    else if (!piped && reached) result = true
    if (TESTS.test(p.text) && tests === 1) {
      if (ranNothing(output)) result = null
      else if (result === null) result = FAILED.test(output) ? false : PASSED.test(output) ? true : null
    }
    out.push({ command: same(folder + p.text), ok: result, ...(away ? { old: true as const } : {}) })
  })
  return out
}

/** Commands that really ran, and when files last changed, read from the transcript and the evidence. */
export function runsOf(s: Pick<Session, 'transcript' | 'evidence'>): { runs: Run[]; firstChange?: string; lastChange?: string } {
  const results = new Map<string, { ok: boolean; at: string; output: string }>()
  for (const m of s.transcript) if (m.role === 'tool' && m.toolCallId) results.set(m.toolCallId, { ok: m.content.startsWith('[OK]'), at: m.at, output: m.content })
  const runs: Run[] = []
  let firstChange: string | undefined
  let lastChange: string | undefined
  let away = false
  for (const m of s.transcript) {
    for (const c of m.toolCalls ?? []) {
      const r = results.get(c.id)
      if (!r) continue
      if (FILE_TOOLS.has(c.name) && r.ok) ((firstChange ??= r.at), (lastChange = r.at))
      if (c.name !== 'shell') continue
      try {
        const command = (JSON.parse(c.arguments) as { command?: unknown }).command
        if (typeof command !== 'string') continue
        const parts = partsOf(command, r.ok, r.output, away).filter((p) => bare(p.command) !== bare(command))
        // The line as a whole is as good as its worst check, not as the exit code of whatever came last.
        const all = parts.some((p) => p.ok === false) ? false : parts.some((p) => p.ok === null) ? null : passed(command, r.ok, r.output)
        const before = away
        away = stashed(command, away)
        runs.push({ command: same(command), ok: all, at: r.at, ...(before || parts.some((p) => p.old) ? { old: true as const } : {}) })
        for (const p of parts) runs.push({ ...p, at: r.at })
      } catch {
        /* unreadable arguments prove nothing */
      }
    }
  }
  for (const e of s.evidence) {
    if (e.kind === 'command' && e.command) runs.push({ command: same(e.command), ok: e.ok, at: e.at })
    // Files that came back from an outside agent: a check from before them says nothing about them.
    if (e.kind === 'files_changed' && e.ok) {
      if (!firstChange || e.at < firstChange) firstChange = e.at
      if (!lastChange || e.at > lastChange) lastChange = e.at
    }
  }
  runs.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return { runs, ...(firstChange ? { firstChange } : {}), ...(lastChange ? { lastChange } : {}) }
}

/**
 * The checks to run once more at the end: files changed after them, or how they ended could not be read. VARA runs them
 * itself, which costs no model request. Only a plain check that ran here before: one program, no second command, no redirect, nothing expanded.
 */
export function staleChecks(s: Pick<Session, 'transcript' | 'evidence' | 'activeRequirements'>, claim: Omit<NonNullable<Session['completionClaim']>, 'at' | 'checkedBy'>, most = 3): string[] {
  const stale = proofOf({ ...s, completionClaim: { ...claim, at: '', checkedBy: null }, state: 'completed' }).points.filter((p) => p.check?.command && (p.check.state === 'before-last-change' || p.check.state === 'reported')).map((p) => bare(p.check!.command ?? ''))
  const { runs } = runsOf(s)
  const out: string[] = []
  for (const want of new Set(stale)) {
    const ran = runs.filter((r) => bare(r.command) === want).at(-1)?.command
    const plain = name(want)
    if (!ran || !plain.split(' && ').every((c) => RUNNERS.test(`${c} `) && CHECKS.test(c) && !/[;|&<>`$(){}\n]/.test(c))) continue
    // In the folder it ran in: `cd app && npm test`.
    const moved = /^(?:cd\s+(?:"[^"$`]*"|'[^']*'|[^\s;&|$`]+)\s*&&\s*)+/.exec(ran)?.[0] ?? ''
    out.push(same(moved + plain))
  }
  return out.slice(0, most)
}

const TEST_FILE = /(?:^|[\\/])(?:tests?|__tests__|spec|specs)[\\/]|[._-](?:test|spec)\.\w+$|(?:^|[\\/])test_[^\\/]+$|_test\.\w+$/i
const ASSERTS = /\b(?:expect|assert\w*|should|require\.\w+|EXPECT_\w+|ASSERT_\w+)\b/
const OFF = /\b(?:it|test|describe|context)\.(?:skip|todo)\b|\bx(?:it|describe|test)\(|@pytest\.mark\.(?:skip|xfail)|@unittest\.skip|\bt\.Skip\(|#\[ignore\]|@(?:Ignore|Disabled)\b|--passWithNoTests|\|\| *true\b|continue-on-error: *true/

/** What one change to a file does to the tests: `changed`, lines that asserted something are gone; `off`, tests are switched off or a failure is ignored. */
export function testDoubts(path: string, before: string, after: string): { changed: boolean; off: boolean } {
  const tests = TEST_FILE.test(path)
  const kept = new Set(after.split('\n').map((l) => l.trim()))
  return {
    off: (tests || /package\.json$|\.ya?ml$|(?:^|[\\/])Makefile$/.test(path)) && OFF.test(after) && !OFF.test(before),
    changed: tests && before.split('\n').some((l) => ASSERTS.test(l) && !kept.has(l.trim())),
  }
}

/** Reads the agent's own changes for what would make a passing check mean less. */
export function doubtsOf(s: Pick<Session, 'transcript' | 'evidence'>, checks: string[]): ProofDoubt[] {
  const ok = new Set(s.transcript.filter((m) => m.role === 'tool' && m.toolCallId && m.content.startsWith('[OK]')).map((m) => m.toolCallId))
  const mine = new Set<string>()
  const read = new Set<string>()
  const changed = new Set<string>()
  const off = new Set<string>()
  for (const m of s.transcript)
    for (const c of m.toolCalls ?? []) {
      if (!ok.has(c.id) || !/^(?:read_file|write_file|edit_file)$/.test(c.name)) continue
      let a: { path?: unknown; content?: unknown; oldString?: unknown; newString?: unknown }
      try {
        a = JSON.parse(c.arguments) as typeof a
      } catch {
        continue
      }
      const path = typeof a.path === 'string' ? a.path : ''
      if (!path) continue
      if (c.name === 'read_file') {
        read.add(path)
        continue
      }
      const before = typeof a.oldString === 'string' ? a.oldString : ''
      const after = String((c.name === 'write_file' ? a.content : a.newString) ?? '')
      if (c.name === 'write_file' && !read.has(path)) mine.add(path)
      const d = testDoubts(path, before, after)
      if (d.off) off.add(path)
      // A test it wrote itself in this session may change as often as it likes.
      if (d.changed && !mine.has(path) && c.name === 'edit_file') changed.add(path)
    }
  // What an outside agent changed was looked at when VARA brought it back (outside/run.ts).
  for (const e of s.evidence) for (const d of e.doubts ?? []) for (const f of d.files ?? []) (d.kind === 'tests-off' ? off : changed).add(f)
  const out: ProofDoubt[] = []
  if (off.size) out.push({ kind: 'tests-off', files: [...off].slice(0, 5) })
  if (changed.size) out.push({ kind: 'tests-changed', files: [...changed].slice(0, 5) })
  const outputs = new Map(s.transcript.filter((m) => m.role === 'tool' && m.toolCallId).map((m) => [m.toolCallId!, m.content]))
  for (const want of new Set(checks.map(bare))) {
    let last = ''
    for (const m of s.transcript)
      for (const c of m.toolCalls ?? []) {
        if (c.name !== 'shell') continue
        try {
          const command = (JSON.parse(c.arguments) as { command?: unknown }).command
          if (typeof command === 'string' && bare(command) === want) last = outputs.get(c.id) ?? ''
        } catch {
          /* unreadable arguments say nothing */
        }
      }
    if (last && ranNothing(last)) out.push({ kind: 'nothing-ran', command: want })
  }
  return out
}

/**
 * What to tell an agent that claims more than VARA's record shows: point by point, what is missing and what would do.
 * Empty when every point has its check.
 */
export function weakPoints(p: Proof): string[] {
  const out: string[] = []
  for (const x of p.points) {
    if (x.proven) continue
    const c = x.check
    const why =
      c?.state === 'failed'
        ? `\`${c.command}\` failed the last time it ran.`
        : c?.state === 'not-run'
          ? `you name \`${c.command}\`, and it never ran in this session.`
          : c?.state === 'before-last-change'
            ? `\`${c.command}\` passed before your last change, not after it.`
            : c?.command
              ? `the result of \`${c.command}\` cannot be read: run it plainly, without a pipe, so its exit code counts.`
              : 'no command in the record checks it.'
    out.push(`${x.n}. "${x.text.slice(0, 160)}": ${why}`)
  }
  for (const d of p.doubts ?? [])
    if (d.kind === 'tests-off') out.push(`Tests were switched off, or a failure is ignored, in ${d.files!.join(', ')}. Put that back, or say in outsideRequest why it had to be.`)
    else if (d.kind === 'nothing-ran') out.push(`\`${d.command}\` ran no test at all: it proves nothing.`)
  return out
}

export function proofOf(s: Pick<Session, 'transcript' | 'evidence' | 'activeRequirements' | 'completionClaim' | 'state'>): Proof {
  const claim = s.completionClaim
  const { runs, firstChange, lastChange } = runsOf(s)
  const claimed = new Set((claim?.verifiedRequirements ?? []).map((x) => x.trim()))
  const judge = (command: string): NonNullable<ProofPoint['check']> => {
    const want = bare(command)
    const mine = runs.filter((r) => r.command === same(command) || bare(r.command) === want || name(r.command) === name(command))
    const last = mine.filter((r) => !r.old).at(-1)
    if (!last) return { state: 'not-run', command }
    if (last.ok === null) return { state: 'reported', command, at: last.at }
    const state: CheckState = !last.ok ? 'failed' : lastChange && last.at < lastChange ? 'before-last-change' : 'passed'
    const failedBefore = state === 'passed' && firstChange !== undefined && mine.some((r) => r.ok === false && (r.old || r.at < (lastChange ?? firstChange)))
    return { state, command, at: last.at, ...(failedBefore ? { failedBefore: true as const } : {}) }
  }
  /** The check an agent wrote down in words instead of in its place: a command from VARA's record that the words name. */
  const named = (words: string): string | undefined => {
    const text = same(words)
    const names = [...new Set(runs.filter((r) => !r.old).map((r) => bare(r.command)).filter((c) => c.length > 3 && CHECKS.test(c) && text.includes(c)))]
    // `npm test` inside `npm test -- a.test.ts` was not named itself.
    const own = names.filter((c) => !names.some((d) => d !== c && d.includes(c)))
    // One that failed is not passed over for one that did not; then tests say more than a linter.
    const rank = (c: string): number => (judge(c).state === 'failed' ? 0 : TESTS.test(c) ? 1 : 2)
    return own.sort((x, y) => rank(x) - rank(y) || y.length - x.length)[0]
  }
  const all = s.activeRequirements ?? []
  const points = all.map((text, i): ProofPoint => {
    const n = i + 1
    // "1", "1.", "Requirement 1: …": models write the number in many ways. With one point there is nothing to confuse.
    const mine = claim?.proof?.find((p) => /^\D{0,14}(\d{1,2})\b/.exec(p.requirement.trim())?.[1] === String(n)) ?? (all.length === 1 && claim?.proof?.length === 1 ? claim.proof[0] : undefined)
    // The check the agent named for this point, else the session's own verification command.
    let check = mine?.check ? judge(mine.check) : undefined
    if (!check || check.state === 'not-run') {
      const words = named([mine?.check, mine?.requirement].filter(Boolean).join(' ')) ?? (all.length === 1 ? named(claim?.verificationPlan ?? '') : undefined)
      if (words) check = { ...judge(words), command: bare(words) }
    }
    if (claim?.checkedBy && (!check || check.state === 'not-run')) check = { ...judge(claim.checkedBy), command: claim.checkedBy }
    if (!check && claimed.has(String(n))) check = { state: 'reported' }
    return { n, text: pointText(text), claimed: claimed.has(String(n)), proven: s.state === 'completed' && claimed.has(String(n)) && check?.state === 'passed', files: mine?.files ?? [], ...(check ? { check } : {}) }
  })
  const doubts = claim ? doubtsOf(s, points.flatMap((p) => (p.check?.command ? [p.check.command] : []))) : []
  return {
    points,
    proven: points.filter((p) => p.proven).length,
    total: points.length,
    notChecked: claim?.notChecked ?? [],
    outside: (claim?.outside ?? []).map((o) => ({ what: o.what, files: o.files ?? [] })),
    ...(claim?.example ? { example: claim.example } : {}),
    ...(doubts.length ? { doubts } : {}),
  }
}
