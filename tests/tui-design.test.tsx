import React from 'react'
import { render, cleanup } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { THEMES as TOKENS } from '../design/tokens.mjs'
import type { ApprovalRequest } from '../src/core/types.js'
import { diffRows } from '../src/tui/changes.js'
import { monthChart } from '../src/tui/cost-view.js'
import { answerOf, EntryView, Gate, type Entry } from '../src/tui/entries.js'
import { wrapRuns } from '../src/tui/markdown.js'
import { nameOf, standingWords, toView, type StepEntry } from '../src/tui/steps.js'
import { THEMES } from '../src/tui/theme.js'

afterEach(() => cleanup())

const tool = (name: string, args: unknown, over: Partial<Extract<Entry, { kind: 'tool' }>> = {}): Entry => ({ kind: 'tool', id: name, name, args: JSON.stringify(args), ok: true, output: '', ...over })
const request = (over: Partial<ApprovalRequest> = {}): ApprovalRequest =>
  ({ id: 'a1', title: 'Install decimal.js', detail: 'npm install decimal.js', kind: 'shell', folder: '/p', rule: { kind: 'exact', pattern: 'npm install decimal.js' }, facts: [{ label: 'touches', text: 'package.json and the lockfile' }], ...over }) as unknown as ApprovalRequest

describe('terminal colours', () => {
  it('the first three palettes carry the values of design/tokens.mjs', () => {
    for (const [name, key] of [['vara', 'dark'], ['light', 'light'], ['contrast', 'contrast']] as const) {
      const p = THEMES.find((t) => t.name === name)!
      const t = (TOKENS as Record<string, Record<string, string>>)[key]!
      expect({ text: p.brand, soft: p.soft, muted: p.muted, ok: p.ok, warn: p.warn, err: p.err, run: p.run, add: p.add, del: p.del }, name).toEqual({
        text: t['--text'], soft: t['--text-2'], muted: t['--muted'], ok: t['--ok'], warn: t['--warn'], err: t['--err'], run: t['--run'], add: t['--add'], del: t['--del'],
      })
    }
  })
})

describe('the transcript as steps', () => {
  it('joins reads, joins edits to one file, and shows the lines of the newest change only', () => {
    const view = toView([
      tool('read_file', { path: 'src/a.ts' }),
      tool('read_file', { path: 'src/b.ts' }),
      tool('read_file', { path: 'src/c.ts' }),
      tool('edit_file', { path: 'src/a.ts', oldString: 'one\nsame', newString: 'two\nsame' }),
      tool('edit_file', { path: 'src/a.ts', oldString: 'x', newString: 'y\nz' }),
      tool('edit_file', { path: 'src/b.ts', oldString: 'x', newString: 'y' }),
      tool('todo', { items: [] }),
    ]) as StepEntry[]
    expect(view.map((s) => `${s.words} ${s.subject}`)).toEqual(['Read 3 files a.ts, b.ts and 1 more', 'Changed src/a.ts', 'Changed src/b.ts'])
    expect([view[1]!.adds, view[1]!.dels, view[1]!.diff]).toEqual([3, 2, undefined])
    expect(view[2]!.diff).toEqual([{ t: '-', s: 'x' }, { t: '+', s: 'y' }])
  })

  it('says what a test run found, and keeps its output out of the way', () => {
    const [ok, bad] = toView([tool('shell', { command: 'npm test' }, { output: 'Tests  45 passed (45)' }), tool('shell', { command: 'npm test' }, { ok: false, output: '# pass 1\n# fail 3' })]) as StepEntry[]
    expect([ok!.result, bad!.result, bad!.output]).toEqual(['45 passed', '3 failed', undefined])
  })

  it('does not say the answer twice when the closing card holds it', () => {
    const view = toView([
      { kind: 'assistant', text: 'Fixed.' },
      { kind: 'summary', state: 'completed', text: 'Fixed.', stats: '' },
    ])
    expect(view.map((e) => e.kind)).toEqual(['summary'])
  })
})

