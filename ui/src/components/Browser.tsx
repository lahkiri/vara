import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { api, ApiError, browserFrame } from '../api'
import { buttonOf, editOf, escapeLeaves, FingerAsMouse, FingerAsTouch, InputLine, keyMeaning, place, wheelOf, type InputEvent } from '../browser-input'
import { fit, sameSize, sizeFor, watchFrames, type Line, type Size, type Watching } from '../browser-live'
import { LangContext, useT, type Key } from '../i18n'
import type { BrowserNow, BrowserState } from '../types'
import { ErrorNote } from './ErrorNote'
import { Picker } from './Picker'
import { useToast } from './toast'
import { Button, Icon, Menu, MenuItem } from './ui'
import { pageZoom } from './Workbench'

type T = ReturnType<typeof useT>
type Act = { do: 'go'; url: string } | { do: 'back' | 'forward' | 'reload' | 'close' | 'newTab' | 'copy' } | { do: 'tab' | 'closeTab'; tab: number } | { do: 'dialog'; accept: boolean; text?: string } | { do: 'choose'; id: number; n: number }
type Box = { width: number; height: number }

const base = (sessionId: string): string => `/api/sessions/${encodeURIComponent(sessionId)}/browser`

/** An address as people read it: the usual https:// goes without saying, anything else is written out. */
export const readable = (url: string): string => (/^about:blank/.test(url) ? '' : url.replace(/^https:\/\//, '').replace(/^([^/?#]+)\/$/, '$1'))
export const hostIn = (url: string): string => {
  try {
    return /^https?:/.test(url) ? new URL(url).host.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}
const accountWord = (name: string, t: T): string => (name === 'main' ? t('bw_main') : name === 'private' ? t('bw_private') : `⁨${name}⁩`)

function useShown(): boolean {
  const [shown, setShown] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  useEffect(() => {
    const on = (): void => setShown(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return shown
}

/** The page's own area is always left to right; what VARA draws over it follows VARA's language again. */
const useDir = (): 'rtl' | 'ltr' => (useContext(LangContext).lang === 'ar' ? 'rtl' : 'ltr')

/** Which of two answers is newer: the one the page already has, or this one. A host that started again counts from the start. */
export const newer = (now: BrowserState | null, next: BrowserState, asked?: number | null): boolean => !now || next.rev >= now.rev || (asked !== undefined && asked === now.rev)

/** The browser's state, kept fresh: the host answers when something changed. */
function useBrowserState(sessionId: string, on: boolean): { state: BrowserState | null; error: unknown; take: (s: BrowserState) => void } {
  const [state, setState] = useState<BrowserState | null>(null)
  const [error, setError] = useState<unknown>(null)
  const now = useRef<BrowserState | null>(null)
  const take = useCallback((s: BrowserState, asked?: number | null) => {
    if (newer(now.current, s, asked)) setState((now.current = s))
  }, [])
  useEffect(() => {
    if (!on) return
    const stop = new AbortController()
    const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
    void (async () => {
      let fails = 0
      while (!stop.signal.aborted) {
        const rev = now.current?.rev ?? null
        const from = Date.now()
        try {
          const s = await api<BrowserState>('GET', `${base(sessionId)}${rev === null ? '' : `?rev=${rev}`}`, undefined, { signal: stop.signal })
          if (stop.signal.aborted) return
          fails = 0
          setError(null)
          take(s, rev)
          if (rev !== null && s.rev === rev && Date.now() - from < 1000) await nap(1000)
        } catch (e) {
          if (stop.signal.aborted) return
          // A host that does not know this address will not learn it; everything else comes back.
          if (e instanceof ApiError && [401, 403, 404].includes(e.status)) return setError(e)
          if (++fails > 1 && !now.current) setError(e)
          await nap(Math.min(8000, 500 * 2 ** fails))
        }
      }
    })()
    return () => stop.abort()
  }, [sessionId, on, take])
  return { state, error, take }
}

/** Text that arrives later, onto the person's clipboard. False = this browser refused. */
async function toClipboard(text: Promise<string>): Promise<boolean> {
  const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard
  // Safari only allows it inside the press itself, so it is given the promise.
  if (clip?.write && typeof ClipboardItem !== 'undefined') {
    try {
      await clip.write([new ClipboardItem({ 'text/plain': text.then((s) => new Blob([s], { type: 'text/plain' })) })])
      return true
    } catch {
      /* the next way */
    }
  }
  const s = await text
  try {
    if (clip) return await clip.writeText(s).then(() => true)
  } catch {
    /* the next way */
  }
  // An address without https has no clipboard; the old way still works there.
  const was = document.activeElement as HTMLElement | null
  const el = document.createElement('textarea')
  el.value = s
  el.style.cssText = 'position:fixed;opacity:0'
  document.body.append(el)
  el.select()
  const ok = document.execCommand('copy')
  el.remove()
  was?.focus?.({ preventScroll: true })
  return ok
}

/* ---------------------------------------------------------------- the page itself */

interface StageProps {
  sessionId: string
  state: BrowserState
  /** Pictures are fetched: the tab is shown, and this session is the one being worked in. */
  live: boolean
  onLine: (l: Line) => void
  onBox: (b: Box) => void
  onTyping: (on: boolean) => void
  /** They used the page on this device: it should fit here from now on. */
  onUsed: () => void
  act: (a: Act) => void
  copy: (after: () => Promise<void>, cut: (() => void) | null) => void
  onAddress: () => void
  sink: RefObject<HTMLTextAreaElement>
  children?: ReactNode
}

/** What the field that listens always holds, so that an on-screen keyboard has something to delete. */
const REST = ' '

/**
 * The live picture, and the person's hands on it while they hold the browser. The picture is never mirrored and never
 * moves anything around it: its place comes from the page's size, not from the picture that arrives.
 */
function Stage({ sessionId, state, live, onLine, onBox, onTyping, onUsed, act, copy, onAddress, sink, children }: StageProps) {
  const t = useT()
  const stage = useRef<HTMLDivElement>(null)
  const pic = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const watching = useRef<Watching | null>(null)
  const line = useRef<InputLine | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [page, setPage] = useState<Box>(state.size)
  const [drawn, setDrawn] = useState(false)
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null)
  const [spot, setSpot] = useState({ x: 0, y: 0 })
  const [writing, setWriting] = useState(false)
  const held = state.holder === 'person'
  const tab = state.tabs.find((x) => x.id === state.active)
  const name = tab?.title || (tab ? readable(tab.url) : '') || t('bw_blank')
  const now = useRef({ held, state, onUsed, act, copy, onAddress })
  now.current = { held, state, onUsed, act, copy, onAddress }

  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const read = (): void => {
      const b = { width: el.clientWidth, height: el.clientHeight }
      setBox((o) => (o && o.width === b.width && o.height === b.height ? o : b))
      onBox(b)
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [onBox])

  // An on-screen keyboard covers the window instead of shrinking it on some phones: the page gets what is left.
  const [covered, setCovered] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const on = (): void => {
      const gone = window.innerHeight - vv.height
      setCovered(document.activeElement === sink.current && vv.scale < 1.05 && gone > 120 ? Math.round(gone / pageZoom()) : 0)
    }
    vv.addEventListener('resize', on)
    return () => vv.removeEventListener('resize', on)
  }, [sink])

  useEffect(() => {
    if (!live) return
    const w = watchFrames<ImageBitmap>({
      ask: (after, signal) => browserFrame(sessionId, after, signal),
      decode: (b) => createImageBitmap(b),
      show: (f) => {
        const c = canvas.current
        if (!c) return f.picture.close()
        if (c.width !== f.picture.width || c.height !== f.picture.height) ((c.width = f.picture.width), (c.height = f.picture.height))
        c.getContext('2d', { alpha: false })?.drawImage(f.picture, 0, 0)
        f.picture.close()
        setDrawn(true)
        if (f.width && f.height) setPage((p) => (p.width === f.width && p.height === f.height ? p : { width: f.width, height: f.height }))
      },
      drop: (p) => p.close(),
      onLine,
    })
    watching.current = w
    return () => {
      w.stop()
      watching.current = null
      onLine('ok')
    }
  }, [sessionId, live, onLine])

  useEffect(() => {
    if (!held) return
    const l = new InputLine((events) => api('POST', `${base(sessionId)}/input`, { events }), {
      // Refused or lost: the state and the picture say what happened. Sending it again later would be worse.
      failed: () => undefined,
      trip: (ms) => watching.current?.trip(ms),
    })
    line.current = l
    return () => {
      l.close()
      line.current = null
    }
  }, [held, sessionId])
  // Given back while they were typing: the keyboard belongs to VARA again.
  useEffect(() => {
    if (!held && document.activeElement === sink.current) sink.current?.blur()
  }, [held, sink])

  const rect = fit(page, box ?? { width: 0, height: 0 })
  const scale = page.width ? rect.width / page.width : 1
  const at = (p: { clientX: number; clientY: number }): { x: number; y: number } => place(p, pic.current!.getBoundingClientRect())
  const push = (...e: InputEvent[]): void => line.current?.push(...e)
  const listen = (p?: { x: number; y: number }): void => {
    if (p) setSpot(p)
    sink.current?.focus({ preventScroll: true })
  }
  const closeMenu = (): boolean => {
    const m = now.current.state.menu
    if (m) now.current.act({ do: 'choose', id: m.id, n: -1 })
    return !!m
  }

  // Wheel and touch must be able to stop the page around them, which React's own listeners cannot.
  const hand = useRef({ rect, scale, page })
  hand.current = { rect, scale, page }
  useEffect(() => {
    const el = pic.current
    if (!el || !held) return
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const { page: pg, scale: k } = hand.current
      push({ t: 'wheel', ...at(e), ...wheelOf(e, pg, k) })
    }
    const finger = new FingerAsMouse()
    const tap = new FingerAsTouch((e) => push(...e))
    const spots = (list: TouchList): Array<{ x: number; y: number }> => [...list].slice(0, 5).map(at)
    const touch = (e: TouchEvent): void => {
      if (e.cancelable) e.preventDefault()
      const one = e.changedTouches[0]
      if (!one) return
      if (e.type === 'touchstart' && e.touches.length === 1 && closeMenu()) return
      const phase = e.type === 'touchstart' ? 'start' : e.type === 'touchmove' ? 'move' : 'end'
      if (now.current.state.size.mobile) {
        if (phase === 'end' ? !e.touches.length : true) tap[phase](spots(phase === 'end' ? e.changedTouches : e.touches), { px: one.clientX, py: one.clientY })
      } else {
        const p = { ...at(one), px: one.clientX, py: one.clientY }
        if (phase === 'start') push(...finger.start(p))
        else if (phase === 'move') push(...finger.move(p, hand.current.scale))
        else if (e.type === 'touchcancel') finger.cancel()
        else push(...finger.end(Date.now()))
      }
      if (phase === 'end') {
        setSpot(at(one))
        now.current.onUsed()
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) el.addEventListener(k, touch, { passive: false })
    return () => {
      tap.stop()
      el.removeEventListener('wheel', wheel)
      for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) el.removeEventListener(k, touch)
    }
  }, [held])

  // On-screen keyboards and input methods say what they did as edits, not as keys.
  useEffect(() => {
    const el = sink.current
    if (!el) return
    const before = (e: InputEvent2): void => {
      if (e.isComposing || /composition/i.test(e.inputType)) return
      const ev = editOf(e.inputType, e.data)
      e.preventDefault()
      if (ev) push(ev)
    }
    el.addEventListener('beforeinput', before as EventListener)
    return () => el.removeEventListener('beforeinput', before as EventListener)
  }, [sink])
  const rest = (): void => {
    const el = sink.current
    if (!el) return
    el.value = REST
    el.setSelectionRange(REST.length, REST.length)
  }

  const esc = useRef(0)
  const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform)
  const onKey = (e: React.KeyboardEvent): void => {
    // Nothing pressed here may reach VARA's own shortcuts.
    e.stopPropagation()
    const n = e.nativeEvent
    if (e.key === 'Escape' && !n.isComposing) {
      e.preventDefault()
      if (escapeLeaves(esc.current, Date.now())) {
        esc.current = 0
        return pic.current?.focus({ preventScroll: true })
      }
      esc.current = Date.now()
    } else esc.current = 0
    const m = keyMeaning({ key: n.key, code: n.code, keyCode: n.keyCode, altKey: n.altKey, ctrlKey: n.ctrlKey, metaKey: n.metaKey, shiftKey: n.shiftKey, isComposing: n.isComposing, altGraph: n.getModifierState('AltGraph') }, mac)
    if (m.do === 'let') return
    e.preventDefault()
    if (m.do === 'send') push(m.event)
    else if (m.do === 'act') now.current.act({ do: m.act })
    else if (m.do === 'address') now.current.onAddress()
    else if (m.do === 'copy') now.current.copy(() => line.current?.settled() ?? Promise.resolve(), m.cut ? () => push(m.cut!) : null)
  }

  useEffect(() => {
    if (!tip) return
    const id = setTimeout(() => setTip(null), 2600)
    return () => clearTimeout(id)
  }, [tip])

  return (
    <div className="bw-stage" ref={stage} dir="ltr" style={covered ? { marginBlockEnd: covered } : undefined}>
      <div
        ref={pic}
        className={`bw-pic${held ? ' is-held' : ''}`}
        style={rect}
        {...(held ? { role: 'button', tabIndex: 0, 'aria-label': t('bw_pageUse', { name }) } : { role: 'img', 'aria-label': t('bw_page', { name }) })}
        onKeyDown={(e) => {
          if (held && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) (e.preventDefault(), listen())
        }}
        onPointerDown={(e) => {
          if (held && e.pointerType !== 'touch') e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onMouseDown={(e) => {
          if (!held) return
          e.preventDefault()
          const p = at(e)
          listen(p)
          if (closeMenu()) return
          const b = buttonOf(e.button)
          if (b) push({ t: 'down', ...p, button: b, clicks: Math.min(3, Math.max(1, e.detail)) })
        }}
        onMouseMove={(e) => held && push({ t: 'move', ...at(e) })}
        onMouseUp={(e) => {
          if (!held) return
          e.preventDefault()
          const b = buttonOf(e.button)
          // The two extra buttons of a mouse mean back and forward, on the page and not in VARA.
          if (e.button === 3) act({ do: 'back' })
          else if (e.button === 4) act({ do: 'forward' })
          else if (b) push({ t: 'up', ...at(e), button: b, clicks: Math.min(3, Math.max(1, e.detail)) })
          onUsed()
        }}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (held) return
          const r = stage.current!.getBoundingClientRect()
          const z = pageZoom()
          setTip({ x: (e.clientX - r.left) / z, y: (e.clientY - r.top) / z })
        }}
      >
        <canvas ref={canvas} aria-hidden="true" className={drawn ? undefined : 'is-empty'} />
      </div>
      <textarea
        ref={sink}
        className={`bw-sink${writing ? ' is-on' : ''}`}
        style={{ left: rect.left + spot.x * rect.width, top: rect.top + spot.y * rect.height }}
        tabIndex={-1}
        rows={1}
        defaultValue={REST}
        aria-label={`${t('bw_keys')} ${t('bw_keysEsc')}`}
        dir="auto"
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        disabled={!held}
        onFocus={() => (rest(), onTyping(true))}
        onBlur={() => (rest(), setWriting(false), setCovered(0), onTyping(false))}
        onKeyDown={onKey}
        onKeyUp={(e) => e.stopPropagation()}
        onCompositionStart={() => setWriting(true)}
        onCompositionEnd={(e) => {
          setWriting(false)
          if (e.data) push({ t: 'text', text: e.data })
          rest()
        }}
        onInput={(e) => (e.nativeEvent as InputEvent2).isComposing || rest()}
        onPaste={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const text = e.clipboardData.getData('text/plain')
          if (text) push({ t: 'text', text })
        }}
      />
      {tip && !held && box ? <span className="bw-tip" dir="auto" style={{ left: Math.min(Math.max(8, tip.x), Math.max(8, box.width - 268)), top: Math.min(tip.y + 14, box.height - 60) }}>{t('bw_onlyWatching')}</span> : null}
      {held && state.menu && box ? <PageMenu key={state.menu.id} menu={state.menu} rect={rect} box={box} onChoose={(n) => (act({ do: 'choose', id: state.menu!.id, n }), listen())} /> : null}
      {children}
    </div>
  )
}
/** The browser's own InputEvent (the name is taken here by what is sent to the page). */
type InputEvent2 = globalThis.InputEvent

