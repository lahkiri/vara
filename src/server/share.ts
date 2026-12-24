import { audit } from '../security/audit.js'
import { availableProviders, openTunnel, pickProvider, type Reach, type Tunnel, type TunnelDeps, type TunnelProvider } from './tunnel.js'

/**
 * The life cycle of a public share link: open the tunnel, make the server
 * accept (and treat as public) the tunnel's host name, hand guests the public
 * address, and undo all of it when the time is up, the tunnel dies, or the
 * host closes. Nothing here outlives the host process.
 */

export interface ShareInfo {
  url: string
  host: string
  provider: string
  expiresAt?: string
  /** VARA was reached through the link from the internet (absent: not confirmed yet). */
  reached?: true
}

export interface ShareWiring {
  /** The local server's port the tunnel exposes. */
  port: number
  /** Live arrays read by the server per request. */
  allowedHosts: string[]
  publicHosts: string[]
  /** Address guests should be given (undefined = fall back to what it was before sharing). */
  setGuestBase(url: string | undefined): void
  /** Called once when sharing ends for any reason other than stop() being called by the owner. */
  onEnd?(reason: string): void
  /** Called when a dropped tunnel came back. A quick tunnel comes back under a NEW address: links made before no longer work. */
  onRestart?(info: ShareInfo, why: string): void
  /** How many times in a row a dropped tunnel is reopened before sharing ends (default 3; 0 = never). */
  restarts?: number
  /** Wait before each reopen attempt, in ms (default 2 s, 5 s, 15 s). */
  restartDelaysMs?: number[]
  deps?: TunnelDeps
  now?: () => number
  /** Is it VARA that answers at this public address? A link that leads elsewhere is never handed out. */
  check?: (url: string) => Promise<Reach>
}

export const DEFAULT_SHARE_MINUTES = 120
export const DEFAULT_RESTARTS = 3
const DEFAULT_RESTART_DELAYS = [2_000, 5_000, 15_000]
/** A tunnel that stayed up this long earns its restart allowance back. */
const STABLE_MS = 60_000

export class Sharing {
  private tunnel: Tunnel | null = null
  /** The tunnel's host name in the server's lists ('' = none). */
  private host = ''
  private info: ShareInfo | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  /** Set while sharing is on (open, or between a drop and its reopen). */
  private active: { provider: TunnelProvider; sshHost?: string; failures: number; openedAt: number } | null = null
  private retry: { timer: ReturnType<typeof setTimeout>; wake: () => void } | null = null

  constructor(private readonly w: ShareWiring) {}

  current(): ShareInfo | undefined {
    return this.info ?? undefined
  }

  /** False between a drop and the reopened tunnel: the address in `current()` does not answer then. */
  connected(): boolean {
    return this.tunnel !== null
  }

  /** Open the tunnel. `minutes` = 0 keeps it open until the host closes. */
  async start(want: string, opts: { minutes?: number; sshHost?: string } = {}): Promise<ShareInfo> {
    if (this.active) throw new Error('a public link is already open')
    const first = await pickProvider(want, this.w.deps)
    // `auto` goes on to the next tool when one opens a link that does not lead here.
    const providers = want === 'auto' ? [first, ...(await availableProviders(this.w.deps)).filter((p) => p.id !== first.id)] : [first]
    const minutes = opts.minutes ?? DEFAULT_SHARE_MINUTES
    const now = this.w.now ?? Date.now
    const failed: string[] = []
    for (const provider of providers) {
      let tunnel: Tunnel
      try {
        tunnel = await openTunnel(this.w.port, provider, opts.sshHost ? { sshHost: opts.sshHost } : {}, this.w.deps)
      } catch (err) {
        if (providers.length === 1) throw err
        failed.push((err as Error).message)
        continue
      }
      this.active = { provider, ...(opts.sshHost ? { sshHost: opts.sshHost } : {}), failures: 0, openedAt: now() }
      this.attach(tunnel, minutes > 0 ? new Date(now() + minutes * 60_000).toISOString() : undefined)
      const reach = (await this.w.check?.(tunnel.url)) ?? { state: 'unsure' as const }
      if (reach.state !== 'no') {
        if (reach.state === 'yes' && this.info) this.info = { ...this.info, reached: true }
        break
      }
      failed.push(`${provider.label}: ${reach.why}`)
      await this.teardown()
    }
    if (!this.active) throw new Error(failed.join('; '))
    if (minutes > 0) this.closeAfter(minutes)
    return this.info!
  }

