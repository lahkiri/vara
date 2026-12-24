import type { ChatItem } from './transcript'

/**
 * The conversation as a thread: what the person said, what VARA said, and between them the steps it took, in plain
 * words. Pure and tested. Reads that follow each other become one step; a finished run folds into one line.
 */
export type ToolItem = Extract<ChatItem, { kind: 'tool' }>
export type StepKind = 'read' | 'find' | 'change' | 'add' | 'delete' | 'run' | 'web' | 'agents' | 'plan' | 'ask' | 'done' | 'tool' | 'outside'

export interface Step {
  kind: StepKind
  /** The calls behind it (several for grouped reads). */
  items: ToolItem[]
  state: 'running' | 'ok' | 'failed'
  /** File names, a command, a search: shown after the words. */
  subject: string
  /** Lines added and removed, as the call itself says (the Changes tab has the real diff). */
  adds?: number
  dels?: number
  /** "41 passed", "2 failed": read from the output of a test run. */
  result?: string
  ms?: number
}

export type Block =
  | { kind: 'user'; item: Extract<ChatItem, { kind: 'user' }> }
  | { kind: 'say'; item: Extract<ChatItem, { kind: 'assistant' }> }
  | { kind: 'step'; step: Step }
  | { kind: 'folded'; steps: Array<Extract<Block, { kind: 'step' | 'say' }>>; count: number; files: number; ms?: number; kinds: StepKind[] }

const KIND: Record<string, StepKind> = {
  read_file: 'read', read_symbol: 'read', list_dir: 'read', git_status: 'read', git_diff: 'read', git_log: 'read', repo_map: 'read',
  grep: 'find', glob: 'find', session_search: 'find',
  edit_file: 'change', apply_patch: 'change', write_file: 'add', delete_file: 'delete',
  shell: 'run', process: 'run', preview: 'run',
  web_search: 'web', web_fetch: 'web', browser: 'web',
  delegate: 'agents', outside_agent: 'outside', todo: 'plan', plan: 'plan', ask_user: 'ask', complete: 'done',
}

const base = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p

