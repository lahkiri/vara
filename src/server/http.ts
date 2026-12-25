import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { describedIn } from '../core/builtin-skills.js'
import { parseClientHeader } from '../core/surfaces.js'
import { gzipSync } from 'node:zlib'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { hostname } from 'node:os'
import type { AddressInfo } from 'node:net'
import qrcode from 'qrcode-generator'
import { PRESETS, presetGrant, type GrantPatch, type GrantPreset, type Principal } from './access.js'
import { brandPage, featureMap, hostLang, hostedHints } from './features.js'
import { taskCaps } from '../config/hosted.js'
import { problemCode } from '../core/problem.js'
import type { DeviceStore } from './devices.js'
import { pairingLink, type PairedDevices, type PairedDevice } from './paired.js'
import type { StampedEvent, VaraHost } from './host.js'
import { GithubProblem, type GithubAccount } from '../github/account.js'
import { github } from '../github/index.js'
import type { Connections } from './connections.js'
import { audit, readAudit, verifyAudit } from '../security/audit.js'
import { registerSecret } from '../security/redact.js'
import { forgetSharing, isPersonal, MATTERS, setSharing, sharingRules, type Answer, type SharingRules } from '../security/sharing.js'
import { deleteSecret, listSecrets, secretUses, serviceOf, setSecret } from '../security/vault.js'
import type { Manager } from './manage.js'
import type { Reach, ReachResult } from './reach.js'
import { DEFAULT_SHARE_MINUTES } from './share.js'
import { REPO_URL, VERSION } from '../version.js'
import { uiAssets } from './ui-assets.js'
import { MAX_ATTACHMENTS, MAX_GUEST_UPLOAD_BYTES, MAX_UPLOAD_BYTES, stagingDir } from '../core/attachments.js'
import { previews } from '../preview/manager.js'

/** What a page in the preview may post through VARA at once. */
const MAX_PREVIEW_BODY = 20 * 1024 * 1024

/**
 * The local HTTP API of a VARA host: REST for commands, Server-Sent Events for
 * live output. Dependency-free on purpose.
 *
 * Threat model: this process can run commands on the owner's machine, so the
 * server is hardened as such —
 *   • binds to 127.0.0.1 unless the owner explicitly opens it to the LAN;
 *   • every API call needs a secret bearer token (the owner's, or a guest's);
 *   • the Host header must be one we expect (defeats DNS rebinding) and any
 *     browser Origin must match it (defeats cross-site requests);
 *   • failed logins and invite attempts are rate limited per address;
 *   • bodies are size limited, responses are never cached or sniffed.
 */


/** Bumped when a change would break an app built for the previous one (VARA Mobile checks it after pairing). */
export const PROTOCOL_VERSION = 1
/** What this host offers apps, so an older app can hide what a host lacks and the reverse. */
export const CAPABILITIES = ['pairing', 'seq-log', 'sse-resume', 'client-msg-id', 'inbox', 'approval-timeout', 'questions', 'session-import', 'permission-modes', 'approval-grammar', 'proof-receipt', 'browser'] as const
/** A client's own request id, when it sent a valid-looking one (the host checks it). */
const clientIdOf = (body: Record<string, unknown>): { clientMsgId?: string } => (typeof body['clientMsgId'] === 'string' ? { clientMsgId: body['clientMsgId'].slice(0, 80) } : {})

export interface ServerOptions {
  host: VaraHost
  /** Providers, models, settings, skills and MCP — owner only. Without it those routes answer 404. */
  manager?: Manager
  /** Secret that identifies the OWNER. Generate with newOwnerToken(). Not needed when `ownerTokenDigest` is given. */
  ownerToken?: string
  /** SHA-256 of the owner's token (a headless host keeps only this, never the token). Takes precedence over `ownerToken`. */
  ownerTokenDigest?: Buffer
  /** Remembered browsers: device tokens that act as the owner. See devices.ts. */
  devices?: DeviceStore
  /** Paired devices (the phone app): keys of their own, QR pairing, revocable. See paired.ts. */
  paired?: PairedDevices
  /** Where a phone can reach this host: on the network (to pair) and, when a public link is open, from outside. */
  pairAddresses?: () => { local?: string; remote?: string }
  /** Behind a reverse proxy that appends X-Forwarded-For: rate-limit the real client, not the proxy. */
  trustProxy?: boolean
  bind?: string
  port?: number
  /** Extra hostnames clients may use (e.g. a tunnel's), besides localhost and private IPs. */
  allowedHosts?: string[]
  /** HTML served at / and /join/*. */
  page?: string
  /** Called with unexpected server errors (never sent to clients). */
  onError?: (err: unknown) => void
  /**
   * The address guests should use in invite links (LAN IP or tunnel host). Read per request:
   * the port is only known after the server starts. Without it, links use the address the owner
   * is browsing with — which is 127.0.0.1 when they sit at the host itself, useless to a phone.
   */
  publicUrl?: () => string | undefined
  /** Opens and closes the ways in while the host runs (Team). Absent: the host stays as it was started. */
  reach?: () => Reach | undefined
  /**
   * Host names that reach this server THROUGH a public tunnel (the live array is read per request).
   * On those, the owner's token is refused — the owner acts from the host machine only — and rate
   * limits count the real client (the tunnel's forwarded address), not the tunnel process on 127.0.0.1.
   */
  publicHosts?: string[]
  /** Settings, Connections. */
  connections?: Connections
  /** The owner's GitHub (tests bring their own). */
  github?: GithubAccount
  /** Features this host has turned off (see features.ts). The routes answer 403 and /api/me tells the web interface. */
  disabled?: ReadonlySet<string>
  /**
   * Origins allowed to show the interface in a frame (`VARA_FRAME_ANCESTORS`), such as a hosting panel. Empty = no
   * framing at all (the default). Only https origins, checked by parseFrameAncestors.
   */
  frameAncestors?: readonly string[]
  /** Interface language to suggest to browsers without one; defaults to VARA_LANG. */
  lang?: 'en' | 'ar'
  /** The active public share link, shown to the owner so the page can warn clearly. */
  share?: () => { url: string; expiresAt?: string } | undefined
  /** Attempt limits per address and 5 minutes (defaults: 10 failed logins, 20 invite tries). */
  limits?: { failures?: number; joins?: number }
  /** Assets served under /assets/ (name → {type, body}). */
  assets?: Record<string, { type: string; body: string | Buffer }>
}

export interface RunningServer {
  port: number
  bind: string
  /** Answer on one more address of this machine as well (one at a time), and stop doing so. */
  listen(address: string): Promise<void>
  unlisten(): Promise<void>
  close(): Promise<void>
}

export const newOwnerToken = (): string => randomBytes(32).toString('base64url')

const MAX_BODY = 1_000_000
/** A temporary link stays temporary: a day at most, however long the invite was asked for. */
const MAX_LINK_MINUTES = 24 * 60
/** plan, build or the name of a custom mode (validated against the config by the host). */
const MODE_NAME = /^[a-z][a-z0-9_-]{0,29}$/
const sha = (s: string): Buffer => createHash('sha256').update(s).digest()

function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha(a), sha(b))
}

/** What a device with less than everything may ask for. `watch`: only look. `answer`: also write in chats, stop them, and answer cards. */
export function deviceMay(level: 'answer' | 'watch', method: string, a?: string, b?: string, c?: string): boolean {
  // The agent's browser shows whatever the owner is signed in to: a device with less than full rights does not see it.
  if (c === 'browser' || a === 'browser') return false
  const own = a === 'device' || a === 'inbox' || a === 'me' || a === 'health' || a === 'approvals' || a === 'models'
  if (method === 'GET') return own || a === 'sessions' || a === 'workspaces' || a === 'uploads'
  if (level === 'watch') return false
  if (a === 'uploads') return method === 'POST'
  // Not how a chat may work: its rights, folder, model and who else sees it are the owner's to set.
  return a === 'sessions' && method === 'POST' && (!b || c === 'messages' || c === 'approvals' || c === 'pause' || c === 'stop')
}

/** hostname part of a Host header, without port; keeps IPv6 brackets off. */
function hostnameOf(hostHeader: string | undefined): string {
  if (!hostHeader) return ''
  const h = hostHeader.trim().toLowerCase()
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']'))
  return h.split(':')[0] ?? ''
}

const PRIVATE_IPV4 = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)$/

