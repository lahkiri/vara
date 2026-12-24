import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { getMasterKey } from '../security/vault.js'
import type { ApprovalDecision, ApprovalRequest } from './types.js'

/**
 * Approvals that wait for the owner in VARA's own interface, across processes. An editor or an agent that starts VARA
 * (`vara acp`, `vara mcp-serve`) gets a process of its own, and some questions are not for that program to answer
 * (src/embed/approvals.ts). Such a question is laid here, a running host (`vara ui`, `vara serve`, the app) shows it as
 * one of its own cards, and the answer comes back the same way: two small files in `VARA_HOME/approvals`, readable by
 * the owner only.
 *
 * Both are signed with a key made from the vault's, so a card cannot be dressed up as another one and a yes cannot be
 * written by whoever can write a file. It is as strong as the vault and no stronger: a program that runs as the owner
 * and can open the vault can sign too. The number of the card (once only) stands in the answer, so an old yes answers
 * nothing new.
 */
const dir = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'approvals')
const NAME = /^[0-9a-f]{32}\.json$/
/** The one who asks touches its card this often; a card nobody touches any more is a question nobody waits on. */
const BEAT_MS = 10_000
const DEAD_MS = 45_000
const LOOK_MS = 400

export interface Card {
  /** Once only; the file's name. */
  nonce: string
  session: string
  /** The session's first words, for a list. */
  title: string
  /** The program that is waiting, by the name it gave itself. */
  program: string
  request: ApprovalRequest
}
export interface CardAnswer {
  approved: boolean
  by: string
  decision?: ApprovalDecision
}

let key: Buffer | null = null
async function unlock(): Promise<Buffer> {
  key ??= createHmac('sha256', (await getMasterKey()).key).update('vara owner desk 1').digest()
  return key
}
const sign = (k: Buffer, what: 'card' | 'answer', body: string): string => createHmac('sha256', k).update(`${what}\n${body}`).digest('hex')

function put(file: string, k: Buffer, what: 'card' | 'answer', value: unknown): void {
  const body = JSON.stringify(value)
  mkdirSync(dir(), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ body, mac: sign(k, what, body) }), { mode: 0o600 })
  renameSync(tmp, file)
}

/** What the file says, or null when it is not there, not whole, or not signed with this vault's key. */
function take<T>(file: string, k: Buffer, what: 'card' | 'answer'): T | null {
  try {
    const { body, mac } = JSON.parse(readFileSync(file, 'utf8')) as { body?: unknown; mac?: unknown }
    if (typeof body !== 'string' || typeof mac !== 'string') return null
    const want = Buffer.from(sign(k, what, body))
    const got = Buffer.from(mac)
    return want.length === got.length && timingSafeEqual(want, got) ? (JSON.parse(body) as T) : null
  } catch {
    return null
  }
}

/** Lay a card on the desk. `answered` is called once, when a signed answer to it is there; the result takes it back. */
export async function layCard(card: Omit<Card, 'nonce'>, answered: (a: CardAnswer) => void): Promise<() => void> {
  const k = await unlock()
  const nonce = randomBytes(16).toString('hex')
  const at = join(dir(), `${nonce}.json`)
  const back = join(dir(), `${nonce}.answer`)
  put(at, k, 'card', { nonce, ...card } satisfies Card)
  let last = Date.now()
  const end = (): void => {
    clearInterval(look)
    rmSync(at, { force: true })
    rmSync(back, { force: true })
  }
  const look = setInterval(() => {
    if (existsSync(back)) {
      const a = take<CardAnswer & { nonce: string }>(back, k, 'answer')
      // An answer that was not signed, or that belongs to another card, is thrown away and the card stays.
      if (!a || a.nonce !== nonce || typeof a.approved !== 'boolean') return rmSync(back, { force: true })
      end()
      return answered({ approved: a.approved, by: String(a.by).slice(0, 60), ...(a.decision ? { decision: a.decision } : {}) })
    }
    if (Date.now() - last < BEAT_MS) return
    last = Date.now()
    try {
      utimesSync(at, new Date(), new Date())
    } catch {
      /* somebody emptied the folder: the question still ends on its own time */
    }
  }, LOOK_MS)
  return end
}

/** The host's side: what is on the desk now, and answering it. */
export class OwnerDesk {
  private cards: Card[] = []
  private timer: ReturnType<typeof setInterval> | null = null

  /** Every card that is waiting, as of the last look. */
  waiting(session?: string): Card[] {
    const now = Date.now()
    return this.cards.filter((c) => (!session || c.session === session) && (!c.request.expiresAt || Date.parse(c.request.expiresAt) > now))
  }

  /** Look again. The vault is opened only when there is a card to read. */
  async look(): Promise<{ came: Card[]; went: Card[] }> {
    const before = this.cards
    let names: string[] = []
    try {
      names = readdirSync(dir()).filter((n) => NAME.test(n))
    } catch {
      /* no folder: nothing ever waited */
    }
    const now = Date.now()
    const live = names.filter((n) => {
      try {
        const age = now - statSync(join(dir(), n)).mtimeMs
        // Left behind by a process that ended without taking it back.
        if (age > 24 * 3_600_000) rmSync(join(dir(), n), { force: true })
        return age < DEAD_MS
      } catch {
        return false
      }
    })
    const k = live.length ? await unlock() : null
    this.cards = k ? live.flatMap((n) => before.find((c) => `${c.nonce}.json` === n) ?? take<Card>(join(dir(), n), k, 'card') ?? []).filter((c) => !existsSync(join(dir(), `${c.nonce}.answer`))) : []
    return { came: this.cards.filter((c) => !before.includes(c)), went: before.filter((c) => !this.cards.includes(c)) }
  }

  /** Answer one. False when it is not waiting any more. */
  async answer(card: Card, a: CardAnswer): Promise<boolean> {
    const k = await unlock()
    if (!existsSync(join(dir(), `${card.nonce}.json`)) || existsSync(join(dir(), `${card.nonce}.answer`))) return false
    put(join(dir(), `${card.nonce}.answer`), k, 'answer', { nonce: card.nonce, ...a })
    this.cards = this.cards.filter((c) => c !== card)
    return true
  }

  /** Keep looking; `looked` hears what came and what went, each time. */
  watch(looked: (came: Card[], went: Card[]) => Promise<void> | void, everyMs = 1_000): void {
    let busy = false
    this.timer = setInterval(() => {
      if (busy) return
      busy = true
      void this.look()
        .then((c) => looked(c.came, c.went))
        .catch(() => {})
        .finally(() => (busy = false))
    }, everyMs)
    this.timer.unref()
  }

  close(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
