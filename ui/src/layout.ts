/**
 * Workbench layout math: pane sizes, limits, presets, persistence. Pure (no DOM), so it is unit-tested.
 * Sizes are CSS pixels. The sidebar sits at the inline start, then the conversation, then the pane with the work
 * (proof, changes, terminal…), so the same numbers work in left-to-right and right-to-left.
 */

export type PaneId = 'nav' | 'talk'
export type WorkTab = 'proof' | 'changes' | 'terminal' | 'preview' | 'browser' | 'files' | 'agents' | 'cost' | 'tools' | 'log'
export type PresetId = 'focus' | 'review' | 'agents' | 'preview'

export interface LayoutState {
  nav: { size: number; open: boolean }
  /** The conversation's width while the work pane is open; closed, it takes the whole window. */
  talk: { size: number }
  work: { open: boolean; tab: WorkTab }
  /** Share of the width given to the first session when two are shown side by side. */
  split: number
}

export interface Limits { min: number; max: number; def: number }

export const LIMITS: Record<PaneId, Limits> = {
  nav: { min: 200, max: 420, def: 248 },
  talk: { min: 340, max: 900, def: 480 },
}
/** The work pane never gets narrower than this; the conversation gives way first. */
export const MIN_WORK = 380
export const SPLIT_MIN = 0.22
export const SPLIT_MAX = 0.78
/** Below this width there is one column: the conversation and the work share it as tabs, and the sidebar is a drawer. */
export const NARROW = 960
/** Below this width only one session shows (no split view). */
export const NO_SPLIT = 1100
export const KEY_STEP = 16
export const KEY_STEP_BIG = 64

export const WORK_TABS: WorkTab[] = ['proof', 'changes', 'terminal', 'preview', 'browser', 'files', 'agents', 'cost', 'tools', 'log']

export const DEFAULT_LAYOUT: LayoutState = {
  nav: { size: LIMITS.nav.def, open: true },
  talk: { size: LIMITS.talk.def },
  work: { open: true, tab: 'changes' },
  split: 0.5,
}

const KEY = 'vara.layout.v2'

export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n))
const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

export function clampSize(pane: PaneId, size: number): number {
  const l = LIMITS[pane]
  return Math.round(clamp(size, l.min, l.max))
}
export function clampSplit(v: number): number {
  return Math.round(clamp(v, SPLIT_MIN, SPLIT_MAX) * 1000) / 1000
}

/** New size from a drag along the x axis (right = positive). Both panes sit before their handle, so they grow toward the inline end. */
export function sizeFromDrag(pane: PaneId, startSize: number, delta: number, rtl: boolean): number {
  return clampSize(pane, startSize + (rtl ? -delta : delta))
}

/** A key pressed on a splitter. Returns the new size, or null when the key means nothing here. */
export function sizeFromKey(pane: PaneId, size: number, key: string, shift: boolean, rtl: boolean): number | null {
  const step = shift ? KEY_STEP_BIG : KEY_STEP
  const l = LIMITS[pane]
  if (key === 'Home') return l.min
  if (key === 'End') return l.max
  if (key === 'Enter') return l.def
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null
  return clampSize(pane, size + ((key === 'ArrowRight') !== rtl ? step : -step))
}

/** The same for the divider between two sessions (a fraction of the width). */
export function splitFromKey(split: number, key: string, shift: boolean, rtl: boolean): number | null {
  const step = shift ? 0.1 : 0.03
  if (key === 'Home') return SPLIT_MIN
  if (key === 'End') return SPLIT_MAX
  if (key === 'Enter') return 0.5
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null
  return clampSplit(split + ((key === 'ArrowRight') !== rtl ? step : -step))
}
export function splitFromDrag(startSplit: number, delta: number, width: number, rtl: boolean): number {
  if (width <= 0) return startSplit
  return clampSplit(startSplit + (rtl ? -delta : delta) / width)
}

export type Mode = 'wide' | 'narrow'
export const modeFor = (width: number): Mode => (width < NARROW ? 'narrow' : 'wide')
export const canSplit = (width: number): boolean => width >= NO_SPLIT

/**
 * Make the layout fit a window: the work pane keeps its minimum, so the conversation gives way first, then the
 * sidebar. The stored sizes are not changed (only what is shown), so enlarging the window brings the layout back.
 */