describe('the closing card', () => {
  const summary = (proven: number, total: number): Entry => ({
    kind: 'summary', state: 'completed', text: 'Done', stats: '4s',
    proof: { proven, total, points: Array.from({ length: total }, (_, i) => ({ n: String(i + 1), text: `point ${i + 1}`, proven: i < proven })), notChecked: [], outside: [] } as never,
  })
  it('never says more than the record: all, some, or nothing proven', () => {
    const title = (e: Entry): string => render(<EntryView entry={e} width={100} />).lastFrame()!
    expect(title(summary(3, 3))).toContain('All 3 points are proven')
    expect(title(summary(1, 3))).toContain('1 of 3 points are proven')
    expect(title(summary(0, 2))).toContain('nothing was proven')
    expect(title({ ...summary(3, 3), state: 'failed' } as Entry)).toContain('Stopped before it was finished')
  })
})

describe('answering what waits', () => {
  it('only a message that is just the letter or the word answers; one that starts with it does not', () => {
    const r = request()
    expect(['y', ' Yes ', 'n', 'no', 'a', 'always'].map((t) => answerOf(t, r))).toEqual(['once', 'once', 'no', 'no', 'always', 'always'])
    for (const t of ['add a test first', 'yes but use big.js', 'not yet', 'a b', '', 'ya']) expect(answerOf(t, r), t).toBeNull()
  })

  it('"always" is not offered, and does nothing, where no rule can be kept', () => {
    for (const r of [request({ alwaysAsk: true } as never), request({ folder: undefined } as never), request({ rule: { kind: 'exact', pattern: 'x', partial: true } } as never)]) {
      expect(answerOf('a', r)).toBeNull()
      expect(render(<Gate r={r} more={0} width={100} />).lastFrame()).not.toContain('always in this project')
    }
  })

  it('shows the command, the facts, and what Enter is about to do', () => {
    const f = render(<Gate r={request()} more={2} width={100} />).lastFrame()!
    for (const t of ['Install decimal.js?', 'npm install decimal.js', 'package.json and the lockfile', 'allow once', '2 more waiting']) expect(f).toContain(t)
    expect(render(<Gate r={request()} more={0} typed="a" width={100} />).lastFrame()).toContain('allows it from now on in this project')
  })
})

describe('small pieces', () => {
  it('words for how a session stands', () => {
    const s = (x: object) => standingWords(x as never)
    expect(s({ state: 'completed', proof: { proven: 3, total: 3 } })).toEqual({ text: 'proven, 3 of 3', tone: 'ok' })
    expect(s({ state: 'completed', proof: { proven: 0, total: 2 } }).tone).toBe('muted')
    expect(s({ state: 'waiting_user', asks: { text: 'Install decimal.js' } }).text).toBe('install decimal.js?')
    expect(nameOf('Tax is charged twice with a coupon. Fix it.')).toBe('Tax is charged twice with a coupon')
  })

  it('the month: one column a day, a day with any cost is never empty', () => {
    const rows = monthChart([0, 0.001, 5, 10], 4)
    expect(rows).toHaveLength(4)
    expect(rows.at(-1)).toBe(' ▁██')
    expect(rows[0]).toBe('   █')
  })

  it('paragraphs break between words, with no space at the start of a line', () => {
    const lines = wrapRuns([{ text: 'the quick ' }, { text: 'brown', bold: true }, { text: ', fox jumps over' }], 16).map((l) => l.map((r) => r.text).join(''))
    expect(lines).toEqual(['the quick brown,', 'fox jumps over'])
  })

  it('a diff lists line numbers and how much was left out', () => {
    const f = { path: 'a', status: 'modified', adds: 1, dels: 1, tail: 1, hunks: [{ skipped: 12, lines: [{ t: '-', a: 13, s: '\tx' }, { t: '+', b: 13, s: 'y' }] }] } as never
    expect(diffRows(f)).toEqual([{ t: 'gap', s: '12 unchanged lines' }, { t: '-', n: 13, s: '  x' }, { t: '+', n: 13, s: 'y' }, { t: 'gap', s: '1 unchanged line' }])
  })
})