export function hostAllowed(hostHeader: string | undefined, lan: boolean, extra: string[]): boolean {
  const name = hostnameOf(hostHeader)
  if (!name) return false
  if (name === 'localhost' || name === '127.0.0.1' || name === '::1') return true
  if (extra.map((e) => e.toLowerCase()).includes(name)) return true
  // On the LAN, devices type the machine's private IP. A DOMAIN name is refused: that is what rebinding uses.
  // A literal IP cannot be rebound to somewhere else, so any IP the machine is opened on is fine (a VPS's public one too).
  return lan && (PRIVATE_IPV4.test(name) || /^\d{1,3}(\.\d{1,3}){3}$/.test(name) || name.includes(':'))
}

class RateLimit {
  private hits = new Map<string, number[]>()
  constructor(private readonly max: number, private readonly windowMs: number) {}
  /** True when the address already used up its allowance (without recording anything). */
  blocked(key: string, now = Date.now()): boolean {
    return (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs).length >= this.max
  }

  /** Record an attempt; false when the address is over its limit. */
  hit(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs)
    list.push(now)
    this.hits.set(key, list)
    if (this.hits.size > 5_000) for (const [k, v] of this.hits) if (!v.some((t) => now - t < this.windowMs)) this.hits.delete(k)
    return list.length <= this.max
  }
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const bind = opts.bind ?? '127.0.0.1'
  const lan = bind !== '127.0.0.1' && bind !== 'localhost' && bind !== '::1'
  const extraHosts = opts.allowedHosts ?? []
  const frameAncestors = opts.frameAncestors?.length ? parseFrameAncestors(opts.frameAncestors.join(' ')).join(' ') || undefined : undefined
  const host = opts.host
  const failures = new RateLimit(opts.limits?.failures ?? 10, 5 * 60_000)
  const joins = new RateLimit(opts.limits?.joins ?? 20, 5 * 60_000)
  // Pairing and device sign-in from one address: a few tries per 5 minutes.
  const pairing = new RateLimit(opts.limits?.joins ?? 20, 5 * 60_000)
  // Open event streams of paired devices: revoking one closes them at once.
  const deviceStreams = new Map<string, Set<() => void>>()
  if (opts.paired) {
    const previous = opts.paired.onRevoke
    opts.paired.onRevoke = (id) => {
      previous?.(id)
      for (const close of deviceStreams.get(id) ?? []) close()
      deviceStreams.delete(id)
    }
  }

  /** The local network, opened by the owner after the host started (reach.ts). */
  let second: { address: string; server: Server } | null = null

  // The page is about a megabyte: compressed (once), less than half of that goes through a tunnel or to a phone.
  const zips = new Map<string, { of: string | Buffer; body: Buffer }>()
  const zipped = (name: string, body: string | Buffer): Buffer => {
    const kept = zips.get(name)
    if (kept?.of === body) return kept.body
    const made = gzipSync(body)
    zips.set(name, { of: body, body: made })
    return made
  }

  const off = (feature: string): boolean => opts.disabled?.has(feature) ?? false
  const OFF_MESSAGE = 'That feature is turned off on this host.'

  const json = (res: ServerResponse, status: number, body: unknown): void => {
    // Every refusal says its kind (core/problem.ts), so each interface can put it in the person's words.
    const said = status >= 400 && body !== null && typeof body === 'object' ? (body as { error?: unknown; code?: unknown }) : null
    const text = JSON.stringify(said && typeof said.error === 'string' && said.code === undefined ? { ...said, code: problemCode(said.error, status) } : body)
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) })
    res.end(text)
  }

  // The operator's plan service (hosted): asked with the model key, never from the browser; kept 15 s.
  let planCache: { at: number; value: unknown } | null = null
  const planInfo = async (): Promise<unknown | null> => {
    const url = String(process.env['VARA_PLAN_URL'] ?? '').trim()
    const key = String(process.env[String(process.env['VARA_PLAN_KEY_ENV'] ?? '')] ?? '').trim()
    if (!/^https?:\/\//.test(url) || !key) return null
    if (planCache && Date.now() - planCache.at < 15_000) return planCache.value
    try {
      const r = await fetch(url, { headers: { 'x-api-key': key }, signal: AbortSignal.timeout(8000) })
      if (!r.ok) return null
      planCache = { at: Date.now(), value: await r.json() }
      return planCache.value
    } catch {
      return null
    }
  }

  const principalOf = (req: IncomingMessage, url: URL): { principal: Principal; token: string; device?: boolean; paired?: PairedDevice } | null => {
    const auth = req.headers.authorization
    let token = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : ''
    // EventSource cannot set headers; allow the token in the query for the event stream only.
    if (!token && url.pathname.endsWith('/events')) token = url.searchParams.get('access_token') ?? ''
    if (!token) return null
    const isOwner = opts.ownerTokenDigest ? timingSafeEqual(sha(token), opts.ownerTokenDigest) : !!opts.ownerToken && safeEqual(token, opts.ownerToken)
    if (isOwner) return { principal: { kind: 'owner' }, token }
    if (opts.devices?.authenticate(token)) return { principal: { kind: 'owner' }, token, device: true }
    const paired = opts.paired?.authenticate(token)
    if (paired) return { principal: { kind: 'owner' }, token, paired }
    const guest = host.access.authenticate(token)
    if (!guest) return null
    host.access.touch(guest.id)
    return { principal: guest, token }
  }

  const readBody = (req: IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      const type = req.headers['content-type'] ?? ''
      let size = 0
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => {
        size += c.length
        if (size > MAX_BODY) {
          reject(new HttpError(413, 'request too large'))
          req.destroy()
          return
        }
        chunks.push(c)
      })
      req.on('end', () => {
        if (size === 0) return resolve({})
        if (!type.includes('application/json')) return reject(new HttpError(415, 'send JSON'))
        try {
          const v = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
          resolve(v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
        } catch {
          reject(new HttpError(400, 'invalid JSON'))
        }
      })
      req.on('error', reject)
    })

  /** Raw request body up to `max` bytes (uploads). */
  const readRaw = (req: IncomingMessage, max: number): Promise<Buffer> =>
    new Promise((resolve, reject) => {
      let size = 0
      let over = false
      const chunks: Buffer[] = []
      // Past the limit the rest is read and thrown away, so the client still receives the 413 instead of a reset connection.
      req.on('data', (c: Buffer) => {
        size += c.length
        if (over) return
        if (size > max) {
          over = true
          chunks.length = 0
          reject(new HttpError(413, 'file too large'))
          return
        }
        chunks.push(c)
      })
      req.on('end', () => resolve(Buffer.concat(chunks)))
      req.on('error', reject)
    })

  /** The request's body as a file on disk: an upload can be larger than the memory of a phone. */
  const receive = async (req: IncomingMessage, max: number): Promise<string> => {
    const tooBig = (): HttpError => new HttpError(413, `larger than ${max / 1024 / 1024} MB`)
    if (Number(req.headers['content-length'] ?? 0) > max) {
      req.resume()
      throw tooBig()
    }
    await mkdir(stagingDir, { recursive: true })
    const path = join(stagingDir, `${randomBytes(12).toString('hex')}.part`)
    let size = 0
    try {
      await pipeline(
        req,
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const c of chunks) {
            size += c.length
            // Past the limit the rest is read and thrown away, so the client still gets the answer.
            if (size <= max) yield c
          }
        },
        createWriteStream(path, { mode: 0o600 }),
      )
      if (size > max) throw tooBig()
      return path
    } catch (err) {
      await rm(path, { force: true })
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw new HttpError(507, 'the disk is full')
      throw err
    }
  }

  const ids = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_ATTACHMENTS).map((x) => x.slice(0, 40)) : undefined)

  const str = (v: unknown, max = 20_000): string => (typeof v === 'string' ? v.slice(0, max) : '')

  const origin = (req: IncomingMessage): string => `http://${req.headers.host ?? ''}`
  /** The token-free device routes: /api/pair/complete, /api/pair/status, /api/device/challenge, /api/device/session. */
  const a2 = (url: URL): string => {
    const m = /^\/api\/(pair|device)\/(complete|status|challenge|session)$/.exec(url.pathname)
    return m ? `${m[1]}-${m[2]}` : ''
  }

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('cache-control', 'no-store')
    // Framing: refused unless the operator named the panels allowed to embed the interface.
    if (!frameAncestors) res.setHeader('x-frame-options', 'DENY')
    res.setHeader('content-security-policy', `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-src http://127.0.0.1:* http://localhost:*; connect-src 'self'; frame-ancestors ${frameAncestors ?? "'none'"}; base-uri 'none'`)

    // DNS rebinding: refuse any Host we did not expect.
    if (!hostAllowed(req.headers.host, lan, second ? [...extraHosts, second.address] : extraHosts)) return json(res, 421, { error: 'unexpected host' })

    const url = new URL(req.url ?? '/', origin(req))
    // Android's HttpURLConnection cannot send PATCH: the app sends POST with `x-http-method-override: PATCH`.
    // Only that one pair is accepted; the request is still a JSON body with a bearer token, so no form or page can
    // send it from another site.
    const override = String(req.headers['x-http-method-override'] ?? '').toUpperCase()
    const method = req.method === 'POST' && override === 'PATCH' ? 'PATCH' : (req.method ?? 'GET')
    const hostName = hostnameOf(req.headers.host)
    const viaTunnel = (opts.publicHosts ?? []).some((h) => h.toLowerCase() === hostName)
    // Through a tunnel every client reaches us from 127.0.0.1: use the forwarded address, in its own
    // namespace, so a stranger hammering the public link can never lock the owner out locally.
    const forwarded = String(req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim().slice(0, 64)
    // A trusted reverse proxy appends the address it saw as the LAST X-Forwarded-For entry (earlier ones are the client's own claim).
    const proxied = opts.trustProxy ? String(req.headers['x-forwarded-for'] ?? req.headers['x-real-ip'] ?? '').split(',').pop()!.trim().slice(0, 64) : ''
    const ip = viaTunnel ? `public:${forwarded || 'unknown'}` : proxied ? `proxy:${proxied}` : (req.socket.remoteAddress ?? 'unknown')

    // Cross-site requests: a browser always sends Origin on POST/PUT/PATCH/DELETE.
    if (method !== 'GET' && method !== 'HEAD') {
      const o = req.headers.origin
      if (o && o !== origin(req) && o !== origin(req).replace('http:', 'https:')) return json(res, 403, { error: 'cross-origin request refused' })
    }

    /* ---- the page ---- */
    if (method === 'GET' && (url.pathname === '/' || url.pathname.startsWith('/join/'))) {
      const page = brandPage(opts.page ?? uiAssets.html ?? PLACEHOLDER_PAGE, { ...hostedHints(), ...(opts.devices ? { remember: opts.devices.days, renew: opts.ownerTokenDigest ? 'vara serve --rotate-token' : 'vara ui' } : {}) })
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return void res.end(page)
    }
    if (method === 'GET' && url.pathname.startsWith('/assets/')) {
      const name = url.pathname.slice('/assets/'.length)
      const a = opts.assets?.[name] ?? uiAssets.files[name]
      if (!a) return json(res, 404, { error: 'not found' })
      // Revalidate every time: a new VARA version must never be paired with an old page.
      const zip = a.body.length > 2_000 && /javascript|css|svg|json|html/.test(a.type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))
      const body = zip ? zipped(name, a.body) : a.body
      res.writeHead(200, { 'content-type': a.type, 'cache-control': 'no-cache', vary: 'accept-encoding', ...(zip ? { 'content-encoding': 'gzip' } : {}), 'content-length': Buffer.byteLength(body) })
      return void res.end(body)
    }

    /* ---- public API ---- */
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, name: 'vara', version: VERSION })
    // The page asks before it asks for a name: a link that cannot work says why at once.
    if (url.pathname === '/api/join/check' && method === 'POST') {
      if (off('team')) return json(res, 403, { error: OFF_MESSAGE })
      if (joins.blocked(ip)) return json(res, 429, { error: 'too many attempts, try again later' })
      const problem = host.access.inviteProblem(str((await readBody(req))['invite'], 200))
      if (!problem) return json(res, 200, { ok: true })
      joins.hit(ip)
      return json(res, 400, problem)
    }
    if (url.pathname === '/api/join' && method === 'POST') {
      if (off('team')) return json(res, 403, { error: OFF_MESSAGE })
      if (!joins.hit(ip)) return json(res, 429, { error: 'too many attempts, try again later' })
      const body = await readBody(req)
      const result = host.access.redeem(str(body['invite'], 200), str(body['name'], 80))
      if ('error' in result) {
        failures.hit(ip)
        return json(res, 400, result)
      }
      audit({ who: `guest:${result.guest.name}`, what: 'guest', text: `${result.guest.name} joined with an invite (${result.guest.grant.preset})`, result: 'done' })
      return json(res, 200, { accessToken: result.accessToken, guest: { id: result.guest.id, name: result.guest.name, grant: result.guest.grant } })
    }
    if (!url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' })

    /* ---- everything else needs a token ---- */
    if (failures.blocked(ip)) return json(res, 429, { error: 'too many failed attempts, try again later' })
    /* ---- pairing a device and signing it in (no token yet: the code, then the device's own key) ---- */
    if (a2(url) === 'pair-complete' || a2(url) === 'pair-status' || a2(url) === 'device-challenge' || a2(url) === 'device-session') {
      const pd = opts.paired
      if (!pd) return json(res, 404, { error: 'not found' })
      if (!pairing.hit(ip)) return json(res, 429, { error: 'too many attempts, try again later' })
      if (a2(url) === 'pair-complete' && method === 'POST') {
        // Allowed through the public link too (a phone away from the computer's network): the code is single-use, lives
        // ten minutes, allows five wrong tries in all, the phone checks the host key it scanned, and nothing is trusted
        // until the owner says yes on the host. Starting a pairing stays host-only (see /api/pair/start).
        const body = await readBody(req)
        const r = pd.requestPairing({ code: str(body['code'], 40), name: str(body['name'], 80), publicKey: str(body['publicKey'], 400), nonce: str(body['nonce'], 200) })
        if (!r.ok) {
          failures.hit(ip)
          return json(res, 400, { error: r.error })
        }
        return json(res, 200, { requestId: r.requestId, poll: r.poll, hostKey: r.hostKey, hostSignature: r.hostSignature, fingerprint: r.fingerprint, state: 'waiting' })
      }
      if (a2(url) === 'pair-status' && method === 'GET') return json(res, 200, pd.pairingStatus(str(url.searchParams.get('r'), 40), str(url.searchParams.get('p'), 80)))
      if (a2(url) === 'device-challenge' && method === 'POST') {
        const c = pd.challenge(str((await readBody(req))['deviceId'], 40))
        return c ? json(res, 200, c) : json(res, 404, { error: 'unknown or revoked device' })
      }
      if (a2(url) === 'device-session' && method === 'POST') {
        const body = await readBody(req)
        const t = pd.signIn(str(body['deviceId'], 40), str(body['nonce'], 80), str(body['signature'], 300))
        if (!t) {
          failures.hit(ip)
          return json(res, 401, { error: 'signature refused' })
        }
        return json(res, 200, t)
      }
      return json(res, 404, { error: 'not found' })
    }

    const who = principalOf(req, url)
    // The owner token never works through the public link; a paired device signs in with its own key and may.
    if (who && viaTunnel && who.principal.kind === 'owner' && !who.paired) {
      failures.hit(ip)
      return json(res, 403, { error: 'the host owner works from the host machine, not through the public link' })
    }
    if (!who) {
      failures.hit(ip)
      return json(res, 401, { error: 'unauthorized' })
    }
    const p = who.principal
    const parts = url.pathname.split('/').filter(Boolean) // ['api', ...]
    const [, a, b, c] = parts
    // A paired device does what it was given, no more (Settings, Devices): looking, or answering and writing too.
    const level = who.paired?.level ?? 'full'
    if (level !== 'full' && !deviceMay(level, method, a, b, c)) return json(res, 403, { error: 'this device was not given that; the owner can change it on the computer', code: 'not_allowed' })
    const actor = p.kind === 'owner' ? (who.paired ? `device:${who.paired.name}` : 'owner') : `guest:${p.name}`

    const reply = <T>(r: { ok: true; value: T } | { ok: false; status: number; error: string }): void =>
      r.ok ? json(res, 200, r.value) : json(res, r.status, { error: r.error })

    /* ---- the hosted plan (VARA_PLAN_URL): what is left, in the plan's own units ---- */
    if (a === 'plan' && !b && method === 'GET') {
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      const r = await planInfo()
      return r ? json(res, 200, r) : json(res, 404, { error: 'no plan on this host' })
    }
    /* ---- paired devices: start pairing, decide, list, revoke ---- */
    if (a === 'pair' && opts.paired) {
      // Adding a device is done from the host itself, by the owner — never by a paired device, never through the public link.
      if (p.kind !== 'owner' || who.paired || viaTunnel) return json(res, 403, { error: 'pair a new device from the host machine' })
      if (b === 'start' && method === 'POST') {
        const r = opts.paired.startPairing()
        const where = opts.pairAddresses?.() ?? {}
        // The phone's first address: the local network one, else the public link (a phone away from the computer pairs
        // through it). A host with neither cannot be reached by a phone: say so instead of showing a QR that fails.
        const address = where.local ?? where.remote ?? origin(req)
        const reachable = !!(where.local || where.remote)
        return json(res, 200, { ...r, address, ...(where.remote ? { remote: where.remote } : {}), link: pairingLink(address, r.code, r.fingerprint, where.remote), reachable })
      }
      if (b === 'pending' && method === 'GET') return json(res, 200, { requests: opts.paired.waiting() })
      if (b && (c === 'accept' || c === 'reject') && method === 'POST') {
        const r = opts.paired.decide(b, c === 'accept')
        return r.ok ? json(res, 200, { ok: true, ...(r.device ? { device: { id: r.device.id, name: r.device.name } } : {}) }) : json(res, 404, { error: r.error })
      }
    }
    if (a === 'devices' && method === 'GET') {
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      const pairedList = (opts.paired?.list() ?? []).map((d) => ({ id: d.id, name: d.name, kind: 'paired', level: d.level ?? 'full', alg: d.alg, createdAt: d.createdAt, lastSeen: d.lastSeen, current: who.paired?.id === d.id }))
      const remembered = (opts.devices?.list() ?? []).map((d) => ({ id: d.id, name: d.name, kind: 'remembered', createdAt: d.createdAt, lastSeen: d.lastSeen, current: !!who.device && opts.devices!.idOf(who.token) === d.id }))
      return json(res, 200, { devices: [...pairedList, ...remembered], fingerprint: opts.paired?.fingerprint() ?? null })
    }
    if (a === 'devices' && b && !c && method === 'PATCH') {
      if (p.kind !== 'owner' || who.paired?.id === b) return json(res, 403, { error: 'a device cannot change its own rights' })
      const to = (await readBody(req))['level']
      if (to !== 'full' && to !== 'answer' && to !== 'watch') return json(res, 400, { error: 'level must be full, answer or watch' })
      if (!opts.paired?.setLevel(b, to)) return json(res, 404, { error: 'no such device' })
      audit({ who: actor, what: 'device', text: `Device ${b}: ${to === 'full' ? 'everything' : to === 'answer' ? 'read, write and answer' : 'only look'}`, result: 'done' })
      return json(res, 200, { ok: true })
    }
    if (a === 'devices' && b && !c && method === 'DELETE') {
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      // Any of the owner's devices may sign out a lost one; it takes effect at once.
      const done = opts.paired?.revoke(b) || opts.devices?.revokeId(b) || false
      if (done) for (const close of deviceStreams.get(b) ?? []) close()
      if (done) audit({ who: actor, what: 'device', text: `Device ${b} signed out`, result: 'done' })
      return done ? json(res, 200, { ok: true }) : json(res, 404, { error: 'no such device' })
    }
    /* ---- remembered devices (hosted) ---- */
    if (a === 'device' && !b) {
      if (!opts.devices) return json(res, 404, { error: 'not found' })
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      // Only the owner's own link may add a device: a device cannot make more of itself.
      if (method === 'POST') return who.device || who.paired ? json(res, 403, { error: 'already a remembered device' }) : json(res, 200, opts.devices.issue(String(req.headers['x-vara-was'] ?? '').slice(0, 100) || undefined, String(req.headers['user-agent'] ?? '')))
      if (method === 'DELETE') return json(res, 200, { ok: who.device ? opts.devices.revoke(who.token) : false })
    }
    if (a === 'me' && method === 'GET') {
      const info = host.info(p)
      const share = opts.share?.()
      const features = featureMap(opts.disabled ?? new Set())
      const lang = opts.lang ?? hostLang()
      const brand = String(process.env['VARA_BRAND'] ?? '').trim().slice(0, 40)
      const theme = String(process.env['VARA_THEME'] ?? '').trim().slice(0, 40)
      const common = { host: info, features, ...(lang ? { lang } : {}), ...(brand ? { brand } : {}), ...(theme ? { theme } : {}), ...(features.expert ? {} : { caps: taskCaps(), project: { name: 'VARA', version: VERSION, repo: REPO_URL } }) }
      return json(res, 200, p.kind === 'owner' ? { role: 'owner', name: 'owner', ...common, ...(share ? { share } : {}) } : { role: 'guest', id: p.id, name: p.name, grant: host.access.getGuest(p.id)?.grant ?? p.grant, ...common })
    }
    if (a === 'models' && method === 'GET') return json(res, 200, await host.models(p))
    /* ---- for apps: who this host is, and the owner's inbox across sessions ---- */
    if (a === 'host' && !b && method === 'GET') {
      const base = { app: 'vara', version: VERSION, protocolVersion: PROTOCOL_VERSION, capabilities: CAPABILITIES }
      if (p.kind !== 'owner') return json(res, 200, base)
      return json(res, 200, { ...base, name: hostname().slice(0, 64), ...(opts.paired ? { fingerprint: opts.paired.fingerprint() } : {}) })
    }
    if (a === 'approvals' && !b && method === 'GET') return reply(host.pending(p))
    if (a === 'inbox' && b === 'events' && method === 'GET') return inboxSse(req, res, who.token, p, who.paired?.id, who.device === true)

    /* ---- the sign-ins the agent's browser keeps ---- */
    if (a === 'browser' && b === 'accounts') {
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      if (!c && method === 'GET') return json(res, 200, { accounts: await host.browser.all.accountList() })
      if (c && method === 'DELETE') {
        const r = await host.browser.all.forget(decodeURIComponent(c), actor)
        if (r === 'open') return json(res, 409, { error: 'this account is open in a browser; close it first' })
        return r === 'done' ? json(res, 200, { ok: true }) : json(res, 404, { error: 'no such account' })
      }
    }

    /* ---- sessions ---- */
    if (a === 'sessions') {
      if (!b && method === 'GET') return reply(await host.list(p, url.searchParams.get('all') === '1', url.searchParams.get('workspace') || undefined))
      if (!b && method === 'POST') {
        const body = await readBody(req)
        // A device that may write chooses no wider rights for the chat it starts.
        if (level !== 'full' && body['permissions'] !== undefined) return json(res, 403, { error: 'this device was not given that; the owner can change it on the computer', code: 'not_allowed' })
        const kind = body['kind'] === 'task' || body['kind'] === 'goal' || body['kind'] === 'auto' ? body['kind'] : undefined
        const mode = typeof body['mode'] === 'string' && MODE_NAME.test(body['mode']) ? body['mode'] : undefined
        return reply(await host.create(p, { message: str(body['message']), ...clientIdOf(body), ...(ids(body['attachments']) ? { attachments: ids(body['attachments'])! } : {}), ...(mode ? { mode } : {}), ...(kind ? { kind } : {}), ...(typeof body['provider'] === 'string' ? { provider: body['provider'] } : {}), ...(typeof body['model'] === 'string' ? { model: str(body['model'], 200) } : {}), ...(typeof body['workspaceId'] === 'string' && body['workspaceId'] && !off('workspaces') ? { workspaceId: str(body['workspaceId'], 40) } : {}), ...(body['permissions'] !== undefined ? { permissions: str(body['permissions'], 20) } : {}), ...(body['keepSecrets'] === true ? { keepSecrets: true } : {}), ...clientOf(req) }))
      }
      if (b === 'import' && !c && method === 'POST') return reply(await host.importSession(p, await readBody(req)))
      if (b && !c && method === 'GET') return reply(await host.get(p, b))
      if (b && c === 'messages' && method === 'POST') {
        const body = await readBody(req)
        return reply(await host.send(p, b, str(body['text']), ids(body['attachments']), clientIdOf(body).clientMsgId, clientOf(req).client, body['keepSecrets'] === true))
      }
      if (b && c === 'attachments' && !parts[4] && method === 'GET') return reply(await host.attachments(p, b))
      if (b && c === 'attachments' && parts[4] && method === 'DELETE') return reply(await host.removeAttachment(p, b, parts[4]))
      if (b && c === 'attachments' && parts[4] && method === 'GET') {
        const r = await host.attachment(p, b, parts[4])
        if (!r.ok) return json(res, r.status, { error: r.error })
        res.writeHead(200, { 'content-type': r.value.mime, 'content-length': r.value.size, 'content-disposition': r.value.inline ? 'inline' : `attachment; filename="${parts[4]}"` })
        if (r.value.path) return void pipeline(createReadStream(r.value.path), res).catch(() => res.destroy())
        return void res.end(r.value.bytes)
      }
      if (b && c === 'pause' && method === 'POST') return reply(await host.pause(p, b))
      if (b && c === 'trust-folder' && method === 'POST') return reply(await host.trustFolder(p, b))
      if (b && c === 'folder' && method === 'POST') return off('folder') ? json(res, 403, { error: OFF_MESSAGE }) : reply(await host.moveSession(p, b, str((await readBody(req))['path'], 1000)))
      if (b && c === 'mode' && method === 'POST') {
        const mode = (await readBody(req))['mode']
        if (typeof mode !== 'string' || !MODE_NAME.test(mode)) return json(res, 400, { error: 'mode must be plan, build or the name of a custom mode' })
        return reply(await host.setMode(p, b, mode))
      }
      if (b && c === 'model' && method === 'POST') {
        const body = await readBody(req)
        return reply(await host.setModel(p, b, str(body['model'], 200), str(body['provider'], 40) || undefined))
      }
      if (b && c === 'permissions' && method === 'POST') return reply(await host.setPermissions(p, b, (await readBody(req))['permissions']))
      if (b && c === 'share' && method === 'POST' && off('team')) return json(res, 403, { error: OFF_MESSAGE })
      if (b && c === 'share' && method === 'POST') return reply(await host.share(p, b, (await readBody(req))['shared'] === true))
      if (b && c === 'events' && method === 'GET') return sse(req, res, url, who.token, p, b, who.paired?.id, who.device === true)
      if (b && c === 'log' && method === 'GET') {
        // A page of the numbered session log, for a first sync or a mirror (VARA Mobile spec §7.2).
        const since = Number(url.searchParams.get('since') ?? 0)
        const limit = Number(url.searchParams.get('limit') ?? 500)
        if (!Number.isInteger(since) || since < 0 || !Number.isInteger(limit) || limit < 1) return json(res, 400, { error: 'since must be a whole number ≥ 0 and limit ≥ 1' })
        return reply(await host.logPage(p, b, since, Math.min(limit, 1000)))
      }
      if (b && c === 'browser') {
        if (off('browser')) return json(res, 403, { error: OFF_MESSAGE })
        const what = parts[4]
        if (what === 'frame' && method === 'GET') {
          if (!(await host.previewReadable(p, b))) return json(res, 404, { error: 'no such session' })
          const chat = host.browser.all.chat(b)
          if (!chat.tab) return json(res, 409, { error: 'no page is open' })
          const f = await chat.frameAfter(Number(url.searchParams.get('after') ?? 0) || 0)
          if (!f) return void res.writeHead(204, { 'cache-control': 'no-store' }).end()
          res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': f.jpeg.length, 'cache-control': 'no-store', 'x-frame': f.n, 'x-width': f.width, 'x-height': f.height })
          return void res.end(f.jpeg)
        }
        return reply(await host.browserCall(p, b, method, what, url.searchParams, method === 'POST' ? await readBody(req) : {}, actor))
      }
      // The running page itself, for the owner's phone: any method, any path, one request at a time (preview/manager.ts).
      if (b && c === 'preview' && parts[4] === 'page') {
        if (!(await host.previewReadable(p, b))) return json(res, 404, { error: 'no such session' })
        const at = url.pathname.indexOf('/preview/page') + '/preview/page'.length
        const sent = method === 'GET' || method === 'HEAD' ? Buffer.alloc(0) : await readRaw(req, MAX_PREVIEW_BODY)
        return previews.relay(b, { method, path: (url.pathname.slice(at) || '/') + url.search, headers: req.headers, body: sent }, res)
      }
      if (b && c === 'preview') {
        if (method === 'GET') return reply(await host.previewState(p, b))
        if (method === 'POST') return reply(await host.previewStart(p, b, str((await readBody(req))['command'], 500)))
        if (method === 'DELETE') return reply(await host.previewStop(p, b))
      }
      // The session's working folder, one level at a time (owner only): list or search, read text, or the bytes.
      if (b && c === 'tree' && method === 'GET') {
        const q = url.searchParams.get('q')
        if (q !== null) return reply(await host.treeSearch(p, b, str(q, 100)))
        return reply(await host.treeList(p, b, str(url.searchParams.get('path') ?? '', 2000)))
      }
      if (b && c === 'tree-file' && method === 'GET') {
        const path = str(url.searchParams.get('path') ?? '', 2000)
        if (parts[4] !== 'raw') return reply(await host.treeRead(p, b, path))
        const r = await host.treeRaw(p, b, path)
        if (!r.ok) return json(res, r.status, { error: r.error })
        // Always a download, never rendered by the browser on this origin (an .html or .svg here could run script).
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': String(r.value.size),
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.value.name)}`,
        })
        createReadStream(r.value.path).pipe(res)
        return
      }
      if (b && c === 'changes' && method === 'GET') return reply(await host.changes(p, b))
      if (b && c === 'insights' && method === 'GET') return reply(await host.insights(p, b))
      if (b && c === 'export' && method === 'GET') return reply(await host.exportMarkdown(p, b))
      if (b && c === 'stop' && method === 'POST') return reply(await host.stop(p, b))
      if (b && c === 'toggle' && method === 'POST') {
        const body = await readBody(req)
        if ((body['kind'] !== 'skill' && body['kind'] !== 'mcp') || typeof body['name'] !== 'string' || typeof body['enabled'] !== 'boolean') return json(res, 400, { error: 'kind (skill|mcp), name and enabled are required' })
        return reply(await host.setToggle(p, b, body['kind'], str(body['name'], 80), body['enabled']))
      }
      if (b && c === 'approvals' && parts[4] && method === 'POST') {
        const body = await readBody(req)
        // A device that may answer says yes or no to this one; it makes no rule for the ones to come.
        const scope = (body['decision'] as { scope?: unknown } | undefined)?.scope
        if (level !== 'full' && scope !== undefined && scope !== 'action') return json(res, 403, { error: 'this device may answer once, not make a rule', code: 'not_allowed' })
        // A key typed on the card: into the vault first, under the name the card asked for and no other, then the yes.
        const typed = typeof body['secret'] === 'string' ? body['secret'].trim() : ''
        if (typed && body['approved'] === true) {
          const waits = host.pending(p)
          const ask = waits.ok ? waits.value.find((i) => i.sessionId === b && i.event.type === 'approval_request' && i.event.request.id === parts[4]) : undefined
          const secret = ask?.event.type === 'approval_request' ? ask.event.request.secret : undefined
          if (p.kind !== 'owner' || !secret || !opts.manager) return json(res, 403, { error: 'this card asks for no key' })
          const kept = await opts.manager.keepSecret(secret.name, typed)
          if (!kept.ok) return json(res, kept.status, { error: kept.error })
        }
        const d = body['decision'] as Record<string, unknown> | undefined
        const decision =
          d && typeof d === 'object'
            ? {
                scope: str(d['scope'], 20) as never,
                duration: str(d['duration'], 20) as never,
                ruleKind: str(d['ruleKind'], 20) as never,
                rulePattern: str(d['rulePattern'], 500),
                ...(typeof d['editedDetail'] === 'string' ? { editedDetail: d['editedDetail'].slice(0, 20_000) } : {}),
              }
            : undefined
        return reply(await host.resolveApproval(p, b, parts[4], body['approved'] === true, who.paired?.name, decision))
      }
      if (b && c === 'approval-rules' && parts[4] && method === 'DELETE') return reply(await host.forgetApprovalRule(p, b, parts[4]))
      if (b && c === 'agents' && parts[4] === 'cancel' && method === 'POST') {
        const task = (await readBody(req))['id']
        return reply(await host.cancelAgents(p, b, typeof task === 'string' && task ? str(task, 40) : undefined))
      }
      if (b && c === 'undo' && method === 'POST') {
        const body = await readBody(req)
        if (body['all'] === true) return reply(await host.undoPath(p, b))
        if (typeof body['path'] === 'string' && body['path']) return reply(await host.undoPath(p, b, str(body['path'], 2000)))
        const n = Number(body['count'])
        return reply(await host.undo(p, b, Number.isInteger(n) && n >= 1 && n <= 20 ? n : 1))
      }
      if (b && c === 'compact' && method === 'POST') {
        const focus = (await readBody(req))['focus']
        return reply(await host.compact(p, b, typeof focus === 'string' && focus.trim() ? str(focus, 300) : undefined))
      }
      if (b && c === 'workspace' && method === 'POST') {
        if (off('workspaces')) return json(res, 403, { error: OFF_MESSAGE })
        const w = (await readBody(req))['workspaceId']
        return reply(await host.moveToWorkspace(p, b, typeof w === 'string' && w ? str(w, 40) : null))
      }
      if (b && c === 'kind' && method === 'POST') {
        const kind = (await readBody(req))['kind']
        if (kind !== 'task' && kind !== 'goal') return json(res, 400, { error: 'kind must be task or goal' })
        return reply(await host.setKind(p, b, kind))
      }
    }

    /* ---- workspaces (owner): named groups of chats with shared instructions ---- */
    if (a === 'workspaces') {
      if (off('workspaces')) return json(res, 403, { error: OFF_MESSAGE })
      if (!b && method === 'GET') return reply(await host.workspaces(p))
      if (!b && method === 'POST') return reply(await host.createWorkspace(p, await readBody(req)))
      if (b && !c && method === 'PATCH') return reply(await host.updateWorkspace(p, b, await readBody(req)))
      if (b && !c && method === 'DELETE') return reply(await host.deleteWorkspace(p, b))
    }

    /* ---- uploads: raw bytes, kept until the message that carries them is sent ---- */
    if (a === 'uploads' && !b && method === 'POST') {
      const file = await receive(req, p.kind === 'guest' ? MAX_GUEST_UPLOAD_BYTES : MAX_UPLOAD_BYTES)
      let name = 'file'
      try {
        name = decodeURIComponent(String(req.headers['x-file-name'] ?? 'file')).slice(0, 200)
      } catch {
        /* keep the default */
      }
      const r = await host.upload(p, name, { path: file })
      await rm(file, { force: true })
      return reply(r)
    }

    /* ---- the working folder (owner) ---- */
    if (a === 'folder') {
      if (!b && method === 'GET') return reply(await host.folderInfo(p))
      if ((b === 'browse' || (!b && method === 'POST')) && off('folder')) return json(res, 403, { error: OFF_MESSAGE })
      if (!b && method === 'POST') return reply(await host.setFolder(p, str((await readBody(req))['path'], 1000)))
      if (b === 'browse' && method === 'GET') return reply(await host.browse(p, url.searchParams.get('path') ?? ''))
    }

    /* ---- project files for @-mentions (owner) ---- */
    if (a === 'files' && method === 'GET') return reply(await host.files(p, url.searchParams.get('q') ?? ''))

    /* ---- owner management: providers, models, settings, skills, MCP ---- */
    if (a === 'manage') {
      if (parts[2] === 'gateways' && off('gateways')) return json(res, 403, { error: OFF_MESSAGE })
      if (parts[2] === 'schedule' && off('schedule')) return json(res, 403, { error: OFF_MESSAGE })
      if ((parts[2] === 'mcp' && off('mcp')) || (parts[2] === 'connectors' && off('connectors'))) return json(res, 403, { error: OFF_MESSAGE })
      if (parts[2] === 'outside' && off('outside')) return json(res, 403, { error: OFF_MESSAGE })
      if ((parts[2] === 'sign-in' || parts[2] === 'opencode') && (off('providers') || off('outside'))) return json(res, 403, { error: OFF_MESSAGE })
      if (parts[2] === 'providers' && method !== 'GET' && off('providers')) return json(res, 403, { error: OFF_MESSAGE })
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      if (!opts.manager) return json(res, 404, { error: 'not found' })
      const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req)
      const r = await opts.manager.route(method, parts.slice(2), body)
      const value = r.ok && parts[2] === 'skills' && Array.isArray(r.value) ? describedIn(clientOf(req).client?.lang, r.value as Array<{ name: string; description: string; source: string }>) : r.ok ? r.value : undefined
      return r.ok ? json(res, 200, value) : json(res, r.status, { error: r.error, ...(r.code ? { code: r.code } : {}), ...(r.provider ? { provider: r.provider } : {}) })
    }

    /* ---- the owner's GitHub: the card in a chat, and signing out ---- */
    if (a === 'github') {
      if (off('connectors')) return json(res, 403, { error: OFF_MESSAGE })
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      const account = opts.github ?? github
      const said = async (run: () => Promise<unknown>): Promise<void> => {
        try {
          json(res, 200, await run())
        } catch (e) {
          if (!(e instanceof GithubProblem)) throw e
          json(res, { key_refused: 400, invalid: 400, signed_out: 409, not_allowed: 403, gone: 404, provider_down: 502 }[e.code], { error: e.message, code: e.code })
        }
      }
      if (!b && method === 'GET') return said(() => account.status())
      if (!b && method === 'DELETE') return said(async () => ({ ...(await account.signOut()), ...(await account.status()) }))
      if (b === 'open' && method === 'POST') {
        const body = await readBody(req)
        const access = body['access']
        if (access !== 'read' && access !== 'write' && access !== null) return json(res, 400, { error: 'access must be read, write or null' })
        return said(() => account.openRepo(str(body['repo'], 150), access))
      }
      if (b === 'start' && method === 'POST') return said(() => account.start())
      if (b === 'cancel' && method === 'POST') return said(async () => (account.cancel(), account.status()))
      if (b === 'key' && method === 'POST') {
        const key = str((await readBody(req))['key'], 500)
        return said(() => account.useKey(key))
      }
      if (b === 'repos' && method === 'GET') return said(async () => ({ repos: await account.repos() }))
      return json(res, 404, { error: 'not found' })
    }

    /* ---- everything VARA is connected to, the standing rules, and the record ---- */
    if (a === 'connections' || a === 'sharing' || a === 'audit' || a === 'secrets') {
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      if (off('connectors') && a !== 'audit') return json(res, 403, { error: OFF_MESSAGE })
      const plain = async (run: () => unknown): Promise<void> => {
        try {
          json(res, 200, await run())
        } catch (e) {
          json(res, 400, { error: (e as Error).message })
        }
      }
      const answerOf = (v: unknown): Answer | null | undefined => (v === null || v === 'allow' || v === 'ask' || v === 'never' ? v : undefined)
      if (a === 'audit') {
        if (method !== 'GET') return json(res, 404, { error: 'not found' })
        if (b === 'check') return plain(() => verifyAudit())
        const q = (k: string): string | undefined => str(url.searchParams.get(k), 100) || undefined
        const f = { what: q('what'), kind: q('kind'), session: q('session'), text: q('text') }
        return json(res, 200, { lines: readAudit({ limit: Number(q('limit')) || 100, ...(Number(q('before')) ? { before: Number(q('before')) } : {}), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }) })
      }
      if (a === 'sharing') {
        const view = (r: SharingRules): unknown => ({ ...r, all: MATTERS, personal: MATTERS.filter(isPersonal) })
        if (method === 'GET') return json(res, 200, view(sharingRules()))
        if (method === 'PATCH') {
          const body = await readBody(req)
          const to = answerOf(body['answer'])
          if (to === undefined || (body['area'] !== 'matters' && body['area'] !== 'people')) return json(res, 400, { error: 'area must be matters or people, answer allow, ask, never or null' })
          return plain(() => {
            const r = setSharing(body['area'] as 'matters' | 'people', str(body['id'], 80), str(body['matter'], 20), to)
            audit({ who: actor, what: 'rule', kind: 'connect', text: `${body['area'] === 'people' ? `${str(body['id'], 80)}: ` : ''}${str(body['matter'], 20)} ${to ?? 'as usual'}`, result: 'done' })
            return view(r)
          })
        }
      }
      if (a === 'secrets') {
        const list = async (): Promise<unknown> => {
          const uses = await secretUses()
          return { secrets: (await listSecrets()).map((s) => ({ name: s.name, ...serviceOf(s.name), ...(s.scope === 'global' ? {} : { scope: s.scope }), ...(s.savedAt ? { savedAt: s.savedAt } : {}), ...(uses[s.name] ? { lastUsed: uses[s.name] } : {}) })) }
        }
        if (!b && method === 'GET') return plain(list)
        const name = b ? decodeURIComponent(b) : ''
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(name)) return json(res, 400, { error: 'a name has letters, digits and _' })
        if (method === 'PUT') {
          const value = str((await readBody(req))['value'], 8_000).trim()
          if (serviceOf(name).own) return json(res, 400, { error: 'VARA keeps this one itself: disconnect it and connect it again.' })
          if (!value) return json(res, 400, { error: 'Type the new value.' })
          return plain(async () => {
            const had = (await listSecrets()).some((s) => s.name === name)
            await setSecret(name, value)
            registerSecret(value, name)
            audit({ who: actor, what: 'secret', text: `${name} ${had ? 'replaced' : 'added'}`, result: 'done' })
            return list()
          })
        }
        if (method === 'DELETE')
          return plain(async () => {
            if (await deleteSecret(name)) audit({ who: actor, what: 'secret', text: `${name} deleted`, result: 'done' })
            return list()
          })
      }
      if (a === 'connections') {
        if (!opts.connections) return json(res, 404, { error: 'not found' })
        const all = opts.connections
        if (!b && method === 'GET') return plain(async () => ({ connections: await all.list() }))
        const id = b ? decodeURIComponent(b) : ''
        if (b && method === 'PATCH') {
          const body = await readBody(req)
          const to = answerOf(body['answer'])
          if (to === undefined) return json(res, 400, { error: 'answer must be allow, ask, never or null' })
          return plain(async () => ({ connections: await all.rule(id, str(body['verb'], 20), to) }))
        }
        if (b && method === 'DELETE') return plain(async () => ({ ...(await all.cut(id, url.searchParams.get('copies') === '1')), connections: await all.list() }))
      }
      return json(res, 404, { error: 'not found' })
    }

    /* ---- owner administration ---- */
    if (a === 'admin') {
      if (off('team')) return json(res, 403, { error: OFF_MESSAGE })
      if (p.kind !== 'owner') return json(res, 403, { error: 'only the owner can do that' })
      if (b === 'overview' && method === 'GET') return reply(await host.overview(p))
      if (b === 'reach') {
        const reach = opts.reach?.()
        if (!reach) return json(res, 404, { error: 'not found' })
        const say = (r: ReachResult): void => (r.ok ? json(res, 200, r.value) : json(res, r.status, { error: r.error, ...(r.code ? { code: r.code } : {}) }))
        if (!c && method === 'GET') return json(res, 200, reach.status())
        if (!c && method === 'POST') {
          const body = await readBody(req)
          if (body['where'] === 'lan') return say(await reach.openLan(str(body['address'], 40) || undefined))
          const minutes = Number(body['minutes'])
          if (body['where'] === 'public') return say(reach.openPublic(Number.isFinite(minutes) && minutes > 0 ? Math.min(Math.max(10, minutes), MAX_LINK_MINUTES) : DEFAULT_SHARE_MINUTES))
          return json(res, 400, { error: 'where must be lan or public' })
        }
        if (c === 'lan' && method === 'DELETE') return say(await reach.closeLan())
        if (c === 'public' && method === 'DELETE') return say(await reach.closePublic())
      }
      if (b === 'invites' && method === 'GET') return json(res, 200, host.access.listInvites())
      if (b === 'invites' && method === 'POST') {
        const body = await readBody(req)
        const preset = (str(body['preset'], 20) || 'participant') as GrantPreset
        if (!(preset in PRESETS)) return json(res, 400, { error: `preset must be one of ${Object.keys(PRESETS).join(', ')}` })
        const problem = grantProblem(body['grant'])
        if (problem) return json(res, 400, { error: problem })
        const grant = presetGrant(preset, sanitizeGrant(body['grant']))
        const via = body['via'] === 'lan' || body['via'] === 'public' ? body['via'] : undefined
        const reach = opts.reach?.()
        const base = reach?.base(via)
        if (via && !base) return json(res, 409, { error: via === 'lan' ? 'this host is not open on the local network yet' : 'the public link is not open yet', code: via === 'lan' ? 'no_network' : 'no_link' })
        const asked = typeof body['ttlMinutes'] === 'number' && body['ttlMinutes'] > 0 ? Math.min(body['ttlMinutes'], 60 * 24 * 30) : 24 * 60
        // An invite on a temporary link says the truth about its end: it cannot outlive the link.
        const ends = via === 'public' ? reach?.status().public.expiresAt : undefined
        const ttlMin = ends ? Math.max(1, Math.min(asked, (Date.parse(ends) - Date.now()) / 60_000)) : asked
        const invite = host.access.createInvite(grant, {
          label: str(body['label'], 60),
          ttlMs: ttlMin * 60_000,
          maxUses: typeof body['maxUses'] === 'number' ? Math.max(1, Math.min(100, Math.floor(body['maxUses']))) : 1,
        })
        const link = `${base ?? opts.publicUrl?.() ?? origin(req)}/join/${invite.token}`
        audit({ who: actor, what: 'guest', text: `Invite ${invite.id} made: ${grant.preset}, ${grant.mode === 'build' ? 'may change files' : 'reads only'}`, ...(via ? { to: via === 'lan' ? 'the local network' : 'anyone with the link' } : {}), result: 'done' })
        // The QR as rows of 1/0, so the phone app can draw it without a QR library of its own.
        return json(res, 200, { id: invite.id, expiresAt: invite.expiresAt, token: invite.token, link, qr: qrRows(link), grant })
      }
      if (b === 'invites' && c && method === 'DELETE') {
        const ok = host.access.revokeInvite(c)
        if (ok) audit({ who: actor, what: 'guest', text: `Invite ${c} taken back`, result: 'done' })
        return json(res, ok ? 200 : 404, { ok: true })
      }
      if (b === 'guests' && method === 'GET') return json(res, 200, host.access.listGuests())
      if (b === 'guests' && c && method === 'PATCH') {
        const raw = (await readBody(req))['grant']
        const problem = grantProblem(raw)
        if (problem) return json(res, 400, { error: problem })
        const grant = host.access.updateGrant(c, sanitizeGrant(raw))
        if (!grant) return json(res, 404, { error: 'no such guest' })
        audit({ who: actor, what: 'guest', text: `Guest ${c}: rights changed (${grant.mode === 'build' ? 'may change files' : 'reads only'})`, result: 'done' })
        return json(res, 200, grant)
      }
      if (b === 'guests' && c && method === 'DELETE') {
        const ok = host.access.revokeGuest(c)
        if (ok) {
          host.disconnectGuest(c)
          forgetSharing('people', c)
          audit({ who: actor, what: 'guest', text: `Guest ${c} removed`, result: 'done' })
        }
        return json(res, ok ? 200 : 404, { ok })
      }
    }
    return json(res, 404, { error: 'not found' })
  }

  const sse = async (req: IncomingMessage, res: ServerResponse, url: URL, token: string, p: Principal, id: string, pairedId?: string, remembered = false): Promise<void> => {
    // Resume point: `Last-Event-ID` (what EventSource sends on reconnect), `?after=` or `?since=` — the last seq the client has.
    const after = Number(url.searchParams.get('after') ?? url.searchParams.get('since') ?? req.headers['last-event-id'] ?? 0) || 0
    let closed = false
    const timers: Array<ReturnType<typeof setInterval>> = []
    const finish = (): void => {
      if (closed) return
      closed = true
      for (const t of timers) clearInterval(t)
      unsub?.()
      try {
        res.end()
      } catch {
        /* gone */
      }
    }
    let unsub: (() => void) | undefined
    const write = (e: StampedEvent): void => {
      if (closed) return
      // Live-only events (reasoning, revoked, resync) carry no id, so a client's resume point stays on the log.
      res.write(`${e.id !== undefined ? `id: ${e.id}\n` : ''}data: ${JSON.stringify({ at: e.at, ...(e.id !== undefined ? { seq: e.id } : {}), ...e.event })}\n\n`)
    }
    const sub = await host.subscribe(p, id, after, { send: write, close: finish })
    if (!sub.ok) return json(res, sub.status, { error: sub.error })
    unsub = sub.value.unsubscribe
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write(': connected\n\n')
    for (const e of sub.value.backlog) write(e)
    sub.value.live()
    guard(req, res, timers, () => closed, () => (write({ at: new Date().toISOString(), event: { type: 'revoked' } }), finish()), token, p, pairedId, remembered)
    req.on('close', finish)
  }

  /** Keep a stream alive, and cut it when its token is revoked or expires (a paired device at once, others within seconds). */
  const guard = (req: IncomingMessage, res: ServerResponse, timers: Array<ReturnType<typeof setInterval>>, isClosed: () => boolean, cut: () => void, token: string, p: Principal, pairedId?: string, remembered = false): void => {
    timers.push(setInterval(() => !isClosed() && res.write(': ping\n\n'), 15_000))
    if (pairedId) {
      const set = deviceStreams.get(pairedId) ?? new Set<() => void>()
      set.add(cut)
      deviceStreams.set(pairedId, set)
      req.on('close', () => set.delete(cut))
    }
    if (p.kind === 'guest' || pairedId || remembered) {
      const still = (): boolean => (p.kind === 'guest' ? !!host.access.authenticate(token) : pairedId ? !!opts.paired?.authenticate(token) : !!opts.devices?.authenticate(token))
      timers.push(setInterval(() => !isClosed() && !still() && cut(), 5_000))
    }
  }

  /**
   * `GET /api/inbox/events`: the owner's notifications across every session (what waits first, then new items).
   * A phone keeps this one stream open instead of one per session. Each item has a stream-wide id; a reconnect
   * gets what still waits again (`pending`), so nothing that needs an answer is lost while it was away.
   */
  const inboxSse = (req: IncomingMessage, res: ServerResponse, token: string, p: Principal, pairedId?: string, remembered = false): void => {
    let closed = false
    let n = 0
    const timers: Array<ReturnType<typeof setInterval>> = []
    let close: (() => void) | undefined
    const finish = (): void => {
      if (closed) return
      closed = true
      for (const t of timers) clearInterval(t)
      close?.()
      try {
        res.end()
      } catch {
        /* gone */
      }
    }
    const write = (kind: string, data: unknown): void => {
      if (closed) return
      res.write(`event: ${kind}\nid: ${++n}\ndata: ${JSON.stringify(data)}\n\n`)
    }
    const sub = host.inboxSubscribe(p, (item) => write('item', item))
    if (!sub.ok) return void json(res, sub.status, { error: sub.error })
    close = sub.value.close
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
    res.write(': connected\n\n')
    write('pending', { items: sub.value.pending })
    guard(req, res, timers, () => closed, () => (write('revoked', {}), finish()), token, p, pairedId, remembered)
    req.on('close', finish)
  }

  const answer = (req: IncomingMessage, res: ServerResponse): void => {
    handler(req, res).catch((err: unknown) => {
      if (res.headersSent) return void res.end()
      if (err instanceof HttpError) return json(res, err.status, { error: err.message })
      // Never leak internals (paths, stack traces) to a client — but do tell the owner.
      opts.onError?.(err)
      json(res, 500, { error: 'internal error' })
    })
  }
  const open = async (at: number, address: string): Promise<Server> => {
    const s = createServer(answer)
    // SSE connections are long-lived: no request timeout on the server.
    s.requestTimeout = 0
    s.headersTimeout = 20_000
    await new Promise<void>((resolve, reject) => {
      s.once('error', reject)
      s.listen(at, address, resolve)
    })
    return s
  }
  const shut = (s: Server): Promise<void> =>
    new Promise((resolve) => {
      s.closeAllConnections?.()
      s.close(() => resolve())
    })
  const server = await open(opts.port ?? 0, bind)
  const port = (server.address() as AddressInfo).port
  // The only pages allowed to embed a preview.
  previews.setFrameAncestors([`http://127.0.0.1:${port}`, `http://localhost:${port}`])
  const sweeper = setInterval(() => host.sweepRevoked(), 5_000)
  sweeper.unref()
  return {
    port,
    bind,
    listen: async (address) => {
      const next = await open(port, address)
      const old = second
      second = { address, server: next }
      if (old) await shut(old.server)
    },
    unlisten: async () => {
      const old = second
      second = null
      if (old) await shut(old.server)
    },
    close: async () => {
      clearInterval(sweeper)
      const other = second
      second = null
      await Promise.all([shut(server), ...(other ? [shut(other.server)] : [])])
    },
  }
}

