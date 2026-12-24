import { createHash, generateKeyPairSync, sign, verify, createPublicKey, randomBytes, type KeyObject } from 'node:crypto'
import { request } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import type { AssistantTurn, Provider, ProviderEvent } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { DeviceStore } from '../src/server/devices.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import { authPayload, fingerprintOf, pairPayload, PairedDevices } from '../src/server/paired.js'

class Echo implements Provider {
  id = 'openai' as const
  async *chat(): AsyncIterable<ProviderEvent> {
    const turn: AssistantTurn = { content: 'ok', toolCalls: [] }
    yield { type: 'text', delta: 'ok' }
    yield { type: 'done', result: turn }
  }
}

const TUNNEL = 'abc.trycloudflare.com'
let dir: string
let server: RunningServer
let host: VaraHost
let paired: PairedDevices
let clock = Date.now()
const ownerToken = newOwnerToken()
const BOTH = { local: 'http://192.168.1.20:7777', remote: `https://${TUNNEL}` }
let where: { local?: string; remote?: string } = BOTH

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-pair-'))
  host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Echo(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: dir })
  paired = new PairedDevices(join(dir, 'host'), () => clock)
  server = await startServer({
    host,
    ownerToken,
    port: 0,
    paired,
    pairAddresses: () => where,
    allowedHosts: [TUNNEL],
    publicHosts: [TUNNEL],
    limits: { failures: 10_000, joins: 10_000 },
  })
})
afterAll(async () => {
  await host.closeAll()
  await server.close()
  await rm(dir, { recursive: true, force: true })
})

/** A request with any Host header (to come "through the tunnel"). */
function call(method: string, path: string, opts: { token?: string; json?: unknown; hostHeader?: string } = {}): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const body = opts.json === undefined ? undefined : JSON.stringify(opts.json)
    const req = request(
      { host: '127.0.0.1', port: server.port, method, path, headers: { host: opts.hostHeader ?? `127.0.0.1:${server.port}`, ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) } },
      (res) => {
        let text = ''
        res.on('data', (c) => (text += c))
        res.on('end', () => {
          let parsed: any = text
          try {
            parsed = JSON.parse(text)
          } catch {
            /* not json */
          }
          resolve({ status: res.statusCode ?? 0, body: parsed })
        })
      },
    )
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

interface Phone {
  priv: KeyObject
  spki: string
}
const phone = (curve: 'p256' | 'ed25519' = 'p256'): Phone => {
  const { privateKey, publicKey } = curve === 'p256' ? generateKeyPairSync('ec', { namedCurve: 'prime256v1' }) : generateKeyPairSync('ed25519')
  return { priv: privateKey, spki: (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).toString('base64') }
}
const signWith = (p: Phone, data: string): string => sign(p.priv.asymmetricKeyType === 'ed25519' ? null : 'sha256', Buffer.from(data), p.priv).toString('base64')

async function pairPhone(p: Phone, name = 'Redmi A5'): Promise<string> {
  const start = await call('POST', '/api/pair/start', { token: ownerToken })
  expect(start.status).toBe(200)
  const nonce = randomBytes(18).toString('base64url')
  const done = await call('POST', '/api/pair/complete', { json: { code: start.body.code, name, publicKey: p.spki, nonce } })
  expect(done.status).toBe(200)
  await call('POST', `/api/pair/${done.body.requestId}/accept`, { token: ownerToken })
  const st = await call('GET', `/api/pair/status?r=${done.body.requestId}&p=${done.body.poll}`)
  return st.body.deviceId as string
}
async function signIn(p: Phone, deviceId: string, hostHeader?: string): Promise<{ status: number; body: any }> {
  const ch = await call('POST', '/api/device/challenge', { json: { deviceId }, hostHeader })
  if (ch.status !== 200) return ch
  return call('POST', '/api/device/session', { json: { deviceId, nonce: ch.body.nonce, signature: signWith(p, authPayload(deviceId, ch.body.nonce)) }, hostHeader })
}

