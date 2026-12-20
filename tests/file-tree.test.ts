import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { inside, listDir, rawFile, readText, searchTree } from '../src/server/file-tree.js'

async function folder(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'vara-tree-'))
  await mkdir(join(root, 'src/ui'), { recursive: true })
  await writeFile(join(root, 'src/ui/App.tsx'), 'export {}')
  await writeFile(join(root, 'src/main.ts'), 'main()')
  await writeFile(join(root, 'README.md'), '# hi')
  await writeFile(join(root, 'b.txt'), 'b')
  await mkdir(join(root, 'Assets'))
  await mkdir(join(root, 'node_modules/x'), { recursive: true })
  await writeFile(join(root, 'node_modules/x/main.ts'), 'skip')
  return root
}

describe('browsing a session folder', () => {
  it('one folder at a time: folders first, then files, by name', async () => {
    const root = await folder()
    expect((await listDir(root, ''))!.map((e) => e.name)).toEqual(['Assets', 'node_modules', 'src', 'b.txt', 'README.md'])
    const src = await listDir(root, 'src/')
    expect(src!.map((e) => e.path)).toEqual(['src/ui', 'src/main.ts'])
    expect(src![0]).toMatchObject({ dir: true, items: 1 })
    expect(src![1]).toMatchObject({ dir: false, size: 6, items: -1 })
  })

  it('nothing outside the folder, no "..", no absolute path, no link', async () => {
    const root = await folder()
    const outside = await mkdtemp(join(tmpdir(), 'vara-out-'))
    await writeFile(join(outside, 'id_rsa'), 'secret')
    await symlink(outside, join(root, 'link'))
    for (const bad of ['../', 'src/../../', './README.md', '/etc/passwd', 'C:/Windows', 'link', 'link/id_rsa', 'a\0b']) {
      expect(await inside(root, bad)).toBeNull()
    }
    expect(await listDir(root, 'link')).toBeNull()
    expect(await readText(root, 'link/id_rsa')).toBeNull()
    expect(await rawFile(root, 'link/id_rsa')).toBeNull()
    expect((await listDir(root, ''))!.some((e) => e.name === 'link')).toBe(false)
    expect(await searchTree(root, 'id_rsa')).toEqual([])
  })

  it('search finds names anywhere below, skipping build folders', async () => {
    const root = await folder()
    expect((await searchTree(root, 'MAIN')).map((e) => e.path)).toEqual(['src/main.ts'])
    expect((await searchTree(root, 'ui')).map((e) => e.path)).toEqual(['src/ui'])
    expect(await searchTree(root, '  ')).toEqual([])
  })

  it('text is read up to a limit; binary is said to be binary', async () => {
    const root = await folder()
    expect(await readText(root, 'README.md')).toEqual({ text: '# hi', truncated: false, size: 4 })
    await writeFile(join(root, 'big.txt'), 'a'.repeat(300))
    expect(await readText(root, 'big.txt', 100)).toMatchObject({ truncated: true, size: 300 })
    await writeFile(join(root, 'blob.bin'), Buffer.from([1, 0, 2]))
    expect(await readText(root, 'blob.bin')).toEqual({ binary: true, size: 3 })
  })
})

describe('the Files routes', () => {
  it('owner lists, searches, reads and downloads; a guest and a path outside get nothing', async () => {
    const { McpHub } = await import('../src/mcp/hub.js')
    const { AccessStore, PRESETS } = await import('../src/server/access.js')
    const { VaraHost } = await import('../src/server/host.js')
    const { newOwnerToken, startServer } = await import('../src/server/http.js')
    class Quiet {
      id = 'openai' as const
      async *chat() {
        yield { type: 'done' as const, result: { content: 'ok', toolCalls: [] } }
      }
    }
    const dir = await mkdtemp(join(tmpdir(), 'vara-treeh-'))
    const work = await folder()
    await writeFile(join(work, 'page.html'), '<script>alert(1)</script>')
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    const token = newOwnerToken()
    const srv = await startServer({ host, ownerToken: token, port: 0 })
    const get = (path: string, bearer = token) => fetch(`http://127.0.0.1:${srv.port}${path}`, { headers: { authorization: `Bearer ${bearer}` } })
    try {
      const r = await fetch(`http://127.0.0.1:${srv.port}/api/sessions`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ message: 'hello' }) })
      const id = ((await r.json()) as { id: string }).id
      const list = (await (await get(`/api/sessions/${id}/tree?path=src`)).json()) as { entries: Array<{ path: string }> }
      expect(list.entries.map((e) => e.path)).toEqual(['src/ui', 'src/main.ts'])
      const found = (await (await get(`/api/sessions/${id}/tree?q=app`)).json()) as { entries: Array<{ path: string }> }
      expect(found.entries.map((e) => e.path)).toEqual(['src/ui/App.tsx'])
      expect(await (await get(`/api/sessions/${id}/tree-file?path=README.md`)).json()).toMatchObject({ text: '# hi' })
      const raw = await get(`/api/sessions/${id}/tree-file/raw?path=page.html`)
      expect(raw.status).toBe(200)
      // Never rendered on this origin: a download, as bytes.
      expect(raw.headers.get('content-type')).toBe('application/octet-stream')
      expect(raw.headers.get('content-disposition')).toMatch(/^attachment;/)
      expect(raw.headers.get('x-content-type-options')).toBe('nosniff')
      expect(await raw.text()).toBe('<script>alert(1)</script>')
      expect((await get(`/api/sessions/${id}/tree?path=..`)).status).toBe(404)
      expect((await get(`/api/sessions/${id}/tree-file?path=../../etc/passwd`)).status).toBe(404)
      expect((await get(`/api/sessions/${id}/tree-file/raw?path=/etc/passwd`)).status).toBe(404)
      expect((await get(`/api/sessions/nope/tree`)).status).toBe(404)
      const guest = host.access.redeem(host.access.createInvite({ ...PRESETS.collaborator }, { label: 't', ttlMs: 60_000, maxUses: 1 }).token, 'Sam')
      expect(guest).toBeTruthy()
      const g = (guest as { accessToken: string }).accessToken
      expect((await get(`/api/sessions/${id}/tree`, g)).status).toBe(403)
      expect((await get(`/api/sessions/${id}/tree-file/raw?path=README.md`, g)).status).toBe(403)
    } finally {
      await host.closeAll()
      await srv.close()
    }
  })
})
