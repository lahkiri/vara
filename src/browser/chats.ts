import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { audit } from '../security/audit.js'
import { accountName, accounts, findBrowser, MAIN, sharedRoom, wipeAccount } from './chrome.js'
import { browserInWindow, NoBrowser, startEngine, type Engine, type Page, type StartEngine } from './engine.js'
import { CHROME_MB, chromePlatform, fetchChrome } from './fetch-chrome.js'
import { hostOf, isDenied, isLoopback, OriginPolicy } from './policy.js'
import { KEYS, sizeFor, Tab, type Dialog, type Size, type View } from './tab.js'
import { savedView, saveView } from './view.js'

/** Closed after this long with nobody working in it or looking at it. The addresses are kept, and opened again on demand. */
const IDLE_MS = 10 * 60_000
/** Without a request for a picture for this long nobody is looking, and none are made. */
const LOOK_MS = 5_000
/** Its sign-ins are kept nowhere: for guests, and where nobody can say yes to a site. */
export const PRIVATE = 'private'

export type Hand = 'agent' | 'person'
export interface BrowserState {
  rev: number
  status: 'none' | 'missing' | 'opening' | 'open'
  holder: Hand
  by?: string
  ask?: string
  tabs: Array<{ id: number; title: string; url: string; loading: boolean }>
  active: number
  account: string
  accounts: string[]
  size: Size
  /** Laid out as on a phone or on a computer: the person's choice. */
  view: View
  /** While a person holds it: the cursor is in a field, so a phone shows its keyboard. */
  typing?: boolean
  dialog?: Dialog
  menu?: { id: number; x: number; y: number; options: Array<{ n: number; text: string; on: boolean; off: boolean }> }
  fetching?: { done: number; total: number }
  fetchMb?: number
  unsandboxed?: true
  error?: string
}

export type InputEvent =
  | { t: 'move'; x: number; y: number }
  | { t: 'down' | 'up'; x: number; y: number; button?: 'left' | 'right' | 'middle'; clicks?: number }
  | { t: 'wheel'; x: number; y: number; dx: number; dy: number }
  | { t: 'touch'; phase: 'start' | 'move' | 'end'; points: Array<{ x: number; y: number }> }
  | { t: 'key'; key: string; code: string; vk: number; mods: number }
  | { t: 'text'; text: string }

export interface Frame {
  n: number
  jpeg: Buffer
  width: number
  height: number
}

/** What a chat's browser says to the host: something to show, and that a person took the browser. */
export interface BrowserNews {
  open: boolean
  holder: Hand
  url: string
  title: string
  ask?: string
}

/** One chat's pages, and who holds them. */
export class ChatBrowser {
  readonly policy = new OriginPolicy()
  readonly tabs = new Map<number, Tab>()
  active = 0
  holder: Hand = 'agent'
  by?: string
  ask?: string
  view: View = savedView()
  /** The room the person has for the picture, as their screen last said. */
  private room: Size | null = null
  size: Size = sizeFor(this.view, null)
  account = MAIN
  status: BrowserState['status'] = 'none'
  menu: BrowserState['menu']
  error?: string
  /** While the agent acts: may the page go to this site? Nobody acting = nobody to ask. */
  asker: ((url: string) => Promise<boolean>) | null = null
  used = Date.now()
  private rev = 1
  private lastTab = 0
  private engine: Engine | null = null
  private keptUrls: string[] = []
  private frame: Frame | null = null
  private frames = 0
  private casting = 0
  private castOff: (() => void) | null = null
  private looked = 0
  private readonly waiters = new Set<() => void>()
  private readonly frameWaiters = new Set<() => void>()
  private ended = 0
  private opening: Promise<Tab> | null = null

  constructor(
    readonly id: string,
    private readonly hub: Browsers,
  ) {}

  /* ---------- state ---------- */

