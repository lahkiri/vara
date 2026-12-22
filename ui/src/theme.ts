/** Colour themes. Each becomes a set of CSS variables on <html>. */

export interface Theme {
  id: string
  label: string
  dark: boolean
  bg: string
  surface: string
  surface2: string
  border: string
  text: string
  muted: string
  brand: string
  accent: string
  user: string
  ok: string
  warn: string
  err: string
  info: string
}

const t = (id: string, label: string, dark: boolean, v: Omit<Theme, 'id' | 'label' | 'dark'>): Theme => ({ id, label, dark, ...v })

/** Themes whose colours come from the shared design tokens (tokens.css); the community palettes set their own. */
const FROM_TOKENS = new Set(['system', 'vara', 'light', 'contrast'])

// The token themes repeat a few of their colours here only to draw the small previews in Settings; a test compares them.
const DARK = { bg: '#0E0F10', surface: '#151617', surface2: '#1C1D1F', border: '#27292B', text: '#ECEDEE', muted: '#8B8E93', brand: '#ECEDEE', accent: '#A695FF', user: '#C3A6FF', ok: '#5CC492', warn: '#E7B450', err: '#F08790', info: '#8FB8F0' }

export const THEMES: Theme[] = [
  t('system', 'Match system', true, DARK),
  t('vara', 'Dark', true, DARK),
  t('light', 'Light', false, { bg: '#F2F3F3', surface: '#FFFFFF', surface2: '#F6F7F7', border: '#E6E8E8', text: '#17191A', muted: '#62666A', brand: '#17191A', accent: '#5638D2', user: '#6B35C9', ok: '#137449', warn: '#845600', err: '#B92B3A', info: '#1D55AE' }),
  t('contrast', 'High contrast', true, { bg: '#000000', surface: '#000000', surface2: '#101112', border: '#FFFFFF', text: '#FFFFFF', muted: '#D0D3D6', brand: '#FFFFFF', accent: '#CABFFF', user: '#DCCBFF', ok: '#7BE8B2', warn: '#FFD36B', err: '#FFA7AF', info: '#B8D4FF' }),
  t('tokyo-night', 'Tokyo Night', true, { bg: '#16161e', surface: '#1a1b26', surface2: '#202335', border: '#2f334d', text: '#c0caf5', muted: '#7982a9', brand: '#7AA2F7', accent: '#7DCFFF', user: '#BB9AF7', ok: '#9ECE6A', warn: '#E0AF68', err: '#F7768E', info: '#7AA2F7' }),
  t('catppuccin', 'Catppuccin', true, { bg: '#181825', surface: '#1e1e2e', surface2: '#262637', border: '#383850', text: '#cdd6f4', muted: '#8087a2', brand: '#CBA6F7', accent: '#89DCEB', user: '#F5C2E7', ok: '#A6E3A1', warn: '#F9E2AF', err: '#F38BA8', info: '#89B4FA' }),
  t('dracula', 'Dracula', true, { bg: '#21222c', surface: '#282a36', surface2: '#303241', border: '#44475a', text: '#f8f8f2', muted: '#8a92b8', brand: '#BD93F9', accent: '#8BE9FD', user: '#FF79C6', ok: '#50FA7B', warn: '#F1FA8C', err: '#FF5555', info: '#8BE9FD' }),
  t('nord', 'Nord', true, { bg: '#2a303c', surface: '#2e3440', surface2: '#363d4b', border: '#434c5e', text: '#e5e9f0', muted: '#8a94a8', brand: '#88C0D0', accent: '#8FBCBB', user: '#B48EAD', ok: '#A3BE8C', warn: '#EBCB8B', err: '#BF616A', info: '#81A1C1' }),
  t('gruvbox', 'Gruvbox', true, { bg: '#1d2021', surface: '#282828', surface2: '#32302f', border: '#504945', text: '#ebdbb2', muted: '#a89984', brand: '#FE8019', accent: '#8EC07C', user: '#D3869B', ok: '#B8BB26', warn: '#FABD2F', err: '#FB4934', info: '#83A598' }),
  t('rose-pine', 'Rosé Pine', true, { bg: '#14121f', surface: '#191724', surface2: '#1f1d2e', border: '#2a2740', text: '#e0def4', muted: '#908caa', brand: '#EBBCBA', accent: '#9CCFD8', user: '#C4A7E7', ok: '#9CCFD8', warn: '#F6C177', err: '#EB6F92', info: '#C4A7E7' }),
  // Midnight: near-black with a blue accent, close to many hosting panels (VARA_THEME=midnight).
  t('midnight', 'Midnight', true, { bg: '#111214', surface: '#18191d', surface2: '#1f2126', border: '#2a2c33', text: '#e8e9ec', muted: '#9a9ca5', brand: '#3b82f6', accent: '#60a5fa', user: '#93c5fd', ok: '#22c55e', warn: '#f59e0b', err: '#ef4444', info: '#60a5fa' }),
  t('mono', 'Monochrome', true, { bg: '#0d0d0d', surface: '#141414', surface2: '#1b1b1b', border: '#2b2b2b', text: '#ededed', muted: '#8a8a8a', brand: '#ffffff', accent: '#cfcfcf', user: '#e0e0e0', ok: '#d0d0d0', warn: '#bdbdbd', err: '#ffffff', info: '#cfcfcf' }),
]

