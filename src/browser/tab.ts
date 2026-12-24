import type { Json, Transport } from './cdp.js'
import { hostOf, isDenied, refusedLoad, type OriginPolicy } from './policy.js'
import { READER_JS, type PageElement, type PageRead } from './reader.js'

export interface Size {
  width: number
  height: number
  /** Pixels per point, as on the screen it is looked at. */
  dpr: number
  /** Laid out as on a phone, and pressed with a finger. */
  mobile: boolean
}
export const DESK: Size = { width: 1280, height: 800, dpr: 1, mobile: false }
export const PHONE: Size = { width: 412, height: 860, dpr: 2, mobile: true }
/** How a page is laid out: the person's choice, and it stays until they choose again, whoever holds the browser. */
export type View = 'phone' | 'computer'
/**
 * The page for this choice in this room. Only the choice says phone or computer; the room says how much of the page is
 * seen at once, so that turning the phone or opening its keyboard never turns one kind of page into the other.
 */
export function sizeFor(view: View, room: Size | null): Size {
  const clamp = (v: number, a: number, b: number): number => Math.round(Math.min(b, Math.max(a, v)))
  if (view === 'computer') return room ? { ...DESK, height: clamp((DESK.width * room.height) / room.width, 480, 1600) } : DESK
  return room && room.width <= 600 ? { width: clamp(room.width, 320, 600), height: clamp(room.height, 240, 1200), dpr: Math.min(3, Math.max(1, room.dpr)), mobile: true } : PHONE
}

export interface Dialog {
  type: string
  message: string
  value?: string
}

export interface TabHooks {
  policy: OriginPolicy
  /** The page wants to go to a site nobody approved yet. The request waits for the answer. */
  want: (url: string) => Promise<boolean>
  /** The person holds the browser: dialogs are theirs to answer, and where they go is their own choice. */
  personHolds: () => boolean
  /** Address, title or dialog changed. */
  changed: () => void
}

export type Placed = PageElement & { x: number; y: number; covered?: string }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Frames of the page: VARA's reader runs in each, in a world the page cannot reach. */
interface Frame {
  id: string
  parent?: string
  url: string
  /** The DevTools session that holds it: the page's own, or that of a frame Chrome runs apart. */
  session: string
}

/** One page, driven over the DevTools protocol. It knows nothing about approvals: tools/browser-tool.ts asks. */
export class Tab {
  url = 'about:blank'
  title = ''
  loading = false
  dialog: Dialog | null = null
  size: Size = DESK
  private mainFrame = ''
  private readonly frames = new Map<string, Frame>()
  private readonly worlds = new Map<string, number>()
  /** Which frame a numbered control is in. */
  private readonly where = new Map<number, string>()
  private next = 1
  private notes: string[] = []
  private readonly offs: Array<() => void> = []
  private readonly sessions: Set<string>
  /** The person is being asked about a site this page goes to. */
  private asking: Promise<boolean> | null = null
  private loadEnds: Array<() => void> = []
  closed = false

  constructor(
    readonly cdp: Transport,
    readonly target: string,
    readonly session: string,
    private readonly hooks: TabHooks,
  ) {
    this.sessions = new Set([session])
  }

  private on(event: string, h: (p: Json, session: string) => void): void {
    this.offs.push(this.cdp.on(event, (p, s) => void (s !== undefined && this.sessions.has(s) && h(p, s))))
  }
  s(method: string, params: Json = {}, session = this.session): Promise<Json> {
    return this.cdp.send(method, params, session)
  }

