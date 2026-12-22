import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Remembered browsers (`VARA_REMEMBER_DAYS`). The owner proves who they are once with the secret link;
 * the browser then trades that link for a token of its own and keeps only that. A device token:
 *   - acts as the owner, but is not the owner's token (that never stays in the browser);
 *   - expires after `days` without use, and each use moves the expiry forward;
 *   - is tied to the owner token it was issued under: a new owner token signs every device out;
 *   - can be signed out on its own.
 * Only hashes are stored, in `<hostDir>/devices.json` (mode 600).
 */
interface DeviceRow {
  id: string
  hash: string
  /** Which browser it is (from its user agent), for the device list. */
  name?: string
  /** Hash of address + user agent: the same browser asking again replaces its old token instead of adding one. */
  client?: string
  owner: string
  createdAt: number
  lastSeen: number
  expiresAt: number
}

const MAX_DEVICES = 20
const sha = (s: string): string => createHash('sha256').update(s).digest('hex')

export class DeviceStore {
  private rows: DeviceRow[] = []
  private readonly file: string
  private dirty = 0

  constructor(
    dir: string,
    private readonly ownerDigest: Buffer,
    readonly days: number,
    private readonly now: () => number = Date.now,
  ) {
    this.file = join(dir, 'devices.json')
    try {
      if (existsSync(this.file)) this.rows = (JSON.parse(readFileSync(this.file, 'utf8')) as DeviceRow[]).filter((r) => r && typeof r.hash === 'string')
    } catch {
      this.rows = []
    }
    const owner = this.ownerDigest.toString('hex')
    const before = this.rows.length
    this.rows = this.rows.filter((r) => r.owner === owner && r.expiresAt > this.now())
    if (this.rows.length !== before) this.save()
  }

  private get ttl(): number {
    return this.days * 24 * 60 * 60_000
  }

  /**
   * A new device token (shown once, to the browser that asked). `client` identifies the asking browser: when the
   * same one asks again (the panel opened once more), its previous token is replaced, so tokens do not pile up.
   */
  issue(client?: string, userAgent?: string): { token: string; expiresAt: number } {
    const token = `vd_${randomBytes(32).toString('base64url')}`
    const t = this.now()
    const key = client ? sha(client) : undefined
    const row: DeviceRow = { id: randomBytes(6).toString('hex'), hash: sha(token), owner: this.ownerDigest.toString('hex'), createdAt: t, lastSeen: t, expiresAt: t + this.ttl, ...(key ? { client: key } : {}), name: browserName(userAgent ?? '') }
    this.rows = [...this.rows.filter((r) => r.expiresAt > t && !(key && r.client === key)), row].sort((a, b) => b.lastSeen - a.lastSeen).slice(0, MAX_DEVICES)
    this.save()
    return { token, expiresAt: row.expiresAt }
  }

  /** True when `token` is a live device token; its expiry moves forward (saved at most once an hour per device). */
  authenticate(token: string): boolean {
    if (!token.startsWith('vd_')) return false
    const h = Buffer.from(sha(token), 'hex')
    const t = this.now()
    const row = this.rows.find((r) => r.expiresAt > t && timingSafeEqual(Buffer.from(r.hash, 'hex'), h))
    if (!row) return false
    const stale = t - row.lastSeen > 60 * 60_000
    row.lastSeen = t
    row.expiresAt = t + this.ttl
    if (stale) this.save()
    else this.dirty++
    return true
  }

  /** Sign one device out. */
  revoke(token: string): boolean {
    const h = sha(token)
    const n = this.rows.length
    this.rows = this.rows.filter((r) => r.hash !== h)
    if (this.rows.length === n) return false
    this.save()
    return true
  }

  /** The remembered browsers (no tokens, no hashes). */
  list(): Array<{ id: string; name: string; createdAt: number; lastSeen: number }> {
    const t = this.now()
    return this.rows.filter((r) => r.expiresAt > t).map((r) => ({ id: r.id, name: r.name ?? 'Browser', createdAt: r.createdAt, lastSeen: r.lastSeen }))
  }

  /** The id of the row behind a token (to mark "this device" in the list). */
  idOf(token: string): string | undefined {
    const h = sha(token)
    return this.rows.find((r) => r.hash === h)?.id
  }

  /** Sign out another browser by its id (from the device list). */
  revokeId(id: string): boolean {
    const n = this.rows.length
    this.rows = this.rows.filter((r) => r.id !== id)
    if (this.rows.length === n) return false
    this.save()
    return true
  }

  count(): number {
    return this.rows.filter((r) => r.expiresAt > this.now()).length
  }

  private save(): void {
    this.dirty = 0
    try {
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.rows), { mode: 0o600 })
      renameSync(tmp, this.file)
    } catch {
      /* the devices still work until the host restarts */
    }
  }
}

/**
 * Days a browser stays signed in without use (`VARA_REMEMBER_DAYS`, 1-365; 0 turns it off). On a person's own host it
 * is on by default: having to find the secret link again for every new tab is no protection, it only spreads the link.
 * A branded host decides for its customers, so there it is off until it is set.
 */
export function rememberDays(env: NodeJS.ProcessEnv = process.env): number {
  const set = env['VARA_REMEMBER_DAYS']?.trim()
  if (!set) return env['VARA_BRAND']?.trim() ? 0 : 90
  const n = Number(set)
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : 0
}

/** "Chrome on Android", "Safari on iPhone"… from a user agent (only for the device list). */
export function browserName(ua: string): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}