/** A menu of the page, drawn here near where it was pressed: Chrome draws it outside the page, where no picture shows it. */
export function PageMenu({ menu, rect, box, onChoose }: { menu: NonNullable<BrowserState['menu']>; rect: { left: number; top: number; width: number; height: number }; box: Box; onChoose: (n: number) => void }) {
  const t = useT()
  const dir = useDir()
  const ref = useRef<HTMLDivElement>(null)
  const typed = useRef({ text: '', at: 0 })
  useEffect(() => {
    const el = ref.current
    ;(el?.querySelector<HTMLElement>('[aria-selected=true]') ?? el?.querySelector<HTMLElement>('[role=option]:not(:disabled)'))?.focus()
  }, [])
  const x = rect.left + menu.x * rect.width
  const y = rect.top + menu.y * rect.height
  const up = y > box.height / 2
  const room = (up ? y : box.height - y) - 16
  const onKey = (e: React.KeyboardEvent): void => {
    e.stopPropagation()
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=option]:not(:disabled)') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : e.key === 'ArrowUp' ? Math.max(0, i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : -1
    if (e.key === 'Escape' || e.key === 'Tab') (e.preventDefault(), onChoose(-1))
    else if (to >= 0) (e.preventDefault(), items[to]?.focus())
    else if ([...e.key].length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey) {
      const s = typed.current
      typed.current = { text: (Date.now() - s.at < 800 ? s.text : '') + e.key.toLowerCase(), at: Date.now() }
      items.find((o) => (o.textContent ?? '').trim().toLowerCase().startsWith(typed.current.text))?.focus()
    }
  }
  return (
    <div className="pop bw-menu" dir={dir} role="listbox" aria-label={t('bw_choose')} ref={ref} onKeyDown={onKey} style={{ left: Math.max(8, Math.min(x, box.width - 248)), ...(up ? { bottom: box.height - y + 8 } : { top: y + 8 }), maxHeight: Math.max(120, Math.min(300, room)) }}>
      {menu.options.map((o) => (
        <button key={o.n} type="button" role="option" aria-selected={o.on} disabled={o.off} className="pop-item" onClick={() => onChoose(o.n)}>
          {o.on ? <Icon name="check" size={16} /> : <span className="pop-gap" />}
          <span className="clip" dir="auto">{o.text}</span>
        </button>
      ))}
    </div>
  )
}