/** The four VARA draws itself; the rest are community palettes, under More colours. */
export const OWN_THEMES = THEMES.filter((x) => FROM_TOKENS.has(x.id))
export const PALETTES = THEMES.filter((x) => !FROM_TOKENS.has(x.id))

export function findTheme(id: string | null | undefined): Theme {
  return THEMES.find((x) => x.id === id) ?? THEMES[0]!
}

const KEY = 'vara.theme'

export function savedTheme(): Theme {
  try {
    // First visit: 'system' follows the operating system.
    return findTheme(localStorage.getItem(KEY))
  } catch {
    return THEMES[0]!
  }
}

/** Whether this browser picked a theme itself (a host's suggested theme only applies to the others). */
export function hasSavedTheme(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}

const mix = (a: string, pct: number, b: string): string => `color-mix(in srgb, ${a} ${pct}%, ${b})`

/** A community palette has thirteen colours; the interface needs more. The missing ones are mixed from what it has. */
export function paletteVars(p: Theme): Record<string, string> {
  const word = p.dark ? 38 : 26
  return {
    '--bg': p.bg,
    '--surface': p.surface,
    '--surface-2': p.surface2,
    '--surface-3': mix(p.text, 14, p.surface),
    '--border': mix(p.text, 12, 'transparent'),
    '--text': p.text,
    '--text-2': mix(p.text, 68, p.muted),
    '--muted': p.muted,
    '--ok': p.ok,
    '--warn': p.warn,
    '--err': p.err,
    '--run': p.accent,
    '--pri': p.text,
    '--on-pri': p.surface,
    '--add': mix(p.ok, 14, p.surface),
    '--add-w': mix(p.ok, word, p.surface),
    '--del': mix(p.err, 14, p.surface),
    '--del-w': mix(p.err, word, p.surface),
    '--syn-k': p.user,
    '--syn-s': p.ok,
    '--syn-f': p.info,
    '--syn-n': p.warn,
  }
}

const VAR_NAMES = Object.keys(paletteVars(THEMES[0]!))

export function applyTheme(theme: Theme): void {
  const root = document.documentElement
  for (const k of VAR_NAMES) root.style.removeProperty(k)
  root.style.removeProperty('color-scheme')
  if (!FROM_TOKENS.has(theme.id)) {
    for (const [k, v] of Object.entries(paletteVars(theme))) root.style.setProperty(k, v)
    root.style.colorScheme = theme.dark ? 'dark' : 'light'
  }
  root.dataset['theme'] = theme.id
  try {
    localStorage.setItem(KEY, theme.id)
  } catch {
    /* not persisted */
  }
}

/** Typefaces. The first is VARA's own and the default; the others are for people who prefer their system's look. */
export interface FontChoice { id: string; label: string; sample: string }
export const FONTS: FontChoice[] = [
  { id: 'vara', label: 'VARA', sample: 'IBM Plex Sans' },
  { id: 'grotesque', label: 'Grotesque', sample: 'Bricolage Grotesque' },
  { id: 'system', label: 'System', sample: 'Segoe UI, SF Pro' },
  { id: 'classic', label: 'Classic', sample: 'Serif headings' },
  { id: 'mono', label: 'Mono', sample: 'Terminal' },
]
const FONT_KEY = 'vara.font'

export function savedFont(): string {
  try {
    const f = localStorage.getItem(FONT_KEY)
    return FONTS.some((x) => x.id === f) ? f! : 'vara'
  } catch {
    return 'vara'
  }
}

export function applyFont(id: string): void {
  document.documentElement.dataset['font'] = id
  try {
    localStorage.setItem(FONT_KEY, id)
  } catch {
    /* not persisted */
  }
}

/** How much fits on the screen. Compact is the default: it is a tool, not a page. */
export const DENSITY_IDS = ['comfortable', 'compact'] as const
export type DensityId = (typeof DENSITY_IDS)[number]

export function savedDensity(): DensityId {
  try {
    return localStorage.getItem('vara.density') === 'comfortable' ? 'comfortable' : 'compact'
  } catch {
    return 'compact'
  }
}
export function applyDensity(id: DensityId): void {
  document.documentElement.dataset['density'] = id
  try {
    localStorage.setItem('vara.density', id)
  } catch {
    /* not persisted */
  }
}
