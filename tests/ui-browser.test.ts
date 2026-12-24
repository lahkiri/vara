import { describe, expect, it } from 'vitest'
import { ESC_TWICE_MS, FingerAsMouse, FingerAsTouch, InputLine, buttonOf, editOf, escapeLeaves, keyMeaning, place, queue, wheelOf, type InputEvent, type KeyLike } from '../ui/src/browser-input'
import { SLOW_MS, fit, nextAsk, sameSize, sizeFor, watchFrames, type FrameAnswer, type Line } from '../ui/src/browser-live'

const tick = (): Promise<void> => new Promise((r) => setImmediate(r))

/** A host that answers when the test says so. */
function desk() {
  const asks: Array<{ after: number; answer: (a: FrameAnswer) => void; fail: () => void; gone: boolean }> = []
  const shown: number[] = []
  const lines: Line[] = []
  const waits: number[] = []
  let time = 0
  let closed = 0
  const frame = (n: number, body: () => Promise<Blob> = async () => n as unknown as Blob): FrameAnswer => ({ kind: 'frame', n, width: 10, height: 10, body })
  const w = watchFrames<number>({
    ask: (after, signal) =>
      new Promise((answer, reject) => {
        const a = { after, answer, fail: () => reject(new Error('net')), gone: false }
        signal.addEventListener('abort', () => ((a.gone = true), reject(new Error('stopped'))))
        asks.push(a)
      }),
    decode: async (b) => b as unknown as number,
    show: (f) => shown.push(f.n),
    onLine: (l) => lines.push(l),
    onClosed: () => closed++,
    now: () => time,
    wait: async (ms) => {
      waits.push(ms)
      await tick()
    },
  })
  return { w, asks, shown, lines, waits, frame, pass: (ms: number) => void (time += ms), get closed() { return closed } }
}

describe('the live picture', () => {
  it('keeps two requests in flight, for two different frames', async () => {
    const d = desk()
    expect(d.asks.map((a) => a.after)).toEqual([0, 1])
    d.asks[0]!.answer(d.frame(1))
    await tick()
    // 2 is already being waited for by the second request; asking for it twice would send every picture twice.
    expect(d.asks.map((a) => a.after)).toEqual([0, 1, 2])
    d.w.stop()
  })

  it('never misses a frame when a request fails: it is asked for again', async () => {
    const d = desk()
    d.asks[0]!.answer(d.frame(1))
    await tick()
    d.asks[1]!.fail()
    await tick()
    await tick()
    expect(d.asks.at(-1)!.after).toBe(1)
    d.w.stop()
    expect(nextAsk(7, [])).toBe(7)
    expect(nextAsk(7, [7])).toBe(8)
    expect(nextAsk(7, [8])).toBe(7)
  })

  it('shows only newer pictures: a late one never puts the page back', async () => {
    const d = desk()
    d.asks[1]!.answer(d.frame(5))
    await tick()
    d.asks[0]!.answer(d.frame(4))
    await tick()
    expect(d.shown).toEqual([5])
    d.w.stop()
  })

  it('stops for good: running requests are dropped, and nothing is asked or shown afterwards', async () => {
    const d = desk()
    d.w.stop()
    await tick()
    expect(d.asks.every((a) => a.gone)).toBe(true)
    d.asks[0]!.answer(d.frame(1))
    await tick()
    expect(d.asks).toHaveLength(2)
    expect(d.shown).toEqual([])
  })

  it('waits longer after each failure, says so after the second, and comes back by itself', async () => {
    const d = desk()
    d.asks[0]!.fail()
    await tick()
    expect(d.lines).toEqual([])
    d.asks[1]!.fail()
    await tick()
    expect(d.lines).toEqual(['lost'])
    expect(d.waits.slice(0, 2)).toEqual([400, 800])
    await tick()
    d.asks.at(-1)!.answer(d.frame(3))
    await tick()
    expect(d.lines.at(-1)).toBe('ok')
    d.w.stop()
  })

  it('says "slow" while pictures take long to come down, and asks for one at a time then', async () => {
    const d = desk()
    d.asks[0]!.answer(d.frame(1, async () => (d.pass(SLOW_MS + 1), 1 as unknown as Blob)))
    await tick()
    expect(d.lines).toEqual(['slow'])
    const before = d.asks.length
    d.asks[1]!.answer(d.frame(2, async () => (d.pass(SLOW_MS * 0.7), 2 as unknown as Blob)))
    await tick()
    await tick()
    expect(d.asks.length).toBe(before)
    expect(d.lines).toEqual(['slow']) // not good yet: no flicker around the limit
    d.asks.at(-1)!.answer(d.frame(3))
    await tick()
    expect(d.lines).toEqual(['slow', 'ok'])
    d.w.stop()
  })

  it('a click that took long to arrive counts as a slow line, for a while', async () => {
    const d = desk()
    d.w.trip(1800)
    expect(d.lines).toEqual(['slow'])
    d.w.trip(90)
    expect(d.lines).toEqual(['slow', 'ok'])
    d.w.stop()
  })

  it('an empty answer that did not wait, or a closed browser, never turns into a storm of requests', async () => {
    const d = desk()
    d.asks[0]!.answer({ kind: 'none' })
    await tick()
    expect(d.waits).toEqual([1000])
    d.asks[1]!.answer({ kind: 'closed' })
    await tick()
    expect(d.closed).toBe(1)
    expect(d.waits).toEqual([1000, 1000])
    d.w.stop()
  })
})