function argsOf(item: ToolItem): Record<string, unknown> {
  try {
    const a = JSON.parse(item.args) as unknown
    return a && typeof a === 'object' ? (a as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const lines = (s: string): number => (s === '' ? 0 : s.replace(/\n$/, '').split('\n').length)

/** What a test run says about itself: vitest, jest, node --test, pytest, go, cargo. Null when it says nothing clear. */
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

export function stepOf(item: ToolItem, running: boolean): Step {
  const a = argsOf(item)
  const kind = KIND[item.name] ?? 'tool'
  const state = item.ok === undefined ? (running ? 'running' : 'failed') : item.ok ? 'ok' : 'failed'
  const path = text(a['path'])
  const ms = item.endAt ? Math.max(0, Date.parse(item.endAt) - Date.parse(item.at)) : undefined
  const step: Step = { kind, items: [item], state, subject: '', ...(ms !== undefined && Number.isFinite(ms) ? { ms } : {}) }
  if (kind === 'change') {
    const o = text(a['oldString'])
    const n = text(a['newString'])
    // Lines both sides start or end with were only there to find the place.
    const [x, y] = [o.split('\n'), n.split('\n')]
    let head = 0
    while (head < x.length && head < y.length && x[head] === y[head]) head++
    let tail = 0
    while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
    return { ...step, subject: base(path), ...(o || n ? { adds: y.length - head - tail, dels: o ? x.length - head - tail : 0 } : {}) }
  }
  if (kind === 'add') return { ...step, subject: base(path), adds: lines(text(a['content'])) }
  if (kind === 'delete' || item.name === 'read_file') return { ...step, subject: base(path) }
  if (kind === 'run') {
    const result = item.output && item.name === 'shell' ? testResult(item.output) : null
    return { ...step, subject: text(a['command']) || text(a['action']) || item.name, ...(result ? { result } : {}) }
  }
  if (kind === 'find') return { ...step, subject: text(a['pattern']) || text(a['query']) }
  if (item.name === 'browser' && !text(a['url'])) return { ...step, kind: 'tool', subject: `browser, ${text(a['action']).replace('_', ' ')}` }
  if (kind === 'web') return { ...step, subject: text(a['query']) || text(a['url']) || (text(a['action']) === 'open' ? '' : text(a['action']).replace('_', ' ')) }
  if (kind === 'read') return { ...step, subject: base(path) }
  if (kind === 'outside') return { ...step, subject: text(a['agent']) ? `@${text(a['agent']).replace(/^@/, '')}` : text(a['run']) }
  if (kind === 'tool') return { ...step, subject: item.name.replace(/^mcp__([^_]+(?:[-_][^_]+)*)__/, '$1: ').replace(/_/g, ' ') }
  return step
}

/** Tools that are bookkeeping: the thread says the same thing in another way. */
const SILENT = new Set(['escalate', 'todo', 'tool_output', 'switch_mode'])

/** `running`: the session is working now, so a call without an answer is still going. */
export function buildThread(items: ChatItem[], running: boolean, opts: { fold?: boolean } = {}): Block[] {
  const out: Block[] = []
  const lastTool = items.map((i) => i.kind).lastIndexOf('tool')
  items.forEach((item, i) => {
    if (item.kind === 'user') return void out.push({ kind: 'user', item })
    if (item.kind === 'assistant' && item.text.trim() === '(no output)') return
    if (item.kind === 'assistant') return void out.push({ kind: 'say', item })
    if (SILENT.has(item.name) && item.ok !== false) return
    if (item.name === 'complete') {
      // The closing words live in the call itself; said once, even when the model also wrote them out.
      const summary = text(argsOf(item)['summary'])
      if (summary && item.ok !== false && out.at(-1)?.kind !== 'say') out.push({ kind: 'say', item: { kind: 'assistant', text: summary, at: item.at } })
      return
    }
    const step = stepOf(item, running && i >= lastTool)
    const prev = out.at(-1)
    if (step.kind === 'read' && step.state === 'ok' && prev?.kind === 'step' && prev.step.kind === 'read' && prev.step.state === 'ok') {
      prev.step = { ...prev.step, items: [...prev.step.items, item], ms: (prev.step.ms ?? 0) + (step.ms ?? 0) }
      return
    }
    // Several edits to one file in a row are one change to that file.
    if (step.kind === 'change' && step.state === 'ok' && prev?.kind === 'step' && prev.step.kind === 'change' && prev.step.state === 'ok' && text(argsOf(prev.step.items[0]!)['path']) === text(argsOf(item)['path'])) {
      prev.step = { ...prev.step, items: [...prev.step.items, item], adds: (prev.step.adds ?? 0) + (step.adds ?? 0), dels: (prev.step.dels ?? 0) + (step.dels ?? 0), ms: (prev.step.ms ?? 0) + (step.ms ?? 0) }
      return
    }
    out.push({ kind: 'step', step })
  })
  if (opts.fold === false) return out
  // Fold each finished run: everything between a message and the answer that ends it.
  const folded: Block[] = []
  for (let i = 0; i < out.length; ) {
    const b = out[i]!
    if (b.kind === 'user') {
      folded.push(b)
      i++
      continue
    }
    let end = i
    while (end < out.length && out[end]!.kind !== 'user') end++
    const part = out.slice(i, end) as Array<Extract<Block, { kind: 'step' | 'say' }>>
    const live = running && end === out.length
    const answer = part.at(-1)?.kind === 'say' ? part.slice(-1) : []
    // The last command stays in view: it is usually the test run that says whether the work holds.
    const rest = answer.length ? part.slice(0, -1) : part
    const tail = rest.at(-1)?.kind === 'step' && (rest.at(-1) as { step: Step }).step.kind === 'run' ? rest.slice(-1) : []
    const work = tail.length ? rest.slice(0, -1) : rest
    const steps = work.filter((x): x is Extract<Block, { kind: 'step' }> => x.kind === 'step')
    if (live || steps.length < 5) folded.push(...part)
    else {
      const calls = steps.flatMap((s) => s.step.items)
      const files = new Set(steps.filter((s) => ['change', 'add', 'delete'].includes(s.step.kind) && s.step.state === 'ok').map((s) => text(argsOf(s.step.items[0]!)['path'])))
      const from = Date.parse(calls[0]!.at)
      const to = Date.parse(calls.at(-1)!.endAt ?? calls.at(-1)!.at)
      const kinds = [...new Set(steps.map((s) => s.step.kind))]
      folded.push({ kind: 'folded', steps: work, count: calls.length, files: files.size, kinds, ...(Number.isFinite(to - from) ? { ms: Math.max(0, to - from) } : {}) }, ...tail, ...answer)
    }
    i = end
  }
  return folded
}

/** The files a group of reads opened, each once, in order. */
export function readNames(step: Step): string[] {
  return [...new Set(step.items.map((i) => base(text(argsOf(i)['path'])) || i.name.replace(/_/g, ' ')))]
}

/** 0.8s, 12s, 1m 48s. */
export function shortMs(ms: number): string {
  if (ms < 9950) return `${(ms / 1000).toFixed(1)}s`
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
