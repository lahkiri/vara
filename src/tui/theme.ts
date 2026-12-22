import type { SessionState } from '../core/types.js'

/**
 * Color tokens for the whole TUI. Components read `theme.<token>` at render
 * time; `applyTheme()` swaps the palette in place and the app re-renders, so a
 * theme change is live. Hex colors (chalk downsamples on 256-color terminals).
 * No emoji anywhere: their cell width differs between terminals and breaks
 * borders and alignment.
 */
export interface Palette {
  name: string
  label: string
  /** Primary accent: brand, focus, prompt. */
  brand: string
  /** Secondary accent: links, hints, chat. */
  accent: string
  /** The user's own messages. */
  user: string
  /** The assistant's bullet. */
  assistant: string
  ok: string
  warn: string
  err: string
  info: string
  /** Secondary text. */
  muted: string
  /** Borders and rules. */
  border: string
  /** Text on top of a colored chip. */
  onAccent: string
  plan: string
  build: string
  task: string
  goal: string
  chat: string
  question: string
  /** Text a step below the main one: values, answers, help worth reading. */
  soft: string
  /** Work in progress. */
  run: string
  /** Behind a chosen row. */
  sel: string
  /** Behind added and removed lines. */
  add: string
  del: string
}

type Derived = 'assistant' | 'plan' | 'build' | 'task' | 'goal' | 'chat' | 'question' | 'soft' | 'run' | 'sel' | 'add' | 'del'
type Base = Omit<Palette, Derived> & Partial<Pick<Palette, Derived>>