  /** Listen first, then let the page start: nothing it asks for gets past. */
  async open(size: Size | null = DESK): Promise<void> {
    this.on('Fetch.requestPaused', (p, s) => void this.gate(p, s).catch(() => {}))
    this.on('Page.frameAttached', (p, s) => void this.frames.set(String(p['frameId']), { id: String(p['frameId']), parent: String(p['parentFrameId']), url: '', session: s }))
    this.on('Page.frameDetached', (p) => {
      // Moved to a process of its own, it comes back in that session.
      if (p['reason'] !== 'swap') this.forget(String(p['frameId']))
    })
    this.on('Page.frameNavigated', (p, s) => {
      const f = p['frame'] as { id: string; parentId?: string; url: string; unreachableUrl?: string }
      this.worlds.delete(f.id)
      const had = this.frames.get(f.id)
      const parent = f.parentId ?? had?.parent
      this.frames.set(f.id, { id: f.id, ...(parent ? { parent } : {}), url: f.url, session: s })
      if (!parent) this.arrived(f.unreachableUrl ?? f.url)
    })
    this.on('Page.navigatedWithinDocument', (p) => void (p['frameId'] === this.mainFrame && this.arrived(String(p['url']))))
    this.on('Page.frameStartedLoading', (p) => void (p['frameId'] === this.mainFrame && ((this.loading = true), this.hooks.changed())))
    this.on('Page.frameStoppedLoading', (p) => void (p['frameId'] === this.mainFrame && this.loaded()))
    this.on('Page.javascriptDialogOpening', (p, s) => this.asked(p, s))
    this.on('Page.javascriptDialogClosed', () => ((this.dialog = null), this.hooks.changed()))
    this.on('Target.attachedToTarget', (p) => void this.adopt(p).catch(() => {}))
    this.on('Target.detachedFromTarget', (p) => void this.sessions.delete(String(p['sessionId'])))
    // A new window stands still until it is let go, and answers some of these only then: they are sent in this order and
    // answered later. Its main frame has the name of the page itself.
    this.mainFrame = this.target
    const ready = this.guard(this.session)
    const going = this.s('Runtime.runIfWaitingForDebugger').catch(() => {})
    await Promise.all([ready, going])
    const tree = (await this.s('Page.getFrameTree'))['frameTree'] as { frame: { id: string; url: string } }
    this.mainFrame = tree.frame.id
    this.frames.set(this.mainFrame, { id: this.mainFrame, url: tree.frame.url, session: this.session })
    // A window on the person's own screen keeps the size they give it.
    if (size) await this.resize(size)
    // Pages behave as in the window in front, also while another tab is shown.
    await this.s('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
  }

  /** Everything this session loads is looked at before it goes out. */
  private async guard(session: string): Promise<void> {
    const soft = (m: string, p: Json = {}): Promise<unknown> => this.s(m, p, session).catch(() => {})
    await Promise.all([
      this.s('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, session),
      this.s('Page.enable', {}, session),
      soft('DOM.enable'),
      soft('Network.enable'),
      // A service worker would load things past the gate.
      soft('Network.setBypassServiceWorker', { bypass: true }),
      soft('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }),
    ])
  }

  /** A frame of another site, or a worker, runs apart: the same gate goes in front of it before it starts. */
  private async adopt(p: Json): Promise<void> {
    const session = String(p['sessionId'])
    const info = p['targetInfo'] as { type: string }
    // A window this page opened: a tab of its own (engine.ts), not a part of this one.
    if (info.type === 'page' || info.type === 'tab') return
    this.sessions.add(session)
    const ready = info.type === 'iframe' ? this.guard(session) : this.s('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, session)
    await Promise.all([ready.catch(() => {}), this.s('Runtime.runIfWaitingForDebugger', {}, session).catch(() => {})])
  }

  private async gate(p: Json, session: string): Promise<void> {
    const requestId = String(p['requestId'])
    const url = String((p['request'] as { url?: string }).url)
    const go = (): Promise<unknown> => this.s('Fetch.continueRequest', { requestId }, session)
    const main = p['resourceType'] === 'Document' && String(p['frameId']) === this.mainFrame
    const no = (why: string): Promise<unknown> => {
      this.note(why)
      // Aborted, the page that was there stays there.
      return this.s('Fetch.failRequest', { requestId, errorReason: main ? 'Aborted' : 'BlockedByClient' }, session)
    }
    if (!main) {
      const why = refusedLoad(url, this.url)
      return void (await (why ? no(`did not load ${why}`) : go()))
    }
    const v = this.hooks.policy.check(url)
    if (v.kind === 'allow') return void (await go())
    if (this.hooks.personHolds() && v.kind === 'ask') {
      // They typed it or pressed it themselves: that is a yes to the site.
      this.hooks.policy.allow(url)
      return void (await go())
    }
    if (this.hooks.personHolds() && isDenied(hostOf(url) ?? '')) return void (await go())
    if (v.kind === 'deny') return void (await no(`did not go to ${url.slice(0, 200)}: ${v.reason}`))
    const answer = this.hooks.want(url)
    this.asking = answer
    const yes = await answer.catch(() => false)
    if (this.asking === answer) this.asking = null
    if (yes) return void (await go())
    await no(`did not go to ${url.slice(0, 200)}: ${v.reason}`)
  }

  private asked(p: Json, session: string): void {
    const type = String(p['type'])
    const message = String(p['message'] ?? '')
    this.dialog = { type, message, ...(p['defaultPrompt'] ? { value: String(p['defaultPrompt']) } : {}) }
    this.hooks.changed()
    if (this.hooks.personHolds()) return
    // An alert only has "OK", and leaving a page is what was asked for. A question is not answered for the person.
    const accept = type === 'alert' || type === 'beforeunload'
    if (type !== 'beforeunload') this.note(`the page said: "${message.slice(0, 300)}"${accept ? '' : ' and was answered with Cancel'}`)
    void this.s('Page.handleJavaScriptDialog', { accept }, session).catch(() => {})
  }
  async answer(accept: boolean, text?: string): Promise<void> {
    if (this.dialog) await this.s('Page.handleJavaScriptDialog', { accept, ...(text !== undefined ? { promptText: text } : {}) })
  }

  private arrived(url: string): void {
    this.url = url
    this.where.clear()
    this.hooks.changed()
  }
  private loaded(): void {
    this.loading = false
    for (const e of this.loadEnds.splice(0)) e()
    void this.s('Runtime.evaluate', { expression: 'document.title', returnByValue: true })
      .then((r) => ((this.title = String((r['result'] as { value?: unknown })?.value ?? '')), this.hooks.changed()))
      .catch(() => {})
  }
  private forget(id: string): void {
    for (const f of [...this.frames.values()]) if (f.parent === id) this.forget(f.id)
    this.frames.delete(id)
    this.worlds.delete(id)
  }
  private note(s: string): void {
    if (!this.notes.includes(s) && this.notes.length < 30) this.notes.push(s)
  }
  /** What the page wanted and did not get since the last look. */
  takeNotes(): string[] {
    const n = this.notes
    this.notes = []
    const loads = n.filter((x) => x.startsWith('did not load'))
    return [...n.filter((x) => !x.startsWith('did not load')), ...loads.slice(0, 3), ...(loads.length > 3 ? [`and ${loads.length - 3} more things it may not load`] : [])]
  }

  async resize(size: Size): Promise<void> {
    this.size = size
    await this.s('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: size.dpr, mobile: size.mobile })
    await this.s('Emulation.setTouchEmulationEnabled', { enabled: size.mobile, maxTouchPoints: 5 }).catch(() => {})
  }

  /* ---------- the reader ---------- */

  private async world(f: Frame): Promise<number> {
    const have = this.worlds.get(f.id)
    if (have !== undefined) return have
    const w = Number((await this.s('Page.createIsolatedWorld', { frameId: f.id, worldName: 'vara' }, f.session))['executionContextId'])
    await this.run(f, w, READER_JS)
    this.worlds.set(f.id, w)
    return w
  }
  private async run<T>(f: Frame, contextId: number, expression: string): Promise<T> {
    const r = (await this.s('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true }, f.session)) as {
      result?: { value?: T }
      exceptionDetails?: { text?: string; exception?: { description?: string } }
    }
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text ?? 'script error')
    return r.result?.value as T
  }
  /** Is the cursor in a field one writes in? A phone brings its keyboard then (the app asks the same: WebTab.kt). */
  async typing(): Promise<boolean> {
    const ask = `(()=>{let a=document.activeElement;while(a&&a.shadowRoot&&a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;return !!a&&document.hasFocus()&&!a.readOnly&&!a.disabled&&(a.isContentEditable||a.tagName==='TEXTAREA'||a.tagName==='INPUT'&&!/^(button|checkbox|radio|submit|reset|file|image|range|color|hidden)$/.test(a.type))})()`
    for (const f of [...this.frames.values()]) if (await this.world(f).then((w) => this.run<boolean>(f, w, ask)).catch(() => false)) return true
    return false
  }
  /** Call one of the reader's functions. A page that changed under it gets one more try. */
  private async call<T>(f: Frame, fn: string, ...args: unknown[]): Promise<T> {
    const code = `__vara.${fn}(${args.map((a) => JSON.stringify(a ?? null)).join(',')})`
    try {
      return await this.run<T>(f, await this.world(f), code)
    } catch (err) {
      if (!/context|navigat|closed|not found|__vara/i.test((err as Error).message) || this.closed) throw err
      this.worlds.delete(f.id)
      const now = this.frames.get(f.id)
      if (!now) throw err
      await wait(150)
      return this.run<T>(now, await this.world(now), code)
    }
  }
  private get main(): Frame {
    return this.frames.get(this.mainFrame)!
  }

  /** Where a frame's page begins, in the whole page's points. */
  private async corner(f: Frame): Promise<{ x: number; y: number; seen: boolean }> {
    if (!f.parent) return { x: 0, y: 0, seen: true }
    const up = this.frames.get(f.parent)
    if (!up) return { x: 0, y: 0, seen: false }
    const { backendNodeId } = (await this.s('DOM.getFrameOwner', { frameId: f.id }, up.session)) as { backendNodeId: number }
    const w = await this.world(up)
    const { object } = (await this.s('DOM.resolveNode', { backendNodeId, executionContextId: w }, up.session)) as { object: { objectId: string } }
    const r = (await this.s('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function(n){return __vara.frame(this,n)}', arguments: [{ value: f.id }], returnByValue: true }, up.session)) as { result: { value: { x: number; y: number; seen: boolean } } }
    const here = r.result.value
    const above = await this.corner(up)
    return { x: above.x + here.x, y: above.y + here.y, seen: above.seen && here.seen }
  }

  /** The page as a person sees it, frames in their place, every control with its number. */
  async read(): Promise<PageRead> {
    const kids = [...this.frames.values()].filter((f) => f.parent && f.url && !isDenied(hostOf(f.url) ?? ''))
    const shown = (await Promise.all(kids.map(async (f) => ((await this.corner(f).catch(() => null))?.seen ? f : null)))).filter((f): f is Frame => f !== null)
    const one = async (f: Frame): Promise<PageRead> => {
      const r = await this.call<PageRead>(f, 'read', this.next)
      this.next = r.next
      for (const e of r.elements) this.where.set(e.id, f.id)
      return r
    }
    const top = await one(this.main)
    const parts = new Map<string, PageRead>()
    for (const f of shown.slice(0, 20)) {
      const r = await one(f).catch(() => null)
      if (r) parts.set(f.id, r)
    }
    const fill = (text: string, deep = 0): string => text.replace(/\u0001([^\u0001]*)\u0001/g, (_, id: string) => (deep > 4 ? '' : (parts.has(id) ? fill(parts.get(id)!.text, deep + 1) : '')))
    this.url = top.url
    this.title = top.title
    const all = [top, ...parts.values()]
    return { ...top, text: fill(top.text).replace(/\n{2,}/g, '\n').trim(), elements: all.flatMap((r) => r.elements), next: this.next, signIn: all.some((r) => r.signIn), robot: top.robot }
  }

  private frameOf(id: number): Frame {
    const f = this.frames.get(this.where.get(id) ?? '')
    if (!f) throw new Error(`there is no [${id}] on this page now; read it again`)
    return f
  }
  /** What a number stands for right now, or null when it is gone. */
  async what(id: number): Promise<PageElement | null> {
    const f = this.frames.get(this.where.get(id) ?? '')
    return f ? this.call<PageElement | null>(f, 'what', id) : null
  }
  private async place(id: number): Promise<Placed> {
    const f = this.frameOf(id)
    // The frame itself may be out of sight.
    const p = await this.call<Placed | null>(f, 'place', id)
    if (!p) throw new Error(`[${id}] is no longer on the page; read it again`)
    const c = await this.corner(f)
    return { ...p, x: p.x + c.x, y: p.y + c.y }
  }

  /** Wait until the page has come and stands still, but not for long: some pages never do. */
  async settle(most = 10_000): Promise<void> {
    await wait(120)
    if (this.asking) await this.asking.catch(() => {})
    let end = Date.now() + most
    while (this.loading && !this.dialog && Date.now() < end) {
      if (this.asking) {
        await this.asking.catch(() => {})
        end = Date.now() + most
      }
      await Promise.race([new Promise<void>((r) => this.loadEnds.push(r)), wait(Math.min(500, Math.max(1, end - Date.now())))])
    }
    if (!this.dialog) await Promise.race([this.call(this.main, 'quiet', 250, 1500).catch(() => {}), wait(3000)])
  }

  /* ---------- acting ---------- */

  async go(url: string): Promise<void> {
    this.loading = true
    // A page that takes its time, or waits for a yes to another site, answers late: that is no failure.
    const r = (await this.s('Page.navigate', { url }).catch((e: Error) => (/timed out/.test(e.message) ? {} : Promise.reject(e)))) as { errorText?: string }
    if (r.errorText) {
      this.loading = false
      const why = this.notes.find((n) => n.startsWith('did not go to'))
      throw new Error(why ?? `the page could not be opened: ${r.errorText.replace('net::ERR_', '').toLowerCase().replaceAll('_', ' ')}`)
    }
    await this.settle(20_000)
  }
  async history(step: -1 | 1): Promise<boolean> {
    const h = (await this.s('Page.getNavigationHistory')) as { currentIndex: number; entries: Array<{ id: number }> }
    const to = h.entries[h.currentIndex + step]
    if (!to) return false
    await this.s('Page.navigateToHistoryEntry', { entryId: to.id })
    await this.settle()
    return true
  }
  async reload(): Promise<void> {
    await this.s('Page.reload')
    await this.settle()
  }

  async press(x: number, y: number, clicks = 1): Promise<void> {
    if (this.size.mobile) {
      await this.s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await this.s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      return
    }
    await this.s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    for (let i = 1; i <= clicks; i++) for (const type of ['mousePressed', 'mouseReleased']) await this.s('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: i })
  }
  async click(id: number, clicks = 1): Promise<void> {
    const p = await this.place(id)
    if (p.off) throw new Error(`[${id}] "${p.label}" is disabled`)
    if (p.x < 0) throw new Error(`[${id}] "${p.label}" is out of reach`)
    if (p.covered) throw new Error(`[${id}] "${p.label}" is covered by ${p.covered}; close or move that first`)
    // A question the page asks (`confirm`) holds the answer to the click back until it is answered.
    await Promise.race([this.press(p.x, p.y, clicks), wait(5000)])
    await this.settle()
  }
  async hover(id: number): Promise<void> {
    const p = await this.place(id)
    await this.s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y })
    await this.settle(2000)
  }
  async drag(from: number, to: number): Promise<void> {
    const a = await this.place(from)
    const b = await this.place(to)
    const again = await this.place(from)
    const m = (type: string, x: number, y: number): Promise<Json> => this.s('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
    const [x, y] = [again.x || a.x, again.y || a.y]
    await this.s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await m('mousePressed', x, y)
    for (let i = 1; i <= 12; i++) {
      await m('mouseMoved', x + ((b.x - x) * i) / 12, y + ((b.y - y) * i) / 12)
      await wait(16)
    }
    await m('mouseReleased', b.x, b.y)
    await this.settle(3000)
  }
  async type(id: number, text: string, add = false): Promise<void> {
    const f = this.frameOf(id)
    // Pressed first, as a person does: many fields only come alive then.
    const p = await this.place(id)
    if (p.off) throw new Error(`[${id}] "${p.label}" is disabled`)
    if (!p.covered && p.x >= 0) await this.press(p.x, p.y)
    if (!(await this.call<boolean>(f, 'focus', id, !add))) throw new Error(`[${id}] is no longer on the page; read it again`)
    if (!text && !add) await this.key('Backspace')
    else await this.s('Input.insertText', { text })
    await this.settle(2000)
  }
  async pick(id: number, values: string[]): Promise<{ missing?: string; options?: string[] }> {
    const r = await this.call<{ ok?: true; missing?: string; options?: string[] } | null>(this.frameOf(id), 'pick', id, values)
    if (!r) throw new Error(`[${id}] is not a menu`)
    if (r.ok) await this.settle(3000)
    return r
  }
  /** The person's choice in a menu that was shown to them. */
  async pickAt(id: number, n: number): Promise<void> {
    await this.call(this.frameOf(id), 'choose', id, n)
  }
  options(id: number): Promise<Array<{ n: number; text: string; on: boolean; off: boolean }> | null> {
    return this.call(this.frameOf(id), 'options', id)
  }
  async scroll(id: number | null, dx: number, dy: number): Promise<void> {
    if (!(await this.call<boolean>(id ? this.frameOf(id) : this.main, 'scroll', id, dx, dy))) throw new Error(`[${id}] is no longer on the page; read it again`)
    await this.settle(2500)
  }
  async key(name: string, mods = 0): Promise<void> {
    const k = KEYS[name]
    if (!k) throw new Error(`no key "${name}"`)
    await this.s('Input.dispatchKeyEvent', { type: k.text && !mods ? 'keyDown' : 'rawKeyDown', key: name, code: k.code ?? name, windowsVirtualKeyCode: k.vk, modifiers: mods, ...(k.text && !mods ? { text: k.text } : {}) })
    await this.s('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: k.code ?? name, windowsVirtualKeyCode: k.vk, modifiers: mods })
  }

  /** Put files into a file field, or into the chooser a button opens. */
  async upload(id: number, files: string[]): Promise<void> {
    const f = this.frameOf(id)
    const e = await this.what(id)
    if (!e) throw new Error(`[${id}] is no longer on the page; read it again`)
    if (e.file) {
      const r = (await this.s('Runtime.evaluate', { expression: `__vara.node(${id})`, contextId: await this.world(f) }, f.session)) as { result: { objectId: string } }
      await this.s('DOM.setFileInputFiles', { files, objectId: r.result.objectId }, f.session)
    } else {
      await this.s('Page.setInterceptFileChooserDialog', { enabled: true }, f.session)
      let off = (): void => {}
      try {
        const asked = new Promise<number | null>((resolve) => {
          off = this.cdp.on('Page.fileChooserOpened', (p, s) => void (s === f.session && resolve(Number(p['backendNodeId']))))
          setTimeout(() => resolve(null), 6000).unref?.()
        })
        await this.click(id)
        const node = await asked
        if (!node) throw new Error(`[${id}] did not ask for a file`)
        await this.s('DOM.setFileInputFiles', { files, backendNodeId: node }, f.session)
      } finally {
        off()
        await this.s('Page.setInterceptFileChooserDialog', { enabled: false }, f.session).catch(() => {})
      }
    }
    await this.settle(5000)
  }

  async picture(format: 'png' | 'jpeg' = 'png'): Promise<Buffer> {
    const r = (await this.s('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 70 } : {}) })) as { data: string }
    return Buffer.from(r.data, 'base64')
  }

  /* ---------- the person's hands ---------- */

  /** What part of the page the picture shows, in the page's own points: a point of the picture is found with it. */
  async view(): Promise<{ w: number; h: number; x: number; y: number }> {
    const plain = { w: this.size.width, h: this.size.height, x: 0, y: 0 }
    return this.size.mobile ? this.call<typeof plain>(this.main, 'view').catch(() => plain) : plain
  }

  /** A menu where they pressed. Chrome draws an open menu outside the page, where nobody could see it. */
  async menuAt(x: number, y: number): Promise<{ id: number; options: Array<{ n: number; text: string; on: boolean; off: boolean }> } | null> {
    for (const f of this.frames.values()) {
      if (f.parent && !f.url) continue
      const c = f.parent ? await this.corner(f).catch(() => null) : { x: 0, y: 0, seen: true }
      if (!c?.seen) continue
      const m = await this.call<{ id: number; next: number } | null>(f, 'menuAt', x - c.x, y - c.y, this.next).catch(() => null)
      if (!m) continue
      this.next = Math.max(this.next, m.next)
      this.where.set(m.id, f.id)
      return { id: m.id, options: (await this.options(m.id)) ?? [] }
    }
    return null
  }
  /** The control at a point, or null where the page only has a picture. */
  async hit(x: number, y: number): Promise<PageElement | null> {
    let best: PageElement | null = null
    for (const f of this.frames.values()) {
      const c = f.parent ? await this.corner(f).catch(() => null) : { x: 0, y: 0, seen: true }
      if (!c?.seen || x < c.x || y < c.y) continue
      const m = await this.call<{ next: number; control: PageElement } | null>(f, 'hit', x - c.x, y - c.y, this.next).catch(() => null)
      if (!m) continue
      this.next = Math.max(this.next, m.next)
      this.where.set(m.control.id, f.id)
      best = m.control
    }
    return best
  }
  async selected(): Promise<string> {
    for (const f of this.frames.values()) {
      const s = await this.call<string>(f, 'selected').catch(() => '')
      if (s) return s
    }
    return ''
  }

  async close(): Promise<void> {
    this.closed = true
    for (const off of this.offs) off()
    await this.cdp.send('Target.closeTarget', { targetId: this.target }).catch(() => {})
  }
  /** It is gone already. */
  drop(): void {
    this.closed = true
    for (const off of this.offs) off()
  }
}

export const KEYS: Record<string, { vk: number; code?: string; text?: string }> = {
  Enter: { vk: 13, text: '\r' },
  Tab: { vk: 9 },
  Escape: { vk: 27 },
  Backspace: { vk: 8 },
  Delete: { vk: 46 },
  ArrowDown: { vk: 40 },
  ArrowUp: { vk: 38 },
  ArrowLeft: { vk: 37 },
  ArrowRight: { vk: 39 },
  Home: { vk: 36 },
  End: { vk: 35 },
  PageDown: { vk: 34 },
  PageUp: { vk: 33 },
  Space: { vk: 32, code: 'Space', text: ' ' },
}