/** The page's own question (alert, confirm, prompt), in VARA's words around it: whose question it is stays clear. */
export function PageDialog({ dialog, held, onAnswer }: { dialog: NonNullable<BrowserState['dialog']>; held: boolean; onAnswer: (accept: boolean, text?: string) => void }) {
  const t = useT()
  const dir = useDir()
  const ref = useRef<HTMLFormElement>(null)
  const [text, setText] = useState(dialog.value ?? '')
  const leave = dialog.type === 'beforeunload'
  useEffect(() => {
    if (held) ref.current?.querySelector<HTMLElement>('input, .btn-primary')?.focus()
  }, [held])
  const title = t(leave ? 'bw_leave' : dialog.type === 'alert' ? 'bw_says' : 'bw_asks')
  return (
    <div className="bw-over" dir={dir} role="alertdialog" aria-label={title}>
      <form
        className="dialog bw-dialog"
        ref={ref}
        onSubmit={(e) => (e.preventDefault(), onAnswer(true, dialog.type === 'prompt' ? text : undefined))}
        onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && held && onAnswer(false))}
      >
        <h3>{title}</h3>
        <p className="bw-said" dir="auto">{leave ? t('bw_leaveHelp') : dialog.message}</p>
        {held && dialog.type === 'prompt' ? <input value={text} onChange={(e) => setText(e.target.value)} aria-label={t('bw_answer')} dir="auto" autoComplete="off" /> : null}
        {held ? (
          <div className="dialog-foot">
            {dialog.type === 'alert' ? null : <Button kind="ghost" onClick={() => onAnswer(false)}>{t(leave ? 'bw_leaveNo' : 'cancel')}</Button>}
            <Button kind="primary" type="submit">{t(leave ? 'bw_leaveYes' : 'bw_ok')}</Button>
          </div>
        ) : <p className="t3 small">{t('bw_agentAnswers')}</p>}
      </form>
    </div>
  )
}