  changed(): void {
    this.rev++
    for (const w of [...this.waiters]) w()
    this.hub.news(this)
  }
  async state(): Promise<BrowserState> {
    const tab = this.tabs.get(this.active)
    const missing = this.status !== 'open' && this.status !== 'opening' && !this.hub.available()
    return {
      rev: this.rev,
      status: missing ? 'missing' : this.status,
      holder: this.holder,
      ...(this.by ? { by: this.by } : {}),
      ...(this.ask ? { ask: this.ask } : {}),
      tabs: [...this.tabs].map(([id, t]) => ({ id, title: t.title.slice(0, 200), url: t.url.slice(0, 2000), loading: t.loading })),
      active: this.active,
      account: this.account,
      accounts: await this.hub.accountNames(),
      size: this.size,
      view: this.view,
      ...(this.holder === 'person' ? { typing: this.typing } : {}),
      ...(tab?.dialog ? { dialog: tab.dialog } : {}),
      ...(this.menu ? { menu: this.menu } : {}),
      ...(this.hub.fetching ? { fetching: this.hub.fetching } : {}),
      ...(missing && this.hub.canFetch() ? { fetchMb: CHROME_MB } : {}),
      ...(this.engine?.unsandboxed ? { unsandboxed: true as const } : {}),
      ...((this.error ?? this.hub.fetchError) ? { error: this.error ?? this.hub.fetchError! } : {}),
    }
  }
  /** The state once it differs from `rev`, or as it is after a while. */
  async stateAfter(rev: number | null, ms = 20_000): Promise<BrowserState> {
    if (rev !== null && rev === this.rev) await this.until(this.waiters, () => this.rev !== rev, ms)
    return this.state()
  }
  private until(set: Set<() => void>, ok: () => boolean, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(done, ms)
      t.unref?.()
      const look = (): void => void (ok() && done())
      function done(): void {
        clearTimeout(t)
        set.delete(look)
        resolve()
      }
      set.add(look)
    })
  }

  /* ---------- pages ---------- */

  get tab(): Tab | null {
    return this.tabs.get(this.active) ?? null
  }
  /** The page in front, the browser started when it is not. */
  async ensure(account = this.account): Promise<Tab> {
    this.used = Date.now()
    if (this.tab && account === this.account) return this.tab
    if (this.opening) return this.opening
    this.opening = this.start(account).finally(() => (this.opening = null))
    return this.opening
  }
  private async start(account: string): Promise<Tab> {
    if (account !== this.account) await this.letGo()
    this.account = account
    this.status = 'opening'
    delete this.error
    this.changed()
    try {
      this.engine = await this.hub.engine(account, this)
      const tab = await this.newTab()
      this.status = 'open'
      const back = this.keptUrls
      this.keptUrls = []
      if (back[0]) await tab.go(back[0]).catch(() => {})
      this.changed()
      return tab
    } catch (err) {
      this.status = 'none'
      if (!(err instanceof NoBrowser)) this.error = (err as Error).message
      await this.letGo()
      this.changed()
      throw err
    }
  }
  async newTab(): Promise<Tab> {
    if (!this.engine) return this.ensure()
    if (this.tabs.size >= 12) throw new Error('12 tabs are open; close one first')
    return this.take(await this.engine.newPage())
  }
  private async take(page: Page): Promise<Tab> {
    const tab: Tab = new Tab(page.cdp, page.target, page.session, {
      policy: this.policy,
      want: async (url) => (this.asker ? this.asker(url) : false),
      personHolds: () => this.holder === 'person',
      changed: () => this.changed(),
    })
    const id = ++this.lastTab
    await tab.open(browserInWindow() ? null : this.size)
    this.tabs.set(id, tab)
    await this.show(id)
    return tab
  }
  /** A page opened a window of its own: it becomes a tab, in front, behind the same gate. */
  async popup(page: Page): Promise<void> {
    if (this.tabs.size >= 12) return void (await page.cdp.send('Target.closeTarget', { targetId: page.target }).catch(() => {}))
    await this.take(page)
  }
  async show(id: number): Promise<void> {
    const tab = this.tabs.get(id)
    if (!tab) throw new Error(`there is no tab ${id}`)
    if (this.active !== id) this.stopCast()
    this.active = id
    this.menu = undefined
    await this.engine?.show?.(tab.target, this.size)
    if (!this.engine?.show) await tab.s('Page.bringToFront').catch(() => {})
    this.recast()
    this.changed()
  }
  async closeTab(id: number): Promise<void> {
    const tab = this.tabs.get(id)
    if (!tab) throw new Error(`there is no tab ${id}`)
    await tab.close()
    await this.lost(tab.target)
  }
  /** A tab is gone, whoever closed it. */
  async lost(target: string): Promise<void> {
    for (const [id, t] of this.tabs) {
      if (t.target !== target) continue
      t.drop()
      this.tabs.delete(id)
      if (this.active === id) {
        this.stopCast()
        this.active = 0
        const next = [...this.tabs.keys()].at(-1)
        if (next) await this.show(next).catch(() => {})
      }
      this.changed()
    }
  }
  /** Phone or computer, from now on, for every chat until it is chosen again. */
  async setView(view: View): Promise<void> {
    saveView(view)
    this.view = view
    await this.fit()
  }
  /** The person's screen has another room: only while they hold it, and it never changes what kind of page it is. */
  async setRoom(room: Size): Promise<void> {
    if (this.holder !== 'person') return
    this.room = room
    await this.fit()
  }
  private async fit(): Promise<void> {
    const size = sizeFor(this.view, this.room)
    if (browserInWindow() || JSON.stringify(size) === JSON.stringify(this.size)) return this.changed()
    await this.setSize(size)
  }
  private async setSize(size: Size): Promise<void> {
    this.size = size
    const tab = this.tab
    if (tab) await this.engine?.show?.(tab.target, size)
    for (const t of this.tabs.values()) await t.resize(size).catch(() => {})
    this.recast()
    this.changed()
  }

  /** Everything of this chat closes; the browser itself too when no other chat uses it. */
  async shut(remember = false): Promise<void> {
    // Closed while it opens: let it arrive first, or it would be left running with nobody to close it.
    if (this.opening) await this.opening.catch(() => {})
    await this.letGo(remember)
  }
  private async letGo(remember = false): Promise<void> {
    this.stopCast()
    if (remember && this.tab?.url.startsWith('http')) this.keptUrls = [this.tab.url]
    const tabs = [...this.tabs.values()]
    this.tabs.clear()
    this.active = 0
    this.menu = undefined
    const e = this.engine
    this.engine = null
    for (const t of tabs) await t.close().catch(() => {})
    if (e) await this.hub.leave(this.account, this)
    for (const at of this.lent.splice(0)) await rm(at, { recursive: true, force: true }).catch(() => {})
    if (this.status !== 'opening') this.status = 'none'
    this.hold('agent')
    this.changed()
  }
  /** The browser itself went away under us. */
  crashed(): void {
    if (!this.engine) return
    this.stopCast()
    if (this.tab?.url.startsWith('http')) this.keptUrls = [this.tab.url]
    for (const t of this.tabs.values()) t.drop()
    this.tabs.clear()
    this.active = 0
    this.engine = null
    this.status = 'none'
    this.error = 'the browser closed unexpectedly'
    this.hold('agent')
    this.changed()
  }

  /* ---------- who holds it ---------- */

  /** A person takes it. What they do is theirs: the agent waits, reads nothing, and is not told what was typed. */
  async takeIt(by: string, size?: Size): Promise<void> {
    await this.ensure()
    if (this.holder !== 'person') {
      this.holder = 'person'
      this.by = by
      audit({ who: by, what: 'did', kind: 'connect', text: `took the browser${this.tab ? ` at ${hostOf(this.tab.url) ?? 'a new page'}` : ''}`, result: 'done', session: this.id })
      await this.saveTo(this.downloadDir)
    }
    // Theirs from here on, whatever happens with the size.
    this.changed()
    if (size) await this.setRoom(size)
  }
  async giveBack(by: string): Promise<void> {
    if (this.holder !== 'person') return
    const tab = this.tab
    // Given back is given back: nothing that a page may keep waiting stands in front of it.
    this.hold('agent')
    this.pressed = null
    this.changed()
    if (tab?.dialog) await soon(tab.answer(false))
    await soon(this.saveTo(null))
    audit({ who: by, what: 'did', kind: 'connect', text: `gave the browser back${tab ? ` at ${hostOf(tab.url) ?? 'a new page'}` : ''}`, result: 'done', session: this.id })
  }
  private hold(h: Hand): void {
    this.holder = h
    this.typing = false
    if (h === 'agent') {
      delete this.by
      delete this.ask
      this.menu = undefined
    }
  }
  /** The agent's place in line: comes back at once, or when the person is done. False = the chat was stopped meanwhile. */
  async agentsTurn(): Promise<{ waited: boolean; ok: boolean }> {
    this.used = Date.now()
    if (this.holder === 'agent') return { waited: false, ok: true }
    const ended = this.ended
    while (this.holder === 'person' && this.ended === ended) await this.until(this.waiters, () => this.holder === 'agent' || this.ended !== ended, 60_000)
    this.used = Date.now()
    return { waited: true, ok: this.ended === ended }
  }
  /** The chat's run was stopped: nothing of the agent's waits any longer. The person keeps the browser if they hold it. */
  interrupt(): void {
    this.ended++
    delete this.ask
    this.changed()
  }

  /* ---------- files ---------- */

  downloadDir: string | null = null
  saved: string[] = []
  private pending = 0
  /** Files a page hands over land in the chat's own folder, under a clean name; anywhere else is never allowed. */
  async saveTo(dir: string | null): Promise<void> {
    if (!this.engine) return
    if (!dir) return this.engine.downloads(null).catch(() => {})
    await mkdir(dir, { recursive: true })
    // A browser that is shut in cannot write there: it hands the file over in the room both can use.
    const room = sharedRoom()
    const from = room ? join(room, 'files') : dir
    if (room) await mkdir(from, { recursive: true, mode: 0o700 })
    const names = new Map<string, string>()
    this.pending = 0
    await this.engine
      .downloads(from, (d) => {
        if (d.name !== undefined) {
          names.set(d.guid, d.name)
          this.pending++
        } else if (d.state !== 'inProgress' && names.has(d.guid)) {
          const name = names.get(d.guid)!
          names.delete(d.guid)
          if (d.state === 'canceled') return void (this.pending--, this.changed())
          void place(join(from, d.guid), dir, name).then(
            (n) => (this.saved.push(n), this.pending--, this.changed()),
            () => (this.pending--, this.changed()),
          )
        }
      })
      .catch(() => {})
  }
  /** Give a file of the project to the page. */
  async upload(id: number, file: string): Promise<void> {
    const room = sharedRoom()
    if (!room) return this.tab!.upload(id, [file])
    const at = join(room, 'files', randomBytes(6).toString('hex'))
    await mkdir(at, { recursive: true, mode: 0o700 })
    await copyFile(file, join(at, basename(file)))
    await this.tab!.upload(id, [join(at, basename(file))])
    this.lent.push(at)
  }
  /** Copies made for a browser that is shut in; the page may still read them, so they go when it closes. */
  private lent: string[] = []

  /** Do `act` and wait for the file it brings. */
  async download(dir: string, act: () => Promise<void>, ms = 5 * 60_000): Promise<string[]> {
    const before = this.saved.length
    await this.saveTo(dir)
    try {
      await act()
      const begun = Date.now()
      while (!this.pending && this.saved.length === before && Date.now() - begun < 8000) await new Promise((r) => setTimeout(r, 100))
      if (this.pending) await this.until(this.waiters, () => this.pending === 0, ms)
      return this.saved.slice(before)
    } finally {
      await this.saveTo(null)
    }
  }

  /* ---------- the live picture ---------- */

  async frameAfter(n: number, ms = 20_000): Promise<Frame | null> {
    if (!this.tab) return null
    this.looked = this.used = Date.now()
    if (!this.castOff) this.recast()
    // Asking for more is what says that the last picture arrived: a slow line gets fewer pictures, not older ones.
    this.nextPicture()
    if (!this.frame || this.frame.n <= n) await this.until(this.frameWaiters, () => !!this.frame && this.frame.n > n, ms)
    return this.frame && this.frame.n > n ? this.frame : null
  }
  private nextPicture: () => void = () => {}
  private recast(): void {
    this.stopCast()
    const tab = this.tab
    if (!tab || Date.now() - this.looked > LOOK_MS) return
    const run = ++this.casting
    let held: number | null = null
    let alive: ReturnType<typeof setTimeout> | undefined
    const ack = (): void => {
      if (held === null) return
      const sessionId = held
      held = null
      clearTimeout(alive)
      void tab.s('Page.screencastFrameAck', { sessionId }).catch(() => {})
    }
    const off = tab.cdp.on('Page.screencastFrame', (p, s) => {
      if (s !== tab.session || run !== this.casting) return
      if (Date.now() - this.looked > LOOK_MS) return this.stopCast()
      held = Number(p['sessionId'])
      this.frame = { n: ++this.frames, jpeg: Buffer.from(String(p['data']), 'base64'), width: this.size.width, height: this.size.height }
      const someone = this.frameWaiters.size > 0
      for (const w of [...this.frameWaiters]) w()
      if (someone) ack()
      else alive = setTimeout(ack, 1000)
    })
    this.nextPicture = ack
    this.castOff = () => {
      off()
      clearTimeout(alive)
      this.nextPicture = () => {}
      void tab.s('Page.stopScreencast').catch(() => {})
    }
    const max = (v: number): number => Math.min(1920, Math.round(v * this.size.dpr))
    void tab.s('Page.startScreencast', { format: 'jpeg', quality: 65, maxWidth: max(this.size.width), maxHeight: Math.round((max(this.size.width) / this.size.width) * this.size.height) }).catch(() => {})
  }
  private stopCast(): void {
    this.casting++
    this.castOff?.()
    this.castOff = null
  }

  /* ---------- the person's hands ---------- */

  async input(events: InputEvent[]): Promise<void> {
    const tab = this.tab
    if (this.holder !== 'person' || !tab) throw new Error('you do not hold the browser')
    this.used = Date.now()
    const v = events.some((e) => 'x' in e || 'points' in e) ? await tab.view() : { w: 0, h: 0, x: 0, y: 0 }
    const at = (e: { x: number; y: number }): { x: number; y: number } => ({ x: clamp(e.x) * v.w, y: clamp(e.y) * v.h })
    const menu = (p: { x: number; y: number }): Promise<boolean> => this.openMenu(tab, { x: p.x + v.x, y: p.y + v.y }, { x: p.x / (v.w || 1), y: p.y / (v.h || 1) })
    const send = (m: string, p: Record<string, unknown>): Promise<unknown> => tab.s(m, p)
    for (const e of events) {
      if (e.t === 'move') void send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at(e), ...(this.pressed ? { button: this.pressed, buttons: 1 } : {}) }).catch(() => {})
      else if (e.t === 'down' || e.t === 'up') {
        const button = e.button ?? 'left'
        if (e.t === 'down' && button === 'left' && (await menu(at(e)))) continue
        if (e.t === 'up' && this.menu) continue
        this.pressed = e.t === 'down' ? button : null
        // An answer can wait for a dialog the click opened: do not wait for it.
        void send('Input.dispatchMouseEvent', { type: e.t === 'down' ? 'mousePressed' : 'mouseReleased', ...at(e), button, buttons: e.t === 'down' ? 1 : 0, clickCount: Math.min(3, Math.max(1, e.clicks ?? 1)) }).catch(() => {})
      } else if (e.t === 'wheel') void send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at(e), deltaX: num(e.dx), deltaY: num(e.dy) }).catch(() => {})
      else if (e.t === 'touch') {
        const points = e.points.slice(0, 5).map(at)
        if (e.phase === 'start' && points.length === 1 && (await menu(points[0]!))) continue
        if (this.menu) continue
        void send('Input.dispatchTouchEvent', { type: { start: 'touchStart', move: 'touchMove', end: 'touchEnd' }[e.phase], touchPoints: e.phase === 'end' ? [] : points }).catch(() => {})
      } else if (e.t === 'text') await soon(send('Input.insertText', { text: e.text.slice(0, 20_000) }))
      else if (e.t === 'key') await this.pressKey(tab, e)
    }
    if (events.some((e) => e.t === 'up' || e.t === 'key' || (e.t === 'touch' && e.phase === 'end'))) this.lookForCursor(tab)
  }
  private pressed: string | null = null
  private typing = false
  private looking: ReturnType<typeof setTimeout> | null = null
  /** A press or a key may have put the cursor into a field, or taken it away. Asked once, after the last of them. */
  private lookForCursor(tab: Tab): void {
    if (this.looking) clearTimeout(this.looking)
    this.looking = setTimeout(() => {
      this.looking = null
      if (this.holder !== 'person' || this.tab !== tab || tab.dialog) return
      void tab.typing().then((now) => {
        if (this.holder !== 'person' || now === this.typing) return
        this.typing = now
        this.changed()
      }, () => {})
    }, 180)
    this.looking.unref?.()
  }
  private async openMenu(tab: Tab, p: { x: number; y: number }, seen: { x: number; y: number }): Promise<boolean> {
    this.menu = undefined
    const m = await tab.menuAt(p.x, p.y)
    if (!m) return false
    this.menu = { ...m, ...seen }
    this.changed()
    return true
  }
  private async pressKey(tab: Tab, e: { key: string; code: string; vk: number; mods: number }): Promise<void> {
    const mods = e.mods & 15
    const command = mods & 6
    const one = [...e.key].length === 1
    const text = command ? '' : one ? e.key : (KEYS[e.key]?.text ?? '')
    const base = { key: e.key, code: e.code, windowsVirtualKeyCode: num(e.vk), modifiers: mods }
    // Shortcuts of the system's own text fields, which a browser without a window does not get by itself. Its clipboard
    // stays out of it: what is copied goes to the person's own (act: copy).
    const commands = command && !(mods & 1) ? ({ a: ['selectAll'], z: [mods & 8 ? 'redo' : 'undo'], y: ['redo'] } as Record<string, string[]>)[e.key.toLowerCase()] : undefined
    // A key can open a question of the page, and then its own answer waits for the person's.
    await soon(tab.s('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}), ...(commands ? { commands } : {}) }))
    await soon(tab.s('Input.dispatchKeyEvent', { type: 'keyUp', ...base }))
  }
  async choose(id: number, n: number): Promise<void> {
    const m = this.menu
    this.menu = undefined
    const o = m?.options.find((x) => x.n === n)
    if (m?.id === id && o) await this.tab?.pickAt(id, n)
    this.changed()
  }
}

/** Wait for it, but not for ever: a page that is stuck answers late or never. */
const soon = async (p: Promise<unknown>, ms = 2000): Promise<void> => void (await Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]))
const clamp = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)
const num = (v: number): number => (Number.isFinite(v) ? Math.min(10_000, Math.max(-10_000, v)) : 0)

