import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, api as call } from '../api'
import { useRegisterCommands, type Cmd } from '../commands'
import { useT } from '../i18n'
import {
  DEFAULT_LAYOUT,
  LIMITS,
  PRESETS,
  applyPreset,
  canSplit,
  closeWork,
  fitToWindow,
  loadLayout,
  matchPreset,
  modeFor,
  setNav,
  setTalk,
  showWork,
  sizeFromDrag,
  sizeFromKey,
  splitFromDrag,
  splitFromKey,
  storeLayout,
  type LayoutState,
  type PresetId,
  type WorkTab,
} from '../layout'
import { usePrefs } from '../prefs'
import { closeTab as closeTabIn, loadTabs, moveTab, openTab, splitWith, stepTab, storeTabs, swapSplit, unsplit, type TabsState } from '../tabs'
import type { SessionSummary } from '../types'
import type { Route } from './Sidebar'
import { Splitter } from './Splitter'
import { nameOf } from '../status'
import { TabBar } from './TabBar'

export interface WorkbenchApi {
  layout: LayoutState
  /** One column: the conversation and the work take turns (a small window, or two sessions side by side). */
  single: boolean
  /** In one column: which side shows. */
  showing: 'talk' | 'work'
  show: (what: 'talk' | 'work') => void
  /** The conversation's width beside the work, in pixels. */
  talkWidth: number
  resizeTalk: (size: number) => void
  focused: string | null
  setFocused: (id: string) => void
  openWork: (tab: WorkTab, toggle?: boolean) => void
  closeWork: () => void
  closeTab: (id: string) => void
  preset: PresetId | null
  setPreset: (p: PresetId) => void
  tabs: TabsState
}

export const WorkbenchContext = createContext<WorkbenchApi | null>(null)
/** Null outside the workbench (tests, isolated renders). */
export const useWorkbench = (): WorkbenchApi | null => useContext(WorkbenchContext)

