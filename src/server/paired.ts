import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomInt, sign, timingSafeEqual, verify, type KeyObject } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Paired devices: the owner's phone (VARA Mobile) and other devices that hold a key of their own
 * (VARA Mobile spec §3.6, §7.3). Different from remembered browsers (devices.ts), which hold a bearer token.
 *
 *   1. The owner starts pairing on the host (browser Devices page, or `vara devices pair`): a 10-character
 *      code (~50 bits), valid 10 minutes, used once, wrong guesses use it up after 5 tries. The QR carries the
 *      host's address, the code and the fingerprint of the host's own key.
 *   2. The device sends the code, a name and its PUBLIC key (P-256 or Ed25519; the private key never leaves
 *      the device — Android Keystore). The host answers with its signature over the device's nonce, the code
 *      AND the fingerprint of the key it received, so the device can check it reached the host whose
 *      fingerprint it scanned and that nobody in between swapped its key (plain HTTP on a LAN).
 *      The host key is P-256 (ECDSA, SHA-256): every Android version can verify it.
 *   3. Nothing is trusted yet: the owner must accept "New device: <name>" on the host (browser or terminal).
 *      Never silent.
 *   4. Afterwards the device signs a fresh challenge to get a session token (`vk_…`, one hour, kept only in
 *      memory as a hash). Paired-device tokens work through the public tunnel; the owner token never does.
 *   5. Revoking a device ends its tokens at once; the server also cuts its open streams (http.ts).
 *
 * State lives in `<hostDir>/paired.json` (mode 600) and is re-read when another process (the CLI) changes it,
 * so `vara devices pair|revoke` and a running server agree. Only public keys and hashes are stored.
 */

export type KeyAlg = 'p256' | 'ed25519'

export interface PairedDevice {
  id: string
  name: string
  alg: KeyAlg
  /** SPKI DER, base64. */
  publicKey: string
  createdAt: number
  lastSeen: number
  revokedAt?: number
  /** What it may do (absent: everything the owner may). */
  level?: DeviceLevel
}
export type DeviceLevel = 'full' | 'answer' | 'watch'

interface PairingCode {
  hash: string
  expiresAt: number
  tries: number
}

interface PendingPair {
  id: string
  /** Hash of the secret the device polls with. */
  pollHash: string
  name: string
  alg: KeyAlg
  publicKey: string
  at: number
  expiresAt: number
  state: 'waiting' | 'accepted' | 'rejected'
  deviceId?: string
}

interface State {
  devices: PairedDevice[]
  codes: PairingCode[]
  pending: PendingPair[]
}

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 10
const CODE_TTL = 10 * 60_000
const CODE_TRIES = 5
const PENDING_TTL = 10 * 60_000
const CHALLENGE_TTL = 60_000
const SESSION_TTL = 60 * 60_000
export const MAX_PAIRED = 10

const sha = (s: string): string => createHash('sha256').update(s).digest('hex')
const normCode = (c: string): string => c.toUpperCase().replace(/[^A-Z0-9]/g, '')

export function publicKeyOf(spkiBase64: string): KeyObject | null {
  try {
    return createPublicKey({ key: Buffer.from(spkiBase64, 'base64'), format: 'der', type: 'spki' })
  } catch {
    return null
  }
}