describe('the size of the page', () => {
  it('fills the panel, is a phone page under 600, and never sharper than twice', () => {
    expect(sizeFor({ width: 812.4, height: 610 }, 3)).toEqual({ width: 812, height: 610, dpr: 2, mobile: false })
    expect(sizeFor({ width: 599, height: 610 }, 0.8)).toMatchObject({ dpr: 1, mobile: true })
    expect(sizeFor({ width: 600, height: 10 }, 1)).toMatchObject({ mobile: false, height: 200 })
    expect(sameSize(sizeFor({ width: 700, height: 500 }, 1), { width: 700, height: 500, dpr: 1, mobile: false })).toBe(true)
    expect(sameSize(sizeFor({ width: 500, height: 700 }, 1), { width: 700, height: 500, dpr: 1, mobile: false })).toBe(false)
  })
  it('is shown whole, never enlarged, and starts at the top', () => {
    expect(fit({ width: 1280, height: 800 }, { width: 640, height: 900 })).toEqual({ left: 0, top: 0, width: 640, height: 400 })
    expect(fit({ width: 400, height: 300 }, { width: 640, height: 900 })).toEqual({ left: 120, top: 0, width: 400, height: 300 })
    expect(fit({ width: 0, height: 0 }, { width: 640, height: 900 }).width).toBe(0)
  })
})

const key = (k: string, more: Partial<KeyLike> = {}): KeyLike => ({ key: k, code: '', keyCode: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...more })

