import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer, type RunningServer } from '../src/server/http.js'
import { isPrivateIp, lanAddresses, Reach, roomAddresses, type ReachWiring } from '../src/server/reach.js'
import type { ShareInfo } from '../src/server/share.js'

class Idle implements Provider {
  id = 'openai' as const
  async *chat(): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: { content: 'ok', toolCalls: [] } }
  }
}

const v4 = (address: string, internal = false) => ({ address, netmask: '255.255.255.0', family: 'IPv4' as const, mac: '00:00:00:00:00:00', internal, cidr: null })

/** A public link that opens when told to, without a tunnel. */
function fakeSharing() {
  let info: ShareInfo | undefined
  const s = {
    asked: [] as number[],
    release: () => undefined as void,
    fail: null as string | null,
    current: () => info,
    connected: () => !!info,
    async start(_want: string, o: { minutes?: number } = {}) {
      s.asked.push(o.minutes ?? 0)
      await new Promise<void>((r) => (s.release = r))
      if (s.fail) throw new Error(s.fail)
      return (info = { url: 'https://abc.trycloudflare.com', host: 'abc.trycloudflare.com', provider: 'cloudflared', expiresAt: new Date(Date.now() + (o.minutes ?? 0) * 60_000).toISOString(), reached: true })
    },
    async stop() {
      info = undefined
    },
    extend: (_m: number) => info,
  }
  return s
}

