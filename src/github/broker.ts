import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ApprovalAnswer, ApprovalAsk } from '../core/types.js'
import { audit } from '../security/audit.js'
import type { GithubAccount } from './account.js'

/**
 * The door between a session's commands and GitHub. git is pointed at it (`url.….insteadOf` in the environment), and it
 * adds the owner's sign-in on the way out. So:
 *
 *  - the key is in no command's environment, no file and no output: the model cannot read it, print it or send it on;
 *  - only the repositories the owner opened to VARA get it. Another public one is read like anybody reads it;
 *  - a push stops here until it is allowed, whatever command or script started it, and the card names what git itself
 *    sent: the repository, the branches, from which commit to which. One yes is one push;
 *  - disconnecting closes it at once, for work that is already running too.
 *
 * It listens on 127.0.0.1 only, and each session has an address of its own that ends with its run.
 */

export interface BrokerSession {
  id: string
  /** Whether a push may go out: allowed beforehand, asked each time, or not at all. Read at the moment of the push. */
  pushes: () => 'allow' | 'ask' | 'never'
  ask?: (r: ApprovalAsk) => Promise<ApprovalAnswer>
}

const HOP = new Set(['host', 'connection', 'authorization', 'proxy-authorization', 'transfer-encoding', 'keep-alive', 'cookie', 'upgrade', 'te', 'trailer', 'expect'])
const REPO = /^([A-Za-z\d][A-Za-z\d-]*\/[\w.-]+?)(?:\.git)?\/(info\/refs|git-upload-pack|git-receive-pack|HEAD|objects\/.*|info\/lfs\/.*)$/
/** Enough for the names of what is pushed; the code itself comes after them. */
const MAX_NAMES = 256 * 1024

export interface PushedRef {
  ref: string
  from: string
  to: string
}

/** What a push asks GitHub to change, from its first lines (git's own format: length, old commit, new commit, name). */
export function pushedRefs(head: Buffer): { refs: PushedRef[]; done: boolean } {
  const refs: PushedRef[] = []
  let at = 0
  while (at + 4 <= head.length) {
    const n = parseInt(head.toString('latin1', at, at + 4), 16)
    if (Number.isNaN(n)) return { refs, done: true }
    if (n === 0) return { refs, done: true }
    if (n < 4 || at + n > head.length) return { refs, done: false }
    const m = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) ([^\0\n]+)/.exec(head.toString('utf8', at + 4, at + n))
    if (m) refs.push({ from: m[1]!, to: m[2]!, ref: m[3]! })
    at += n
  }
  return { refs, done: false }
}