/** The algorithm of a public key, when it is one VARA accepts (P-256 or Ed25519). */
export function keyAlg(key: KeyObject): KeyAlg | null {
  if (key.asymmetricKeyType === 'ed25519') return 'ed25519'
  if (key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1') return 'p256'
  return null
}

export function verifySignature(alg: KeyAlg, spkiBase64: string, data: string, signatureBase64: string): boolean {
  const key = publicKeyOf(spkiBase64)
  if (!key || keyAlg(key) !== alg) return false
  try {
    return verify(alg === 'ed25519' ? null : 'sha256', Buffer.from(data, 'utf8'), key, Buffer.from(signatureBase64, 'base64'))
  } catch {
    return false
  }
}

/** What a device signs to get a session token. */
export const authPayload = (deviceId: string, nonce: string): string => `vara-device-auth\n${deviceId}\n${nonce}`
/** What the host signs during pairing, so the device knows it reached the host it scanned. */
/** What the host signs when a device asks to pair: binds the device's nonce, the code and the device key it received. */
export const pairPayload = (nonce: string, code: string, deviceKey: string): string => `vara-host-pair\n${nonce}\n${normCode(code)}\n${fingerprintOf(deviceKey)}`

export class PairedDevices {
  private readonly file: string
  private readonly keyFile: string
  private state: State = { devices: [], codes: [], pending: [] }
  private mtime = -1
  private ino = -1
  private hostKey: KeyObject | null = null
  private readonly challenges = new Map<string, { deviceId: string; expiresAt: number }>()
  private readonly sessions = new Map<string, { deviceId: string; expiresAt: number }>()
  /** Called with a device id when it is revoked (the server closes its streams). */
  onRevoke?: (deviceId: string) => void

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.file = join(dir, 'paired.json')
    this.keyFile = join(dir, 'host-identity.pem')
  }

  /* ---------- the host's own key ---------- */

  private key(): KeyObject {
    if (this.hostKey) return this.hostKey
    if (existsSync(this.keyFile)) {
      const k = createPrivateKey(readFileSync(this.keyFile, 'utf8'))
      // A pre-release host key (Ed25519) is replaced: phones verify P-256 on every Android version.
      if (k.asymmetricKeyType === 'ec' && k.asymmetricKeyDetails?.namedCurve === 'prime256v1') this.hostKey = k
    }
    if (!this.hostKey) {
      mkdirSync(this.dir, { recursive: true })
      const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      writeFileSync(this.keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
      this.hostKey = privateKey
    }
    return this.hostKey
  }

  /** The host's public key (SPKI DER, base64). */
  hostPublicKey(): string {
    return (createPublicKey(this.key()).export({ type: 'spki', format: 'der' }) as Buffer).toString('base64')
  }

  /** A short, stable fingerprint of the host key: what the QR carries and the phone compares. */
  fingerprint(): string {
    return fingerprintOf(this.hostPublicKey())
  }

  /* ---------- state on disk ---------- */

  private load(): void {
    try {
      if (!existsSync(this.file)) return
      const st = statSync(this.file)
      const m = st.mtimeMs
      // Every save renames a new file into place, so the inode changes even when two writes share a clock tick.
      if (m === this.mtime && st.ino === this.ino) return
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<State>
      this.state = { devices: Array.isArray(raw.devices) ? raw.devices : [], codes: Array.isArray(raw.codes) ? raw.codes : [], pending: Array.isArray(raw.pending) ? raw.pending : [] }
      this.mtime = m
      this.ino = st.ino
      // A device revoked by another process loses its tokens here too.
      for (const [h, s] of this.sessions) if (!this.active(s.deviceId)) this.sessions.delete(h)
    } catch {
      /* a damaged file: keep what is in memory */
    }
  }

  private save(): void {
    mkdirSync(this.dir, { recursive: true })
    const t = this.now()
    this.state.codes = this.state.codes.filter((c) => c.expiresAt > t && c.tries < CODE_TRIES)
    this.state.pending = this.state.pending.filter((p) => p.expiresAt > t)
    const tmp = `${this.file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(this.state, null, 1), { mode: 0o600 })
    renameSync(tmp, this.file)
    const st = statSync(this.file)
    this.mtime = st.mtimeMs
    this.ino = st.ino
  }

  private active(deviceId: string): PairedDevice | undefined {
    return this.state.devices.find((d) => d.id === deviceId && !d.revokedAt)
  }

  /* ---------- pairing ---------- */

  /** Owner: a new pairing code (shown once, in the QR). */
  startPairing(): { code: string; expiresAt: number; fingerprint: string } {
    this.load()
    let code = ''
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
    const expiresAt = this.now() + CODE_TTL
    this.state.codes.push({ hash: sha(code), expiresAt, tries: 0 })
    this.save()
    return { code, expiresAt, fingerprint: this.fingerprint() }
  }

  /**
   * A device asks to pair. Returns a pending request (to be accepted by the owner on the host) and the host's
   * signature of `nonce`. Every wrong code counts against every open code (a guesser cannot spread tries).
   */
  requestPairing(input: { code: string; name: string; publicKey: string; nonce: string }): { ok: true; requestId: string; poll: string; hostKey: string; hostSignature: string; fingerprint: string } | { ok: false; error: string } {
    this.load()
    const t = this.now()
    const code = normCode(input.code)
    const name = input.name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60)
    if (!name) return { ok: false, error: 'give the device a name' }
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(input.nonce)) return { ok: false, error: 'bad nonce' }
    const key = publicKeyOf(input.publicKey)
    const alg = key ? keyAlg(key) : null
    if (!alg) return { ok: false, error: 'the public key must be P-256 or Ed25519 (SPKI, base64)' }
    const live = this.state.codes.filter((c) => c.expiresAt > t && c.tries < CODE_TRIES)
    const h = Buffer.from(sha(code), 'hex')
    const match = code.length === CODE_LENGTH ? live.find((c) => timingSafeEqual(Buffer.from(c.hash, 'hex'), h)) : undefined
    if (!match) {
      for (const c of live) c.tries++
      this.save()
      return { ok: false, error: 'wrong or expired code' }
    }
    if (this.state.devices.filter((d) => !d.revokedAt).length >= MAX_PAIRED) return { ok: false, error: `already ${MAX_PAIRED} paired devices: revoke one first` }
    // Used once.
    this.state.codes = this.state.codes.filter((c) => c !== match)
    const poll = randomBytes(24).toString('base64url')
    const pending: PendingPair = { id: randomBytes(6).toString('hex'), pollHash: sha(poll), name, alg, publicKey: input.publicKey, at: t, expiresAt: t + PENDING_TTL, state: 'waiting' }
    this.state.pending.push(pending)
    this.save()
    const hostSignature = sign('sha256', Buffer.from(pairPayload(input.nonce, code, input.publicKey), 'utf8'), this.key()).toString('base64')
    return { ok: true, requestId: pending.id, poll, hostKey: this.hostPublicKey(), hostSignature, fingerprint: this.fingerprint() }
  }

  /** Owner: requests waiting for a yes or no. */
  waiting(): Array<{ id: string; name: string; at: number; expiresAt: number; keyFingerprint: string }> {
    this.load()
    const t = this.now()
    return this.state.pending.filter((p) => p.state === 'waiting' && p.expiresAt > t).map((p) => ({ id: p.id, name: p.name, at: p.at, expiresAt: p.expiresAt, keyFingerprint: fingerprintOf(p.publicKey) }))
  }

  /** Owner: accept or reject a waiting request. Returns the new device on accept. */
  decide(requestId: string, accept: boolean): { ok: true; device?: PairedDevice } | { ok: false; error: string } {
    this.load()
    const p = this.state.pending.find((x) => x.id === requestId && x.state === 'waiting' && x.expiresAt > this.now())
    if (!p) return { ok: false, error: 'no such request (expired or already decided)' }
    if (!accept) {
      p.state = 'rejected'
      this.save()
      return { ok: true }
    }
    if (this.state.devices.filter((d) => !d.revokedAt).length >= MAX_PAIRED) return { ok: false, error: `already ${MAX_PAIRED} paired devices: revoke one first` }
    const t = this.now()
    const device: PairedDevice = { id: `d_${randomBytes(8).toString('hex')}`, name: p.name, alg: p.alg, publicKey: p.publicKey, createdAt: t, lastSeen: t }
    this.state.devices.push(device)
    p.state = 'accepted'
    p.deviceId = device.id
    this.save()
    return { ok: true, device }
  }

  /** The device polls with its secret: waiting, accepted (with its id), rejected, or unknown. */
  pairingStatus(requestId: string, poll: string): { state: 'waiting' | 'accepted' | 'rejected' | 'unknown'; deviceId?: string } {
    this.load()
    const p = this.state.pending.find((x) => x.id === requestId)
    if (!p || p.expiresAt <= this.now() || !timingSafeEqual(Buffer.from(p.pollHash, 'hex'), Buffer.from(sha(poll), 'hex'))) return { state: 'unknown' }
    return p.state === 'accepted' ? { state: 'accepted', deviceId: p.deviceId! } : { state: p.state }
  }

  /* ---------- signing in ---------- */

  challenge(deviceId: string): { nonce: string; expiresAt: number } | null {
    this.load()
    if (!this.active(deviceId)) return null
    const t = this.now()
    for (const [n, c] of this.challenges) if (c.expiresAt <= t) this.challenges.delete(n)
    if (this.challenges.size > 1000) return null
    const nonce = randomBytes(24).toString('base64url')
    this.challenges.set(nonce, { deviceId, expiresAt: t + CHALLENGE_TTL })
    return { nonce, expiresAt: t + CHALLENGE_TTL }
  }

  /** Trade a signed challenge for a session token (used once; an hour). */
  signIn(deviceId: string, nonce: string, signature: string): { token: string; expiresAt: number } | null {
    this.load()
    const c = this.challenges.get(nonce)
    this.challenges.delete(nonce)
    const d = this.active(deviceId)
    if (!c || c.deviceId !== deviceId || c.expiresAt <= this.now() || !d) return null
    if (!verifySignature(d.alg, d.publicKey, authPayload(deviceId, nonce), signature)) return null
    const token = `vk_${randomBytes(32).toString('base64url')}`
    const expiresAt = this.now() + SESSION_TTL
    this.sessions.set(sha(token), { deviceId, expiresAt })
    d.lastSeen = this.now()
    this.save()
    return { token, expiresAt }
  }

  /** The paired device behind a session token, or null. */
  authenticate(token: string): PairedDevice | null {
    if (!token.startsWith('vk_')) return null
    this.load()
    const s = this.sessions.get(sha(token))
    if (!s) return null
    if (s.expiresAt <= this.now()) {
      this.sessions.delete(sha(token))
      return null
    }
    return this.active(s.deviceId) ?? null
  }

  /* ---------- the list ---------- */

  list(): PairedDevice[] {
    this.load()
    return this.state.devices.filter((d) => !d.revokedAt).map((d) => ({ ...d }))
  }

  /** Revoke a device: its tokens stop working now, and its open streams are cut. */
  setLevel(deviceId: string, level: DeviceLevel): boolean {
    this.load()
    const d = this.active(deviceId)
    if (!d) return false
    if (level === 'full') delete d.level
    else d.level = level
    this.save()
    return true
  }

  revoke(deviceId: string): boolean {
    this.load()
    const d = this.active(deviceId)
    if (!d) return false
    d.revokedAt = this.now()
    for (const [h, s] of this.sessions) if (s.deviceId === deviceId) this.sessions.delete(h)
    this.save()
    this.onRevoke?.(deviceId)
    return true
  }
}

export function fingerprintOf(spkiBase64: string): string {
  return createHash('sha256').update(Buffer.from(spkiBase64, 'base64')).digest('base64url').slice(0, 16)
}

/**
 * The link a QR carries: `vara://pair?u=<address on the network>&c=<code>&f=<host fingerprint>[&t=<public link>]`.
 * `t` is where the paired phone can also reach the host from outside (a quick tunnel's address changes when it restarts).
 */
export function pairingLink(address: string, code: string, fingerprint: string, remote?: string): string {
  return `vara://pair?u=${encodeURIComponent(address)}&c=${code}&f=${fingerprint}${remote ? `&t=${encodeURIComponent(remote)}` : ''}`
}