describe('what the keyboard means', () => {
  it('letters, Enter and arrows go to the page with their modifiers', () => {
    expect(keyMeaning(key('a', { code: 'KeyA', keyCode: 65 }), false)).toEqual({ do: 'send', event: { t: 'key', key: 'a', code: 'KeyA', vk: 65, mods: 0 } })
    expect(keyMeaning(key('ش', { code: 'KeyA', keyCode: 65 }), false)).toMatchObject({ do: 'send', event: { key: 'ش' } })
    expect(keyMeaning(key('ArrowLeft', { shiftKey: true, ctrlKey: true, keyCode: 37 }), false)).toMatchObject({ do: 'send', event: { mods: 10 } })
    expect(keyMeaning(key('k', { ctrlKey: true, code: 'KeyK' }), false)).toMatchObject({ do: 'send', event: { mods: 2 } })
    expect(keyMeaning(key('Tab', { shiftKey: true }), false)).toMatchObject({ do: 'send', event: { key: 'Tab', mods: 8 } })
  })
  it('a modifier alone is nothing, and an input method writes in peace', () => {
    for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) expect(keyMeaning(key(k), false).do, k).toBe('hold')
    for (const k of [key('Process'), key('Dead'), key('n', { isComposing: true }), key('a', { keyCode: 229 }), key('Unidentified')]) expect(keyMeaning(k, false).do).toBe('let')
  })
  it('copy, cut and paste use the clipboard of the person, on every keyboard', () => {
    expect(keyMeaning(key('c', { ctrlKey: true, code: 'KeyC' }), false)).toEqual({ do: 'copy', cut: null })
    expect(keyMeaning(key('ؤ', { ctrlKey: true, code: 'KeyC' }), false)).toEqual({ do: 'copy', cut: null })
    expect(keyMeaning(key('x', { metaKey: true, code: 'KeyX' }), true)).toMatchObject({ do: 'copy', cut: { t: 'key', key: 'x', mods: 4 } })
    expect(keyMeaning(key('v', { ctrlKey: true, code: 'KeyV' }), false).do).toBe('let')
    // On a Mac, Ctrl C is not copy; and on others the Windows key is not either.
    expect(keyMeaning(key('c', { ctrlKey: true, code: 'KeyC' }), true).do).toBe('send')
    expect(keyMeaning(key('c', { metaKey: true, code: 'KeyC' }), false).do).toBe('send')
  })
  it('AltGr and the Mac Option key write letters: they are not shortcuts', () => {
    expect(keyMeaning(key('@', { ctrlKey: true, altKey: true, altGraph: true }), false)).toMatchObject({ do: 'send', event: { key: '@', mods: 0 } })
    expect(keyMeaning(key('é', { altKey: true }), true)).toMatchObject({ do: 'send', event: { mods: 0 } })
    expect(keyMeaning(key('d', { altKey: true }), false)).toMatchObject({ do: 'send', event: { mods: 1 } })
  })
  it('reload, back, forward and the address are done in the browser, not in VARA', () => {
    expect(keyMeaning(key('F5'), false)).toEqual({ do: 'act', act: 'reload' })
    expect(keyMeaning(key('r', { ctrlKey: true, code: 'KeyR' }), false)).toEqual({ do: 'act', act: 'reload' })
    expect(keyMeaning(key('ArrowLeft', { altKey: true }), false)).toEqual({ do: 'act', act: 'back' })
    expect(keyMeaning(key('[', { metaKey: true }), true)).toEqual({ do: 'act', act: 'back' })
    expect(keyMeaning(key('ArrowLeft', { metaKey: true }), true).do).toBe('send')
    expect(keyMeaning(key('l', { ctrlKey: true, code: 'KeyL' }), false)).toEqual({ do: 'address' })
  })
  it('only a second Escape, soon after the first, leaves the page', () => {
    expect(escapeLeaves(0, 5)).toBe(false)
    expect(escapeLeaves(1000, 1000 + ESC_TWICE_MS)).toBe(true)
    expect(escapeLeaves(1000, 1001 + ESC_TWICE_MS)).toBe(false)
  })
  it('a phone keyboard that sends edits instead of keys is understood', () => {
    expect(editOf('insertText', 'مرحبا')).toEqual({ t: 'text', text: 'مرحبا' })
    expect(editOf('deleteContentBackward', null)).toMatchObject({ t: 'key', key: 'Backspace', vk: 8 })
    expect(editOf('insertLineBreak', null)).toMatchObject({ t: 'key', key: 'Enter' })
    expect(editOf('historyUndo', null)).toBeNull()
  })
})

describe('the mouse and the fingers', () => {
  const box = { left: 100, top: 50, width: 400, height: 200 }
  it('places are shares of the page, held inside it while dragging past its edge', () => {
    expect(place({ clientX: 300, clientY: 100 }, box)).toEqual({ x: 0.5, y: 0.25 })
    expect(place({ clientX: 20, clientY: 900 }, box)).toEqual({ x: 0, y: 1 })
    expect(place({ clientX: 20, clientY: 900 }, { ...box, width: 0 }).x).toBe(0)
    expect([0, 1, 2, 3].map(buttonOf)).toEqual(['left', 'middle', 'right', null])
  })
  it('a wheel in lines or pages scrolls as far as one in pixels, and a page shown at half size keeps up', () => {
    const page = { width: 1000, height: 700 }
    expect(wheelOf({ deltaX: 0, deltaY: 3, deltaMode: 1 }, page, 1)).toEqual({ dx: 0, dy: 60 })
    expect(wheelOf({ deltaX: 0, deltaY: 1, deltaMode: 2 }, page, 0.5)).toEqual({ dx: 0, dy: 700 })
    expect(wheelOf({ deltaX: 0, deltaY: 50, deltaMode: 0 }, page, 0.5)).toEqual({ dx: 0, dy: 100 })
  })
  it('on a page made for a mouse a tap clicks, two taps double-click and a drag scrolls', () => {
    const f = new FingerAsMouse()
    const p = { x: 0.5, y: 0.5, px: 200, py: 200 }
    f.start(p)
    expect(f.move({ ...p, py: 204 }, 1)).toEqual([])
    expect(f.end(1000).map((e) => e.t)).toEqual(['move', 'down', 'up'])
    f.start(p)
    expect(f.end(1200)).toContainEqual({ t: 'down', x: 0.5, y: 0.5, button: 'left', clicks: 2 })
    f.start(p)
    expect(f.move({ ...p, py: 150 }, 0.5)).toEqual([{ t: 'wheel', x: 0.5, y: 0.5, dx: 0, dy: 100 }])
    expect(f.end(2000)).toEqual([])
  })
})