/* ---------------------------------------------------------------- around the page */

function Address({ url, held, onGo, field }: { url: string; held: boolean; onGo: (text: string) => void; field: RefObject<HTMLInputElement> }) {
  const t = useT()
  const [v, setV] = useState<string | null>(null)
  useEffect(() => {
    if (!held) setV(null)
  }, [held])
  return (
    <form
      className="find bw-address"
      onSubmit={(e) => {
        e.preventDefault()
        if (held && v?.trim()) (onGo(v.trim()), field.current?.blur())
      }}
    >
      <Icon name={/^https:/.test(url) ? 'lock' : 'globe'} size={14} />
      <input
        ref={field}
        dir="ltr"
        value={v ?? readable(url)}
        readOnly={!held}
        aria-label={t('bw_address')}
        placeholder={held ? t('bw_addressHint') : ''}
        enterKeyHint="go"
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        onFocus={(e) => {
          if (!held) return
          setV(/^about:blank/.test(url) ? '' : url)
          const el = e.currentTarget
          setTimeout(() => el.select(), 0)
        }}
        onBlur={() => setV(null)}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') e.currentTarget.blur()
        }}
      />
    </form>
  )
}

const LINE: Record<Exclude<Line, 'ok'>, Key> = { slow: 'bw_slow', lost: 'bw_lost' }