/** `p` percent of one hex colour over another: how a palette of a dozen colours gets its row and diff backgrounds. */
export function mixHex(a: string, p: number, b: string): string {
  const [x, y] = [a, b].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))) as [number[], number[]]
  return `#${x.map((v, i) => Math.round(v * (p / 100) + y[i]! * (1 - p / 100)).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

function palette(b: Base): Palette {
  return {
    assistant: b.brand,
    plan: b.warn,
    build: b.ok,
    task: b.info,
    goal: b.user,
    chat: b.accent,
    question: b.accent,
    soft: b.accent,
    run: b.brand,
    sel: b.border,
    add: mixHex(b.ok, 18, b.onAccent === '#FFFFFF' ? '#FFFFFF' : '#101112'),
    del: mixHex(b.err, 18, b.onAccent === '#FFFFFF' ? '#FFFFFF' : '#101112'),
    ...b,
  }
}

export const THEMES: Palette[] = [
  // The first three carry the values of design/tokens.mjs (tests/tui-design.test.ts compares them).
  palette({ name: 'vara', label: 'Dark', brand: '#ECEDEE', accent: '#ABADB1', user: '#8B8E93', ok: '#5CC492', warn: '#E7B450', err: '#F08790', info: '#A695FF', muted: '#8B8E93', border: '#3A3C3F', onAccent: '#151617', run: '#A695FF', sel: '#27292B', add: '#15291F', del: '#2D1B1E', plan: '#ABADB1', build: '#ABADB1', task: '#ABADB1', goal: '#ABADB1' }),
  palette({ name: 'light', label: 'Light', brand: '#17191A', accent: '#4C5053', user: '#62666A', ok: '#137449', warn: '#845600', err: '#B92B3A', info: '#5638D2', muted: '#62666A', border: '#C9CCCE', onAccent: '#FFFFFF', run: '#5638D2', sel: '#E6E8E8', add: '#E8F6EE', del: '#FBECED', plan: '#4C5053', build: '#4C5053', task: '#4C5053', goal: '#4C5053' }),
  palette({ name: 'contrast', label: 'High contrast', brand: '#FFFFFF', accent: '#F0F1F2', user: '#D0D3D6', ok: '#7BE8B2', warn: '#FFD36B', err: '#FFA7AF', info: '#CABFFF', muted: '#D0D3D6', border: '#8A8F98', onAccent: '#000000', run: '#CABFFF', sel: '#303336', add: '#0B2C1C', del: '#350F14', plan: '#F0F1F2', build: '#F0F1F2', task: '#F0F1F2', goal: '#F0F1F2' }),
  palette({ name: 'tokyo-night', label: 'Tokyo Night', brand: '#7AA2F7', accent: '#7DCFFF', user: '#BB9AF7', ok: '#9ECE6A', warn: '#E0AF68', err: '#F7768E', info: '#7AA2F7', muted: '#565F89', border: '#3B4261', onAccent: '#1A1B26' }),
  palette({ name: 'catppuccin', label: 'Catppuccin Mocha', brand: '#CBA6F7', accent: '#89DCEB', user: '#F5C2E7', ok: '#A6E3A1', warn: '#F9E2AF', err: '#F38BA8', info: '#89B4FA', muted: '#7F849C', border: '#45475A', onAccent: '#1E1E2E' }),
  palette({ name: 'dracula', label: 'Dracula', brand: '#BD93F9', accent: '#8BE9FD', user: '#FF79C6', ok: '#50FA7B', warn: '#F1FA8C', err: '#FF5555', info: '#8BE9FD', muted: '#6272A4', border: '#44475A', onAccent: '#282A36' }),
  palette({ name: 'nord', label: 'Nord', brand: '#88C0D0', accent: '#8FBCBB', user: '#B48EAD', ok: '#A3BE8C', warn: '#EBCB8B', err: '#BF616A', info: '#81A1C1', muted: '#616E88', border: '#434C5E', onAccent: '#2E3440' }),
  palette({ name: 'gruvbox', label: 'Gruvbox', brand: '#FE8019', accent: '#8EC07C', user: '#D3869B', ok: '#B8BB26', warn: '#FABD2F', err: '#FB4934', info: '#83A598', muted: '#928374', border: '#504945', onAccent: '#282828' }),
  palette({ name: 'rose-pine', label: 'Rosé Pine', brand: '#EBBCBA', accent: '#9CCFD8', user: '#C4A7E7', ok: '#9CCFD8', warn: '#F6C177', err: '#EB6F92', info: '#C4A7E7', muted: '#6E6A86', border: '#403D52', onAccent: '#191724' }),
  palette({ name: 'mono', label: 'Monochrome', brand: '#F5F5F5', accent: '#D4D4D4', user: '#E5E5E5', ok: '#D4D4D4', warn: '#BFBFBF', err: '#FFFFFF', info: '#D4D4D4', muted: '#7C7C7C', border: '#4A4A4A', onAccent: '#111111' }),
]

/** The live palette. Mutated in place by applyTheme (components read it each render). */
export const theme: Palette = { ...THEMES[0]! }

/** `github-light` is what the light theme was called before; a saved choice keeps working. */
export function findTheme(name: string): Palette | undefined {
  return THEMES.find((t) => t.name === (name === 'github-light' ? 'light' : name))
}

/** Switch the live palette. Unknown names fall back to the default. Returns the applied name. */
export function applyTheme(name: string): string {
  const next = findTheme(name) ?? THEMES[0]!
  Object.assign(theme, next)
  return next.name
}

export function stateColor(state: SessionState): string {
  switch (state) {
    case 'running':
      return theme.run
    case 'completed':
      return theme.ok
    case 'ready':
      return theme.muted
    case 'waiting_user':
    case 'paused':
      return theme.warn
    case 'interrupted':
    case 'failed':
      return theme.err
    default:
      return theme.muted
  }
}

export const glyph = {
  bar: '▌',
  dot: '●',
  ok: '✓',
  fail: '✗',
  pending: '◌',
  warn: '⚠',
  prompt: '›',
  sep: '·',
  /** The thread from the request to the proof, and the same line where something waits or is proven. */
  line: '│',
  heavy: '┃',
  rule: '─',
} as const

export const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const

/** Rows a block of text occupies when wrapped to `width` columns. */
export function wrappedRows(text: string, width: number): number {
  const w = Math.max(10, width)
  let rows = 0
  for (const line of text.split('\n')) rows += Math.max(1, Math.ceil(line.length / w))
  return rows
}

/** Keep only the last `maxRows` visual rows of streaming text. */
export function tailRows(text: string, width: number, maxRows: number): string {
  const lines = text.split('\n')
  const out: string[] = []
  let used = 0
  for (let i = lines.length - 1; i >= 0 && used < maxRows; i--) {
    const l = lines[i] ?? ''
    const r = Math.max(1, Math.ceil(l.length / Math.max(10, width)))
    if (used + r > maxRows && out.length > 0) break
    out.unshift(l)
    used += r
  }
  return out.join('\n')
}
