/**
 * From the person's mouse, keys and fingers to what VARA's browser is told. Pure (no DOM), so it is unit-tested.
 * Nothing here keeps what was typed: an event is sent and forgotten.
 */

export type Button = 'left' | 'right' | 'middle'
export type InputEvent =
  | { t: 'move'; x: number; y: number }
  | { t: 'down' | 'up'; x: number; y: number; button?: Button; clicks?: number }
  | { t: 'wheel'; x: number; y: number; dx: number; dy: number }
  | { t: 'touch'; phase: 'start' | 'move' | 'end'; points: Array<{ x: number; y: number }> }
  | { t: 'key'; key: string; code: string; vk: number; mods: number }
  | { t: 'text'; text: string }

const part = (v: number, from: number, size: number): number => (size > 0 ? Math.round(Math.min(1, Math.max(0, (v - from) / size)) * 1e5) / 1e5 : 0)
/** Where on the page, as shares of it: 0,0 is its top left corner in every language. */
export const place = (p: { clientX: number; clientY: number }, box: { left: number; top: number; width: number; height: number }): { x: number; y: number } => ({ x: part(p.clientX, box.left, box.width), y: part(p.clientY, box.top, box.height) })

export const buttonOf = (n: number): Button | null => (n === 0 ? 'left' : n === 1 ? 'middle' : n === 2 ? 'right' : null)

/** Wheels count in pixels, lines or pages. `scale` is how small the page is shown: the page then follows the finger. */
export function wheelOf(e: { deltaX: number; deltaY: number; deltaMode: number }, page: { width: number; height: number }, scale: number): { dx: number; dy: number } {
  const [ux, uy] = e.deltaMode === 1 ? [20, 20] : e.deltaMode === 2 ? [page.width, page.height] : [1, 1]
  const k = e.deltaMode === 0 && scale > 0 ? 1 / scale : 1
  return { dx: Math.round(e.deltaX * ux * k), dy: Math.round(e.deltaY * uy * k) }
}

export interface KeyLike {
  key: string
  code: string
  keyCode: number
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  isComposing?: boolean
  altGraph?: boolean
}
export type KeyMeaning =
  /** One press for the page. */
  | { do: 'send'; event: InputEvent }
  /** Copy what is selected on the page; `cut` presses the key there afterwards. */
  | { do: 'copy'; cut: InputEvent | null }
  | { do: 'act'; act: 'reload' | 'back' | 'forward' }
  | { do: 'address' }
  /** The text field gets it: an input method is writing, or a paste is coming. */
  | { do: 'let' }
  /** Nothing: a key that only changes others. */
  | { do: 'hold' }

const ALONE = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'Hyper', 'Super', 'OS'])

export function keyMeaning(e: KeyLike, mac: boolean): KeyMeaning {
  if (e.isComposing || e.keyCode === 229 || e.key === 'Process' || e.key === 'Dead' || e.key === 'Unidentified' || e.key === 'Compose') return { do: 'let' }
  if (ALONE.has(e.key)) return { do: 'hold' }
  const one = [...e.key].length === 1
  // AltGr is Ctrl+Alt on Windows, and Option writes letters on a Mac: the letter is meant, not a shortcut.
  const writes = one && (e.altGraph === true || (mac && e.altKey && !e.ctrlKey && !e.metaKey))
  const mods = (e.altKey && !writes ? 1 : 0) | (e.ctrlKey && !writes ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0)
  const event: InputEvent = { t: 'key', key: e.key, code: e.code, vk: e.keyCode, mods }
  const cmd = mac ? mods === 4 : mods === 2
  // The place of the key counts, so that shortcuts work on an Arabic keyboard too.
  const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : (/^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase() ?? '')
  if (cmd && letter === 'v') return { do: 'let' }
  if (e.key === 'Insert' && mods === 8) return { do: 'let' }
  if (cmd && letter === 'c') return { do: 'copy', cut: null }
  if (e.key === 'Insert' && mods === 2) return { do: 'copy', cut: null }
  if (cmd && letter === 'x') return { do: 'copy', cut: event }
  if ((cmd && letter === 'l') || (e.key === 'F6' && !mods)) return { do: 'address' }
  if ((cmd && letter === 'r') || (e.key === 'F5' && !(mods & 5))) return { do: 'act', act: 'reload' }
  // On a Mac ⌘ with an arrow moves inside a text; its browsers go back with ⌘[.
  if (mac ? e.key === '[' && mods === 4 : e.key === 'ArrowLeft' && mods === 1) return { do: 'act', act: 'back' }
  if (mac ? e.key === ']' && mods === 4 : e.key === 'ArrowRight' && mods === 1) return { do: 'act', act: 'forward' }
  return { do: 'send', event }
}

/** Escape goes to the page; the second one soon after it brings the keyboard back to VARA. */
export const ESC_TWICE_MS = 700
export const escapeLeaves = (last: number, now: number): boolean => last > 0 && now - last <= ESC_TWICE_MS

/** What an on-screen keyboard did to the field that listens: it often sends no keys at all, only edits. */
export function editOf(inputType: string, data: string | null): InputEvent | null {
  const key = (key: string, vk: number): InputEvent => ({ t: 'key', key, code: key, vk, mods: 0 })
  if (inputType.startsWith('deleteContentBackward') || inputType === 'deleteWordBackward' || inputType === 'deleteSoftLineBackward') return key('Backspace', 8)
  if (inputType.startsWith('deleteContentForward')) return key('Delete', 46)
  if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') return key('Enter', 13)
  if (inputType.startsWith('insert') && data) return { t: 'text', text: data }
  return null
}

