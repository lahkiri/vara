import { join } from 'node:path'
import { connectCdp, type Json, type Transport } from './cdp.js'
import { findBrowser, launchBrowser, profilesDir } from './chrome.js'
import { openWayOut } from './way-out.js'

/** A page an engine opened: how to speak to it. */
export interface Page {
  cdp: Transport
  target: string
  session: string
}

/** One running browser with one account's sign-ins. Chats share it; none sees another's pages. */
export interface Engine {
  newPage(): Promise<Page>
  /** A page opened by a page (a link to a new window). */
  onPage(h: (page: Page, opener: string) => void): void
  onPageGone(h: (target: string) => void): void
  onGone(h: () => void): void
  /** The phone's engine draws one page at a time, in the size of its display. */
  show?(target: string, size: { width: number; height: number; dpr: number }): Promise<void>
  /** Where files go that a page hands over; null = nowhere, which is how it starts. */
  downloads(dir: string | null, on?: (d: { guid: string; name?: string; state: 'inProgress' | 'completed' | 'canceled' }) => void): Promise<void>
  close(): Promise<void>
  readonly unsandboxed?: boolean
}

export type StartEngine = (o: { account: string; keep: boolean; /** Is a page of this machine open in it? */ localPage: () => boolean }) => Promise<Engine>
export class NoBrowser extends Error {
  constructor() {
    super('no Chrome, Edge, Chromium or Brave was found on this machine')
  }
}

let inWindow = false
let unseen = false
/**
 * In a terminal there is no page to show the browser in: it gets a window of its own where the machine has a screen, and
 * where it has none (over ssh) nobody can take it over.
 */
export const browserFromTerminal = (): void => {
  inWindow = process.platform === 'win32' || process.platform === 'darwin' || !!(process.env['DISPLAY'] || process.env['WAYLAND_DISPLAY'])
  unseen = !inWindow
}
export const browserUnseen = (): boolean => unseen
export const browserInWindow = (): boolean => inWindow || process.env['VARA_BROWSER_HEADED'] === '1'

/** `lookup` is for the tests, whose sites have made-up names. */
export const engineStarter = (lookup?: (host: string) => Promise<string>): StartEngine => async ({ account, keep, localPage }) => {
  const door = process.env['VARA_BROWSER_DOOR']
  if (door) return doorEngine(door)
  const executable = findBrowser()
  if (!executable) throw new NoBrowser()
  const profile = join(profilesDir(), account)
  const way = await openWayOut({ localPage, ...(lookup ? { lookup } : {}) })
  const l = await launchBrowser({ executable, profile, headed: browserInWindow(), proxy: way.port }).catch((e: Error) => {
    way.close()
    throw e
  })
  process.once('exit', l.kill)
  try {
    return await chromeEngine(l.cdp, keep, async () => {
      process.off('exit', l.kill)
      await l.close()
      way.close()
    })
  } catch (err) {
    l.kill()
    way.close()
    throw err
  }
}
export const startEngine = engineStarter()