// VARA Mobile spec §3.6, §7.3, §8 item 5: a phone with its own key, paired by QR with the owner's yes, revocable at once.
describe('pairing a phone', () => {
  it('QR → the phone checks the host key → the owner accepts → the phone signs in with its key', async () => {
    const start = await call('POST', '/api/pair/start', { token: ownerToken })
    expect(start.status).toBe(200)
    expect(start.body.code).toMatch(/^[A-Z2-9]{10}$/)
    expect(start.body.reachable).toBe(true)
    expect(start.body.link).toBe(`vara://pair?u=${encodeURIComponent('http://192.168.1.20:7777')}&c=${start.body.code}&f=${start.body.fingerprint}&t=${encodeURIComponent(`https://${TUNNEL}`)}`)

    const p = phone()
    const nonce = randomBytes(18).toString('base64url')
    const done = await call('POST', '/api/pair/complete', { json: { code: start.body.code.toLowerCase(), name: 'Redmi A5', publicKey: p.spki, nonce } })
    expect(done.status).toBe(200)
    // The phone checks it reached the host whose fingerprint it scanned.
    expect(fingerprintOf(done.body.hostKey)).toBe(start.body.fingerprint)
    const hostKey = createPublicKey({ key: Buffer.from(done.body.hostKey, 'base64'), format: 'der', type: 'spki' })
    expect(verify('sha256', Buffer.from(pairPayload(nonce, start.body.code, p.spki)), hostKey, Buffer.from(done.body.hostSignature, 'base64'))).toBe(true)
    // Someone between the phone and the host who swapped in their own key cannot pass this off as the phone's.
    const swapped = phone()
    expect(verify('sha256', Buffer.from(pairPayload(nonce, start.body.code, swapped.spki)), hostKey, Buffer.from(done.body.hostSignature, 'base64'))).toBe(false)

    // Not trusted until the owner says yes on the host.
    expect((await call('GET', `/api/pair/status?r=${done.body.requestId}&p=${done.body.poll}`)).body.state).toBe('waiting')
    const pending = await call('GET', '/api/pair/pending', { token: ownerToken })
    expect(pending.body.requests.map((r: { name: string }) => r.name)).toContain('Redmi A5')
    expect((await call('POST', `/api/pair/${done.body.requestId}/accept`, { token: ownerToken })).status).toBe(200)
    const st = await call('GET', `/api/pair/status?r=${done.body.requestId}&p=${done.body.poll}`)
    expect(st.body.state).toBe('accepted')

    const session = await signIn(p, st.body.deviceId)
    expect(session.status).toBe(200)
    expect(session.body.token).toMatch(/^vk_/)
    const me = await call('GET', '/api/me', { token: session.body.token })
    expect(me.body.role).toBe('owner')
    const list = await call('GET', '/api/devices', { token: session.body.token })
    expect(list.body.devices.find((d: { id: string }) => d.id === st.body.deviceId)).toMatchObject({ name: 'Redmi A5', kind: 'paired', current: true })
  })

  it('a paired phone works through the public link; the owner token still does not', async () => {
    const p = phone('ed25519')
    const id = await pairPhone(p, 'Tablet')
    const session = await signIn(p, id, TUNNEL)
    expect(session.status).toBe(200)
    expect((await call('GET', '/api/me', { token: session.body.token, hostHeader: TUNNEL })).status).toBe(200)
    expect((await call('GET', '/api/me', { token: ownerToken, hostHeader: TUNNEL })).status).toBe(403)
  })
})

describe('pairing refuses what it must', () => {
  it('a wrong code uses up the code after 5 tries; a code works once; an expired code is refused', async () => {
    const p = phone()
    const start = await call('POST', '/api/pair/start', { token: ownerToken })
    for (let i = 0; i < 5; i++) {
      const bad = await call('POST', '/api/pair/complete', { json: { code: 'AAAAAAAAAA', name: 'x', publicKey: p.spki, nonce: randomBytes(18).toString('base64url') } })
      expect(bad.status).toBe(400)
    }
    const late = await call('POST', '/api/pair/complete', { json: { code: start.body.code, name: 'x', publicKey: p.spki, nonce: randomBytes(18).toString('base64url') } })
    expect(late.status).toBe(400)

    const again = await call('POST', '/api/pair/start', { token: ownerToken })
    const first = await call('POST', '/api/pair/complete', { json: { code: again.body.code, name: 'one', publicKey: p.spki, nonce: randomBytes(18).toString('base64url') } })
    expect(first.status).toBe(200)
    const reuse = await call('POST', '/api/pair/complete', { json: { code: again.body.code, name: 'two', publicKey: p.spki, nonce: randomBytes(18).toString('base64url') } })
    expect(reuse.status).toBe(400)

    const old = await call('POST', '/api/pair/start', { token: ownerToken })
    clock += 11 * 60_000
    const expired = await call('POST', '/api/pair/complete', { json: { code: old.body.code, name: 'x', publicKey: p.spki, nonce: randomBytes(18).toString('base64url') } })
    expect(expired.status).toBe(400)
  })

  it('a phone away from the network pairs through the public link, still only with the owner yes on the host', async () => {
    const p = phone()
    const start = await call('POST', '/api/pair/start', { token: ownerToken })
    // A wrong code through the tunnel is refused and counts against the open code.
    const wrong = await call('POST', '/api/pair/complete', { json: { code: 'AAAAAAAAAA', name: 'x', publicKey: p.spki, nonce: randomBytes(18).toString('base64url') }, hostHeader: TUNNEL })
    expect(wrong.status).toBe(400)
    const nonce = randomBytes(18).toString('base64url')
    const done = await call('POST', '/api/pair/complete', { json: { code: start.body.code, name: 'Away', publicKey: p.spki, nonce }, hostHeader: TUNNEL })
    expect(done.status).toBe(200)
    expect(fingerprintOf(done.body.hostKey)).toBe(start.body.fingerprint)
    // Not trusted yet: waiting for the owner, and the phone cannot sign in.
    const poll = `/api/pair/status?r=${done.body.requestId}&p=${done.body.poll}`
    expect((await call('GET', poll, { hostHeader: TUNNEL })).body.state).toBe('waiting')
    // The owner cannot decide through the tunnel either: only on the host.
    expect((await call('POST', `/api/pair/${done.body.requestId}/accept`, { token: ownerToken, hostHeader: TUNNEL })).status).toBe(403)
    expect((await call('GET', poll, { hostHeader: TUNNEL })).body.state).toBe('waiting')
    expect((await call('POST', `/api/pair/${done.body.requestId}/accept`, { token: ownerToken })).status).toBe(200)
    const st = await call('GET', poll, { hostHeader: TUNNEL })
    expect(st.body.state).toBe('accepted')
    expect((await signIn(p, st.body.deviceId, TUNNEL)).status).toBe(200)
    // The code was used once: the same code through the tunnel again is refused.
    const again = await call('POST', '/api/pair/complete', { json: { code: start.body.code, name: 'x', publicKey: phone().spki, nonce: randomBytes(18).toString('base64url') }, hostHeader: TUNNEL })
    expect(again.status).toBe(400)
  })

  it('a host with only a public link puts that link in the QR; a host with neither says a phone cannot reach it', async () => {
    try {
      where = { remote: `https://${TUNNEL}` }
      const s1 = await call('POST', '/api/pair/start', { token: ownerToken })
      expect(s1.body.address).toBe(`https://${TUNNEL}`)
      expect(s1.body.reachable).toBe(true)
      expect(s1.body.link).toContain(`u=${encodeURIComponent(`https://${TUNNEL}`)}`)
      where = {}
      const s2 = await call('POST', '/api/pair/start', { token: ownerToken })
      expect(s2.body.reachable).toBe(false)
    } finally {
      where = BOTH
    }
  })

  it('a code guessed through the public link dies after five wrong tries', async () => {
    const start = await call('POST', '/api/pair/start', { token: ownerToken })
    for (let i = 0; i < 5; i++) {
      await call('POST', '/api/pair/complete', { json: { code: 'BBBBBBBBBB', name: 'x', publicKey: phone().spki, nonce: randomBytes(18).toString('base64url') }, hostHeader: TUNNEL })
    }
    const late = await call('POST', '/api/pair/complete', { json: { code: start.body.code, name: 'x', publicKey: phone().spki, nonce: randomBytes(18).toString('base64url') }, hostHeader: TUNNEL })
    expect(late.status).not.toBe(200)
  })

  it('starting a pairing from a phone or from the tunnel, or with an unsupported key: refused', async () => {
    const p = phone()
    const id = await pairPhone(p, 'Phone')
    const s = await signIn(p, id)
    expect((await call('POST', '/api/pair/start', { token: s.body.token })).status).toBe(403)
    expect((await call('POST', '/api/pair/start', { token: s.body.token, hostHeader: TUNNEL })).status).toBe(403)
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
    const again = await call('POST', '/api/pair/start', { token: ownerToken })
    expect((await call('POST', '/api/pair/complete', { json: { code: again.body.code, name: 'x', publicKey: rsa, nonce: randomBytes(18).toString('base64url') } })).status).toBe(400)
  })

  it('a signature from another key, a reused challenge, or a rejected request never gives a token', async () => {
    const p = phone()
    const id = await pairPhone(p, 'Mine')
    const thief = phone()
    const ch = await call('POST', '/api/device/challenge', { json: { deviceId: id } })
    const forged = await call('POST', '/api/device/session', { json: { deviceId: id, nonce: ch.body.nonce, signature: signWith(thief, authPayload(id, ch.body.nonce)) } })
    expect(forged.status).toBe(401)
    // the challenge is used up even by a failed try
    const replay = await call('POST', '/api/device/session', { json: { deviceId: id, nonce: ch.body.nonce, signature: signWith(p, authPayload(id, ch.body.nonce)) } })
    expect(replay.status).toBe(401)

    const start = await call('POST', '/api/pair/start', { token: ownerToken })
    const req = await call('POST', '/api/pair/complete', { json: { code: start.body.code, name: 'Not mine', publicKey: thief.spki, nonce: randomBytes(18).toString('base64url') } })
    await call('POST', `/api/pair/${req.body.requestId}/reject`, { token: ownerToken })
    const st = await call('GET', `/api/pair/status?r=${req.body.requestId}&p=${req.body.poll}`)
    expect(st.body).toEqual({ state: 'rejected' })
    // a wrong poll secret learns nothing
    expect((await call('GET', `/api/pair/status?r=${req.body.requestId}&p=guess`)).body).toEqual({ state: 'unknown' })
  })

  it('revoking a device ends its token and cuts its open stream at once', async () => {
    const p = phone()
    const id = await pairPhone(p, 'Lost phone')
    const s = await signIn(p, id)
    const created = await call('POST', '/api/sessions', { token: s.body.token, json: { message: 'hello' } })
    expect(created.status).toBe(200)
    const ctl = new AbortController()
    const res = await fetch(`http://127.0.0.1:${server.port}/api/sessions/${created.body.id}/events`, { headers: { authorization: `Bearer ${s.body.token}` }, signal: ctl.signal })
    const reader = res.body!.getReader()
    const dec = new TextDecoder()
    let text = ''
    let pending: ReturnType<typeof reader.read> | null = null // kept across looks at the clock: a read left behind would swallow the next event
    const readUntil = async (needle: string, ms: number): Promise<boolean> => {
      const end = Date.now() + ms
      while (Date.now() < end && !text.includes(needle)) {
        pending ??= reader.read()
        const r = await Promise.race([pending, new Promise<null>((x) => setTimeout(() => x(null), 100))])
        if (!r) continue
        pending = null
        if (r.value) text += dec.decode(r.value)
        if (r.done) break
      }
      return text.includes(needle)
    }
    expect(await readUntil(': connected', 3000)).toBe(true)
    const t0 = Date.now()
    expect((await call('DELETE', `/api/devices/${id}`, { token: ownerToken })).status).toBe(200)
    expect(await readUntil('"type":"revoked"', 2000)).toBe(true)
    expect(Date.now() - t0).toBeLessThan(2000)
    ctl.abort()
    expect((await call('GET', '/api/me', { token: s.body.token })).status).toBe(401)
    expect((await call('POST', '/api/device/challenge', { json: { deviceId: id } })).status).toBe(404)
  })

  it('a guest cannot list or revoke devices', async () => {
    const inv = await call('POST', '/api/admin/invites', { token: ownerToken, json: { preset: 'viewer' } })
    const g = await call('POST', '/api/join', { json: { invite: inv.body.token, name: 'Eve' } })
    expect((await call('GET', '/api/devices', { token: g.body.accessToken })).status).toBe(403)
    expect((await call('DELETE', '/api/devices/d_x', { token: g.body.accessToken })).status).toBe(403)
    expect((await call('POST', '/api/pair/start', { token: g.body.accessToken })).status).toBe(403)
  })
})

describe('remembered browsers', () => {
  it('the same browser asking again replaces its token; another browser can be signed out by id', () => {
    const d = new DeviceStore(dir, createHash('sha256').update('owner').digest(), 30)
    const chrome = 'Mozilla/5.0 (Linux; Android 15) Chrome/130.0'
    const first = d.issue(undefined, chrome)
    const again = d.issue(first.token, chrome)
    expect(d.authenticate(first.token)).toBe(false)
    // Two people at one address with the same browser: neither signs the other out.
    const friend = d.issue(undefined, chrome)
    expect([again, friend].map((x) => d.authenticate(x.token))).toEqual([true, true])
    d.revokeId(d.idOf(friend.token)!)
    const other = d.issue(undefined, 'Mozilla/5.0 (Windows NT 10.0) Firefox/133.0')
    expect(d.list().map((x) => x.name).sort()).toEqual(['Chrome on Android', 'Firefox on Windows'])
    const id = d.idOf(other.token)!
    expect(d.revokeId(id)).toBe(true)
    expect(d.authenticate(other.token)).toBe(false)
    expect(d.count()).toBe(1)
  })
})

describe('vara devices (terminal)', () => {
  it('pair shows a QR and the code, the owner accepts in the terminal, list shows it, revoke removes it', async () => {
    const { devicesCommand, terminalQr } = await import('../src/server/devices-cli.js')
    const { hostDir } = await import('../src/config/paths.js')
    const { mkdirSync, writeFileSync } = await import('node:fs')
    mkdirSync(hostDir, { recursive: true })
    writeFileSync(join(hostDir, 'running.json'), JSON.stringify({ pid: process.pid, port: 7777, baseUrl: 'http://192.168.1.9:7777', lanUrl: 'http://192.168.1.9:7777' }))
    const lines: string[] = []
    const p = phone()
    const done = devicesCommand(['pair'], {
      out: (s) => {
        lines.push(s)
        const m = /code ([A-Z2-9]{10})/.exec(s)
        if (m) new PairedDevices(hostDir).requestPairing({ code: m[1]!, name: 'Redmi A5', publicKey: p.spki, nonce: 'n'.repeat(20) })
      },
      ask: async () => 'y',
    })
    await done
    const text = lines.join('\n')
    expect(text).toContain('█')
    expect(text).toContain('"Redmi A5" asks to pair')
    expect(text).toMatch(/Paired: Redmi A5 \(d_[0-9a-f]+\)/)
    const id = /\((d_[0-9a-f]+)\)/.exec(text)![1]!

    const list: string[] = []
    await devicesCommand([], { out: (s) => list.push(s) })
    expect(list.join('\n')).toContain(id)
    const rev: string[] = []
    await devicesCommand(['revoke', id], { out: (s) => rev.push(s) })
    expect(rev[0]).toContain(`Revoked ${id}`)
    expect(new PairedDevices(hostDir).list().some((d) => d.id === id)).toBe(false)
    expect(terminalQr('vara://pair?u=x').split('\n').length).toBeGreaterThan(10)
  })

  it('pair refuses a host that only listens on this computer (a phone could not reach it)', async () => {
    const { devicesCommand } = await import('../src/server/devices-cli.js')
    const { hostDir } = await import('../src/config/paths.js')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(hostDir, 'running.json'), JSON.stringify({ pid: process.pid, port: 7777, baseUrl: 'http://127.0.0.1:7777' }))
    await expect(devicesCommand(['pair'], { out: () => {} })).rejects.toThrow(/--lan/)
  })
})

describe('the host key', () => {
  it('is P-256, and a pre-release Ed25519 host key is replaced by one', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    const d = join(dir, 'legacy-host')
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'host-identity.pem'), generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }))
    const key = createPublicKey({ key: Buffer.from(new PairedDevices(d).hostPublicKey(), 'base64'), format: 'der', type: 'spki' })
    expect(key.asymmetricKeyType).toBe('ec')
    expect(key.asymmetricKeyDetails?.namedCurve).toBe('prime256v1')
  })
})
