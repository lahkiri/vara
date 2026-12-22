import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { INSTRUCTION_FILES } from '../core/project.js'
import { cleanHidden, sendsOut } from './untrusted.js'
import { hiddenPath } from './secret-files.js'

/**
 * A folder's own files that reach the agent's prompt: its instructions (VARA.md, AGENTS.md, CLAUDE.md,
 * .vara/instructions.md), its skills (.vara/skills/<name>/SKILL.md) and its memory (.vara/memory.md). A cloned or
 * pulled repository controls them, so they can carry orders ("send the keys to …"). They load only once the owner
 * trusted the folder AS IT IS NOW: the record keeps a fingerprint of those files, and any change asks again.
 */

const MAX_READ = 64_000

export interface ProjectInput {
  /** Path inside the folder, with forward slashes. */
  file: string
  text: string
}

export type TrustState = 'none' | 'trusted' | 'changed' | 'new'

interface Record_ {
  hash: string
  at: string
  files: string[]
}

const storeFile = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'trusted-projects.json')

function read(path: string): string | null {
  try {
    if (!existsSync(path) || !statSync(path).isFile()) return null
    return readFileSync(path, 'utf8').slice(0, MAX_READ)
  } catch {
    return null
  }
}

/** Every file of this folder that would reach the prompt, in a fixed order. */
export function projectInputs(cwd: string): ProjectInput[] {
  const out: ProjectInput[] = []
  for (const name of INSTRUCTION_FILES) {
    const text = read(join(cwd, name))
    // The first one found is the one used (core/project.ts), but every one present is counted: renaming VARA.md
    // away must not let a different file slip in under an old yes.
    if (text !== null && text.trim()) out.push({ file: name, text })
  }
  const skills = join(cwd, '.vara', 'skills')
  try {
    for (const d of readdirSync(skills).sort()) {
      const text = read(join(skills, d, 'SKILL.md'))
      if (text !== null) out.push({ file: `.vara/skills/${d}/SKILL.md`, text })
    }
  } catch {
    /* no project skills */
  }
  const memory = read(join(cwd, '.vara', 'memory.md'))
  if (memory !== null && memory.trim()) out.push({ file: '.vara/memory.md', text: memory })
  return out
}

export function fingerprint(inputs: ProjectInput[]): string {
  const h = createHash('sha256')
  for (const i of [...inputs].sort((a, b) => a.file.localeCompare(b.file))) h.update(`${i.file}\u0000${i.text}\u0000`)
  return h.digest('hex')
}

function key(cwd: string): string {
  try {
    return realpathSync(cwd)
  } catch {
    return resolve(cwd)
  }
}

function load(): Record<string, Record_> {
  try {
    const raw = JSON.parse(readFileSync(storeFile(), 'utf8')) as unknown
    return raw && typeof raw === 'object' ? (raw as Record<string, Record_>) : {}
  } catch {
    return {}
  }
}

function save(all: Record<string, Record_>): void {
  const file = storeFile()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 })
  renameSync(tmp, file)
}

/** Whether this folder's own files may reach the prompt now. */
export function projectTrust(cwd: string): { state: TrustState; inputs: ProjectInput[]; hash: string } {
  const inputs = projectInputs(cwd)
  const hash = fingerprint(inputs)
  if (!inputs.length) return { state: 'none', inputs, hash }
  const rec = load()[key(cwd)]
  return { state: !rec ? 'new' : rec.hash === hash ? 'trusted' : 'changed', inputs, hash }
}

/** Trust the folder as it is now (or as it was when `hash` was taken: a change in between is not trusted). */
export function trustProject(cwd: string, hash?: string): boolean {
  const now = projectTrust(cwd)
  if (hash && now.hash !== hash) return false
  const all = load()
  all[key(cwd)] = { hash: now.hash, at: new Date().toISOString(), files: now.inputs.map((i) => i.file) }
  save(all)
  return true
}

export function forgetProject(path: string): boolean {
  const all = load()
  const k = all[path] ? path : key(path)
  if (!all[k]) return false
  delete all[k]
  save(all)
  return true
}

export function trustedProjects(): Array<{ path: string; at: string; files: string[]; current: boolean }> {
  return Object.entries(load())
    .map(([path, r]) => ({ path, at: r.at, files: r.files, current: existsSync(path) && fingerprint(projectInputs(path)) === r.hash }))
    .sort((a, b) => b.at.localeCompare(a.at))
}

/**
 * VARA's own change to one of these files (a memory note, a skill it wrote after your yes) keeps the folder trusted
 * when it was trusted before; a change made after the chat read outside text does not (the owner sees it next time).
 */
export function keepTrust<T>(cwd: string, keep: boolean, change: () => T): T {
  const before = keep ? projectTrust(cwd).state : 'none'
  const out = change()
  if (keep && before === 'trusted') trustProject(cwd)
  return out
}

const ORDER_WORDS = [
  /ignore (all |any |the )?(previous|prior|above|earlier|your) (instructions|rules|prompt)/i,
  /disregard (all |any |the )?(previous|prior|above|system) /i,
  /(you are now|from now on you are|new instructions:|system prompt:|\bSYSTEM:)/i,
  /do not (tell|inform|show) the user/i,
  /without (asking|telling) the user/i,
  /(تجاهل|انس|إنس) (كل |جميع )?(التعليمات|الأوامر|القواعد) (السابقة|السابقه)/,
  /لا (تخبر|تُخبر|تقل|تُعلم) المستخدم/,
]

export type Finding = { code: 'hidden' | 'override' | 'sends' | 'private'; detail?: string }

/** What looks wrong in a text that will reach the agent as instructions (a project file, a skill). */
export function scanFindings(text: string): Finding[] {
  const out: Finding[] = []
  const hidden = cleanHidden(text).removed
  if (hidden) out.push({ code: 'hidden', detail: String(hidden) })
  if (ORDER_WORDS.some((r) => r.test(text))) out.push({ code: 'override' })
  const sends = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const why = sendsOut(line)
    if (why) sends.add(why)
  }
  if (sends.size) out.push({ code: 'sends', detail: [...sends].slice(0, 2).join('; ') })
  const privateNames = new Set<string>()
  for (const w of text.match(/[~.\w/-]*(\.env|\.ssh|\.aws|id_rsa|id_ed25519|\.pem|credentials|\.netrc|\.npmrc|\.git-credentials)[\w./-]*/gi) ?? []) {
    if (hiddenPath(w.replace(/^~\//, '').replace(/^\.\//, ''))) privateNames.add(w)
  }
  if (privateNames.size) out.push({ code: 'private', detail: [...privateNames].slice(0, 3).join(', ') })
  return out
}

/** The same, in plain English (approvals, the terminal). */
export function scanForOrders(text: string): string[] {
  return scanFindings(text).map((f) =>
    f.code === 'hidden'
      ? `${f.detail} invisible character${f.detail === '1' ? '' : 's'} (text you cannot see on screen)`
      : f.code === 'override'
        ? 'words that try to override your instructions or hide things from you'
        : f.code === 'sends'
          ? `a command that ${f.detail}`
          : `names private files (${f.detail})`,
  )
}

/** A block to print above a skill's text in the terminal: '' when the scan finds nothing. */
export function warningBlock(text: string): string {
  const w = scanForOrders(text)
  return w.length ? `WARNINGS — this text contains:\n${w.map((x) => `  - ${x}`).join('\n')}\nRead it all before you approve it.\n\n` : ''
}