/** Fingers on a page made for a mouse: a tap clicks, a second one double-clicks, dragging scrolls. */
export class FingerAsMouse {
  private at: { x: number; y: number; px: number; py: number } | null = null
  private moved = false
  private tap = { time: 0, px: 0, py: 0, n: 0 }

  start(p: { x: number; y: number; px: number; py: number }): InputEvent[] {
    this.at = p
    this.moved = false
    return []
  }
  /** `px`, `py` are screen pixels; `scale` is how small the page is shown. */
  move(p: { x: number; y: number; px: number; py: number }, scale: number): InputEvent[] {
    if (!this.at) return []
    const dx = this.at.px - p.px
    const dy = this.at.py - p.py
    if (!this.moved && Math.hypot(dx, dy) < 8) return []
    this.moved = true
    const from = this.at
    this.at = p
    const k = scale > 0 ? 1 / scale : 1
    return [{ t: 'wheel', x: from.x, y: from.y, dx: Math.round(dx * k), dy: Math.round(dy * k) }]
  }
  end(now: number): InputEvent[] {
    const at = this.at
    this.at = null
    if (!at || this.moved) return []
    const again = now - this.tap.time < 350 && Math.hypot(at.px - this.tap.px, at.py - this.tap.py) < 24
    this.tap = { time: now, px: at.px, py: at.py, n: again ? Math.min(3, this.tap.n + 1) : 1 }
    const { x, y } = at
    return [{ t: 'move', x, y }, { t: 'down', x, y, button: 'left', clicks: this.tap.n }, { t: 'up', x, y, button: 'left', clicks: this.tap.n }]
  }
  cancel(): void {
    this.at = null
  }
}

/**
 * Fingers on a phone's page. Each request takes its time on the way, and a press whose end arrives late is a long press
 * to the page: a tap is therefore sent whole, its start and its end together. Anything else starts as soon as it is clear.
 */
export class FingerAsTouch {
  private waits: { points: Array<{ x: number; y: number }>; px: number; py: number; timer: ReturnType<typeof setTimeout> } | null = null

  constructor(
    private readonly send: (events: InputEvent[]) => void,
    private readonly holdMs = 400,
  ) {}

  start(points: Array<{ x: number; y: number }>, at: { px: number; py: number }): void {
    this.begin()
    if (points.length > 1) return this.send([{ t: 'touch', phase: 'start', points }])
    this.waits = { points, ...at, timer: setTimeout(() => this.begin(), this.holdMs) }
  }
  move(points: Array<{ x: number; y: number }>, at: { px: number; py: number }): void {
    if (this.waits && Math.hypot(at.px - this.waits.px, at.py - this.waits.py) < 8) return
    this.begin()
    this.send([{ t: 'touch', phase: 'move', points }])
  }
  end(points: Array<{ x: number; y: number }>): void {
    const w = this.stop()
    this.send([...(w ? [{ t: 'touch' as const, phase: 'start' as const, points: w }] : []), { t: 'touch', phase: 'end', points }])
  }
  stop(): Array<{ x: number; y: number }> | null {
    const w = this.waits
    this.waits = null
    if (w) clearTimeout(w.timer)
    return w?.points ?? null
  }
  private begin(): void {
    const points = this.stop()
    if (points) this.send([{ t: 'touch', phase: 'start', points }])
  }
}

/** Add an event to those that wait. Only the last of several movements counts, and turns of the wheel add up. */
export function queue(list: InputEvent[], e: InputEvent): InputEvent[] {
  const last = list.at(-1)
  if (last?.t === 'move' && e.t === 'move') return [...list.slice(0, -1), e]
  if (last?.t === 'wheel' && e.t === 'wheel') return [...list.slice(0, -1), { ...e, dx: last.dx + e.dx, dy: last.dy + e.dy }]
  if (last?.t === 'touch' && e.t === 'touch' && last.phase === 'move' && e.phase === 'move') return [...list.slice(0, -1), e]
  if (last?.t === 'text' && e.t === 'text') return [...list.slice(0, -1), { t: 'text', text: last.text + e.text }]
  return [...list, e]
}

const MOST = 100
/**
 * Sends events in the order they happened, one request at a time. Movements wait for the next frame of the screen, a
 * press goes at once. What could not be sent is dropped and reported: typing it again later would be worse.
 */
export class InputLine {
  private list: InputEvent[] = []
  private busy: Promise<void> | null = null
  private timer = false
  private closed = false

  constructor(
    private readonly send: (events: InputEvent[]) => Promise<unknown>,
    private readonly on: { failed: (e: unknown) => void; trip?: (ms: number) => void },
    private readonly frame: (fn: () => void) => void = (fn) => void requestAnimationFrame(fn),
    private readonly now: () => number = Date.now,
  ) {}

  push(...events: InputEvent[]): void {
    if (this.closed || !events.length) return
    for (const e of events) this.list = queue(this.list, e)
    if (events.every((e) => e.t === 'move' || e.t === 'wheel' || (e.t === 'touch' && e.phase === 'move'))) {
      if (this.timer) return
      this.timer = true
      this.frame(() => ((this.timer = false), this.go()))
    } else this.go()
  }
  /** Everything that was pushed so far has reached the page (or was dropped). */
  async settled(): Promise<void> {
    this.go()
    while (this.busy) await this.busy
  }
  close(): void {
    this.closed = true
    this.list = []
  }
  private go(): void {
    if (this.busy || !this.list.length || this.closed) return
    const events = this.list.slice(0, MOST)
    this.list = this.list.slice(MOST)
    const from = this.now()
    this.busy = this.send(events)
      .then(
        () => this.on.trip?.(this.now() - from),
        (e: unknown) => ((this.list = []), this.on.failed(e)),
      )
      .then(() => {
        this.busy = null
        this.go()
      })
  }
}
