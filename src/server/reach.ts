import { networkInterfaces } from 'node:os'
import type { ProblemCode } from '../core/problem.js'
import { audit } from '../security/audit.js'
import type { ReachStatus } from '../core/reach-status.js'
import type { ShareInfo, Sharing } from './share.js'

/**
 * How people reach this host, changed while it runs: on the owner's own network, or from anywhere through a temporary
 * link. The browser's and the app's Team screens open one of the two before they make an invite, so that a guest never
 * gets a link that only works on the owner's machine.
 */

export type Where = 'lan' | 'public'

export type ReachResult = { ok: true; value: ReachStatus } | { ok: false; status: number; error: string; code?: ProblemCode }

export interface ReachWiring {
  sharing: Pick<Sharing, 'current' | 'connected' | 'start' | 'stop' | 'extend'>
  /** The address this host was started on for other machines (--lan, --public). */
  fixedLan?: string
  /** The domain this host is behind (--public-host), as a URL. */
  fixedPublic?: string
  port: number
  /** Accept connections on one more address of this machine; and stop doing so. */
  listen(address: string): Promise<void>
  unlisten(): Promise<void>
  /** Temporary links are turned off on this host. */
  noTunnel?: boolean
  /** Get the program a good link needs, when it is missing. Failing is not the end: a slower relay may do. */
  prepare?(o: { signal: AbortSignal; onProgress: (done: number, total: number) => void }): Promise<void>
  /** About how many MB `prepare` would fetch now (0: nothing). */
  missingMb?(): number
  /** The addresses people can use changed. */
  onChange?(): void
  addresses?: () => string[]
}

type Interfaces = ReturnType<typeof networkInterfaces>

/** Networks made by software on the machine (containers, virtual machines, VPNs): nobody else in the room is on them. */
const VIRTUAL = /^(docker|br-|veth|virbr|vmnet|vboxnet|podman|cni|flannel|tun|tap|utun|wg|zt|tailscale|pterodactyl|lxc|lxd)|vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback|TAP-|VPN|Tailscale|ZeroTier/i
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/
export const isPrivateIp = (ip: string): boolean => PRIVATE.test(ip) && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip.split('.').every((n) => Number(n) <= 255)

/** This machine's addresses, the ones other people are likely to share first: a real network before a software-made one. */
export function lanAddresses(list?: Interfaces): string[] {
  const found: Array<{ ip: string; virtual: boolean }> = []
  for (const [name, entries] of Object.entries(list ?? safeInterfaces())) {
    for (const i of entries ?? []) if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) found.push({ ip: i.address, virtual: VIRTUAL.test(name) })
  }
  return [...found.filter((f) => !f.virtual), ...found.filter((f) => f.virtual)].map((f) => f.ip)
}

/** Only the addresses of real private networks: what "the same network" means. */
export function roomAddresses(list?: Interfaces): string[] {
  const real = Object.fromEntries(Object.entries(list ?? safeInterfaces()).filter(([name]) => !VIRTUAL.test(name)))
  return lanAddresses(real).filter(isPrivateIp)
}

/** Linux inside Android may not list the phone's networks at all. */
function safeInterfaces(): Interfaces {
  try {
    return networkInterfaces()
  } catch {
    return {}
  }
}

export class Reach {
  private lan: { address: string; url: string } | null = null
  private opening: { cancelled: boolean; done: Promise<void>; stop: AbortController; download?: { done: number; total: number } } | null = null
  private failure: { error: string; code: ProblemCode } | null = null

  constructor(private readonly w: ReachWiring) {}