describe('a finger on a phone page', () => {
  const p = [{ x: 0.5, y: 0.5 }]
  const phases = (list: InputEvent[][]): string[][] => list.map((l) => l.map((e) => (e.t === 'touch' ? e.phase : e.t)))
  it('sends a tap whole, so that a slow line never makes a long press of it', () => {
    const sent: InputEvent[][] = []
    const f = new FingerAsTouch((e) => sent.push(e))
    f.start(p, { px: 100, py: 100 })
    f.move(p, { px: 102, py: 101 })
    expect(sent).toEqual([])
    f.end(p)
    expect(phases(sent)).toEqual([['start', 'end']])
  })
  it('starts at once when it moves or a second finger comes, and after a while when it is held', async () => {
    const sent: InputEvent[][] = []
    const f = new FingerAsTouch((e) => sent.push(e), 10)
    f.start(p, { px: 100, py: 100 })
    f.move(p, { px: 100, py: 120 })
    f.end(p)
    expect(phases(sent)).toEqual([['start'], ['move'], ['end']])
    sent.length = 0
    f.start(p, { px: 100, py: 100 })
    f.start([...p, ...p], { px: 160, py: 100 })
    expect(phases(sent)).toEqual([['start'], ['start']])
    f.end(p)
    sent.length = 0
    f.start(p, { px: 100, py: 100 })
    await new Promise((r) => setTimeout(r, 30))
    expect(phases(sent)).toEqual([['start']])
    f.stop()
  })
})

describe('sending it', () => {
  const move = (x: number): InputEvent => ({ t: 'move', x, y: 0 })
  it('movements replace each other, wheel turns add up, presses keep their order', () => {
    const list = [move(0.1), move(0.2), { t: 'down', x: 0.2, y: 0 } as InputEvent, move(0.3), move(0.4), { t: 'up', x: 0.4, y: 0 } as InputEvent].reduce(queue, [] as InputEvent[])
    expect(list.map((e) => e.t)).toEqual(['move', 'down', 'move', 'up'])
    expect([5, 7].map((dy): InputEvent => ({ t: 'wheel', x: 0, y: 0, dx: 0, dy })).reduce(queue, [] as InputEvent[])).toEqual([{ t: 'wheel', x: 0, y: 0, dx: 0, dy: 12 }])
    expect(['a', 'b'].map((text): InputEvent => ({ t: 'text', text })).reduce(queue, [] as InputEvent[])).toEqual([{ t: 'text', text: 'ab' }])
  })

  it('one request at a time, a press at once, a movement with the next frame of the screen', async () => {
    const sent: InputEvent[][] = []
    const free: Array<() => void> = []
    const frames: Array<() => void> = []
    const line = new InputLine((e) => (sent.push(e), new Promise<void>((r) => free.push(r))), { failed: () => undefined }, (fn) => void frames.push(fn))
    line.push(move(0.1))
    line.push(move(0.2))
    expect(sent).toHaveLength(0)
    expect(frames).toHaveLength(1)
    frames[0]!()
    expect(sent).toEqual([[move(0.2)]])
    line.push({ t: 'down', x: 0.2, y: 0 })
    line.push({ t: 'up', x: 0.2, y: 0 })
    expect(sent).toHaveLength(1)
    free[0]!()
    await tick()
    expect(sent[1]!.map((e) => e.t)).toEqual(['down', 'up'])
    let done = false
    void line.settled().then(() => (done = true))
    await tick()
    expect(done).toBe(false)
    free[1]!()
    await tick()
    expect(done).toBe(true)
  })

  it('what could not be sent is dropped, never typed again later, and typing goes on', async () => {
    const sent: InputEvent[][] = []
    const failed: unknown[] = []
    let ok = false
    const line = new InputLine((e) => (sent.push(e), ok ? Promise.resolve() : Promise.reject(new Error('409'))), { failed: (e) => failed.push(e) }, (fn) => fn())
    line.push({ t: 'text', text: 'secret' })
    await tick()
    expect(failed).toHaveLength(1)
    ok = true
    line.push({ t: 'text', text: 'again' })
    await tick()
    expect(sent.map((x) => (x[0] as { text: string }).text)).toEqual(['secret', 'again'])
    line.close()
    line.push({ t: 'text', text: 'late' })
    await tick()
    expect(sent).toHaveLength(2)
  })
})