export interface PanelProps {
  state: BrowserState
  line: Line
  /** The other session is being worked in: no pictures are fetched here. */
  resting?: boolean
  /** Keys go to the page. */
  typing: boolean
  busy: boolean
  /** What this page could not do. */
  error: unknown
  onHold: (hold: boolean) => void
  act: (a: Act) => void
  onCopy: () => void
  onPaste: () => void
  onType: () => void
  onStopTyping: () => void
  onCloseError: () => void
  address: RefObject<HTMLInputElement>
  stage: ReactNode
}

/** The open browser: who has it, its pages, its address, the page, and one line of what else is true. */
export function BrowserPanel({ state, line, resting, typing, busy, error, onHold, act, onCopy, onPaste, onType, onStopTyping, onCloseError, address, stage }: PanelProps) {
  const t = useT()
  const held = state.holder === 'person'
  const tab = state.tabs.find((x) => x.id === state.active)
  const named = (x: BrowserState['tabs'][number]): string => x.title || readable(x.url) || t('bw_blank')
  const mark = (x: BrowserState['tabs'][number]): ReactNode => <span className="bw-mark">{x.loading ? <><i className="dot st-run working" /><span className="sr-only">{t('bw_loading')}</span></> : <Icon name="globe" size={14} />}</span>
  const signins = t('bw_signins', { name: accountWord(state.account, t) })
  const note = line !== 'ok' ? LINE[line] : resting ? 'bw_paused' : typing ? 'bw_keys' : null
  return (
    <section className="bw" aria-label={t('bw_start')}>
      <header className={`bw-who${state.ask ? ' is-asked' : ''}`}>
        <h2 className={state.ask ? 'wait' : undefined}>{t(state.ask ? 'bw_needs' : held ? 'bw_youHave' : 'bw_agentHas')}</h2>
        {/* One button, always in the same place. A double press must not take it and give it back. */}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={(e) => e.detail > 1 || onHold(!held)}>{t(held ? 'bw_give' : 'bw_take')}</button>
        <div className="bw-why t2">
          {state.ask ? <p dir="auto" className="bw-ask">{state.ask}</p> : null}
          <p className={state.ask || !held ? 'is-off' : undefined}>{t('bw_youHaveHelp')}</p>
          <p className={state.ask || held ? 'is-off' : undefined}>{t('bw_agentHasHelp')}</p>
        </div>
      </header>
      <p className="sr-only" role="status">{t(state.ask ? 'bw_needs' : held ? 'bw_youHave' : 'bw_agentHas')}</p>
      <div className="tabbar bw-tabs" role="group" aria-label={t('bw_tabs')}>
        <div className="tabbar-list"><div className="tabbar-in">
          {state.tabs.map((x) => (
            <span key={x.id} className={`stab${x.id === state.active ? ' on' : ''}`}>
              {mark(x)}
              <button type="button" className="clip bw-tab" dir="auto" title={named(x)} aria-current={x.id === state.active ? 'page' : undefined} onClick={() => x.id === state.active || act({ do: 'tab', tab: x.id })}>{named(x)}</button>
              {held ? <button type="button" className="tab-x" aria-label={t('bw_closeTab', { name: named(x) })} title={t('bw_closeTab', { name: named(x) })} onClick={() => act({ do: 'closeTab', tab: x.id })}><Icon name="x" size={12} /></button> : <span className="tab-x" />}
            </span>
          ))}
        </div></div>
        <button type="button" className="icon-btn" disabled={!held} onClick={() => act({ do: 'newTab' })} aria-label={t('bw_newTab')} title={t('bw_newTab')}><Icon name="plus" /></button>
      </div>
      <div className="brw-bar">
        <button type="button" className="icon-btn" disabled={!held} onClick={() => act({ do: 'back' })} aria-label={t('bw_back')} title={t('bw_back')}><Icon name="chevron" className="flip" /></button>
        <button type="button" className="icon-btn bw-wide" disabled={!held} onClick={() => act({ do: 'forward' })} aria-label={t('bw_forward')} title={t('bw_forward')}><Icon name="chevron" className="mirror" /></button>
        <button type="button" className="icon-btn bw-wide" disabled={!held} onClick={() => act({ do: 'reload' })} aria-label={t('bw_reload')} title={t('bw_reload')}><Icon name="reload" /></button>
        <Address url={tab?.url ?? ''} held={held} onGo={(url) => act({ do: 'go', url })} field={address} />
        <span className="bw-slim">
          <Menu label={`${t('bw_tabs')}: ${state.tabs.length}`} trigger={<span className="bw-count num">{state.tabs.length}</span>} className="icon-btn">
            {(close) => (
              <>
                {state.tabs.map((x) => <MenuItem key={x.id} icon={x.id === state.active ? 'check' : 'globe'} onClick={() => (close(), act({ do: 'tab', tab: x.id }))}><span className="clip" dir="auto">{named(x)}</span></MenuItem>)}
                <MenuItem icon="plus" disabled={!held} onClick={() => (close(), act({ do: 'newTab' }))}>{t('bw_newTab')}</MenuItem>
                {tab ? <MenuItem icon="x" disabled={!held} onClick={() => (close(), act({ do: 'closeTab', tab: tab.id }))}><span className="clip">{t('bw_closeTab', { name: named(tab) })}</span></MenuItem> : null}
              </>
            )}
          </Menu>
        </span>
        <button type="button" className="icon-btn bw-touch" disabled={!held} aria-pressed={typing} onMouseDown={(e) => e.preventDefault()} onClick={() => (typing ? onStopTyping() : onType())} aria-label={t('bw_keyboard')} title={t('bw_keyboard')}><Icon name="keyboard" /></button>
        <Menu label={t('more')}>
          {(close) => (
            <>
              <span className="bw-slim">
                <MenuItem icon="chevron" disabled={!held} onClick={() => (close(), act({ do: 'forward' }))}>{t('bw_forward')}</MenuItem>
                <MenuItem icon="reload" disabled={!held} onClick={() => (close(), act({ do: 'reload' }))}>{t('bw_reload')}</MenuItem>
              </span>
              <p className="pop-note bw-slimblock">{signins}</p>
              <MenuItem icon="copy" disabled={!held} onClick={() => (close(), onCopy())}>{t('bw_copy')}</MenuItem>
              <MenuItem icon="clip" disabled={!held} onClick={() => (close(), onPaste())}>{t('bw_paste')}</MenuItem>
              <MenuItem icon="x" danger onClick={() => (close(), act({ do: 'close' }))}>{t('bw_close')}</MenuItem>
            </>
          )}
        </Menu>
      </div>
      {stage}
      <footer className="bw-foot">
        {/* All of them take their room at once, so that a change of words never moves the page. */}
        <div className="bw-notes">
          {(['bw_slow', 'bw_lost', 'bw_paused', 'bw_keys'] as const).map((k) => <span key={k} className={note === k ? (k === 'bw_lost' ? 'bad' : 't2') : 'is-off'}>{t(k)}{k === 'bw_keys' ? <span className="bw-mouse"> {t('bw_keysEsc')}</span> : null}</span>)}
          {state.unsandboxed ? <span className={note ? 'is-off' : 't3'}>{t('bw_unsandboxed')}</span> : null}
        </div>
        {held ? <button type="button" className={`link small bw-mouse${typing ? '' : ' is-off'}`} onMouseDown={(e) => e.preventDefault()} onClick={onStopTyping}>{t('bw_keysStop')}</button> : null}
        <span className="t3 bw-account bw-wide" title={signins}><Icon name="key" size={14} /><span className="clip">{signins}</span></span>
      </footer>
      {error || state.error ? (
        <div className="bw-error">
          <ErrorNote error={error ?? { code: 'unknown', message: state.error }} onClose={onCloseError} />
        </div>
      ) : null}
    </section>
  )
}