  status(): ReachStatus {
    const s: ShareInfo | undefined = this.opening?.cancelled ? undefined : this.w.sharing.current()
    const missing = this.w.missingMb?.() ?? 0
    return {
      lan: this.w.fixedLan ? { state: 'on', url: this.w.fixedLan, fixed: true } : this.lan ? { state: 'on', url: this.lan.url } : { state: 'off' },
      // While it is being opened and checked it is not ready to hand out, even when the address is already known.
      public: (this.opening && !this.opening.cancelled) || (s && !this.w.sharing.connected())
        ? { state: 'opening', ...(this.opening?.download ? { download: this.opening.download } : {}) }
        : s
          ? { state: 'on', url: s.url, ...(s.expiresAt ? { expiresAt: s.expiresAt } : {}), ...(s.reached ? { checked: true as const } : {}), ...(s.provider === 'ssh' ? { slow: true as const } : {}) }
          : this.w.fixedPublic
            ? { state: 'on', url: this.w.fixedPublic, fixed: true }
            : this.w.noTunnel
              ? { state: 'unavailable' }
              : { ...(this.failure ? { state: 'failed' as const, ...this.failure } : { state: 'off' as const }), ...(missing ? { needsMb: missing } : {}) },
    }
  }

  /** The address of a new link: the asked one, else the widest that is open. */
  base(where?: Where): string | undefined {
    const s = this.status()
    const url = (w: Where): string | undefined => (s[w].state === 'on' ? s[w].url : undefined)
    return where ? url(where) : (url('public') ?? url('lan'))
  }

  /** Let people on the same network in. `address` is this machine's own, where the host cannot see it (Linux inside Android). */
  async openLan(address?: string): Promise<ReachResult> {
    if (this.w.fixedLan) return this.good()
    if (address !== undefined && !isPrivateIp(address)) return { ok: false, status: 400, error: 'address: the IP address of this machine on its own network' }
    const ip = address ?? (this.w.addresses ?? roomAddresses)()[0]
    if (!ip) return { ok: false, status: 409, error: 'this machine is not on a local network', code: 'no_network' }
    if (this.lan?.address === ip) return this.good()
    await this.closeLan()
    try {
      await this.w.listen(ip)
    } catch (err) {
      return { ok: false, status: 409, error: `could not listen on ${ip}:${this.w.port}: ${(err as Error).message}`, code: 'no_network' }
    }
    this.lan = { address: ip, url: `http://${ip}:${this.w.port}` }
    audit({ who: 'owner', what: 'opened', text: 'VARA opened to the local network', to: this.lan.url, result: 'done' })
    this.w.onChange?.()
    return this.good()
  }

  async closeLan(): Promise<ReachResult> {
    if (this.lan) {
      this.lan = null
      await this.w.unlisten()
      audit({ who: 'owner', what: 'closed', text: 'VARA closed to the local network', result: 'done' })
      this.w.onChange?.()
    }
    return this.good()
  }

  /** Open the temporary link and return at once: it takes up to a minute, and `status()` says how it went. */
  openPublic(minutes: number): ReachResult {
    if (this.opening && !this.opening.cancelled) return this.good()
    if (!this.opening && this.w.sharing.current()) {
      this.w.sharing.extend(minutes)
      return this.good()
    }
    if (this.w.fixedPublic) return this.good()
    if (this.w.noTunnel) return { ok: false, status: 403, error: 'That feature is turned off on this host.', code: 'off_here' }
    this.failure = null
    // One that is still being closed goes first.
    const before = this.opening?.done ?? Promise.resolve()
    const run: NonNullable<Reach['opening']> = { cancelled: false, done: before, stop: new AbortController() }
    this.opening = run
    run.done = before.then(async () => {
      try {
        if (!run.cancelled) await this.w.prepare?.({ signal: run.stop.signal, onProgress: (done, total) => (run.download = { done, total }) })
        delete run.download
        if (!run.cancelled) await this.w.sharing.start('auto', { minutes })
      } catch (err) {
        const error = (err as Error).message
        if (!run.cancelled) this.failure = { error, code: /no tunnel tool found/i.test(error) ? 'program_missing' : 'no_link' }
      }
      if (run.cancelled) await this.w.sharing.stop()
      if (this.opening === run) this.opening = null
    })
    return this.good()
  }

  async closePublic(): Promise<ReachResult> {
    this.failure = null
    if (this.opening) {
      this.opening.cancelled = true
      this.opening.stop.abort()
    }
    await this.w.sharing.stop()
    return this.good()
  }

  private good(): ReachResult {
    return { ok: true, value: this.status() }
  }
}
