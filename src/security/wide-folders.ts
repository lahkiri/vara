import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'

/**
 * A folder too wide to work in: the disk's root, a home folder, or a system folder. A chat working there would
 * reach the whole machine (other projects' keys, backups, database dumps, other users' files). No chat works in
 * one: a new chat started there gets a folder of its own (`chatFolder`), and an older chat that still points at one
 * has its file tools and shell refused until it is moved. The file browser refuses it too.
 */
export function tooWide(root: string): boolean {
  const r = (/^[a-z]:/i.test(root) ? root : resolve(root)).replace(/[\\/]+$/, '') || sep
  const home = resolve(homedir()).replace(/[\\/]+$/, '')
  const all = r.split(/[\\/]/).filter(Boolean)
  // A drive letter ("C:") is the disk's root; what follows is judged like any other path.
  const parts = /^[a-z]:$/i.test(all[0] ?? '') ? all.slice(1) : all
  if (parts.length === 0 || r === home) return true
  const top = (parts[0] ?? '').toLowerCase()
  if (parts.length === 1 && ['root', 'home', 'users', 'etc', 'usr', 'var', 'bin', 'sbin', 'lib', 'lib64', 'proc', 'sys', 'dev', 'boot', 'run', 'tmp', 'mnt', 'media', 'srv', 'opt', 'snap', 'private', 'system', 'library', 'applications', 'volumes', 'data', 'sdcard', 'storage', 'windows', 'program files', 'program files (x86)', 'programdata'].includes(top)) return true
  // /home/<user>, /Users/<user>, C:\Users\<user>, /storage/emulated
  if (parts.length === 2 && ['home', 'users', 'storage', 'sdcard'].includes(top)) return true
  return false
}

/** Where chats started in a too-wide folder work: ~/vara-chats/<id> (VARA_CHATS moves it). Created on demand. */
export function chatFolder(sessionId: string): string {
  const base = process.env['VARA_CHATS'] || join(homedir(), 'vara-chats')
  const dir = join(base, sessionId.replace(/[^\w-]/g, '_'))
  mkdirSync(dir, { recursive: true })
  return dir
}

/** The tools that touch the disk (refused while a chat still points at a too-wide folder). */
export const DISK_TOOLS = new Set(['read_file', 'write_file', 'edit_file', 'delete_file', 'list_dir', 'grep', 'glob', 'read_symbol', 'repo_map', 'shell', 'process', 'preview', 'git_status', 'git_diff', 'git_log', 'git_commit', 'gh'])

export const WIDE_FOLDER_REFUSAL = (cwd: string): string =>
  `Refused: this chat points at ${cwd}, a home, root or system folder. VARA no longer works there, because the whole machine (keys, backups, other projects) would be in reach. ` +
  'Tell the user in one sentence to choose the project folder for this chat (the button above the message box, or a new chat in the project), then stop: nothing else works until they do.'
