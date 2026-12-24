import { homedir } from 'node:os'
import { join } from 'node:path'
import { accountName } from '../browser/chrome.js'
import { browsers as shared, PRIVATE, type Browsers, type BrowserState, type ChatBrowser, type InputEvent } from '../browser/chats.js'
import type { Size } from '../browser/tab.js'

/**
 * The person's side of a chat's browser: look at it, take it, use it, give it back. Owner only; who may call this is
 * decided in http.ts. What they type goes to the page and nowhere else: not into the log, the chat or the model.
 */
type No = { ok: false; status: 400 | 404 | 409; error: string }
type Reply<T> = { ok: true; value: T } | No
const no = (status: No['status'], error: string): No => ({ ok: false, status, error })
type Body = Record<string, unknown>

/** Pages people write as they do in any browser: an address, or words to search for. */
export function addressOf(text: string): string | null {
  const s = text.trim()
  if (!s) return null
  if (/^https?:\/\//i.test(s)) return s
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s) && !/\s/.test(s)) return null
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(s)) return `http://${s}`
  if (!/\s/.test(s) && /^[^/?#]+\.[\p{L}\d-]{2,}(:\d+)?([/?#]|$)/u.test(s)) return `https://${s}`
  return `https://duckduckgo.com/?q=${encodeURIComponent(s)}`
}

function sizeOf(v: unknown): Size | null {
  if (!v || typeof v !== 'object') return null
  const s = v as Body
  const n = (x: unknown, min: number, max: number): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : null)
  const width = n(s['width'], 200, 3840)
  const height = n(s['height'], 150, 3840)
  const dpr = n(s['dpr'], 0.5, 4)
  return width && height && dpr ? { width: Math.round(width), height: Math.round(height), dpr, mobile: s['mobile'] === true } : null
}

const point = (e: Body): { x: number; y: number } => ({ x: Number(e['x']), y: Number(e['y']) })
export function eventsOf(v: unknown): InputEvent[] | null {
  if (!Array.isArray(v) || v.length > 200) return null
  const out: InputEvent[] = []
  for (const e of v as Body[]) {
    if (!e || typeof e !== 'object') return null
    const button = e['button'] === 'right' || e['button'] === 'middle' ? e['button'] : 'left'
    if (e['t'] === 'move') out.push({ t: 'move', ...point(e) })
    else if (e['t'] === 'down' || e['t'] === 'up') out.push({ t: e['t'], ...point(e), button, clicks: Number(e['clicks']) || 1 })
    else if (e['t'] === 'wheel') out.push({ t: 'wheel', ...point(e), dx: Number(e['dx']) || 0, dy: Number(e['dy']) || 0 })
    else if (e['t'] === 'touch' && Array.isArray(e['points']) && (e['phase'] === 'start' || e['phase'] === 'move' || e['phase'] === 'end')) out.push({ t: 'touch', phase: e['phase'], points: (e['points'] as Body[]).slice(0, 5).map(point) })
    else if (e['t'] === 'key' && typeof e['key'] === 'string' && e['key'].length <= 30) out.push({ t: 'key', key: e['key'], code: String(e['code'] ?? '').slice(0, 30), vk: Number(e['vk']) || 0, mods: Number(e['mods']) || 0 })
    else if (e['t'] === 'text' && typeof e['text'] === 'string') out.push({ t: 'text', text: e['text'] })
    else return null
  }
  return out
}

export interface BrowserDesk {
  /** The chat's working folder: what a page hands to the person is saved there. */
  folder: string
  actor: string
  /** The agent asked for the person: they came. */
  answerHandover(): Promise<void>
}

export class BrowserApi {
  constructor(readonly all: Browsers = shared) {}