const zero = (h: string): boolean => /^0+$/.test(h)
const short = (ref: string): string => ref.replace(/^refs\/(heads|tags)\//, '')
export const sayRefs = (refs: PushedRef[]): string => refs.map((r) => (zero(r.to) ? `delete ${short(r.ref)} (was ${r.from.slice(0, 8)})` : `${short(r.ref)}: ${zero(r.from) ? 'new' : r.from.slice(0, 8)} -> ${r.to.slice(0, 8)}`)).join('\n')

export class GithubBroker {
  private server: Server | null = null
  private starting: Promise<number> | null = null
  private readonly sessions = new Map<string, BrokerSession>()
  private readonly running = new Set<AbortController>()

  constructor(
    private readonly account: GithubAccount,
    private readonly d: { web?: string; api?: string; fetch?: typeof fetch } = {},
  ) {
    // Cut: what is on its way stops, and nothing new gets the key.
    account.onCut(() => {
      for (const c of this.running) c.abort()
    })
  }

  private listen(): Promise<number> {
    return (this.starting ??= new Promise((resolve, reject) => {
      const s = createServer((req, res) => void this.answer(req, res).catch(() => (res.headersSent ? res.destroy() : say(res, 502, 'GitHub did not answer'))))
      s.requestTimeout = 0
      s.on('error', reject)
      s.listen(0, '127.0.0.1', () => {
        s.unref()
        this.server = s
        resolve((s.address() as AddressInfo).port)
      })
    }))
  }

  /** The environment that sends this session's git through here; nothing when GitHub is not connected. */
  async open(session: BrokerSession, base: NodeJS.ProcessEnv = {}): Promise<Record<string, string>> {
    if (!(await this.account.connected())) return {}
    const port = await this.listen()
    this.close(session.id)
    const key = randomBytes(18).toString('base64url')
    this.sessions.set(key, session)
    const at = `http://127.0.0.1:${port}/${key}/`
    const n = Math.max(0, Number(base['GIT_CONFIG_COUNT'] ?? 0) || 0)
    const git: Array<[string, string]> = [
      [`url.${at}.insteadOf`, 'https://github.com/'],
      [`url.${at}.insteadOf`, 'git@github.com:'],
      [`url.${at}.insteadOf`, 'ssh://git@github.com/'],
      [`credential.http://127.0.0.1:${port}.helper`, ''],
      // A proxy this machine uses for the internet is not on the way to itself.
      [`http.http://127.0.0.1:${port}/.proxy`, ''],
    ]
    return {
      GIT_TERMINAL_PROMPT: '0',
      VARA_GITHUB_API: `${at}api`,
      GIT_CONFIG_COUNT: String(n + git.length),
      ...Object.fromEntries(git.flatMap(([k, v], i) => [[`GIT_CONFIG_KEY_${n + i}`, k], [`GIT_CONFIG_VALUE_${n + i}`, v]])),
    }
  }

  close(sessionId: string): void {
    for (const [k, s] of this.sessions) if (s.id === sessionId) this.sessions.delete(k)
  }

  async stop(): Promise<void> {
    this.sessions.clear()
    for (const c of this.running) c.abort()
    const s = this.server
    this.server = null
    this.starting = null
    if (s) await new Promise<void>((r) => (s.closeAllConnections?.(), s.close(() => r())))
  }

  private async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x')
    const [, key = '', ...rest] = url.pathname.split('/')
    const session = this.sessions.get(key)
    // Only what this machine started itself: a page in a browser sends an Origin.
    if (!session || req.headers.origin) return say(res, 403, 'this address is no longer open')
    const path = rest.join('/')
    if (rest.some((p) => p === '..' || p === '.' || /%2e/i.test(p))) return say(res, 400, 'bad path')
    if (rest[0] === 'api') return this.api(req, res, session, rest.slice(1).join('/'), url.search)
    const m = REPO.exec(path)
    if (!m) return say(res, 404, 'only git goes through here')
    const repo = m[1]!
    const push = m[2] === 'git-receive-pack' || url.searchParams.get('service') === 'git-receive-pack' || (m[2]!.startsWith('info/lfs/') && !['GET', 'HEAD'].includes(req.method ?? '') && !m[2]!.endsWith('objects/batch'))
    const allowed = await this.account.allows(repo)
    if (push && allowed !== 'write') {
      audit({ who: 'agent', what: 'declined', kind: 'publish', text: `Push to ${repo}`, to: `github.com/${repo}`, session: session.id, by: 'VARA' })
      return say(res, 403, allowed ? `VARA may read ${repo}, not push to it. The owner can change that in Settings, Connections.` : `The owner did not open ${repo} to VARA. Call github_connect with this repository to ask.`)
    }
    let head: Buffer = Buffer.alloc(0)
    let refs: PushedRef[] = []
    if (m[2] === 'git-receive-pack' && req.method === 'POST') {
      const read = await names(req)
      if (!read) return say(res, 413, 'too many branches in one push')
      head = read.head
      refs = read.refs
      // git first sends an empty request to see whether it may; there is nothing to ask about yet.
      if (refs.length) {
        const no = await this.mayPush(session, repo, refs)
        if (no) return refusePush(req, res, head, refs, no)
      }
    }
    const status = await this.pass(req, res, `${this.d.web ?? 'https://github.com'}/${repo}.git/${m[2]}${url.search}`, allowed ? 'basic' : 'none', head)
    if (refs.length) audit({ who: 'agent', what: 'did', kind: 'publish', text: `Push to ${repo}: ${sayRefs(refs)}`, to: `github.com/${repo}`, session: session.id, result: status === 200 ? 'done' : status ? 'failed' : 'unsure' })
  }

  /** Null: it may go. One answer is for this push: the same command again is a new question. */
  private async mayPush(s: BrokerSession, repo: string, refs: PushedRef[]): Promise<string | null> {
    const rule = s.pushes()
    if (rule === 'allow') return null
    if (rule === 'never') return 'The owner does not let you push. Do not try another way; ask the user.'
    if (!s.ask) return 'Pushing needs a yes from the owner, and nobody is here to give it.'
    const gone = refs.filter((r) => zero(r.to))
    const a = await s.ask({
      action: 'github_push',
      kind: 'publish',
      title: gone.length === refs.length ? `Delete ${gone.map((r) => short(r.ref)).join(', ')} on ${repo}` : `Push to ${repo}`,
      detail: sayRefs(refs),
      to: `github.com/${repo}`,
      // A remembered yes is for these branches of this repository, not for this one commit.
      rulePattern: refs.map((r) => `${zero(r.to) ? 'delete ' : ''}${short(r.ref)}`).join(', '),
      facts: [{ label: 'touches', text: `${repo}: ${refs.map((r) => short(r.ref)).join(', ')}` }],
    })
    return a.approved ? null : `The user declined this push${a.note ? ` (${a.note})` : ''}. Do not retry it; ask what they prefer.`
  }

  /** GitHub's REST API, for the repositories that are open; anything that changes something there is asked like a push. */
  private async api(req: IncomingMessage, res: ServerResponse, s: BrokerSession, path: string, search: string): Promise<void> {
    const method = req.method ?? 'GET'
    const read = method === 'GET' || method === 'HEAD'
    const repo = /^repos\/([^/]+\/[^/]+)(?:\/|$)/.exec(path)?.[1]
    const allowed = repo ? await this.account.allows(repo) : read && path === 'user' ? 'read' : null
    if (!allowed) return say(res, 403, repo ? `The owner did not open ${repo} to VARA. Call github_connect with this repository to ask.` : 'Only the API of the opened repositories (repos/owner/name/…) goes through here.')
    let head: Buffer = Buffer.alloc(0)
    if (!read) {
      // Who may work there, its keys and hooks: a repository is opened to VARA to work in, not to run it.
      if (allowed !== 'write' || method === 'DELETE' || /\/(collaborators|keys|hooks|secrets|actions\/secrets|invitations|branches\/.+\/protection)(\/|$)/.test(`/${path}`)) return say(res, 403, `VARA may not do that in ${repo}.`)
      const chunks: Buffer[] = []
      let size = 0
      for await (const c of req) {
        size += (c as Buffer).length
        if (size > MAX_NAMES) return say(res, 413, 'too large')
        chunks.push(c as Buffer)
      }
      head = Buffer.concat(chunks)
      const rule = s.pushes()
      if (rule === 'never' || (rule === 'ask' && !s.ask)) return say(res, 403, 'The owner does not let you write to GitHub here.')
      if (rule === 'ask') {
        const text = `${method} /${path}\n${head.toString('utf8')}`
        const a = await s.ask!({ action: 'github_write', kind: 'send', title: `Write to ${repo} on GitHub`, detail: text, to: `github.com/${repo}`, rulePattern: text, facts: [{ label: 'touches', text: `${repo}: ${path.split('/').slice(3, 5).join(' ')}` }] })
        if (!a.approved) return say(res, 403, `The user declined this${a.note ? ` (${a.note})` : ''}. Do not retry it; ask what they prefer.`)
      }
    }
    const status = await this.pass(req, res, `${this.d.api ?? 'https://api.github.com'}/${path}${search}`, 'bearer', head)
    if (!read) audit({ who: 'agent', what: 'did', kind: 'send', text: `${method} /${path}`, to: `github.com/${repo}`, session: s.id, result: status && status < 300 ? 'done' : status ? 'failed' : 'unsure' })
  }

  /** Pass a request on. `head` is what was already read of its body. Returns GitHub's answer, 0 when none came. */
  private async pass(req: IncomingMessage, res: ServerResponse, to: string, auth: 'basic' | 'bearer' | 'none', head: Buffer): Promise<number> {
    const token = auth === 'none' ? null : await this.account.token()
    if (auth !== 'none' && !token) return say(res, 403, 'GitHub is not connected any more.'), 403
    const headers: Record<string, string> = { 'user-agent': 'git/2 vara' }
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && !HOP.has(k)) headers[k] = v
    if (token) headers['authorization'] = auth === 'basic' ? `Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` : `Bearer ${token}`
    const cut = new AbortController()
    this.running.add(cut)
    res.on('close', () => cut.abort())
    try {
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : req.readableEnded ? head : Readable.from(joined(head, req))
      if (body && !Buffer.isBuffer(body)) delete headers['content-length']
      const r = await (this.d.fetch ?? fetch)(to, { method: req.method ?? 'GET', headers, redirect: 'manual', signal: cut.signal, ...(body ? { body: body as never, duplex: 'half' } : {}) } as RequestInit)
      // Not open to VARA, and not public either: git would now ask for a name and a password. Say what is the matter instead.
      if (auth === 'none' && (r.status === 401 || r.status === 404)) return say(res, 403, `The owner did not open ${/github\.com\/(.+?)\.git\//.exec(to)?.[1] ?? new URL(to).pathname.split('.git/')[0]!.slice(1)} to VARA, or it does not exist. Call github_connect with this repository to ask.`), 403
      // A renamed repository answers with its new address: git is told in words, the key follows nowhere.
      if (r.status >= 300 && r.status < 400) return say(res, 404, `GitHub moved this to ${new URL(r.headers.get('location') ?? '/', to).pathname}. Use the new name.`), 404
      const out: Record<string, string> = {}
      r.headers.forEach((v, k) => void (!['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie', 'strict-transport-security'].includes(k) && (out[k] = v)))
      res.writeHead(r.status, out)
      if (r.body) await pipeline(Readable.fromWeb(r.body as never), res)
      else res.end()
      return r.status
    } catch {
      if (!res.headersSent) say(res, 502, 'GitHub did not answer, or the connection was cut')
      else res.destroy()
      return 0
    } finally {
      this.running.delete(cut)
    }
  }
}

