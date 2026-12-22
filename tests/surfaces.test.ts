import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseClientHeader, surfaceBlock, surfaceFacts, whereIs, PLACES } from '../src/core/surfaces.js'
import { otherChatAccess, otherChatsOff } from '../src/core/systeminfo.js'
import { buildSystemPrompt } from '../src/core/prompt.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'

describe('the client a person uses (x-vara-client)', () => {
  it('reads surface, version and language, and refuses anything else', () => {
    expect(parseClientHeader('android-app; v=0.8.2-beta.11; lang=ar')).toEqual({ surface: 'android-app', appVersion: '0.8.2-beta.11', lang: 'ar' })
    expect(parseClientHeader('pc-web; lang=en')).toEqual({ surface: 'pc-web', lang: 'en' })
    for (const bad of [undefined, '', 'admin', 'android-app;v=<script>', 'x'.repeat(300), ['pc-web']]) {
      const r = parseClientHeader(bad)
      if (r) expect(r.appVersion).toBeUndefined()
      else expect(r).toBeNull()
    }
    expect(parseClientHeader('owner; lang=ar')).toBeNull()
  })
})

describe('the agent never names a page the person does not have', () => {
  const app = { surface: 'android-app' as const, lang: 'ar' as const }
  it('in the phone app, other chats is a native agent-settings row, in Arabic, on both hosts', () => {
    for (const rt of ['android-linux', 'computer'] as const) {
      const at = whereIs('otherChats', app, rt)
      expect(at).toBe('الإعدادات ← حاسوبك (أو لينكس الهاتف) ← طريقة العمل ← المحادثات الأخرى')
      expect(at).not.toContain('ليست في التطبيق بعد')
    }
    // what the agent is told when reading other chats is off
    expect(otherChatsOff(app)).toContain('طريقة العمل ← المحادثات الأخرى')
    expect(otherChatAccess('off', { id: 'a1b2c3', config: { client: app } }, { id: 'zzz999' }, 'read')).toContain('طريقة العمل ← المحادثات الأخرى')
  })
  it('every place is native in the app now; no advanced web interface is ever named', () => {
    for (const p of PLACES) for (const rt of ['computer', 'android-linux'] as const) {
      const at = whereIs(p, { surface: 'android-app', lang: 'en' }, rt)
      expect(at).not.toContain('not in the app yet')
      expect(at).not.toContain('advanced')
    }
    expect(surfaceBlock({ surface: 'android-app', lang: 'en' }, 'android-linux')).not.toContain('advanced')
  })
  it('in the browser and the terminal, each one names its own place', () => {
    expect(whereIs('otherChats', { surface: 'pc-web' })).toBe('Settings → How it works → Read your other sessions')
    expect(whereIs('permissions', { surface: 'tui' })).toMatch(/^\/permissions/)
    for (const p of PLACES) for (const s of ['android-app', 'pc-web', 'tui', 'headless', 'gateway'] as const) expect(whereIs(p, { surface: s }).length).toBeGreaterThan(3)
  })
  it('skills and MCP servers are native in the app now, for the computer and phone Linux alike', () => {
    for (const rt of ['computer', 'android-linux'] as const) {
      expect(whereIs('skills', app, rt)).toBe('الإعدادات ← حاسوبك (أو لينكس الهاتف) ← المهارات')
      expect(whereIs('mcp', { surface: 'android-app', lang: 'en' }, rt)).toBe('Settings → your computer (or phone Linux) → Tools')
    }
  })
  it('the facts list the app screens and say where the agent runs', () => {
    const f = surfaceFacts(app, 'android-linux')
    expect(f['runsOn']).toMatch(/Linux of the VARA Android app/)
    expect((f['screens'] as string[]).join(' ')).toContain('لينكس على هذا الهاتف')
  })
})

describe('the system prompt carries the surface', () => {
  it('a session started from the phone app is told so, with its real screens; no "terminal" claim', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'vara-surf-'))
    const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'hi', cwd, auto: true }), DEFAULT_CONFIG)
    s.config.client = { surface: 'android-app', lang: 'ar' }
    for (const intent of ['chat', 'task'] as const) {
      const p = buildSystemPrompt(s, { intent })
      expect(p).toContain('# Where you are')
      expect(p).toContain('the VARA Android app')
      expect(p).toContain('Never invent a menu path')
      expect(p).not.toContain("working in the user's terminal")
      expect(p).not.toContain('running in a local terminal')
      expect(p).not.toContain('(Settings → How it works → Read your other sessions)')
    }
    expect(surfaceBlock(undefined)).toContain('assumed')
  })
})

describe('the server keeps the client on the session', () => {
  it('create stores x-vara-client; a message from another client switches it; a bad header changes nothing', async () => {
    const { McpHub } = await import('../src/mcp/hub.js')
    const { AccessStore } = await import('../src/server/access.js')
    const { VaraHost } = await import('../src/server/host.js')
    const { newOwnerToken, startServer } = await import('../src/server/http.js')
    const { loadSession } = await import('../src/core/store.js')
    class Quiet {
      id = 'openai' as const
      async *chat() {
        yield { type: 'done' as const, result: { content: 'ok', toolCalls: [] } }
      }
    }
    const dir = await mkdtemp(join(tmpdir(), 'vara-surfh-'))
    const work = await mkdtemp(join(tmpdir(), 'vara-surfw-'))
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    const token = newOwnerToken()
    const srv = await startServer({ host, ownerToken: token, port: 0 })
    const call = (path: string, body: unknown, client?: string) =>
      fetch(`http://127.0.0.1:${srv.port}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(client ? { 'x-vara-client': client } : {}) }, body: JSON.stringify(body) })
    try {
      const r = await call('/api/sessions', { message: 'hello' }, 'android-app; v=0.8.2; lang=ar')
      expect(r.status).toBe(200)
      const id = ((await r.json()) as { id: string }).id
      expect((await loadSession(id))?.config.client).toEqual({ surface: 'android-app', appVersion: '0.8.2', lang: 'ar' })
      await new Promise((res) => setTimeout(res, 200))
      expect((await call(`/api/sessions/${id}/messages`, { text: 'again' }, 'not-a-client')).status).toBe(200)
      await new Promise((res) => setTimeout(res, 200))
      expect((await loadSession(id))?.config.client?.surface).toBe('android-app')
      expect((await call(`/api/sessions/${id}/messages`, { text: 'from the browser' }, 'pc-web; lang=en')).status).toBe(200)
      await new Promise((res) => setTimeout(res, 300))
      expect((await loadSession(id))?.config.client).toEqual({ surface: 'pc-web', lang: 'en' })
    } finally {
      await host.closeAll()
      await srv.close()
    }
  })
})
