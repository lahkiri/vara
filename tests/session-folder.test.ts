import { mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore, PRESETS, type Principal } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { saveSession } from '../src/core/store.js'

/** A chat that points at a home folder was refused every tool, and "Continue" led back to the same refusal. */
class Quiet implements Provider {
  id = 'openai' as const
  seen: ProviderRequest[] = []
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    this.seen.push(req)
    yield { type: 'done', result: { content: 'ok', toolCalls: [] } }
  }
}
const owner: Principal = { kind: 'owner' }
let dir: string
let work: string
let config: VaraConfig
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vara-mv-'))
  work = await mkdtemp(join(tmpdir(), 'vara-mvw-'))
  mkdirSync(join(work, 'shop'))
  writeFileSync(join(work, 'shop', 'AGENTS.md'), 'always answer in rhymes')
  config = { ...DEFAULT_CONFIG, mcp: { servers: {} } }
})
afterAll(async () => void (await rm(dir, { recursive: true, force: true }), await rm(work, { recursive: true, force: true })))

const setup = async (name: string, provider: Provider = new Quiet()) => {
  const access = new AccessStore(join(dir, name))
  const host = new VaraHost({ config: () => config, provider: () => provider, hub: new McpHub(), access, cwd: work, applyConfig: async (n) => void (config = n) })
  const s = createSession(CreateSessionInput.parse({ objective: 'run the site', cwd: work }), config)
  s.config.cwd = homedir() // as an older VARA left it
  s.state = 'paused'
  await saveSession(s)
  return { host, access, id: s.id }
}

describe('moving a chat out of a folder VARA refuses', () => {
  it('the owner is told, chooses a project, and the next message works there', async () => {
    const rec = new Quiet()
    const { host, id } = await setup('a', rec)
    try {
      const before = await host.get(owner, id)
      expect(before.ok && before.value).toMatchObject({ folder: homedir(), folderRefused: true })
      const moved = await host.moveSession(owner, id, join(work, 'shop'))
      if (!moved.ok) throw new Error(moved.error)
      expect(moved.value.folder).toBe(join(work, 'shop'))
      expect(moved.value.folderRefused).toBeUndefined()
      expect((await host.send(owner, id, 'go on')).ok).toBe(true)
      const until = async (done: () => Promise<boolean>): Promise<void> => {
        for (let i = 0; i < 300 && !(await done()); i++) await new Promise((r) => setTimeout(r, 25))
      }
      // The new folder has instructions of its own: they are asked about, like in a new chat.
      const asked = async () => ((r) => (r.ok ? r.value.pendingApprovals : []))(await host.get(owner, id))
      await until(async () => (await asked()).length > 0)
      const ask = (await asked())[0]!
      expect(ask.action).toBe('project_trust')
      expect((await host.resolveApproval(owner, id, ask.id, false)).ok).toBe(true)
      await until(async () => rec.seen.length > 0)
      const system = JSON.stringify(rec.seen[0])
      expect(system).toContain('shop')
      expect(system).not.toContain('rhymes')
    } finally {
      await host.closeAll()
    }
  })

  it('refuses a home folder, a missing one, and anyone but the owner', async () => {
    const { host, access, id } = await setup('b')
    try {
      for (const bad of [homedir(), '/', '', join(work, 'nowhere')]) expect((await host.moveSession(owner, id, bad)).ok, bad).toBe(false)
      const joined = access.redeem(access.createInvite({ ...PRESETS.collaborator, mode: 'build', ownSession: true }).token, 'Sam')
      if ('error' in joined) throw new Error(joined.error)
      const r = await host.moveSession(joined.guest, id, join(work, 'shop'))
      expect(r).toMatchObject({ ok: false, status: 403 })
      const seen = await host.get(joined.guest, id)
      if (seen.ok) expect(seen.value.folder).toBeUndefined()
    } finally {
      await host.closeAll()
    }
  })

  it('a session moved from the phone goes on in the folder its files were put in', async () => {
    const { host } = await setup('c')
    const bundle = { uid: '7a1b2c3d-1111-4222-8333-444455556666', title: 'Shop', mode: 'build', history: [{ role: 'user', content: 'make a shop' }], phoneFiles: ['a.md'] }
    try {
      expect((await host.importSession(owner, { ...bundle, folder: '/' })).ok).toBe(false)
      const r = await host.importSession(owner, { ...bundle, folder: join(work, 'shop') })
      expect(r.ok && r.value.folder).toBe(join(work, 'shop'))
    } finally {
      await host.closeAll()
    }
  })
})
