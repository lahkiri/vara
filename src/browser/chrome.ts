import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { pipeTransport, type Transport } from './cdp.js'
import { ownChrome } from './fetch-chrome.js'

/** Chrome, Edge, Chromium or Brave installed on this machine, else the one VARA fetched when it was asked to. */
export function findBrowser(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): string | null {
  const given = env['VARA_BROWSER']
  if (given && exists(given)) return given
  const c: string[] = []
  if (platform === 'win32') {
    for (const base of [env['PROGRAMFILES'], env['PROGRAMFILES(X86)'], env['LOCALAPPDATA']]) {
      if (!base) continue
      c.push(join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(base, 'Chromium', 'Application', 'chrome.exe'), join(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'))
    }
  } else if (platform === 'darwin') {
    c.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser')
  } else {
    for (const dir of (env['PATH'] ?? '').split(':')) for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) if (dir) c.push(join(dir, n))
  }
  return c.find((p) => exists(p)) ?? ownChrome(platform, exists)
}

/** Where the browser's accounts live: one folder each, with its own cookies and sign-ins. */
export const profilesDir = (): string => join(VARA_HOME, 'browser', 'accounts')
export const MAIN = 'main'
/** A name people give an account; it is a folder's name too. */
export const accountName = (s: string): string | null => {
  const n = s.trim().toLowerCase().replace(/\s+/g, '-')
  return /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,29}$/u.test(n) ? n : null
}
export async function accounts(): Promise<string[]> {
  const list = await readdir(profilesDir(), { withFileTypes: true }).catch(() => [])
  return [...new Set([MAIN, ...list.filter((d) => d.isDirectory() && accountName(d.name) === d.name).map((d) => d.name)])]
}

export interface Launched {
  cdp: Transport
  /** Synchronous kill, for the process 'exit' hook. */
  kill(): void
  close(): Promise<void>
}

/** Chrome with one account's folder, spoken to over pipes. Its window is never on the screen: people see it in VARA. */
export async function launchBrowser(opts: { executable: string; profile: string; headed?: boolean; env?: NodeJS.ProcessEnv; /** Port of the way out (way-out.ts): nothing goes around it. */ proxy?: number }): Promise<Launched> {
  await mkdir(opts.profile, { recursive: true, mode: 0o700 })
  const env = opts.env ?? process.env
  const args = [
    `--user-data-dir=${opts.profile}`,
    '--remote-debugging-pipe',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-networking',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--password-store=basic',
    '--use-mock-keychain',
    '--window-size=1280,860',
    // Chrome's sandbox needs a user that is not root; in a container run as root there is none to use.
    ...(process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    ...(opts.headed ? [] : ['--headless=new', '--hide-scrollbars', '--mute-audio']),
    // `<-loopback>`: connections to this machine go through it as well. WebRTC would open its own.
    ...(opts.proxy ? [`--proxy-server=http://127.0.0.1:${opts.proxy}`, '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] : []),
    'about:blank',
  ]
  const child: ChildProcess = spawn(opts.executable, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...env } })
  let said = ''
  child.stderr?.on('data', (d: Buffer) => void (said = (said + d.toString()).slice(-2000)))
  const gone = new Promise<void>((resolve) => {
    child.once('exit', () => resolve())
    child.once('error', (e) => ((said += e.message), resolve()))
  })
  const kill = (): void => void child.kill()
  const cdp = pipeTransport(child)
  try {
    await Promise.race([
      cdp.send('Browser.getVersion'),
      gone.then(() => {
        throw new Error('gone')
      }),
      new Promise((_, no) => setTimeout(() => no(new Error('slow')), 30_000).unref()),
    ])
  } catch (err) {
    kill()
    if ((err as Error).message === 'slow') throw new Error('the browser did not start in time')
    if (/existing browser session|ProcessSingleton|profile appears to be in use/i.test(said)) throw new Error('this account is open in another VARA on this machine; close it there first')
    const why = /error while loading shared libraries: (\S+)/.exec(said)?.[1]
    throw new Error(why ? `the browser cannot start: this system lacks ${why}. Install Chrome or Chromium with the system's package manager.` : `the browser did not start${said.trim() ? `: ${said.trim().split('\n').at(-1)!.slice(0, 300)}` : ''}`)
  }
  return {
    cdp,
    kill,
    close: async () => {
      // Asked to close, it writes cookies and sign-ins down first.
      await Promise.race([cdp.send('Browser.close').catch(() => {}), new Promise((r) => setTimeout(r, 3000).unref())])
      const slow = setTimeout(kill, 4000)
      await gone
      clearTimeout(slow)
    },
  }
}

/** Forget everything one account holds: sign-ins, cookies, history. The browser must be closed. */
export async function wipeAccount(name: string): Promise<void> {
  const n = accountName(name)
  if (!n) throw new Error('no such account')
  await rm(join(profilesDir(), n), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
