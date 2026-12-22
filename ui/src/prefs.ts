import { createContext, useContext } from 'react'

/** Interface choices that belong to this browser (not to the host): what to show, not what VARA does. */
export interface Prefs {
  /** Show the model's reasoning stream while it works (owner only; the host never sends it to guests). */
  showThinking: boolean
  /** Name the file or the command on each step. */
  toolDetails: boolean
  /** Open the changes beside the conversation in a wide window. */
  beside: boolean
  /** Wrap long lines in changes and files. */
  wrap: boolean
  /** Show the open sessions as tabs above the page. */
  tabs: boolean
  /** Text size in pixels; the whole interface follows it. */
  size: 12 | 13 | 14 | 16
}

export const DEFAULT_PREFS: Prefs = { showThinking: true, toolDetails: true, beside: true, wrap: false, tabs: false, size: 13 }
export const SIZES: ReadonlyArray<Prefs['size']> = [12, 13, 14, 16]
const KEY = 'vara.prefs'

export function parsePrefs(raw: string | null): Prefs {
  let j: Record<string, unknown> = {}
  try {
    const v = JSON.parse(raw ?? '{}') as unknown
    if (v && typeof v === 'object') j = v as Record<string, unknown>
  } catch {
    /* the defaults */
  }
  const flag = (k: 'showThinking' | 'toolDetails' | 'beside' | 'wrap' | 'tabs'): boolean => (typeof j[k] === 'boolean' ? (j[k] as boolean) : DEFAULT_PREFS[k])
  return {
    showThinking: flag('showThinking'),
    toolDetails: flag('toolDetails'),
    beside: flag('beside'),
    wrap: flag('wrap'),
    tabs: flag('tabs'),
    size: (SIZES as readonly unknown[]).includes(j['size']) ? (j['size'] as Prefs['size']) : DEFAULT_PREFS.size,
  }
}

export function savedPrefs(): Prefs {
  try {
    return parsePrefs(localStorage.getItem(KEY))
  } catch {
    return DEFAULT_PREFS
  }
}

export function storePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    /* private mode: the choice lasts for this tab only */
  }
}

/** The interface is drawn at 13 px; other sizes scale all of it, so nothing falls out of line. */
export const applySize = (size: Prefs['size']): void => document.documentElement.style.setProperty('--zoom', String(size / 13))

export const PrefsContext = createContext<{ prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void }>({ prefs: DEFAULT_PREFS, setPrefs: () => {} })
export const usePrefs = (): { prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void } => useContext(PrefsContext)
