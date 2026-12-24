import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, parseFrameAncestors, startServer, type RunningServer } from '../src/server/http.js'
import { brandPage, browserOn, disabledFeatures, featureMap, hostLang, hostedHints } from '../src/server/features.js'

class Quiet implements Provider {
  id = 'openai' as const
  // eslint-disable-next-line require-yield
  async *chat(): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: { content: 'ok', toolCalls: [] } }
  }
}

describe('turning features off for a whole host (VARA_DISABLE)', () => {
  it('reads a comma list, ignores unknown names and case', () => {
    expect([...disabledFeatures({ VARA_DISABLE: ' Team, gateways ,nonsense,' })].sort()).toEqual(['gateways', 'team'])
    expect(disabledFeatures({}).size).toBe(0)
    expect(featureMap(new Set(['team']))).toEqual({ team: false, gateways: true, tunnel: true, desktop: true, browser: true, providers: true, mcp: true, connectors: true, folder: true, subagents: true, outside: true, goals: true, expert: true, workspaces: true, schedule: true })
  })

  describe('on a running host', () => {
    let dir: string
    let work: string
    let server: RunningServer
    let host: VaraHost
    const ownerToken = newOwnerToken()
    let base = ''

    beforeAll(async () => {
      dir = await mkdtemp(join(tmpdir(), 'vara-feat-'))
      work = await mkdtemp(join(tmpdir(), 'vara-featw-'))
      host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
      server = await startServer({ host, ownerToken, port: 0, disabled: new Set(['team', 'gateways']) })
      base = `http://127.0.0.1:${server.port}`
    })
    afterAll(async () => {
      await host.closeAll()
      await server.close()
      await rm(dir, { recursive: true, force: true })
      await rm(work, { recursive: true, force: true })
    })

    const call = async (path: string, init: RequestInit = {}, token: string | null = ownerToken) => {
      const res = await fetch(base + path, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...(init.headers as Record<string, string> | undefined) } })
      const text = await res.text()
      return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} }
    }

    it('tells the web interface which features are off', async () => {
      const me = await call('/api/me')
      expect(me.status).toBe(200)
      expect(me.body['features']).toEqual({ team: false, gateways: false, tunnel: true, desktop: true, browser: true, providers: true, mcp: true, connectors: true, folder: true, subagents: true, outside: true, goals: true, expert: true, workspaces: true, schedule: true })
    })

    it('names the project only to hosted (simple) interfaces', async () => {
      expect((await call('/api/me')).body['project']).toBeUndefined()
      const hosted = await startServer({ host, ownerToken, port: 0, disabled: new Set(['expert']) })
      try {
        const r = await fetch(`http://127.0.0.1:${hosted.port}/api/me`, { headers: { authorization: `Bearer ${ownerToken}` } })
        const p = ((await r.json()) as { project?: { name: string; version: string; repo: string } }).project
        expect(p?.name).toBe('VARA')
        expect(p?.repo).toMatch(/^https:\/\/github\.com\/[^/]+\/vara$/)
        expect(p?.version).toBeTruthy()
      } finally {
        await hosted.close()
      }
    })

    it('refuses everything that belongs to Team: invites, guests, the overview, redeeming an invite and sharing a session', async () => {
      for (const [path, init] of [
        ['/api/admin/overview', {}],
        ['/api/admin/invites', {}],
        ['/api/admin/invites', { method: 'POST', body: JSON.stringify({ preset: 'viewer' }) }],
        ['/api/admin/guests', {}],
      ] as Array<[string, RequestInit]>) {
        const r = await call(path, init)
        expect(r.status, path).toBe(403)
        expect(String(r.body['error'])).toMatch(/turned off/)
      }
      const join = await call('/api/join', { method: 'POST', body: JSON.stringify({ invite: 'whatever', name: 'x' }) }, null)
      expect(join.status).toBe(403)
      const created = await call('/api/sessions', { method: 'POST', body: JSON.stringify({ message: 'hi' }) })
      const id = (created.body['id'] ?? (created.body['session'] as { id?: string } | undefined)?.id) as string
      expect(id).toBeTruthy()
      const share = await call(`/api/sessions/${id}/share`, { method: 'POST', body: JSON.stringify({ shared: true }) })
      expect(share.status).toBe(403)
    })

    it('refuses the messaging gateways, and still serves everything else', async () => {
      expect((await call('/api/manage/gateways')).status).toBe(403)
      expect((await call('/api/sessions')).status).toBe(200)
      expect((await call('/api/health', {}, null)).status).toBe(200)
    })
  })

  it('a host for an operator-supplied model refuses provider writes, MCP, connectors and the folder, but keeps reading the providers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vara-feat3-'))
    const work = await mkdtemp(join(tmpdir(), 'vara-feat3w-'))
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    const token = newOwnerToken()
    // A stand-in manager: anything that reaches it answers 200, so a 403 can only come from the feature check in front.
    const manager = { route: async () => ({ ok: true as const, value: { reached: true } }) } as never
    const server = await startServer({ host, ownerToken: token, port: 0, manager, disabled: new Set(['providers', 'mcp', 'connectors', 'folder', 'schedule']) })
    const call = async (path: string, init: RequestInit = {}) => {
      const res = await fetch(`http://127.0.0.1:${server.port}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } })
      const text = await res.text()
      return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} }
    }
    try {
      expect((await call('/api/manage/providers')).status).toBe(200)
      for (const [path, init] of [
        ['/api/manage/providers', { method: 'POST', body: JSON.stringify({ id: 'x', kind: 'openai' }) }],
        ['/api/manage/mcp', {}],
        ['/api/manage/mcp', { method: 'POST', body: JSON.stringify({ name: 'x', command: 'echo' }) }],
        ['/api/manage/connectors', {}],
        ['/api/folder', { method: 'POST', body: JSON.stringify({ path: tmpdir() }) }],
        ['/api/folder/browse', {}],
        ['/api/manage/schedule', {}],
        ['/api/manage/schedule/jobs', { method: 'POST', body: JSON.stringify({ spec: 'every 1h', prompt: 'x' }) }],
      ] as Array<[string, RequestInit]>) {
        const r = await call(path, init)
        expect(r.status, `${init.method ?? 'GET'} ${path}`).toBe(403)
        expect(String(r.body['error'])).toMatch(/turned off/)
      }
      const me = await call('/api/me')
      expect(me.body['features']).toMatchObject({ providers: false, mcp: false, connectors: false, folder: false, team: true })
    } finally {
      await host.closeAll()
      await server.close()
      await rm(dir, { recursive: true, force: true })
      await rm(work, { recursive: true, force: true })
    }
  })

  it('the agent itself cannot add an MCP server once MCP is off', async () => {
    const { makeAdminPort } = await import('../src/core/selfmanage.js')
    const before = process.env['VARA_DISABLE']
    process.env['VARA_DISABLE'] = 'mcp'
    try {
      const port = makeAdminPort({ session: {} as never, config: () => DEFAULT_CONFIG, apply: async () => {} })
      await expect(port.mcp('add', 'x', 'echo hi')).rejects.toThrow(/turned off/)
    } finally {
      if (before === undefined) delete process.env['VARA_DISABLE']
      else process.env['VARA_DISABLE'] = before
    }
  })

  it('the agent itself cannot add or remove a connector once connectors are off', async () => {
    const { makeSystemPort } = await import('../src/core/systeminfo.js')
    const before = process.env['VARA_DISABLE']
    process.env['VARA_DISABLE'] = 'connectors'
    try {
      const port = makeSystemPort({ session: {} as never, config: () => DEFAULT_CONFIG, apply: async () => {} } as never)
      await expect(port.connector('add', 'github')).rejects.toThrow(/turned off/)
      await expect(port.connector('remove', 'github')).rejects.toThrow(/turned off/)
    } finally {
      if (before === undefined) delete process.env['VARA_DISABLE']
      else process.env['VARA_DISABLE'] = before
    }
  })

  it('suggests the host language (VARA_LANG) to the interface, and only en or ar', async () => {
    expect(hostLang({ VARA_LANG: ' AR ' })).toBe('ar')
    expect(hostLang({ VARA_LANG: 'fr' })).toBeUndefined()
    expect(hostLang({})).toBeUndefined()
    const dir = await mkdtemp(join(tmpdir(), 'vara-feat4-'))
    const work = await mkdtemp(join(tmpdir(), 'vara-feat4w-'))
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    const token = newOwnerToken()
    const server = await startServer({ host, ownerToken: token, port: 0, lang: 'ar' })
    try {
      const res = await fetch(`http://127.0.0.1:${server.port}/api/me`, { headers: { authorization: `Bearer ${token}` } })
      expect(((await res.json()) as { lang?: string }).lang).toBe('ar')
    } finally {
      await host.closeAll()
      await server.close()
      await rm(dir, { recursive: true, force: true })
      await rm(work, { recursive: true, force: true })
    }
  })

  it('refuses to be framed unless the operator names the panels allowed to (VARA_FRAME_ANCESTORS)', async () => {
    expect(parseFrameAncestors('https://panel.example.test, https://*.example.test/  http://evil.test * https://x.test/path \'self\'')).toEqual(['https://panel.example.test', 'https://*.example.test'])
    expect(parseFrameAncestors(undefined)).toEqual([])
    const dir = await mkdtemp(join(tmpdir(), 'vara-feat5-'))
    const work = await mkdtemp(join(tmpdir(), 'vara-feat5w-'))
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    const closed = await startServer({ host, ownerToken: newOwnerToken(), port: 0 })
    const open = await startServer({ host, ownerToken: newOwnerToken(), port: 0, frameAncestors: ['https://panel.example.test', 'http://evil.test'] })
    try {
      const a = await fetch(`http://127.0.0.1:${closed.port}/api/health`)
      expect(a.headers.get('x-frame-options')).toBe('DENY')
      expect(a.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
      // The interface's fonts are bundled as data: URIs; without font-src they fall back to default-src 'self' and never load.
      expect(a.headers.get('content-security-policy')).toContain("font-src 'self' data:")
      expect(a.headers.get('content-security-policy')).not.toMatch(/font-src[^;]*(https?:|\*)/)
      const b = await fetch(`http://127.0.0.1:${open.port}/api/health`)
      expect(b.headers.get('x-frame-options')).toBeNull()
      expect(b.headers.get('content-security-policy')).toContain('frame-ancestors https://panel.example.test;')
      expect(b.headers.get('content-security-policy')).not.toContain('evil')
    } finally {
      await host.closeAll()
      await closed.close()
      await open.close()
      await rm(dir, { recursive: true, force: true })
      await rm(work, { recursive: true, force: true })
    }
  })

  it('a host with nothing turned off still offers Team', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vara-feat2-'))
    const work = await mkdtemp(join(tmpdir(), 'vara-feat2w-'))
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    const token = newOwnerToken()
    const server = await startServer({ host, ownerToken: token, port: 0 })
    try {
      const res = await fetch(`http://127.0.0.1:${server.port}/api/admin/guests`, { headers: { authorization: `Bearer ${token}` } })
      expect(res.status).toBe(200)
    } finally {
      await host.closeAll()
      await server.close()
      await rm(dir, { recursive: true, force: true })
      await rm(work, { recursive: true, force: true })
    }
  })
})

