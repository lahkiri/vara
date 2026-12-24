import { spawn, type ChildProcess } from 'node:child_process'
import { Resolver } from 'node:dns/promises'
import { mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:https'
import type { LookupFunction } from 'node:net'
import { join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { cloudflaredPath, hasOwnCloudflared } from './cloudflared.js'
import { scrubAll } from '../security/redact.js'

/**
 * Temporary public share links. VARA runs NO relay of its own: it starts an
 * outbound tunnel with a tool the owner already has, reads the public URL the
 * tool prints, and tears the tunnel down when the host closes.
 *
 * A tunnel provider is only a recipe: which binary, which arguments, and how
 * to recognise the public URL in its output. Adding one is a few lines.
 * Process and lookup dependencies are injected so everything is testable
 * without a network.
 */

export interface TunnelProvider {
  id: string
  label: string
  binary: string
  /** Arguments that expose 127.0.0.1:<port>. */
  args(port: number, opts: TunnelOptions): string[]
  /** Matches the public https URL in the tool's output (first capture group = the URL). */
  urlPattern: RegExp
  /** Said once the link is connected, when the tool prints the address before that. */
  ready?: RegExp
  install: string
}

export interface TunnelOptions {
  /** ssh provider: the relay to forward through (default: localhost.run). */
  sshHost?: string
  /** cloudflared provider: the settings file it reads instead of the machine's own (openTunnel writes it). */
  config?: string
}

export interface TunnelDeps {
  spawn?: typeof spawn
  /** Is this program installed? */
  has?: (binary: string) => Promise<boolean>
  /** VARA's own copy of cloudflared, when it fetched one (cloudflared.ts). */
  own?: () => string | undefined
  /** How long to wait for the URL. */
  timeoutMs?: number
}

export interface Tunnel {
  provider: string
  /** https URL guests use. */
  url: string
  /** Its host name, for the Host-header allow-list. */
  host: string
  close(): Promise<void>
  /** Resolves when the tunnel ends on its own (or after close), with the last line it printed. */
  ended: Promise<string>
  /** Called when the relay gives the running tunnel another address (localhost.run does now and then); the old one stops answering. */
  onMoved(fn: (url: string, host: string) => void): void
}

export const PROVIDERS: TunnelProvider[] = [
  {
    id: 'cloudflared',
    label: 'Cloudflare quick tunnel',
    binary: 'cloudflared',
    // Without --config it picks up the machine's own file (~/.cloudflared, /etc/cloudflared) and serves THAT file's sites:
    // the quick link then answers 404 for everything, and VARA is never asked.
    args: (port, o) => [...(o.config ? ['--config', o.config] : []), 'tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`],
    // its own service is api.trycloudflare.com: named in errors, never the link
    urlPattern: /(https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com)/i,
    ready: /Registered tunnel connection/i,
    install: 'install cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/',
  },
  {
    id: 'ssh',
    label: 'SSH reverse tunnel (localhost.run)',
    binary: 'ssh',
    // keep-alives every 15 s, given up after 3 unanswered (45 s): a dead relay is noticed and the tunnel reopened (share.ts)
    args: (port, o) => ['-T', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '-o', 'ConnectTimeout=15', '-o', 'TCPKeepAlive=yes', '-o', 'ExitOnForwardFailure=yes', '-R', `80:127.0.0.1:${port}`, `nokey@${o.sshHost ?? 'localhost.run'}`],
    // the relay prints "... tunneled with tls termination, https://<id>.app.lhr.life" (once <id>.lhr.life); skip its admin/docs links
    urlPattern: /(https:\/\/(?!admin\.|localhost\.run|www\.)(?:[a-z0-9-]+\.)+(?:lhr\.life|localhost\.run|serveo\.net|serveousercontent\.com))/i,
    install: 'ssh is part of OpenSSH (Windows 10+ has it as an optional feature; macOS and Linux ship it)',
  },
]

const defaultHas = (binary: string): Promise<boolean> =>
  new Promise((resolve) => {
    const c = spawn(process.platform === 'win32' ? 'where' : 'which', [binary], { stdio: 'ignore', windowsHide: true })
    c.on('error', () => resolve(false))
    c.on('close', (code) => resolve(code === 0))
  })

/** Where a provider's program is: the installed one, else VARA's own copy. Undefined: neither. */
async function programOf(p: TunnelProvider, deps: TunnelDeps): Promise<string | undefined> {
  if (await (deps.has ?? defaultHas)(p.binary)) return p.binary
  // A test that says what is installed means exactly that.
  const own = deps.own ?? (deps.has ? undefined : () => (hasOwnCloudflared() ? cloudflaredPath() : undefined))
  return p.id === 'cloudflared' ? own?.() : undefined
}

/** Which providers are installed here, in order of preference. */
export async function availableProviders(deps: TunnelDeps = {}): Promise<TunnelProvider[]> {
  const found: TunnelProvider[] = []
  for (const p of PROVIDERS) if (await programOf(p, deps)) found.push(p)
  return found
}

/** Pick a provider by name (or the best installed one for `auto`), with a clear error when none works. */
export async function pickProvider(want: string, deps: TunnelDeps = {}): Promise<TunnelProvider> {
  const have = await availableProviders(deps)
  if (want !== 'auto') {
    const p = PROVIDERS.find((x) => x.id === want)
    if (!p) throw new Error(`unknown tunnel "${want}" — use ${PROVIDERS.map((x) => x.id).join(' or ')}`)
    if (!have.includes(p)) throw new Error(`${p.binary} is not installed — ${p.install}`)
    return p
  }
  if (have[0]) return have[0]
  throw new Error(`no tunnel tool found. Install one of:\n${PROVIDERS.map((p) => `  - ${p.binary}: ${p.install}`).join('\n')}`)
}

/** A settings file with nothing in it that could change where the link leads. */
function quietConfig(): string {
  const file = join(VARA_HOME, 'host', 'cloudflared.yml')
  mkdirSync(join(VARA_HOME, 'host'), { recursive: true })
  writeFileSync(file, '# Written by VARA for its temporary link, so that the tunnels of this machine are left out of it.\nno-autoupdate: true\n')
  return file
}

/** cloudflared also takes its settings from the environment (TUNNEL_TOKEN, TUNNEL_HOSTNAME…): those belong to another tunnel. */
export const withoutTunnelSettings = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([k]) => !k.toUpperCase().startsWith('TUNNEL_')))

/** `yes`: VARA itself answered through the link. `no`: something else did. `unsure`: nothing answered yet. */
export type Reach = { state: 'yes' | 'unsure' } | { state: 'no'; why: string }

type Answer = { status: number; name?: unknown }

/**
 * One request to the link by way of public name servers. This machine's own resolver may have learnt that the new name
 * "does not exist" and keep saying so for minutes. The machine's own is used only where public name servers do not answer.
 */
async function askOutside(url: string): Promise<Answer> {
  const u = new URL(url)
  const dns = new Resolver({ timeout: 3_000, tries: 1 })
  dns.setServers(['1.1.1.1', '8.8.8.8'])
  const ip = await dns.resolve4(u.hostname).then(
    (all) => all[0],
    (e: NodeJS.ErrnoException) => {
      // Not known yet. Asking this machine's resolver now would make it remember that for minutes, for its owner's browser too.
      if (e.code === 'ENOTFOUND' || e.code === 'ENODATA') throw e
      return undefined
    },
  )
  const lookup: LookupFunction | undefined = ip ? (_host, o, done) => (o.all ? done(null, [{ address: ip, family: 4 }]) : done(null, ip, 4)) : undefined
  return new Promise((resolve, reject) => {
    const req = request(u, { ...(lookup ? { lookup } : {}), agent: false, timeout: 8_000 }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (d: string) => (text = (text + d).slice(0, 4_000)))
      res.on('end', () => {
        let name: unknown
        try {
          name = (JSON.parse(text) as { name?: unknown } | null)?.name
        } catch {
          /* somebody else's page */
        }
        resolve({ status: res.statusCode ?? 0, name })
      })
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('no answer')))
    req.on('error', reject)
    req.end()
  })
}