/** Give a finished download its name: no folders, no hidden or reserved names, never over a file that is there. */
async function place(from: string, dir: string, suggested: string): Promise<string> {
  const clean = suggested.replace(/[/\\]/g, '_').replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '').replace(/^[.\s]+/, '').slice(-120).trim() || 'file'
  const dot = clean.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, '']
  for (let i = 1; ; i++) {
    const name = i === 1 ? clean : `${stem} (${i})${ext}`
    if (existsSync(join(dir, name))) continue
    // Another disk: a copy instead.
    await rename(from, join(dir, name)).catch(async () => {
      await copyFile(from, join(dir, name))
      await rm(from, { force: true })
    })
    return name
  }
}

/** The browsers of this VARA: one per account in use, shared by the chats that use it. */
export class Browsers {
  private readonly chats = new Map<string, ChatBrowser>()
  private readonly engines = new Map<string, { engine: Promise<Engine>; users: Set<ChatBrowser> }>()
  private readonly listeners = new Set<(id: string, n: BrowserNews) => void>()
  private readonly said = new Map<string, string>()
  private timer: ReturnType<typeof setInterval> | null = null
  fetching: { done: number; total: number } | null = null
  fetchError?: string

  constructor(
    private readonly start: StartEngine = startEngine,
    private readonly find: () => string | null = () => (process.env['VARA_BROWSER_DOOR'] ? 'door' : findBrowser()),
  ) {}

