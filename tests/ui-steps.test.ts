import { describe, expect, it } from 'vitest'
import { changedWords, highlight } from '../ui/src/highlight'
import { DEFAULT_PREFS, parsePrefs } from '../ui/src/prefs'
import { readSpec, specWords, writeSpec } from '../ui/src/spec-words'
import { buildThread, testResult } from '../ui/src/steps'
import { translate, type Key } from '../ui/src/i18n'
import { stepOf } from '../src/tui/steps.js'
import type { ChatItem } from '../ui/src/transcript'

let n = 0
const tool = (name: string, args: unknown, ok = true, output = ''): ChatItem => ({ kind: 'tool', id: `t${n++}`, name, args: JSON.stringify(args), ok, output, at: '2026-12-22T10:00:00Z', endAt: '2026-12-22T10:00:01Z' }) as ChatItem
const user = (text: string): ChatItem => ({ kind: 'user', text, at: '2026-12-22T10:00:00Z' }) as ChatItem
const say = (text: string): ChatItem => ({ kind: 'assistant', text, at: '2026-12-22T10:00:00Z' }) as ChatItem

describe('the thread, from tool calls to steps', () => {
  it('groups reads, and several edits to one file, into one step each', () => {
    const b = buildThread([user('fix'), tool('read_file', { path: 'a.ts' }), tool('read_file', { path: 'b.ts' }), tool('edit_file', { path: 'a.ts', oldString: 'x', newString: 'y' }), tool('edit_file', { path: 'a.ts', oldString: 'p', newString: 'q\nr' }), tool('edit_file', { path: 'b.ts', oldString: 'x', newString: 'y' })], true)
    const steps = b.flatMap((x) => (x.kind === 'step' ? [x.step] : []))
    expect(steps.map((s) => [s.kind, s.items.length])).toEqual([['read', 2], ['change', 2], ['change', 1]])
    expect(steps[1]).toMatchObject({ adds: 3, dels: 2 })
  })
  it('folds a finished run but keeps its last command and the answer in view', () => {
    const work = ['a', 'b', 'c', 'd'].map((f) => tool('edit_file', { path: `${f}.ts`, oldString: 'x', newString: 'y' }))
    const items = [user('fix'), tool('shell', { command: 'npm test' }, false), ...work, tool('shell', { command: 'npm test' }, true, 'Tests  4 passed (4)'), say('Done.')]
    expect(buildThread(items, false).map((x) => x.kind)).toEqual(['user', 'folded', 'step', 'say'])
    expect(buildThread(items, true).some((x) => x.kind === 'folded')).toBe(false)
  })
  it('says searching, reading a page and driving the browser apart, in the terminal too', () => {
    const calls = [['web_search', { query: 'usd egp' }], ['web_fetch', { url: 'https://a.dev/x' }], ['browser', { action: 'open', url: 'https://a.dev/x' }], ['browser', { action: 'take_over' }]] as const
    const steps = buildThread([user('look'), ...calls.map(([name, a]) => tool(name, a))], true).flatMap((x) => (x.kind === 'step' ? [x.step] : []))
    const page = steps.map((x) => `${translate('en', `step_${x.kind}` as Key)} ${x.subject}`)
    const terminal = calls.map(([name, a]) => stepOf({ kind: 'tool', name, args: JSON.stringify(a), ok: true } as unknown as Parameters<typeof stepOf>[0])).map((x) => x.kind === 'step' ? `${x.words} ${x.subject}` : '')
    expect(page).toEqual(['Searched the web for usd egp', 'Read the page https://a.dev/x', 'In the browser: open https://a.dev/x', 'In the browser: take over'])
    expect(terminal).toEqual(page)
  })
  it('never shows the engine’s own placeholder for an empty answer', () => {
    expect(buildThread([user('hi'), say('(no output)')], false).map((x) => x.kind)).toEqual(['user'])
  })
  it('reads the result of common test runners', () => {
    expect(testResult(' Tests  45 passed (45)')).toBe('45 passed')
    expect(testResult('ℹ pass 41\nℹ fail 0')).toBe('41 passed')
    expect(testResult('# pass 3\n# fail 2')).toBe('2 failed')
    expect(testResult('built in 2s')).toBeNull()
  })
})

describe('changed lines', () => {
  it('marks the words that differ and says how alike two lines are', () => {
    const a = '  return addTax(net, cart.region)'
    const b = '  return taxOnce(net, cart.region)'
    const w = changedWords(a, b)!
    expect(w.a.map(([x, y]) => a.slice(x, y))).toEqual(['addTax'])
    expect(w.b.map(([x, y]) => b.slice(x, y))).toEqual(['taxOnce'])
    expect(w.alike).toBeGreaterThan(0.6)
    expect(changedWords('const a = 1', '/** docs */')!.alike).toBeLessThan(0.4)
    expect(changedWords('x '.repeat(400), 'y')).toBeNull()
  })
  it('colouring never loses or adds a character', () => {
    for (const l of ["const x = 'a' // it's 1", 'def f(x): return "é"', '<a href="x">سلام</a>', '']) expect(highlight(l, 'a.ts').map((t) => t.s).join('')).toBe(l)
  })
})

describe('schedules in words', () => {
  const t = (k: string, v?: Record<string, string | number>): string => translate('en', k as never, v).replace(/[\u2068\u2069]/g, '')
  it('round-trips what a person can pick, and leaves the rest as written', () => {
    for (const s of ['10 8 * * *', '40 7 * * 1', '0 9 * * 1-5', 'every 2h']) expect(writeSpec(readSpec(s))).toBe(s)
    expect(specWords('40 7 * * 1', t as never, 'en')).toBe('Monday, at 07:40')
    expect(specWords('every 1h', t as never, 'en')).toBe('Every hour')
    expect(specWords('*/5 * 1 * *', t as never, 'en')).toBe('*/5 * 1 * *')
    expect(translate('ar', 'sc_everyHours', { n: 2 })).toBe('كل ساعتين')
  })
})

describe('choices kept in this browser', () => {
  it('survive garbage and refuse sizes that do not exist', () => {
    expect(parsePrefs('{nope')).toEqual(DEFAULT_PREFS)
    expect(parsePrefs(JSON.stringify({ size: 99, wrap: 'yes', tabs: true }))).toEqual({ ...DEFAULT_PREFS, tabs: true })
  })
})

describe('numbers in words', () => {
  it('uses the right form in both languages', () => {
    expect(translate('en', 'step_read', { n: 1 })).toBe('Read 1 file')
    expect(translate('en', 'step_read', { n: 6 })).toBe('Read 6 files')
    expect([1, 2, 6, 12, 103].map((x) => translate('ar', 'step_read', { n: x }))).toEqual(['قرأ ملفًا واحدًا', 'قرأ ملفين', 'قرأ 6 ملفات', 'قرأ 12 ملفًا', 'قرأ 103 ملفات'])
  })
})