/** Ask the link for VARA's own health answer, the way a guest's browser would reach it. A new address needs some seconds. */
export async function reaches(url: string, o: { ask?: (url: string) => Promise<Answer>; tries?: number; waitMs?: number; firstMs?: number } = {}): Promise<Reach> {
  const ask = o.ask ?? askOutside
  let others = 0
  let why = ''
  for (let i = 0; i < (o.tries ?? 12); i++) {
    await new Promise((r) => setTimeout(r, i ? (o.waitMs ?? 2_500) : (o.firstMs ?? 2_000)))
    try {
      const r = await ask(`${url}/api/health`)
      if (r.status === 200 && r.name === 'vara') return { state: 'yes' }
      // The relay's own "not connected yet".
      if (r.status >= 500) continue
      why = `it answers ${r.status}, but not from VARA`
      if (++others >= 3) return { state: 'no', why }
    } catch {
      /* the name is not known everywhere yet */
    }
  }
  return others ? { state: 'no', why } : { state: 'unsure' }
}

/** Open the tunnel and wait until it prints its public URL. */
export async function openTunnel(port: number, provider: TunnelProvider, opts: TunnelOptions = {}, deps: TunnelDeps = {}): Promise<Tunnel> {
  const run = deps.spawn ?? spawn
  const own = provider.id === 'cloudflared' ? { ...opts, config: quietConfig() } : opts
  const program = (await programOf(provider, deps)) ?? provider.binary
  const child: ChildProcess = run(program, provider.args(port, own), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: withoutTunnelSettings(process.env) })
  let last = ''
  let buffer = ''
  let given: string | undefined
  let moved: ((url: string, host: string) => void) | undefined
  let resolveEnded!: (s: string) => void
  const ended = new Promise<string>((r) => (resolveEnded = r))
  let done = false
  const finish = (): void => {
    if (done) return
    done = true
    resolveEnded(scrubAll(last))
  }
  child.on('close', finish)
  child.on('error', (err) => {
    last = err.message
    finish()
  })

  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      kill()
      reject(new Error(`${provider.label} did not give a public address in time. Last output: ${scrubAll(last) || '(none)'}`))
    }, deps.timeoutMs ?? 30_000)
    const take = (d: Buffer): void => {
      // localhost.run follows the address with a QR code of many thousand characters, often in the same piece.
      buffer = (buffer + d.toString('utf8')).slice(-64_000)
      for (const line of d.toString('utf8').split(/\r?\n/)) if (line.trim()) last = line.trim()
      if (given) {
        // The last address it printed is the one that answers.
        const all = [...buffer.matchAll(new RegExp(provider.urlPattern.source, 'gi'))]
        const now = all.at(-1)?.[1]
        if (now && now !== given) moved?.((given = now), new URL(now).hostname.toLowerCase())
        return
      }
      const m = provider.urlPattern.exec(buffer)
      if (!m) return
      clearTimeout(timer)
      // Asked for before it is connected, the name does not exist yet, and resolvers remember that answer for minutes.
      if (!provider.ready || provider.ready.test(buffer)) resolve((given = m[1]!))
      else setTimeout(() => resolve((given ??= m[1]!)), Math.min(15_000, deps.timeoutMs ?? 15_000)).unref()
    }
    child.stdout?.on('data', take)
    child.stderr?.on('data', take)
    child.once('close', () => {
      clearTimeout(timer)
      reject(new Error(`${provider.label} stopped before it was ready: ${scrubAll(last) || 'no output'}`))
    })
    child.once('error', (err) => {
      clearTimeout(timer)
      reject(new Error(`could not start ${provider.binary}: ${err.message}`))
    })
  })

  function kill(): void {
    try {
      child.kill()
    } catch {
      /* already gone */
    }
  }
  return {
    provider: provider.id,
    url,
    host: new URL(url).hostname.toLowerCase(),
    close: async () => {
      kill()
      await Promise.race([ended, new Promise<string>((r) => setTimeout(() => r(''), 2_000))])
    },
    ended,
    onMoved: (fn) => (moved = fn),
  }
}
