import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { workspacesFile } from '../config/paths.js'

/**
 * Workspaces, like projects in a chat app: a name, instructions every chat in it follows, and
 * optionally a folder its new chats work in. A session belongs to at most one (`Session.workspaceId`).
 * Deleting a workspace never deletes its sessions: they simply belong to none again.
 *
 * Stored in one small JSON file next to the sessions. Only the owner sees or changes workspaces;
 * guests never learn their names.
 */

export interface Workspace {
  id: string
  name: string
  /** Followed by every chat in the workspace, in addition to the project's own instructions. */
  instructions: string
  /** New chats started in the workspace work here (absolute path). Empty: the host's folder. */
  folder?: string
  createdAt: string
  updatedAt: string
}

export const WORKSPACE_LIMITS = {
  name: 80,
  instructions: 8_000,
  count: 200,
} as const

export async function listWorkspaces(): Promise<Workspace[]> {
  if (!existsSync(workspacesFile)) return []
  try {
    const raw = JSON.parse(await readFile(workspacesFile, 'utf8')) as {
      workspaces?: unknown
    }
    const list = Array.isArray(raw.workspaces) ? raw.workspaces : []
    return list
      .filter((w): w is Workspace => !!w && typeof (w as Workspace).id === 'string' && typeof (w as Workspace).name === 'string')
      .map((w) => ({
        ...w,
        instructions: typeof w.instructions === 'string' ? w.instructions : '',
      }))
  } catch {
    return [] // a damaged file must not take the host down; the next save rewrites it
  }
}

export async function getWorkspace(id: string | undefined): Promise<Workspace | undefined> {
  if (!id) return undefined
  return (await listWorkspaces()).find((w) => w.id === id)
}

// Changes are read-modify-write on one file: run them one after another so two quick edits
// (say, two tabs) cannot overwrite each other or share the temporary file.
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

async function save(list: Workspace[]): Promise<void> {
  await mkdir(dirname(workspacesFile), { recursive: true })
  const tmp = `${workspacesFile}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify({ workspaces: list }, null, 2), 'utf8')
  await rename(tmp, workspacesFile)
}

/** Check and tidy what a person typed. Throws a message that names the field. */
export function cleanWorkspaceInput(input: { name?: unknown; instructions?: unknown; folder?: unknown }, partial = false): Partial<Pick<Workspace, 'name' | 'instructions' | 'folder'>> {
  const out: Partial<Pick<Workspace, 'name' | 'instructions' | 'folder'>> = {}
  if (input.name !== undefined || !partial) {
    const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : ''
    if (!name) throw new Error('Name: give the workspace a name.')
    if (name.length > WORKSPACE_LIMITS.name) throw new Error(`Name: at most ${WORKSPACE_LIMITS.name} characters.`)
    out.name = name
  }
  if (input.instructions !== undefined) {
    if (typeof input.instructions !== 'string') throw new Error('Instructions: text.')
    if (input.instructions.length > WORKSPACE_LIMITS.instructions) throw new Error(`Instructions: at most ${WORKSPACE_LIMITS.instructions} characters.`)
    out.instructions = input.instructions.trim()
  }
  if (input.folder !== undefined && input.folder !== null) {
    if (typeof input.folder !== 'string') throw new Error('Folder: a path.')
    out.folder = input.folder.trim()
  }
  return out
}

export function createWorkspace(input: { name: string; instructions?: string; folder?: string }, now = new Date()): Promise<Workspace> {
  return serial(async () => {
    const list = await listWorkspaces()
    if (list.length >= WORKSPACE_LIMITS.count) throw new Error(`At most ${WORKSPACE_LIMITS.count} workspaces.`)
    const at = now.toISOString()
    const ws: Workspace = {
      id: `ws_${randomBytes(6).toString('hex')}`,
      name: input.name,
      instructions: input.instructions ?? '',
      ...(input.folder ? { folder: input.folder } : {}),
      createdAt: at,
      updatedAt: at,
    }
    await save([...list, ws])
    return ws
  })
}

export function updateWorkspace(id: string, patch: Partial<Pick<Workspace, 'name' | 'instructions' | 'folder'>>, now = new Date()): Promise<Workspace | undefined> {
  return serial(async () => {
    const list = await listWorkspaces()
    const i = list.findIndex((w) => w.id === id)
    if (i < 0) return undefined
    const next: Workspace = {
      ...list[i]!,
      ...patch,
      updatedAt: now.toISOString(),
    }
    if (!next.folder) delete next.folder
    list[i] = next
    await save(list)
    return next
  })
}

export function deleteWorkspace(id: string): Promise<boolean> {
  return serial(async () => {
    const list = await listWorkspaces()
    const rest = list.filter((w) => w.id !== id)
    if (rest.length === list.length) return false
    await save(rest)
    return true
  })
}