/**
 * What is wrong with a grant the owner sent, or null. A cap of 0 or less is refused, never read as
 * "no cap": emptying the field (null) is how a cap is removed, and a typed 0 must not widen access.
 */
export function grantProblem(raw: unknown): string | null {
  if (raw === undefined) return null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'grant must be an object'
  const r = raw as Record<string, unknown>
  if ('maxModelCalls' in r && r['maxModelCalls'] !== null) {
    const v = r['maxModelCalls']
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 10_000_000) return 'Max model calls: a whole number of 1 or more, or empty for no limit.'
  }
  if ('maxCostUsd' in r && r['maxCostUsd'] !== null) {
    const v = r['maxCostUsd']
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1_000_000) return 'Max cost: an amount above 0, or empty for no limit.'
  }
  if ('expiresAt' in r && r['expiresAt'] !== null && (typeof r['expiresAt'] !== 'string' || Number.isNaN(Date.parse(r['expiresAt'])))) return 'Expiry: a date and time, or empty for none.'
  if ('allowedModels' in r && !Array.isArray(r['allowedModels'])) return 'Allowed models: a list of model ids.'
  return null
}

/** Only known grant fields, with the right types — an owner's typo must not corrupt the file. Null clears a cap/expiry. */
export function sanitizeGrant(raw: unknown): GrantPatch {
  if (!raw || typeof raw !== 'object') return {}
  const r = raw as Record<string, unknown>
  const out: GrantPatch = {}
  for (const k of ['watch', 'sendShared', 'ownSession', 'canChangeMode', 'canInterrupt'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean
  if (r['mode'] === 'plan' || r['mode'] === 'build') out.mode = r['mode']
  if (r['modelPolicy'] === 'locked' || r['modelPolicy'] === 'list' || r['modelPolicy'] === 'any') out.modelPolicy = r['modelPolicy']
  if (Array.isArray(r['allowedModels'])) out.allowedModels = r['allowedModels'].filter((m): m is string => typeof m === 'string').map((m) => m.trim().slice(0, 200)).filter(Boolean).slice(0, 50)
  if (r['maxModelCalls'] === null) out.maxModelCalls = null
  else if (typeof r['maxModelCalls'] === 'number') out.maxModelCalls = Math.floor(r['maxModelCalls'])
  if (r['maxCostUsd'] === null) out.maxCostUsd = null
  else if (typeof r['maxCostUsd'] === 'number') out.maxCostUsd = r['maxCostUsd']
  if (r['expiresAt'] === null) out.expiresAt = null
  else if (typeof r['expiresAt'] === 'string' && !Number.isNaN(Date.parse(r['expiresAt']))) out.expiresAt = r['expiresAt']
  return out
}

/** A QR code as rows of '1' (dark) and '0', without the quiet zone — the app draws it and adds its own margin. */
export function qrRows(text: string): string[] {
  try {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    const n = q.getModuleCount()
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (q.isDark(r, c) ? '1' : '0')).join(''))
  } catch {
    return []
  }
}

const PLACEHOLDER_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>VARA</title><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:system-ui;background:#111;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div><h1 style="color:#7A5AF8">VARA</h1><p>The host is running. The web interface is not installed in this build.</p></div></body></html>`

/**
 * `VARA_FRAME_ANCESTORS="https://panel.example.com https://*.example.com"` (spaces or commas): the only pages allowed to
 * show this interface in a frame. Anything that is not a plain https origin (a path, a quote, `*`, http) is dropped, so
 * a typo can never open framing to everyone.
 */
export function parseFrameAncestors(raw: string | undefined): string[] {
  const ok = /^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{1,5})?$/
  return [...new Set(String(raw ?? '').split(/[\s,]+/).map((x) => x.trim().toLowerCase().replace(/\/$/, '')).filter((x) => ok.test(x)))]
}

/** `x-vara-client` (core/surfaces.ts): which client the person uses. Wording only; it grants nothing. */
function clientOf(req: { headers: Record<string, string | string[] | undefined> }): { client?: NonNullable<ReturnType<typeof parseClientHeader>> } {
  const c = parseClientHeader(req.headers['x-vara-client'])
  return c ? { client: c } : {}
}