function useWidth(): number {
  const [w, setW] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth))
  useEffect(() => {
    const on = (): void => setW(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return w
}

const isRtl = (): boolean => document.documentElement.dir === 'rtl'
/** The text size setting zooms the page; pointer distances and window widths are divided by it. */
export const pageZoom = (): number => Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1

/**
 * The workbench: the sidebar, and one framed sheet with the page in it. A session draws its own header, conversation
 * and work pane inside the sheet. Sizes are draggable, keyboard-resizable, remembered per browser and reset by a
 * double click. In a small window the sidebar is a drawer and the conversation and the work become tabs.
 */
export function Workbench({
  sessions,
  route,
  onRoute,
  nav,
  navOpen,
  page,
  renderSession,
  sessionsLoaded,
}: {
  sessions: SessionSummary[]
  route: Route
  onRoute: (r: Route) => void
  nav: (x: { onSplit: (id: string) => void }) => ReactNode
  /** Small windows only: the sidebar drawer is open. */
  navOpen: boolean
  /** Any non-session page (home, settings). */
  page: ReactNode
  renderSession: (id: string, role: 'main' | 'split') => ReactNode
  /** The session list has arrived (so a missing session really is missing). */
  sessionsLoaded?: boolean
}) {
  const t = useT()
  const { prefs } = usePrefs()
  const width = useWidth() / (typeof document === 'undefined' ? 1 : pageZoom())
  const [layout, setLayout] = useState<LayoutState>(loadLayout)
  const beside = useRef(prefs.beside)
  useEffect(() => {
    // Turning "open changes beside the conversation" on or off acts now, and holds for the next sessions.
    if (beside.current === prefs.beside) return
    beside.current = prefs.beside
    setLayout((l) => ({ ...l, work: { ...l.work, open: prefs.beside } }))
  }, [prefs.beside])
  const [tabs, setTabs] = useState<TabsState>(loadTabs)
  const [focused, setFocusedState] = useState<string | null>(null)
  const [showing, setShowing] = useState<'talk' | 'work'>('talk')
  const [dragTab, setDragTab] = useState<string | null>(null)
  const editors = useRef<HTMLDivElement>(null)
  const narrow = modeFor(width) === 'narrow'
  const inSession = route.page === 'session'

  // Remember the layout and the open tabs (debounced: dragging updates them continuously).
  useEffect(() => {
    const id = setTimeout(() => storeLayout(layout), 250)
    return () => clearTimeout(id)
  }, [layout])
  useEffect(() => storeTabs(tabs), [tabs])

  // The route decides which session is in the main pane.
  useEffect(() => {
    if (route.page !== 'session') return
    setTabs((s) => (s.active === route.id && s.open.includes(route.id) ? s : openTab(s, route.id)))
    setShowing('talk')
  }, [route])

  const update = useCallback((fn: (l: LayoutState) => LayoutState) => setLayout((l) => fn(l)), [])
  const activate = useCallback((id: string) => onRoute({ page: 'session', id }), [onRoute])

  const closeTab = useCallback(
    (id: string) => {
      const next = closeTabIn(tabs, id)
      setTabs(next)
      if (route.page === 'session' && route.id === id) onRoute(next.active ? { page: 'session', id: next.active } : { page: 'home' })
    },
    [tabs, route, onRoute],
  )

  const showSplit = !!tabs.split && canSplit(width) && inSession
  const mainId = route.page === 'session' ? route.id : null
  const splitId = showSplit ? tabs.split : null
  const focusId = focused && (focused === mainId || focused === splitId) ? focused : mainId
  const single = narrow || showSplit
  const fit = fitToWindow(layout, width)
  const preset = matchPreset(layout)

  const api: WorkbenchApi = useMemo(
    () => ({
      layout,
      single,
      showing,
      show: setShowing,
      talkWidth: fit.talk,
      resizeTalk: (size) => update((l) => setTalk(l, size)),
      focused: focusId,
      setFocused: setFocusedState,
      openWork: (tab, toggle) => {
        if (single) {
          setShowing((s) => (toggle && s === 'work' && layout.work.tab === tab ? 'talk' : 'work'))
          update((l) => ({ ...l, work: { ...l.work, tab } }))
        } else update((l) => showWork(l, tab, toggle))
      },
      closeWork: () => (single ? setShowing('talk') : update(closeWork)),
      closeTab,
      preset,
      setPreset: (p) => update((l) => applyPreset(l, p)),
      tabs,
    }),
    [layout, single, showing, fit.talk, focusId, update, closeTab, preset, tabs],
  )

  // `/sessions` brings the sidebar into view.
  useEffect(() => {
    const on = (): void => update((l) => setNav(l, { open: true }))
    window.addEventListener('vara:sessions', on)
    return () => window.removeEventListener('vara:sessions', on)
  }, [update])

  // A tab whose session no longer exists (deleted, another host) is dropped, once, when the list is known.
  const checked = useRef(new Set<string>())
  useEffect(() => {
    if (!sessionsLoaded) return
    for (const id of tabs.open) {
      if (checked.current.has(id) || sessions.some((s) => s.id === id)) continue
      checked.current.add(id)
      call('GET', `/api/sessions/${encodeURIComponent(id)}`).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) setTabs((s) => closeTabIn(s, id))
      })
    }
  }, [sessionsLoaded, sessions, tabs.open])

  /* ---- keyboard ---- */
  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        // Alt+←/→ walks the open tabs (the terminal's keys); the browser's "back" is not wanted here.
        const id = stepTab(tabs, (e.key === 'ArrowRight') !== isRtl() ? 1 : -1)
        if (id) (e.preventDefault(), activate(id))
      } else if (e.altKey && e.shiftKey && !mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tabs.active) {
        // Alt+Shift+←/→ moves the active tab (the keyboard way to reorder).
        const to = stepTab(tabs, (e.key === 'ArrowRight') !== isRtl() ? 1 : -1)
        if (to && to !== tabs.active) (e.preventDefault(), setTabs((s) => moveTab(s, s.active!, to)))
      } else if (e.altKey && !mod && e.key.toLowerCase() === 'w' && tabs.active) {
        e.preventDefault()
        closeTab(tabs.active)
      } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        update((l) => setNav(l, { open: !l.nav.open }))
      } else if (mod && !e.shiftKey && !e.altKey && e.key === '.') {
        e.preventDefault()
        if (inSession) api.openWork(layout.work.tab, true)
      } else if (mod && !e.shiftKey && !e.altKey && e.key === '`') {
        e.preventDefault()
        if (inSession) api.openWork('terminal', true)
      } else if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        if (inSession) api.openWork('agents', true)
      } else if (mod && !e.shiftKey && !e.altKey && e.key === '\\') {
        e.preventDefault()
        if (tabs.split) setTabs(unsplit)
        else {
          const other = tabs.open.find((x) => x !== tabs.active)
          if (other) setTabs((s) => splitWith(s, other))
        }
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, layout, inSession, single, showing, activate, closeTab, update])

  /* ---- commands (palette and slash) ---- */
  const cmds: Cmd[] = useMemo(() => {
    const list: Cmd[] = []
    const add = (c: Cmd): void => void list.push(c)
    for (const p of PRESETS) add({ id: `wb:preset:${p.id}`, slash: `layout-${p.id}`, group: 'layout', title: `${t('wb_layout')}: ${t(`wb_preset_${p.id}` as 'wb_preset_focus')}`, run: () => update((l) => applyPreset(l, p.id)) })
    add({ id: 'wb:reset', slash: 'layout-reset', group: 'layout', title: t('wb_resetLayout'), run: () => update(() => DEFAULT_LAYOUT) })
    add({ id: 'wb:nav', group: 'layout', title: t('wb_navToggle'), shortcut: 'Ctrl B', run: () => update((l) => setNav(l, { open: !l.nav.open })) })
    if (inSession) {
      add({ id: 'wb:work', group: 'layout', title: t('wb_work'), shortcut: 'Ctrl .', run: () => api.openWork(layout.work.tab, true) })
      add({ id: 'wb:terminal', slash: 'dock', group: 'layout', title: t('tab_terminal'), shortcut: 'Ctrl `', run: () => api.openWork('terminal', true) })
      add({ id: 'wb:changes', slash: 'changes', group: 'session', title: t('tab_changes'), description: t('ch_openHelp'), run: () => api.openWork('changes') })
      add({ id: 'wb:agents', slash: 'agents', group: 'session', title: t('ag_open'), description: t('ag_openHelp'), shortcut: 'Ctrl Shift A', run: () => api.openWork('agents') })
      if (tabs.split) {
        add({ id: 'wb:unsplit', slash: 'unsplit', group: 'layout', title: t('wb_unsplit'), shortcut: 'Ctrl \\', run: () => setTabs(unsplit) })
        add({ id: 'wb:swap', group: 'layout', title: t('wb_swap'), run: () => setTabs(swapSplit) })
      } else if (tabs.open.length > 1) {
        add({ id: 'wb:split', slash: 'split', group: 'layout', title: t('wb_split'), shortcut: 'Ctrl \\', run: () => setTabs((s) => splitWith(s, s.open.find((x) => x !== s.active) ?? '')) })
      }
    }
    if (tabs.active) add({ id: 'wb:close', slash: 'close', group: 'go', title: t('wb_closeTab'), shortcut: 'Alt W', run: () => closeTab(tabs.active!) })
    if (tabs.open.length > 1) {
      add({ id: 'wb:next', group: 'go', title: t('wb_nextTab'), shortcut: 'Alt →', run: () => (stepTab(tabs, 1) ? activate(stepTab(tabs, 1)!) : undefined) })
      add({ id: 'wb:prev', group: 'go', title: t('wb_prevTab'), shortcut: 'Alt ←', run: () => (stepTab(tabs, -1) ? activate(stepTab(tabs, -1)!) : undefined) })
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, inSession, layout.work.tab, tabs, single, showing, activate, closeTab, update])
  useRegisterCommands('workbench', cmds)

  const navShown = !narrow && layout.nav.open
  const rtl = isRtl()
  const edDrop = (zone: 'here' | 'beside', e: React.DragEvent): void => {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/vara-tab') || dragTab
    setDragTab(null)
    if (!id) return
    if (zone === 'here') activate(id)
    else if (id !== tabs.active) setTabs((s) => splitWith(s, id))
  }
  const focusOn = (id: string): { onMouseDownCapture: () => void; onFocusCapture: () => void } => ({ onMouseDownCapture: () => setFocusedState(id), onFocusCapture: () => setFocusedState(id) })

  return (
    <WorkbenchContext.Provider value={api}>
      <div className="wb" data-mode={narrow ? 'narrow' : 'wide'} data-nav={navShown ? 'open' : undefined}>
        <div className="wb-nav" style={navShown ? { width: fit.nav } : undefined} hidden={!narrow && !navShown} data-open={navOpen ? 'true' : undefined}>
          {nav({ onSplit: (id) => (inSession ? setTabs((s) => splitWith(s, id)) : activate(id)) })}
        </div>
        {navShown ? (
          <Splitter
            label={t('wb_resizeNav')}
            now={fit.nav}
            min={LIMITS.nav.min}
            max={LIMITS.nav.max}
            start={() => layout.nav.size}
            onMove={(v, dx) => update((l) => setNav(l, { size: sizeFromDrag('nav', v, dx, rtl) }))}
            onKey={(e) => {
              const n = sizeFromKey('nav', layout.nav.size, e.key, e.shiftKey, rtl)
              if (n !== null) (e.preventDefault(), update((l) => setNav(l, { size: n })))
            }}
            onReset={() => update((l) => setNav(l, { size: LIMITS.nav.def }))}
          />
        ) : null}

        <div className="sheet">
          {prefs.tabs && tabs.open.length ? (
            <TabBar
              tabs={tabs}
              activeId={mainId}
              titleOf={(id) => nameOf(sessions.find((s) => s.id === id)?.objective ?? id.slice(0, 8))}
              stateOf={(id) => sessions.find((s) => s.id === id)?.state ?? 'idle'}
              canSplit={canSplit(width) && !narrow}
              onActivate={activate}
              onClose={closeTab}
              onMove={(a, b) => setTabs((s) => moveTab(s, a, b))}
              onSplit={(id) => setTabs((s) => splitWith(s, id))}
              onUnsplit={() => setTabs(unsplit)}
              onSwap={() => setTabs(swapSplit)}
              onNew={() => onRoute({ page: 'home' })}
              onDragTab={setDragTab}
              homeActive={route.page === 'home'}
            />
          ) : null}
          <div className={`wb-editors${showSplit ? ' is-split' : ''}`} ref={editors}>
            {inSession && mainId ? (
              <>
                <div className={`wb-editor${focusId === mainId && showSplit ? ' is-focus' : ''}`} style={showSplit ? { flexBasis: `${layout.split * 100}%` } : undefined} {...focusOn(mainId)}>
                  {renderSession(mainId, 'main')}
                </div>
                {showSplit && splitId ? (
                  <>
                    <Splitter
                      label={t('wb_resizeSplit')}
                      now={layout.split * 100}
                      min={22}
                      max={78}
                      start={() => layout.split}
                      onMove={(v, dx) => update((l) => ({ ...l, split: splitFromDrag(v, dx, (editors.current?.clientWidth ?? 0), rtl) }))}
                      onKey={(e) => {
                        const n = splitFromKey(layout.split, e.key, e.shiftKey, rtl)
                        if (n !== null) (e.preventDefault(), update((l) => ({ ...l, split: n })))
                      }}
                      onReset={() => update((l) => ({ ...l, split: 0.5 }))}
                    />
                    <div className={`wb-editor${focusId === splitId ? ' is-focus' : ''}`} {...focusOn(splitId)}>
                      {renderSession(splitId, 'split')}
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              page
            )}
            {dragTab && !narrow ? (
              <div className="wb-drop" aria-hidden="true">
                <div className="wb-drop-zone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => edDrop('here', e)}>
                  {t('wb_dropHere')}
                </div>
                {canSplit(width) ? (
                  <div className="wb-drop-zone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => edDrop('beside', e)}>
                    {t('wb_dropBeside')}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </WorkbenchContext.Provider>
  )
}