function say(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
  res.end(`${text}\n`)
}

const line = (s: string): string => (s.length + 4).toString(16).padStart(4, '0') + s

/**
 * Turn a push down in git's own words (`! [remote rejected] main -> main (…)`), so that whoever ran the command reads
 * the reason. What was still being sent is taken and thrown away; none of it went further.
 */
async function refusePush(req: IncomingMessage, res: ServerResponse, head: Buffer, refs: PushedRef[], why: string): Promise<void> {
  if (!req.readableEnded) for await (const _ of req) void _
  const can = /\0([^\n]*)/.exec(head.toString('latin1', 0, 4_096))?.[1] ?? ''
  const reason = why.replace(/[^\x20-\x7e]+/g, ' ').slice(0, 300)
  const report = `${line('unpack ok\n')}${refs.map((r) => line(`ng ${r.ref} ${reason}\n`)).join('')}0000`
  res.writeHead(200, { 'content-type': 'application/x-git-receive-pack-result', 'cache-control': 'no-cache' })
  res.end(/side-band/.test(can) ? `${line(`\x01${report}`)}0000` : report)
}

async function* joined(head: Buffer, rest: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  if (head.length) yield head
  yield* rest
}

/** Read the start of a push, until every name is there. */
function names(req: IncomingMessage): Promise<{ head: Buffer; refs: PushedRef[] } | null> {
  return new Promise((resolve, reject) => {
    let head: Buffer = Buffer.alloc(0)
    const finish = (v: { head: Buffer; refs: PushedRef[] } | null): void => {
      req.off('data', take)
      req.off('end', ended)
      req.off('error', reject)
      req.pause()
      resolve(v)
    }
    const take = (d: Buffer): void => {
      head = Buffer.concat([head, d])
      const got = pushedRefs(head)
      if (got.done) finish({ head, refs: got.refs })
      else if (head.length > MAX_NAMES) finish(null)
    }
    const ended = (): void => finish({ head, refs: pushedRefs(head).refs })
    req.on('data', take)
    req.on('end', ended)
    req.on('error', reject)
  })
}

const PUSH = /\bgit(?:\s+(?:-[cC]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+push\b[^;&|\n]*/g

/**
 * Whether the only thing a command publishes is a push that comes through here: then the card the push itself raises,
 * with the real commits, is the one question, and the command needs none of its own.
 */
export function pushedHere(command: string, cwd: string, env: Record<string, string>): boolean {
  if (!env['VARA_GITHUB_API'] || !command.match(PUSH)) return false
  // An address in the command, another git setting, or a cd: not known here where it goes.
  if (/\bgit\b[^;&|]*\s-[cC]\s|\bcd\s|https?:|@|--(repo|receive-pack|exec)\b/.test(command)) return false
  try {
    const urls = execFileSync('git', ['config', '--get-regexp', '^remote\\..*\\.(push)?url$'], { cwd, env, encoding: 'utf8', timeout: 5_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')
    return urls.length > 0 && urls.every((l) => /\s(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/i.test(l))
  } catch {
    return false
  }
}
/** The command without its pushes, to look at the rest by the usual rules. */
export const withoutPushes = (command: string): string => command.replace(PUSH, 'true')