  /** Keep an open link for at least this long from now (0 = until the host closes). It never closes sooner than it would have. */
  extend(minutes: number): ShareInfo | undefined {
    if (!this.active || !this.info) return undefined
    const { expiresAt, ...rest } = this.info
    if (!expiresAt) return this.info
    const until = (this.w.now ?? Date.now)() + minutes * 60_000
    if (minutes > 0 && until <= Date.parse(expiresAt)) return this.info
    this.info = minutes > 0 ? { ...rest, expiresAt: new Date(until).toISOString() } : rest
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (minutes > 0) this.closeAfter(minutes)
    return this.info
  }

  private closeAfter(minutes: number): void {
    this.timer = setTimeout(() => void this.end(`the ${minutes}-minute public link expired`), minutes * 60_000)
    this.timer.unref()
  }

  /** Close the link because the owner (or the host shutting down) asked. */
  async stop(): Promise<void> {
    await this.teardown()
  }

  /** Put a live tunnel in place: its host name in, the guest address out, and a watch on its exit. */
  private attach(tunnel: Tunnel, expiresAt: string | undefined): void {
    this.tunnel = tunnel
    this.name(tunnel, tunnel.url, tunnel.host, expiresAt)
    tunnel.onMoved((url, host) => {
      if (this.tunnel !== tunnel) return
      this.unname()
      this.name(tunnel, url, host, this.info?.expiresAt)
      this.w.onRestart?.(this.info!, 'the relay gave it another address')
    })
    void tunnel.ended.then((last) => {
      if (this.tunnel === tunnel) void this.dropped(`the tunnel closed${last ? `: ${last}` : ''}`)
    })
  }

  /** The address the tunnel answers at now: accepted by the server, and given to guests. */
  private name(tunnel: Tunnel, url: string, host: string, expiresAt: string | undefined): void {
    this.host = host
    this.info = { url, host, provider: tunnel.provider, ...(expiresAt ? { expiresAt } : {}) }
    this.w.allowedHosts.push(host)
    this.w.publicHosts.push(host)
    this.w.setGuestBase(url)
    audit({ who: 'owner', what: 'opened', text: `Public link${expiresAt ? `, until ${expiresAt}` : ''}`, to: host, result: 'done' })
  }

  private unname(): void {
    for (const list of [this.w.allowedHosts, this.w.publicHosts]) {
      const i = list.indexOf(this.host)
      if (i >= 0) list.splice(i, 1)
    }
    this.host = ''
  }

  private detach(): void {
    if (!this.tunnel) return
    this.tunnel = null
    audit({ who: 'owner', what: 'closed', text: 'Public link', to: this.host, result: 'done' })
    this.unname()
  }

  /**
   * The tunnel process ended on its own (network change, relay restart, laptop asleep). Reopen it with
   * the same tool a few times before giving up, keeping the original expiry. The old address stops
   * answering at once, so it leaves the allow-list straight away.
   */
  private async dropped(why: string): Promise<void> {
    const a = this.active
    if (!a) return
    const expiresAt = this.info?.expiresAt
    this.detach()
    const now = this.w.now ?? Date.now
    if (now() - a.openedAt >= STABLE_MS) a.failures = 0
    const allowed = this.w.restarts ?? DEFAULT_RESTARTS
    const delays = this.w.restartDelaysMs ?? DEFAULT_RESTART_DELAYS
    let reason = why
    while (this.active === a && a.failures < allowed) {
      const delay = delays[Math.min(a.failures, delays.length - 1)] ?? 0
      a.failures += 1
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delay)
        this.retry = { timer, wake: resolve }
      })
      this.retry = null
      if (this.active !== a) return
      try {
        const tunnel = await openTunnel(this.w.port, a.provider, a.sshHost ? { sshHost: a.sshHost } : {}, this.w.deps)
        if (this.active !== a) {
          await tunnel.close()
          return
        }
        a.openedAt = now()
        this.attach(tunnel, expiresAt)
        this.w.onRestart?.(this.info!, why)
        return
      } catch (err) {
        reason = `${why}; reopening failed: ${err instanceof Error ? err.message : String(err)}`
      }
    }
    if (this.active === a) await this.end(allowed > 0 ? `${reason} (tried ${a.failures} time${a.failures === 1 ? '' : 's'} to reopen it)` : reason)
  }

  private async end(reason: string): Promise<void> {
    if (!this.active) return
    await this.teardown()
    this.w.onEnd?.(reason)
  }

  private async teardown(): Promise<void> {
    if (!this.active) return
    this.active = null
    if (this.retry) {
      clearTimeout(this.retry.timer)
      this.retry.wake()
      this.retry = null
    }
    const t = this.tunnel
    this.detach()
    this.info = null
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.w.setGuestBase(undefined)
    await t?.close()
  }
}