describe('which of the machine\'s addresses others can use', () => {
  const windows = { 'vEthernet (WSL)': [v4('172.28.0.1')], 'VirtualBox Host-Only Network': [v4('192.168.56.1')], 'Wi-Fi': [v4('192.168.1.7')], 'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)] }
  it('a real network comes before the ones virtual machines and containers make', () => {
    expect(lanAddresses(windows)[0]).toBe('192.168.1.7')
    expect(roomAddresses(windows)).toEqual(['192.168.1.7'])
  })
  it('a server with only a public address is not "on a network" with anyone', () => {
    expect(roomAddresses({ eth0: [v4('203.0.113.9')], docker0: [v4('172.17.0.1')] })).toEqual([])
    expect(isPrivateIp('10.0.0.999')).toBe(false)
    expect(isPrivateIp('192.168.1.7.evil.example')).toBe(false)
  })
})

describe('opening a way in while the host runs', () => {
  const make = (over: Partial<ReachWiring> = {}) => {
    const sharing = fakeSharing()
    const heard: string[] = []
    const r = new Reach({ sharing, port: 7777, listen: async (a) => void heard.push(`+${a}`), unlisten: async () => void heard.push('-'), addresses: () => ['192.168.1.7'], ...over })
    return { r, sharing, heard }
  }

  it('the network: opened once, moved with the machine, closed', async () => {
    const { r, heard } = make()
    expect(r.base()).toBeUndefined()
    expect(await r.openLan()).toMatchObject({ ok: true, value: { lan: { state: 'on', url: 'http://192.168.1.7:7777' } } })
    await r.openLan()
    expect(heard).toEqual(['+192.168.1.7'])
    await r.openLan('10.0.0.4')
    expect(heard).toEqual(['+192.168.1.7', '-', '+10.0.0.4'])
    expect(r.base('lan')).toBe('http://10.0.0.4:7777')
    await r.closeLan()
    expect(r.base()).toBeUndefined()
  })

  it('refuses an address that is not on a private network, and says when there is no network', async () => {
    expect(await make().r.openLan('8.8.8.8')).toMatchObject({ ok: false, status: 400 })
    expect(await make().r.openLan('example.com')).toMatchObject({ ok: false, status: 400 })
    expect(await make({ addresses: () => [] }).r.openLan()).toMatchObject({ ok: false, code: 'no_network' })
    expect(await make({ listen: async () => Promise.reject(new Error('EADDRNOTAVAIL')) }).r.openLan()).toMatchObject({ ok: false, code: 'no_network' })
  })

  it('the temporary link: opening, then on; a failure says why; closed while it opens, it stays closed', async () => {
    const { r, sharing } = make()
    expect(r.openPublic(90)).toMatchObject({ ok: true, value: { public: { state: 'opening' } } })
    r.openPublic(90)
    await vi.waitFor(() => expect(sharing.asked).toEqual([90]))
    expect(r.base('public')).toBeUndefined()
    sharing.release()
    await vi.waitFor(() => expect(r.status().public).toMatchObject({ state: 'on', url: 'https://abc.trycloudflare.com', checked: true }))
    expect(r.base()).toBe('https://abc.trycloudflare.com')
    await r.closePublic()
    expect(r.status().public.state).toBe('off')

    sharing.fail = 'no tunnel tool found. Install one of: …'
    r.openPublic(90)
    await vi.waitFor(() => expect(sharing.asked).toHaveLength(2))
    sharing.release()
    await vi.waitFor(() => expect(r.status().public).toMatchObject({ state: 'failed', code: 'program_missing' }))

    sharing.fail = null
    r.openPublic(90)
    await vi.waitFor(() => expect(sharing.asked).toHaveLength(3))
    await r.closePublic()
    expect(r.status().public.state).toBe('off')
    sharing.release()
    await new Promise((d) => setTimeout(d, 5))
    expect(r.status().public.state).toBe('off')
    expect(sharing.current()).toBeUndefined()
  })

  it('fetches the program a good link needs first, says how far it is, and stops fetching when it is closed', async () => {
    let missing = 40
    let go = (): void => undefined
    let stopped = false
    const { r, sharing } = make({
      missingMb: () => missing,
      prepare: async (o) => {
        o.onProgress(10, 38)
        o.signal.addEventListener('abort', () => ((stopped = true), go()))
        await new Promise<void>((d) => (go = d))
      },
    })
    expect(r.status().public).toEqual({ state: 'off', needsMb: 40 })
    r.openPublic(60)
    await vi.waitFor(() => expect(r.status().public).toEqual({ state: 'opening', download: { done: 10, total: 38 } }))
    await r.closePublic()
    expect(stopped).toBe(true)
    await new Promise((d) => setTimeout(d, 5))
    expect(sharing.asked).toEqual([])
    missing = 0
    expect(r.status().public).toEqual({ state: 'off' })
  })

  it('what the host was started with is used as it is and cannot be closed from here', async () => {
    const { r, heard, sharing } = make({ fixedLan: 'http://192.168.1.7:7777', fixedPublic: 'https://vara.example' })
    await r.openLan()
    r.openPublic(60)
    await r.closeLan()
    expect(heard).toEqual([])
    expect(sharing.asked).toEqual([])
    expect(r.status()).toEqual({ lan: { state: 'on', url: 'http://192.168.1.7:7777', fixed: true }, public: { state: 'on', url: 'https://vara.example', fixed: true } })
    expect(make({ noTunnel: true }).r.openPublic(60)).toMatchObject({ ok: false, status: 403, code: 'off_here' })
  })
})

describe('an invite from the Team screen, over HTTP', () => {
  const closing: Array<() => Promise<void>> = []
  afterEach(async () => {
    for (const f of closing.splice(0)) await f()
  })
  const start = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vara-reach-'))
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Idle(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: dir })
    const token = newOwnerToken()
    const sharing = fakeSharing()
    let reach: Reach | undefined
    const server: RunningServer = await startServer({ host, ownerToken: token, port: 0, reach: () => reach, publicUrl: () => reach?.base() })
    reach = new Reach({ sharing, port: server.port, listen: (a) => server.listen(a), unlisten: () => server.unlisten() })
    closing.push(async () => {
      await host.closeAll()
      await server.close()
      await rm(dir, { recursive: true, force: true })
    })
    const call = async (method: string, path: string, body?: unknown, auth = token, base = `http://127.0.0.1:${server.port}`) => {
      const r = await fetch(base + path, { method, headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, body: (await r.json()) as Record<string, any> }
    }
    return { call, sharing, port: server.port }
  }
  const invite = { preset: 'collaborator', label: '', ttlMinutes: 1440, maxUses: 1, grant: {} }

  it('opens the network, and a guest on that address joins with the link', async (ctx) => {
    const ip = lanAddresses().find(isPrivateIp)
    if (!ip) return ctx.skip()
    const { call, port } = await start()
    // Before: only this machine is served, and the wish for a network link is refused instead of answered with 127.0.0.1.
    await expect(fetch(`http://${ip}:${port}/api/health`)).rejects.toThrow()
    expect(await call('POST', '/api/admin/invites', { ...invite, via: 'lan' })).toMatchObject({ status: 409, body: { code: 'no_network' } })

    expect(await call('POST', '/api/admin/reach', { where: 'lan', address: ip })).toMatchObject({ status: 200, body: { lan: { state: 'on', url: `http://${ip}:${port}` } } })
    const made = await call('POST', '/api/admin/invites', { ...invite, via: 'lan' })
    expect(made.body.link).toBe(`http://${ip}:${port}/join/${made.body.token}`)
    const at = `http://${ip}:${port}`
    expect((await call('POST', '/api/join/check', { invite: made.body.token }, '', at)).status).toBe(200)
    const joined = await call('POST', '/api/join', { invite: made.body.token, name: 'مالك' }, '', at)
    expect(joined).toMatchObject({ status: 200, body: { guest: { name: 'مالك' } } })
    expect((await call('GET', '/api/me', undefined, joined.body.accessToken, at)).body.role).toBe('guest')

    await call('DELETE', '/api/admin/reach/lan')
    await expect(fetch(`${at}/api/health`)).rejects.toThrow()
  })

  it('says why an invite does not work, with a kind the page has words for, before a name is typed', async () => {
    const a = await start()
    const b = await start()
    const made = (await a.call('POST', '/api/admin/invites', invite)).body
    // The link of another VARA: what a guest who runs VARA too gets from a link that says 127.0.0.1.
    expect(await b.call('POST', '/api/join/check', { invite: made.token }, '')).toMatchObject({ status: 400, body: { code: 'invite_unknown' } })
    expect(await a.call('POST', '/api/join/check', { invite: made.token }, '')).toMatchObject({ status: 200 })
    expect((await a.call('POST', '/api/join', { invite: made.token, name: 'x' }, '')).status).toBe(200)
    expect(await a.call('POST', '/api/join/check', { invite: made.token }, '')).toMatchObject({ status: 400, body: { code: 'invite_used' } })
    expect(await a.call('POST', '/api/join', { invite: made.token, name: 'x' }, '')).toMatchObject({ status: 400, body: { code: 'invite_used' } })
  })

  it('the page is sent compressed to a browser that can read it', async () => {
    const { port } = await start()
    const page = await (await fetch(`http://127.0.0.1:${port}/`)).text()
    const name = /src="([^"]+app[^"]*\.js)"/.exec(page)?.[1]
    if (!name) return
    const raw = await fetch(`http://127.0.0.1:${port}${name}`, { headers: { 'accept-encoding': 'identity' } })
    const zip = await fetch(`http://127.0.0.1:${port}${name}`, { headers: { 'accept-encoding': 'gzip' } })
    expect(raw.headers.get('content-encoding')).toBeNull()
    expect(zip.headers.get('content-encoding')).toBe('gzip')
    expect(Number(zip.headers.get('content-length'))).toBeLessThan(Number(raw.headers.get('content-length')) / 2)
    expect(await zip.text()).toBe(await raw.text())
  })

  it('an invite on the temporary link ends with the link, and only the owner opens one', async () => {
    const { call, sharing } = await start()
    const guest = (await call('POST', '/api/join', { invite: (await call('POST', '/api/admin/invites', invite)).body.token, name: 'g' }, '')).body.accessToken
    expect((await call('POST', '/api/admin/reach', { where: 'public', minutes: 60 }, guest)).status).toBe(403)
    expect((await call('POST', '/api/admin/reach', { where: 'everywhere' })).status).toBe(400)
    expect((await call('POST', '/api/admin/reach', { where: 'public', minutes: 60 * 24 * 30 })).body.public.state).toBe('opening')
    expect((await call('POST', '/api/admin/invites', { ...invite, via: 'public' })).body.code).toBe('no_link')
    await vi.waitFor(() => expect(sharing.asked).toEqual([24 * 60]))
    sharing.release()
    await vi.waitFor(async () => expect((await call('GET', '/api/admin/reach')).body.public.state).toBe('on'))
    const made = (await call('POST', '/api/admin/invites', { ...invite, ttlMinutes: 60 * 24 * 7, via: 'public' })).body
    expect(made.link).toMatch(/^https:\/\/abc\.trycloudflare\.com\/join\//)
    expect(Date.parse(made.expiresAt)).toBeLessThanOrEqual(Date.now() + 24 * 60 * 60_000)
  })
})
