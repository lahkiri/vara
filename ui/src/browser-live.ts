/**
 * The live picture of VARA's browser: ask for the next frame, show it, ask again. Two requests are in flight, so the
 * next frame is already on its way while one is being drawn. Pure (no DOM), so it is unit-tested.
 */

export type FrameAnswer = { kind: 'frame'; n: number; width: number; height: number; body: () => Promise<Blob> } | { kind: 'none' } | { kind: 'closed' }
/** ok: pictures come as they are made. slow: they come late. lost: no answer, it goes on trying. */
export type Line = 'ok' | 'slow' | 'lost'

export interface Shown<T> {
  n: number
  /** The page's size in points, for this picture. */
  width: number
  height: number
  picture: T
}

export interface WatchOptions<T> {
  ask: (after: number, signal: AbortSignal) => Promise<FrameAnswer>
  /** Bytes to something that can be drawn at once, so that drawing never shows half a picture. */
  decode: (b: Blob) => Promise<T>
  show: (f: Shown<T>) => void
  /** A picture that came too late to be shown (its memory can be freed). */
  drop?: (picture: T) => void
  onLine?: (l: Line) => void
  onClosed?: () => void
  now?: () => number
  wait?: (ms: number, signal: AbortSignal) => Promise<void>
}

/** A picture that takes this long to come down is late; the line is good again when one takes less than half of it. */
export const SLOW_MS = 1000
/** The host answers after 20 s at the latest. Nothing after this long: the line is dead, even if it looks open. */
const DEAD_MS = 30_000
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const t = setTimeout(done, ms)
    function done(): void {
      clearTimeout(t)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })

/** What to ask for next. Two requests never ask for the same frame, and none is skipped. */
export const nextAsk = (newest: number, pending: readonly number[]): number => (pending.includes(newest) ? newest + 1 : newest)

export interface Watching {
  stop: () => void
  /** How long the host took to answer something else (a click that was sent): late pictures alone do not show a far-away host. */
  trip: (ms: number) => void
}

export function watchFrames<T>(o: WatchOptions<T>): Watching {
  const now = o.now ?? Date.now
  const wait = o.wait ?? pause
  const all = new AbortController()
  const pending: number[] = []
  let newest = 0
  let shown = 0
  let fails = 0
  let late = false
  let far: number | null = null
  let line: Line = 'ok'
  const say = (): void => {
    const l: Line = fails > 1 ? 'lost' : late || (far !== null && now() - far < 6000) ? 'slow' : 'ok'
    if (l !== line && !all.signal.aborted) o.onLine?.((line = l))
  }

  const once = async (): Promise<number> => {
    const after = nextAsk(newest, pending)
    pending.push(after)
    const one = new AbortController()
    const stop = (): void => one.abort()
    all.signal.addEventListener('abort', stop)
    const dead = setTimeout(stop, DEAD_MS)
    let creeping: ReturnType<typeof setTimeout> | undefined
    const begun = now()
    try {
      const a = await o.ask(after, one.signal)
      if (all.signal.aborted) return 0
      if (a.kind !== 'frame') {
        fails = 0
        say()
        if (a.kind === 'closed') {
          newest = shown = 0
          o.onClosed?.()
          return 1000
        }
        // An empty answer that did not wait: ask gently, or this turns into a storm.
        return now() - begun < 1000 ? 1000 : 0
      }
      const from = now()
      creeping = setTimeout(() => ((late = true), say()), SLOW_MS)
      const picture = await o.decode(await a.body())
      const took = now() - from
      if (took >= SLOW_MS) late = true
      else if (took < SLOW_MS / 2) late = false
      fails = 0
      newest = Math.max(newest, a.n)
      if (a.n > shown && !all.signal.aborted) {
        shown = a.n
        o.show({ n: a.n, width: a.width, height: a.height, picture })
      } else o.drop?.(picture)
      say()
      return 0
    } catch {
      if (all.signal.aborted) return 0
      fails++
      say()
      return Math.min(8000, 400 * 2 ** (fails - 1))
    } finally {
      clearTimeout(dead)
      clearTimeout(creeping)
      all.signal.removeEventListener('abort', stop)
      pending.splice(pending.indexOf(after), 1)
    }
  }
  const slot = async (i: number): Promise<void> => {
    while (!all.signal.aborted) {
      // On a slow line two pictures at once only make both later.
      const rest = i > 0 && line !== 'ok' ? 500 : await once()
      if (rest && !all.signal.aborted) await wait(rest, all.signal)
    }
  }
  void slot(0)
  void slot(1)
  return {
    stop: () => all.abort(),
    trip: (ms) => {
      far = ms >= 1500 ? now() : null
      say()
    },
  }
}

export interface Size {
  width: number
  height: number
  dpr: number
  mobile: boolean
}
const between = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(v)))

/** The page's size for a panel: as large as the panel, sharp up to twice, a phone's page in a narrow one. */
export const sizeFor = (box: { width: number; height: number }, dpr: number): Size => ({
  width: between(box.width, 280, 1920),
  height: between(box.height, 200, 2400),
  dpr: Math.min(2, Math.max(1, Math.round(dpr * 100) / 100)),
  mobile: box.width < 600,
})
export const sameSize = (a: Size, b: Size): boolean => a.width === b.width && a.height === b.height && a.mobile === b.mobile && Math.abs(a.dpr - b.dpr) < 0.01

/** The page inside the panel: whole, as large as fits, never enlarged, at the top like in any browser. */
export function fit(page: { width: number; height: number }, box: { width: number; height: number }): { left: number; top: number; width: number; height: number } {
  if (page.width <= 0 || page.height <= 0) return { left: 0, top: 0, width: 0, height: 0 }
  const k = Math.min(1, box.width / page.width, box.height / page.height)
  const width = Math.round(page.width * k)
  const height = Math.round(page.height * k)
  return { left: Math.max(0, Math.round((box.width - width) / 2)), top: 0, width, height }
}