  chat(id: string): ChatBrowser {
    let c = this.chats.get(id)
    if (!c) this.chats.set(id, (c = new ChatBrowser(id, this)))
    this.timer ??= setInterval(() => void this.sweep(), 60_000)
    this.timer.unref?.()
    return c
  }
  has(id: string): ChatBrowser | null {
    return this.chats.get(id) ?? null
  }
  available(): boolean {
    return this.start !== startEngine || this.find() !== null
  }
  canFetch(): boolean {
    return chromePlatform() !== null
  }
  onNews(h: (id: string, n: BrowserNews) => void): () => void {
    this.listeners.add(h)
    return () => this.listeners.delete(h)
  }
  news(c: ChatBrowser): void {
    const n: BrowserNews = { open: c.status === 'open', holder: c.holder, url: c.tab?.url ?? '', title: c.tab?.title ?? '', ...(c.ask ? { ask: c.ask } : {}) }
    const s = JSON.stringify(n)
    if (this.said.get(c.id) === s || (!n.open && !this.said.has(c.id))) return
    this.said.set(c.id, s)
    for (const h of this.listeners) h(c.id, n)
  }

  async engine(account: string, c: ChatBrowser): Promise<Engine> {
    let e = this.engines.get(account)
    if (!e) {
      const made = { engine: null as unknown as Promise<Engine>, users: new Set<ChatBrowser>() }
      made.engine = this.start({ account, keep: account !== PRIVATE, localPage: () => [...made.users].some((u) => [...u.tabs.values()].some((t) => isLoopback(hostOf(t.url) ?? ''))) })
      e = made
      this.engines.set(account, made)
      made.engine.then(
        (x) => {
          x.onGone(() => {
            if (this.engines.get(account) === made) this.engines.delete(account)
            for (const u of [...made.users]) u.crashed()
          })
          x.onPage((page, opener) => {
            const owner = [...made.users].find((u) => [...u.tabs.values()].some((t) => t.target === opener))
            if (owner) void owner.popup(page).catch(() => {})
            else void page.cdp.send('Target.closeTarget', { targetId: page.target }).catch(() => {})
          })
          x.onPageGone((t) => {
            for (const u of [...made.users]) void u.lost(t)
          })
        },
        () => this.engines.get(account) === made && this.engines.delete(account),
      )
    }
    e.users.add(c)
    try {
      return await e.engine
    } catch (err) {
      e.users.delete(c)
      throw err
    }
  }
  async leave(account: string, c: ChatBrowser): Promise<void> {
    const e = this.engines.get(account)
    if (!e) return
    e.users.delete(c)
    if (e.users.size) return
    this.engines.delete(account)
    await e.engine.then((x) => x.close()).catch(() => {})
  }

