import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'

/**
 * Standing rules: what a connection may do by itself, and what reaches whom. Three answers, the same everywhere:
 * `allow`, `ask` (a card, every time) and `never`. Kept in a file of their own, `VARA_HOME/host/sharing.json`, which no
 * tool of the agent writes: only the owner's screens change it. Without a rule: reading is allowed, anything a connection
 * changes, sends or deletes asks, and personal matters (below) ask even to be read and are never shown to a guest.
 */
export type Answer = 'allow' | 'ask' | 'never'
export const VERBS = ['read', 'change', 'remove'] as const
export type Verb = (typeof VERBS)[number]
export const MATTERS = ['work', 'files', 'mail', 'calendar', 'contacts', 'location', 'health', 'money'] as const
export type Matter = (typeof MATTERS)[number]
const PERSONAL: ReadonlySet<Matter> = new Set(['mail', 'calendar', 'contacts', 'location', 'health', 'money'])

export interface SharingRules {
  /** Connection id → what it may do. */
  connections: Record<string, Partial<Record<Verb, Answer>>>
  /** What the agent may read and use for the owner. */
  matters: Partial<Record<Matter, Answer>>
  /** Guest id, `guests` (all of them) or a messaging chat (`telegram`) → what of the owner's may reach them. */
  people: Record<string, Partial<Record<Matter, Answer>>>
}

const EMPTY: SharingRules = { connections: {}, matters: {}, people: {} }
const file = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'host', 'sharing.json')

const isAnswer = (v: unknown): v is Answer => v === 'allow' || v === 'ask' || v === 'never'
/** Only known words are kept: a damaged file never becomes a wider rule. */
function clean<K extends string>(raw: unknown, keys: readonly K[]): Partial<Record<K, Answer>> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return Object.fromEntries(keys.filter((k) => isAnswer(r[k])).map((k) => [k, r[k]])) as Partial<Record<K, Answer>>
}
const each = <K extends string>(raw: unknown, keys: readonly K[]): Record<string, Partial<Record<K, Answer>>> =>
  Object.fromEntries(Object.entries((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>).slice(0, 500).map(([id, v]) => [id.slice(0, 80), clean(v, keys)]))

export function sharingRules(): SharingRules {
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Record<string, unknown>
    return { connections: each(raw['connections'], VERBS), matters: clean(raw['matters'], MATTERS), people: each(raw['people'], MATTERS) }
  } catch {
    return structuredClone(EMPTY)
  }
}

export function saveSharing(next: SharingRules): SharingRules {
  mkdirSync(join(file(), '..'), { recursive: true })
  const tmp = `${file()}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 })
  renameSync(tmp, file())
  return next
}

/** `null` takes a rule back to its default. */
export function setSharing(area: keyof SharingRules, id: string, key: string, answer: Answer | null): SharingRules {
  const r = sharingRules()
  const keys: readonly string[] = area === 'connections' ? VERBS : MATTERS
  if (!keys.includes(key)) throw new Error(`Choose one of: ${keys.join(', ')}.`)
  if (answer !== null && !isAnswer(answer)) throw new Error('Choose allow, ask or never.')
  if (area !== 'matters' && !/^[\w:.@-]{1,80}$/.test(id)) throw new Error('Whose rule is this?')
  const map = (area === 'matters' ? r.matters : (r[area][id] ??= {})) as Record<string, Answer>
  if (answer === null) delete map[key]
  else map[key] = answer
  return saveSharing(r)
}

export function forgetSharing(area: 'connections' | 'people', id: string): void {
  const r = sharingRules()
  if (!r[area][id]) return
  delete r[area][id]
  saveSharing(r)
}

/**
 * What a tool does, by its server's word. A server that says nothing is judged by the tool's name, and only a name that
 * plainly reads counts as reading. After outside text that is not enough: then the server's own word is needed.
 */
export function verbOf(t: { name: string; readOnly: boolean; destructive?: true; unsaid?: true }): Verb {
  if (t.readOnly) return 'read'
  if (t.destructive || /(^|[_-])(delete|remove|drop|destroy|purge|revoke|cancel)([_-]|$)/i.test(t.name)) return 'remove'
  return t.unsaid && /^(get|list|read|search|find|fetch|describe|view|show|query|lookup|count|browser_(snapshot|take|console|network))([_-]|$)/i.test(t.name) ? 'read' : 'change'
}

/** What a connection's tool is about, from its names: a calendar server is about the calendar. */
const ABOUT: Array<[RegExp, Matter]> = [
  [/calendar|event_?(create|list)|appointment|تقويم/i, 'calendar'],
  [/contact|address_?book|people_api/i, 'contacts'],
  [/mail|inbox|smtp|imap/i, 'mail'],
  [/location|geo(code|loc)|gps|maps?\b/i, 'location'],
  [/health|medical|fitness|patient|sleep_/i, 'health'],
  [/bank|payment|stripe|paypal|invoice|payroll|wallet|balance|accounting/i, 'money'],
  [/\bfile|drive|dropbox|document|storage/i, 'files'],
]
export function matterOf(connection: string, tool: string, description = ''): Matter {
  const names = `${connection} ${tool}`.replace(/[-_]/g, ' ')
  for (const [re, m] of ABOUT) if (re.test(names) || re.test(`${connection} ${tool}`)) return m
  // A description says many things; only the plainest personal words in it count.
  for (const [re, m] of ABOUT) if (PERSONAL.has(m) && re.test(description.slice(0, 120))) return m
  return 'work'
}

const strictest = (...a: Answer[]): Answer => (a.includes('never') ? 'never' : a.includes('ask') ? 'ask' : 'allow')

export interface Use {
  connection: string
  verb: Verb
  matter: Matter
  /** Who will see it besides the owner: a guest's id, or `guests` when several watch this chat. */
  person?: string
}

/** The answer for one use: the strictest of the connection's, the matter's and the person's rule. */
export function answerFor(u: Use, r: SharingRules = sharingRules()): Answer {
  const said = r.connections[u.connection]?.[u.verb]
  const own = said ?? (u.verb === 'read' ? 'allow' : 'ask')
  // A personal matter asks even to be read, until the owner said yes to it, or to this connection by name.
  const matter = r.matters[u.matter] ?? (PERSONAL.has(u.matter) && said !== 'allow' ? 'ask' : 'allow')
  if (!u.person) return strictest(own, matter)
  const person = r.people[u.person]?.[u.matter] ?? r.people['guests']?.[u.matter] ?? (PERSONAL.has(u.matter) ? 'never' : 'ask')
  return strictest(own, matter, person)
}
export const isPersonal = (m: Matter): boolean => PERSONAL.has(m)