/** Before there is a page: open one, or get a browser first. */
export function BrowserStart({ state, busy, error, onOpen, onFetch, onLook }: { state: BrowserState; busy: boolean; error: unknown; onOpen: (url: string, account: string) => void; onFetch: () => void; onLook: () => void }) {
  const t = useT()
  const [url, setUrl] = useState('')
  const [account, setAccount] = useState(state.account === 'private' ? 'main' : state.account)
  const failed = error ?? (state.error ? { code: 'unknown', message: state.error } : null)
  if (state.status === 'opening')
    return <div className="bw"><div className="nothing" role="status"><h1>{t('bw_opening')}</h1></div></div>
  if (state.status === 'missing') {
    const f = state.fetching
    const mb = (n: number): number => Math.round(n / 1048576)
    return (
      <div className="bw">
        <div className="nothing bw-empty">
          <h1>{t('bw_missing')}</h1>
          <p className="t2">{t(state.fetchMb ? 'bw_missingHelp' : 'bw_missingOnly')}</p>
          {f ? (
            <div className="bw-fetch">
              <div className="meter-row">
                <span>{t('bw_fetching')}</span>
                <span className="t3 num">{f.total ? t('bw_ofMb', { d: mb(f.done), t: mb(f.total) }) : null}</span>
                <div className="mt" role="progressbar" aria-label={t('bw_fetching')} aria-valuemin={0} aria-valuemax={100} {...(f.total ? { 'aria-valuenow': Math.min(100, Math.round((f.done / f.total) * 100)) } : {})}><i style={{ width: `${f.total ? Math.min(100, (f.done / f.total) * 100) : 0}%` }} /></div>
              </div>
            </div>
          ) : (
            <div className="bar">
              {state.fetchMb ? <Button kind="primary" disabled={busy} onClick={onFetch}>{t('bw_fetch', { n: state.fetchMb })}</Button> : null}
              <Button kind={state.fetchMb ? 'ghost' : 'primary'} disabled={busy} onClick={onLook}>{t('bw_look')}</Button>
            </div>
          )}
          <ErrorNote error={failed} />
        </div>
      </div>
    )
  }
  return (
    <div className="bw">
      <form className="nothing bw-empty" onSubmit={(e) => (e.preventDefault(), busy || onOpen(url.trim(), account))}>
        <h1>{t('bw_start')}</h1>
        <p className="t2">{t('bw_startHelp')}</p>
        <input dir="auto" value={url} onChange={(e) => setUrl(e.target.value)} aria-label={t('bw_address')} placeholder={t('bw_addressHint')} spellCheck={false} autoComplete="off" autoCapitalize="off" enterKeyHint="go" />
        {state.accounts.length > 1 ? (
          <div className="bw-which"><span className="t3">{t('bw_which')}</span><Picker className="boxed" value={account} options={state.accounts.map((a) => ({ value: a, label: accountWord(a, t) }))} onChange={setAccount} label={t('bw_which')} /></div>
        ) : null}
        <Button kind="primary" type="submit" disabled={busy}>{t(busy ? 'bw_opening' : 'bw_open')}</Button>
        <ErrorNote error={failed} />
      </form>
    </div>
  )
}