describe('hosted page hints', () => {
  it('reads the brand, the operator and the subject, and ignores what it does not know', () => {
    expect(hostedHints({ VARA_BRAND: 'Acme Agent', VARA_OPERATOR: 'Acme', VARA_SUBJECT: 'bot', VARA_REMEMBER_DAYS: '30' })).toEqual({ brand: 'Acme Agent', operator: 'Acme', subject: 'bot', remember: 30 })
    expect(hostedHints({ VARA_SUBJECT: 'spaceship', VARA_SIGNIN_URL: 'javascript:alert(1)', VARA_REMEMBER_DAYS: '9999' })).toEqual({})
    expect(hostedHints({})).toEqual({})
  })

  it('puts them in the page only when something is set, escaped', () => {
    const html = '<html><head><title>VARA</title><link rel="icon" href="x" /></head></html>'
    expect(brandPage(html, {})).toBe(html)
    const out = brandPage(html, { operator: 'A"<b>' })
    expect(out).toContain('vara-host')
    expect(out).not.toContain('<b>')
  })
})

describe('the browser switch', () => {
  it('is on unless turned off; where an operator holds the settings, only when they turned it on', () => {
    const was = process.env['VARA_DISABLE']
    const on = (disable: string, browser?: boolean): boolean => ((process.env['VARA_DISABLE'] = disable), browserOn(browser === undefined ? {} : { browser, browserSet: true }))
    try {
      expect(browserOn({ browser: false }), 'written by an older version, chosen by nobody').toBe(true)
      expect([on(''), on('', false), on('expert'), on('expert', true), on('browser', true)]).toEqual([true, false, false, true, false])
    } finally {
      if (was === undefined) delete process.env['VARA_DISABLE']
      else process.env['VARA_DISABLE'] = was
    }
  })
})