  async accountNames(): Promise<string[]> {
    return accounts()
  }
  async accountList(): Promise<Array<{ name: string; open: boolean }>> {
    return (await accounts()).map((name) => ({ name, open: this.engines.has(name) }))
  }
  /** Forget an account's sign-ins. */
  async forget(name: string, by: string): Promise<'open' | 'none' | 'done'> {
    if (accountName(name) !== name || !(await accounts()).includes(name)) return 'none'
    if (this.engines.has(name)) return 'open'
    await wipeAccount(name)
    audit({ who: by, what: 'did', kind: 'connect', text: `forgot the sign-ins of the browser account "${name}"`, result: 'done' })
    return 'done'
  }

  /** Get a browser for a machine without one. A person said yes to it before this is called. */
  async fetchOne(by: string): Promise<void> {
    if (this.fetching) return
    this.fetching = { done: 0, total: CHROME_MB * 1024 * 1024 }
    delete this.fetchError
    this.all()
    let last = 0
    try {
      await fetchChrome({
        onProgress: (done, total) => {
          this.fetching = { done, total: total || this.fetching!.total }
          if (Date.now() - last > 500) {
            last = Date.now()
            this.all()
          }
        },
      })
      audit({ who: by, what: 'did', kind: 'install', text: 'fetched a browser for the agent (Chrome for Testing, from Google)', result: 'done' })
    } catch (err) {
      this.fetchError = (err as Error).message
      throw err
    } finally {
      this.fetching = null
      this.all()
    }
  }
  private all(): void {
    for (const c of this.chats.values()) c.changed()
  }

  private async sweep(): Promise<void> {
    for (const c of this.chats.values()) if (c.status === 'open' && !c.asker && !c.ask && Date.now() - c.used > IDLE_MS) await c.shut(true).catch(() => {})
  }
  async close(id: string): Promise<void> {
    const c = this.chats.get(id)
    this.chats.delete(id)
    this.said.delete(id)
    await c?.shut().catch(() => {})
  }
  async closeAll(): Promise<void> {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    await Promise.all([...this.chats.keys()].map((id) => this.close(id)))
  }
}

/** The one set of browsers of this process. */
export const browsers = new Browsers()
export const refusedForAgent = (url: string): boolean => isDenied(hostOf(url) ?? '')
export const newPictureName = (): string => `${randomBytes(8).toString('hex')}.png`
