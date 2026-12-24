import type { SessionSummary } from '../core/store.js'
import type { Proof } from '../core/proof.js'
import type { Entry } from './entries.js'

/**
 * Tool calls as steps in plain words, the same words the browser and the app use (ui/src/steps.ts): "Read 6 files",
 * "Changed src/tax.ts +9 −2", "Ran npm test, 45 passed". Pure, tested in tests/tui-design.test.ts.
 */
export interface StepEntry {
  kind: 'step'
  words: string
  subject: string
  /** "41 passed": read from a test run's output. */
  result?: string
  state: 'running' | 'ok' | 'failed'
  adds?: number
  dels?: number
  ms?: number
  /** The changed lines themselves, for the newest change on screen. */
  diff?: Array<{ t: '+' | '-'; s: string }>
  /** The first step after something was said stands a little apart from it. */
  apart?: true
  /** What a failed call said. */
  output?: string
}
export type ViewEntry = Entry | StepEntry

const argsOf = (raw: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(raw) as unknown
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const base = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p
const READ = new Set(['read_file', 'read_symbol', 'list_dir', 'git_status', 'git_diff', 'git_log', 'repo_map'])
const FIND = new Set(['grep', 'glob', 'session_search'])
/** Calls that keep the books: the thread says the same thing another way. */
const SILENT = new Set(['todo', 'escalate', 'tool_output', 'switch_mode', 'complete'])

export function testResult(output: string): string | null {
  const clean = output.replace(/\u001b\[[0-9;]*m/g, '')
  const num = (re: RegExp): number | null => {
    const all = [...clean.matchAll(re)]
    return all.length ? Number(all.at(-1)![1]) : null
  }
  const passed = num(/^\s*Tests\b[^\n]*?(\d+) passed/gm) ?? num(/^(?:# |ℹ )pass (\d+)\s*$/gm) ?? num(/(\d+) passed\b/g) ?? num(/(\d+) passing\b/g)
  const failed = num(/^\s*Tests\b[^\n]*?(\d+) failed/gm) ?? num(/^(?:# |ℹ )fail (\d+)\s*$/gm) ?? num(/(\d+) failed\b/g) ?? num(/(\d+) failing\b/g)
  if (failed) return `${failed} failed`
  return passed !== null ? `${passed} passed` : null
}

type ToolEntry = Extract<Entry, { kind: 'tool' }>

function changeOf(name: string, a: Record<string, unknown>): Pick<StepEntry, 'words' | 'subject' | 'adds' | 'dels' | 'diff'> | null {
  const path = text(a['path'])
  if (name === 'delete_file') return { words: 'Deleted', subject: path }
  if (name === 'write_file') {
    const lines = text(a['content']).replace(/\n$/, '').split('\n')
    return { words: 'Added', subject: path, adds: lines.length }
  }
  if (name !== 'edit_file') return null
  const x = text(a['oldString']).split('\n')
  const y = text(a['newString']).split('\n')
  // Lines both sides start or end with were only there to find the place.
  let head = 0
  while (head < x.length && head < y.length && x[head] === y[head]) head++
  let tail = 0
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
  const gone = x.slice(head, x.length - tail).filter((l, i, all) => l || all.length > 1)
  const come = y.slice(head, y.length - tail).filter((l, i, all) => l || all.length > 1)
  return { words: 'Changed', subject: path, adds: come.length, dels: gone.length, diff: [...gone.map((s) => ({ t: '-' as const, s })), ...come.map((s) => ({ t: '+' as const, s }))] }
}

export function stepOf(e: ToolEntry): StepEntry {
  const a = argsOf(e.args)
  const state = e.ok === undefined ? 'running' : e.ok ? 'ok' : 'failed'
  const rest = { state, ...(e.ms !== undefined ? { ms: e.ms } : {}), ...(e.ok === false && e.output ? { output: e.output } : {}) } as const
  const change = changeOf(e.name, a)
  if (change) return { kind: 'step', ...change, ...rest }
  const say = (words: string, subject: string): StepEntry => ({ kind: 'step', words, subject, ...rest })
  if (READ.has(e.name)) return say('Read', base(text(a['path'])) || e.name.replace(/_/g, ' '))
  if (FIND.has(e.name)) return say('Searched for', text(a['pattern']) || text(a['query']))
  if (e.name === 'browser') return say('In the browser:', `${text(a['action']).replace(/_/g, ' ')} ${text(a['url'])}`.trim())
  if (e.name === 'web_search') return say('Searched the web for', text(a['query']))
  if (e.name === 'web_fetch') return say('Read the page', text(a['url']))
  if (e.name === 'shell') {
    const result = e.output ? testResult(e.output) : null
    const step = { ...say('Ran', text(a['command'])), ...(result ? { result } : {}) }
    if (result) delete step.output // "3 failed" says it; /last shows the whole of it
    return step
  }
  if (e.name === 'delegate') return say('Worked with agents', '')
  if (e.name === 'outside_agent') return say('Gave work to', text(a['agent']) ? `@${text(a['agent']).replace(/^@/, '')}` : text(a['run']))
  if (e.name === 'ask_user') return say('Asked you', '')
  return say('Used', e.name.replace(/^mcp__([^_]+(?:[-_][^_]+)*)__/, '$1: ').replace(/_/g, ' '))
}

const at = (list: ViewEntry[]): ViewEntry | undefined => list[list.length - 1]

/**
 * What the screen shows of the transcript: reads in a row are one step, edits to one file in a row are one change, and
 * only the newest change shows its lines (/diff shows them all).
 */
export function toView(entries: readonly Entry[]): ViewEntry[] {
  const out: ViewEntry[] = []
  let reads: string[] = []
  for (const e of entries) {
    if (e.kind !== 'tool') {
      reads = []
      // The closing card says these again, with the proof beside them.
      if (e.kind === 'summary') {
        const all = e.proof && e.proof.proven === e.proof.total
        for (let p = at(out); p && ((p.kind === 'assistant' || p.kind === 'note') && p.text.trim() === e.text.trim() || (all && p.kind === 'note' && p.group === 'verification')); p = at(out)) out.pop()
      }
      out.push(e)
      continue
    }
    if (SILENT.has(e.name) && e.ok !== false) continue
    const s = stepOf(e)
    const prev = out.at(-1)
    if (s.words === 'Read' && s.state === 'ok') {
      if (reads.length && prev?.kind === 'step' && prev.words.startsWith('Read') && prev.state === 'ok') {
        reads.push(s.subject)
        const names = [...new Set(reads)]
        prev.words = `Read ${reads.length} files`
        prev.subject = `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}`
        prev.ms = (prev.ms ?? 0) + (s.ms ?? 0)
        continue
      }
      reads = [s.subject]
    } else reads = []
    if (s.words === 'Changed' && s.state === 'ok' && prev?.kind === 'step' && prev.words === 'Changed' && prev.state === 'ok' && prev.subject === s.subject) {
      prev.adds = (prev.adds ?? 0) + (s.adds ?? 0)
      prev.dels = (prev.dels ?? 0) + (s.dels ?? 0)
      prev.diff = [...(prev.diff ?? []), ...(s.diff ?? [])]
      continue
    }
    if (prev?.kind === 'assistant' || prev?.kind === 'user') s.apart = true
    out.push(s)
  }
  let shown = false
  for (let i = out.length - 1; i >= 0; i--) {
    const e = out[i]!
    if (e.kind !== 'step' || !e.diff) continue
    if (shown) delete e.diff
    shown = true
  }
  return out
}

/** 0.8s, 12s, 1m 48s; nothing for what took no time worth naming. */
export function shortMs(ms: number | undefined): string {
  if (ms === undefined || ms < 50) return ''
  if (ms < 9950) return `${(ms / 1000).toFixed(1)}s`
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

export type Tone = 'run' | 'wait' | 'ok' | 'soft' | 'bad' | 'muted'

/** How a session stands: the same words as in the browser (ui/src/status.ts), in lower case for a list. */
export function standingWords(s: Pick<SessionSummary, 'state' | 'proof' | 'asks' | 'intent'>): { text: string; tone: Tone } {
  switch (s.state) {
    case 'running':
      return { text: 'working', tone: 'run' }
    case 'waiting_user':
      return { text: s.asks ? s.asks.text.split('\nOptions:')[0]!.replace(/^Install (\S+)$/, 'install $1?') : 'waiting for you', tone: 'wait' }
    case 'paused':
      return { text: 'paused', tone: 'wait' }
    case 'failed':
      return { text: 'stopped by an error', tone: 'bad' }
    case 'interrupted':
      return { text: 'cut off, can continue', tone: 'bad' }
    case 'stopped':
      return { text: 'stopped', tone: 'muted' }
    case 'completed': {
      const p = s.proof
      if (!p?.total) return { text: s.intent === 'chat' || s.intent === 'question' ? 'answered' : 'done, not checked', tone: 'muted' }
      if (p.proven === p.total) return { text: `proven, ${p.proven} of ${p.total}`, tone: 'ok' }
      return p.proven ? { text: `partly proven, ${p.proven} of ${p.total}`, tone: 'soft' } : { text: 'done, not checked', tone: 'muted' }
    }
    default:
      return { text: 'answered', tone: 'muted' }
  }
}

/** What to call a session: the first sentence of what was asked. */
export function nameOf(objective: string): string {
  const line = objective.trim().split('\n').find((l) => l.trim())?.trim() ?? ''
  const first = /^(.{8,90}?)([.!?؟。])(\s|$)/.exec(line)
  return first ? first[1]! + (/[?؟]/.test(first[2]!) ? first[2]! : '') : line
}

/** How a point was checked, in one line. */
export function checkWords(p: Proof['points'][number]): string {
  const c = p.check
  if (!c) return 'not checked'
  const by = c.command ? `, by ${c.command}` : ''
  return c.failedBefore ? `failed on the old code, passes now${by}`
    : c.state === 'passed' ? `passed on the final code${by}`
    : c.state === 'before-last-change' ? `passed, but files changed after it${by}`
    : c.state === 'failed' ? `the last run failed${by}`
    : c.state === 'not-run' ? `named but never run${by}`
    : 'only VARA says so, no check was run'
}