export function fitToWindow(layout: LayoutState, width: number): { nav: number; talk: number } {
  let nav = layout.nav.open ? layout.nav.size : 0
  let talk = layout.talk.size
  let over = nav + talk + MIN_WORK - width
  if (over > 0) {
    const take = Math.min(over, talk - LIMITS.talk.min)
    talk -= take
    over -= take
  }
  if (over > 0 && nav) nav -= Math.min(over, nav - LIMITS.nav.min)
  return { nav, talk }
}

/** Layout presets. Each is a complete answer to "what am I doing right now". */
export const PRESETS: Array<{ id: PresetId; layout: Pick<LayoutState, 'nav' | 'talk' | 'work'> }> = [
  { id: 'focus', layout: { nav: { size: LIMITS.nav.def, open: false }, talk: { size: LIMITS.talk.def }, work: { open: false, tab: 'changes' } } },
  { id: 'review', layout: { nav: { size: LIMITS.nav.def, open: true }, talk: { size: LIMITS.talk.def }, work: { open: true, tab: 'changes' } } },
  { id: 'agents', layout: { nav: { size: LIMITS.nav.def, open: true }, talk: { size: 420 }, work: { open: true, tab: 'agents' } } },
  { id: 'preview', layout: { nav: { size: LIMITS.nav.def, open: false }, talk: { size: 420 }, work: { open: true, tab: 'preview' } } },
]

export function applyPreset(layout: LayoutState, id: PresetId): LayoutState {
  const p = PRESETS.find((x) => x.id === id)
  return p ? { ...layout, ...p.layout } : layout
}

/** Which preset (if any) the current layout equals. */
export function matchPreset(layout: LayoutState): PresetId | null {
  for (const { id, layout: l } of PRESETS) {
    const nav = l.nav.open === layout.nav.open && (!l.nav.open || l.nav.size === layout.nav.size)
    const work = l.work.open === layout.work.open && (!l.work.open || (l.work.tab === layout.work.tab && l.talk.size === layout.talk.size))
    if (nav && work) return id
  }
  return null
}

export function setNav(layout: LayoutState, patch: Partial<LayoutState['nav']>): LayoutState {
  return { ...layout, nav: { size: clampSize('nav', patch.size ?? layout.nav.size), open: patch.open ?? layout.nav.open } }
}
export function setTalk(layout: LayoutState, size: number): LayoutState {
  return { ...layout, talk: { size: clampSize('talk', size) } }
}

/** Show the work pane on a tab (or close it when it already shows that tab). */
export function showWork(layout: LayoutState, tab: WorkTab, toggle = false): LayoutState {
  return { ...layout, work: { open: !(toggle && layout.work.open && layout.work.tab === tab), tab } }
}
export const closeWork = (layout: LayoutState): LayoutState => ({ ...layout, work: { ...layout.work, open: false } })

/** Read a stored layout. Anything wrong with it falls back to the default for that field. */
export function parseLayout(raw: string | null | undefined): LayoutState {
  if (!raw) return DEFAULT_LAYOUT
  let j: unknown
  try {
    j = JSON.parse(raw)
  } catch {
    return DEFAULT_LAYOUT
  }
  if (!j || typeof j !== 'object') return DEFAULT_LAYOUT
  const part = (k: string): Record<string, unknown> => ((j as Record<string, unknown>)[k] ?? {}) as Record<string, unknown>
  const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d)
  return {
    nav: { size: clampSize('nav', finite(part('nav')['size'], LIMITS.nav.def)), open: bool(part('nav')['open'], true) },
    talk: { size: clampSize('talk', finite(part('talk')['size'], LIMITS.talk.def)) },
    work: { open: bool(part('work')['open'], true), tab: WORK_TABS.includes(part('work')['tab'] as WorkTab) ? (part('work')['tab'] as WorkTab) : DEFAULT_LAYOUT.work.tab },
    split: clampSplit(finite((j as Record<string, unknown>)['split'], 0.5)),
  }
}

export const serializeLayout = (l: LayoutState): string => JSON.stringify(l)

export function loadLayout(): LayoutState {
  try {
    return parseLayout(localStorage.getItem(KEY))
  } catch {
    return DEFAULT_LAYOUT
  }
}
export function storeLayout(l: LayoutState): void {
  try {
    localStorage.setItem(KEY, serializeLayout(l))
  } catch {
    /* private mode: the layout lasts for this tab only */
  }
}