  async call(id: string, method: string, what: string | undefined, query: URLSearchParams, body: Body, desk: BrowserDesk): Promise<Reply<unknown>> {
    const b = this.all.chat(id)
    try {
      if (!what && method === 'GET') {
        const rev = query.get('rev')
        return { ok: true, value: await b.stateAfter(rev === null ? null : Number(rev)) }
      }
      if (method !== 'POST') return no(404, 'not found')
      if (what === 'open') return await this.open(b, body, desk)
      if (what === 'control') return await this.control(b, body, desk)
      if (what === 'input') {
        const events = eventsOf(body['events'])
        if (!events) return no(400, 'events are not as expected')
        if (b.holder !== 'person') return no(409, 'you do not hold the browser')
        await b.input(events)
        return { ok: true, value: { ok: true } }
      }
      if (what === 'act') return await this.act(b, body, desk)
      if (what === 'fetch') {
        if (this.all.available()) return { ok: true, value: await b.state() }
        if (!this.all.canFetch()) return no(400, 'there is no browser to fetch for this kind of machine')
        void this.all.fetchOne(desk.actor).catch(() => {})
        return { ok: true, value: await b.state() }
      }
      return no(404, 'not found')
    } catch (err) {
      return no(400, (err as Error).message)
    }
  }

  private async open(b: ChatBrowser, body: Body, desk: BrowserDesk): Promise<Reply<BrowserState>> {
    const account = body['account'] === undefined ? (b.account === PRIVATE ? 'main' : b.account) : accountName(String(body['account']))
    if (!account || account === PRIVATE) return no(400, 'an account name has letters, digits and dashes only')
    const url = body['url'] === undefined ? null : addressOf(String(body['url']).slice(0, 4000))
    if (body['url'] !== undefined && !url) return no(400, 'only web addresses can be opened')
    b.downloadDir = downloads(desk.folder)
    await b.ensure(account)
    await b.takeIt(desk.actor)
    if (url) await b.tab!.go(url).catch(() => {})
    return { ok: true, value: await b.state() }
  }

  private async control(b: ChatBrowser, body: Body, desk: BrowserDesk): Promise<Reply<BrowserState>> {
    if (body['hold'] === true) {
      b.downloadDir = downloads(desk.folder)
      await b.takeIt(desk.actor, sizeOf(body['size']) ?? undefined)
      await desk.answerHandover()
    } else if (body['hold'] === false) await b.giveBack(desk.actor)
    else return no(400, 'hold is true or false')
    return { ok: true, value: await b.state() }
  }

  private async act(b: ChatBrowser, body: Body, desk: BrowserDesk): Promise<Reply<{ state: BrowserState; text?: string }>> {
    const what = body['do']
    const done = async (text?: string): Promise<Reply<{ state: BrowserState; text?: string }>> => ({ ok: true, value: { state: await b.state(), ...(text !== undefined ? { text } : {}) } })
    if (what === 'close') {
      if (b.holder === 'person') await b.giveBack(desk.actor)
      await b.shut()
      return done()
    }
    if (what === 'view') {
      if (body['view'] !== 'phone' && body['view'] !== 'computer') return no(400, 'view is phone or computer')
      await b.setView(body['view'])
      return done()
    }
    if (what === 'room') {
      const room = sizeOf(body['size'])
      if (!room) return no(400, 'a size has width, height and dpr')
      // Told late, after it was given back: nothing to do, and above all it takes nothing.
      await b.setRoom(room)
      return done()
    }
    if (what === 'tab') {
      await b.show(Number(body['tab']))
      return done()
    }
    const tab = b.tab
    if (b.holder !== 'person') return no(409, 'you do not hold the browser')
    if (what === 'newTab') {
      await b.newTab()
      return done()
    }
    if (!tab) return no(409, 'no page is open')
    if (what === 'go') {
      const url = addressOf(String(body['url'] ?? '').slice(0, 4000))
      if (!url) return no(400, 'only web addresses can be opened')
      // The page says itself what went wrong with an address.
      await tab.go(url).catch(() => {})
    } else if (what === 'back') await tab.history(-1)
    else if (what === 'forward') await tab.history(1)
    else if (what === 'reload') await tab.reload()
    else if (what === 'closeTab') await b.closeTab(Number(body['tab']))
    else if (what === 'dialog') await tab.answer(body['accept'] === true, typeof body['text'] === 'string' ? body['text'].slice(0, 2000) : undefined)
    else if (what === 'choose') await b.choose(Number(body['id']), Number(body['n']))
    else if (what === 'copy') return done((await tab.selected()).slice(0, 200_000))
    else return no(400, 'unknown action')
    return done()
  }
}

/** A chat in the home folder itself does not get a folder made there. */
const downloads = (folder: string): string => (folder === homedir() ? join(homedir(), 'Downloads') : join(folder, 'downloads'))