/** VARA's browser, beside the conversation: watch it live, or take it over. Owner only. */
export function Browser({ sessionId, focused, take, onTook }: { sessionId: string; focused: boolean; /** The card in the chat was answered with "Take control". */ take?: boolean; onTook?: () => void }) {
  const t = useT()
  const toast = useToast()
  const shown = useShown()
  const { state, error: lost, take: keep } = useBrowserState(sessionId, shown && focused)
  const [line, setLine] = useState<Line>('ok')
  const [box, setBox] = useState<Box | null>(null)
  const [typing, setTyping] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [read, setRead] = useState('')
  /** This device decides the page's size: it took the browser, or was the last one used. */
  const [mine, setMine] = useState(false)
  const asked = useRef<Size | null>(null)
  const got = useRef(false)
  const sink = useRef<HTMLTextAreaElement>(null)
  const address = useRef<HTMLInputElement>(null)
  const held = state?.holder === 'person'
  const open = state?.status === 'open'

  const onBox = useCallback((b: Box) => setBox((o) => (o && o.width === b.width && o.height === b.height ? o : b)), [])
  const onTyping = useCallback((on: boolean) => {
    setTyping(on)
    if (!on) setStopped(true)
  }, [])
  const size = useCallback((): Size | null => (box ? sizeFor(box, window.devicePixelRatio * pageZoom()) : null), [box])
  const send = async (fn: () => Promise<BrowserState>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      keep(await fn())
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  const hold = async (on: boolean): Promise<void> => {
    const want = on ? size() : null
    asked.current = want
    got.current = false
    setMine(on)
    if (await send(() => api<BrowserState>('POST', `${base(sessionId)}/control`, { hold: on, ...(want ? { size: want } : {}) }))) setRead('')
  }
  const act = (a: Act): void => {
    setError(null)
    void api<{ state: BrowserState }>('POST', `${base(sessionId)}/act`, a).then((r) => keep(r.state)).catch(setError)
  }

  // Taken from the card in the chat, which is where they were when VARA asked.
  const ready = !!state && (state.status !== 'open' || !!box)
  useEffect(() => {
    if (!take || !ready) return
    onTook?.()
    void hold(true)
  }, [take, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // The page is as large as the panel of the one who uses it: again after a resize, a turn of the phone, the keyboard.
  useEffect(() => {
    if (!mine || !held || !open || !state) return
    if (asked.current) {
      if (sameSize(asked.current, state.size)) got.current = true
      // It had this device's size and has another one now: they went on elsewhere. Two devices must not pull at it.
      else if (got.current) return void ((asked.current = null), (got.current = false), setMine(false))
    }
    const want = size()
    if (!want || sameSize(want, state.size) || (asked.current && sameSize(want, asked.current))) return
    const id = setTimeout(() => {
      asked.current = want
      got.current = false
      void api<BrowserState>('POST', `${base(sessionId)}/control`, { hold: true, size: want }).then(keep).catch(() => (asked.current = null))
    }, 220)
    return () => clearTimeout(id)
  }, [mine, held, open, state?.size, size, sessionId, keep]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!held && state) setMine(false)
  }, [held]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!stopped) return
    const id = setTimeout(() => setStopped(false), 4000)
    return () => clearTimeout(id)
  }, [stopped])

  const copy = (after: () => Promise<void>, cut: (() => void) | null): void => {
    const EMPTY = 'empty'
    const text = after()
      .then(() => api<{ state: BrowserState; text?: string }>('POST', `${base(sessionId)}/act`, { do: 'copy' }))
      .then((r) => r.text || Promise.reject(new Error(EMPTY)))
    void toClipboard(text).then(
      (ok) => (ok ? (cut?.(), toast(t('copied'))) : toast(t('bw_noCopy'), 'err')),
      (e: Error) => toast(e.message === EMPTY ? t('bw_nothing') : e, 'err'),
    )
  }
  const paste = async (): Promise<void> => {
    try {
      const text = await navigator.clipboard.readText()
      if (text) await api('POST', `${base(sessionId)}/input`, { events: [{ t: 'text', text }] })
    } catch {
      toast(t('bw_noPaste'), 'err')
    }
  }

  if (!state) return <div className="bw">{lost ? <ErrorNote error={lost} /> : <p className="t3 pad" role="status">{t('loading')}</p>}</div>
  if (!open)
    return (
      <BrowserStart
        state={state}
        busy={busy}
        error={error}
        onOpen={(url, account) => (setMine(true), void send(() => api<BrowserState>('POST', `${base(sessionId)}/open`, { ...(url ? { url } : {}), account })))}
        onFetch={() => void send(() => api<BrowserState>('POST', `${base(sessionId)}/fetch`, {}))}
        onLook={() => void send(() => api<BrowserState>('GET', base(sessionId)))}
      />
    )
  const answer = (accept: boolean, text?: string): void => {
    act({ do: 'dialog', accept, ...(text !== undefined ? { text } : {}) })
    sink.current?.focus({ preventScroll: true })
  }
  return (
    <>
      <BrowserPanel
        state={state.error && state.error === read ? { ...state, error: undefined } : state}
        line={line}
        resting={!focused}
        typing={typing}
        busy={busy}
        error={error}
        onHold={(on) => void hold(on)}
        act={act}
        onCopy={() => copy(() => Promise.resolve(), null)}
        onPaste={() => void paste()}
        onType={() => sink.current?.focus({ preventScroll: true })}
        onStopTyping={() => sink.current?.blur()}
        onCloseError={() => (setError(null), setRead(state.error ?? ''))}
        address={address}
        stage={
          <Stage
            sessionId={sessionId}
            state={state}
            live={shown && focused}
            onLine={setLine}
            onBox={onBox}
            onTyping={onTyping}
            onUsed={() => mine || setMine(true)}
            act={act}
            copy={copy}
            onAddress={() => address.current?.focus()}
            sink={sink}
          >
            {state.dialog ? <PageDialog key={`${state.dialog.type}${state.dialog.message}`} dialog={state.dialog} held={!!held} onAnswer={answer} /> : null}
          </Stage>
        }
      />
      {/* Said aloud when the keys change hands; seen under the page. */}
      <p className="sr-only" role="status">{typing ? `${t('bw_keys')} ${t('bw_keysEsc')}` : stopped && held ? t('bw_keysOver') : ''}</p>
    </>
  )
}

/** In the conversation: VARA is using a browser now, and one press shows it. It never opens the panel by itself. */
export function BrowserLine({ now, onWatch }: { now: BrowserNow; onWatch: () => void }) {
  const t = useT()
  const host = hostIn(now.url)
  return (
    <button className="step" onClick={onWatch}>
      <span className="step-words">{t('bw_line')}</span>
      {host ? <bdi dir="ltr" className="m clip">{host}</bdi> : null}
      <span className="sp" />
      <span className="t2 small bw-watch">{t('bw_watch')}</span>
    </button>
  )
}