/** A Chrome of our own. `keep` false: everything lives in memory and is gone with it. */
export async function chromeEngine(cdp: Transport, keep: boolean, shut: () => Promise<void>): Promise<Engine> {
  const attached = new Map<string, string>()
  const waiting = new Map<string, (session: string) => void>()
  let popup: (page: Page, opener: string) => void = () => {}
  const gone = new Set<(t: string) => void>()
  let file: ((d: { guid: string; name?: string; state: 'inProgress' | 'completed' | 'canceled' }) => void) | undefined
  const context = keep ? undefined : String((await cdp.send('Target.createBrowserContext', { disposeOnDetach: true }))['browserContextId'])
  cdp.on('Target.attachedToTarget', (p, from) => {
    if (from !== undefined) return
    const t = p['targetInfo'] as { targetId: string; type: string; openerId?: string }
    const session = String(p['sessionId'])
    if (t.type !== 'page' || !p['waitingForDebugger']) {
      void cdp.send('Runtime.runIfWaitingForDebugger', {}, session).catch(() => {})
      return
    }
    attached.set(t.targetId, session)
    const w = waiting.get(t.targetId)
    if (w) w(session)
    else if (t.openerId) popup({ cdp, target: t.targetId, session }, t.openerId)
  })
  cdp.on('Target.targetDestroyed', (p) => {
    attached.delete(String(p['targetId']))
    for (const h of gone) h(String(p['targetId']))
  })
  cdp.on('Browser.downloadWillBegin', (p) => file?.({ guid: String(p['guid']), name: String(p['suggestedFilename']), state: 'inProgress' }))
  cdp.on('Browser.downloadProgress', (p) => file?.({ guid: String(p['guid']), state: p['state'] as 'inProgress' }))
  const downloads: Engine['downloads'] = async (dir, on) => {
    file = on
    await cdp.send('Browser.setDownloadBehavior', { behavior: dir ? 'allowAndName' : 'deny', ...(dir ? { downloadPath: dir } : {}), eventsEnabled: !!dir, ...(context ? { browserContextId: context } : {}) })
  }
  await cdp.send('Target.setDiscoverTargets', { discover: true })
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  await downloads(null)
  return {
    newPage: async () => {
      const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true, ...(context ? { browserContextId: context } : {}) })) as { targetId: string }
      const have = attached.get(targetId)
      const session = have ?? (await new Promise<string>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('the browser opened no page')), 15_000)
        waiting.set(targetId, (s) => (clearTimeout(t), resolve(s)))
      }).finally(() => waiting.delete(targetId)))
      return { cdp, target: targetId, session }
    },
    onPage: (h) => void (popup = h),
    onPageGone: (h) => void gone.add(h),
    onGone: (h) => cdp.onClose(h),
    downloads,
    close: shut,
    ...(process.platform === 'linux' && process.getuid?.() === 0 ? { unsandboxed: true } : {}),
  }
}

/**
 * The phone's own web engine, served by the app to the VARA in its Linux: one door per page instead of one for the whole
 * browser. Its answers come without a session name, so each page is given one here.
 */
export function doorEngine(door: string, connect: (url: string) => Promise<Transport> = connectCdp, post = async (url: string): Promise<Json> => {
  const r = await fetch(url, { method: 'POST' })
  if (!r.ok) throw new Error(`the phone's browser answered ${r.status}`)
  return (await r.json()) as Json
}): Engine {
  const gone = new Set<(t: string) => void>()
  const open = new Map<string, Transport>()
  return {
    newPage: async () => {
      const { target } = (await post(`${door}/open`)) as { target?: string }
      if (!target) throw new Error("the phone's browser opened no page")
      const wire = await connect(`${door.replace(/^http/, 'ws')}/page/${encodeURIComponent(target)}`)
      const session = `door:${target}`
      open.set(target, wire)
      wire.onClose(() => {
        open.delete(target)
        for (const h of gone) h(target)
      })
      const cdp: Transport = {
        send: async (method, params) => {
          if (method === 'Target.closeTarget') {
            wire.close()
            return post(`${door}/close?target=${encodeURIComponent(target)}`)
          }
          return wire.send(method, params)
        },
        on: (event, h) => wire.on(event, (p) => h(p, session)),
        onClose: (h) => wire.onClose(h),
        close: () => wire.close(),
      }
      return { cdp, target, session }
    },
    onPage: () => {},
    onPageGone: (h) => void gone.add(h),
    onGone: () => {},
    show: async (target, s) => {
      // The door counts the display's own pixels, not the page's points.
      await post(`${door}/size?w=${Math.round(s.width * s.dpr)}&h=${Math.round(s.height * s.dpr)}&dpi=${Math.round(160 * s.dpr)}&target=${encodeURIComponent(target)}`)
      await post(`${door}/show?target=${encodeURIComponent(target)}`)
    },
    downloads: async (dir) => {
      if (dir) throw new Error("the phone's browser cannot save files yet")
    },
    close: async () => {
      for (const [t, w] of [...open]) {
        w.close()
        await post(`${door}/close?target=${encodeURIComponent(t)}`).catch(() => {})
      }
    },
  }
}
