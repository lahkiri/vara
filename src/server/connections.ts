import { rm } from 'node:fs/promises'
import { existsSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { findConnector } from '../mcp/connectors.js'
import type { McpHub } from '../mcp/hub.js'
import { oauthLogout, oauthStatus } from '../mcp/oauth.js'
import type { McpServerConfig } from '../mcp/client.js'
import type { GithubAccount } from '../github/account.js'
import type { ConnectionView } from '../core/connections.js'
import { audit } from '../security/audit.js'
import { scrubAll } from '../security/redact.js'
import { answerFor, forgetSharing, matterOf, setSharing, sharingRules, verbOf, VERBS, type Answer, type Matter, type Verb } from '../security/sharing.js'
import { deleteSecret, secretUses } from '../security/vault.js'

/**
 * Everything VARA is connected to, in one list with one way to look at it: whose account it is, what it may do and
 * where, when it was last used, and one way to cut it. GitHub and every tool server are the same kind of thing here;
 * they differ only in how they sign in.
 */
export interface ConnectionsDeps {
  github: GithubAccount
  hub: Pick<McpHub, 'view' | 'toolsOf'>
  servers: () => Record<string, McpServerConfig>
  /** Take a server out of the settings, which also stops it. */
  removeServer: (id: string) => Promise<void>
}

const ID = /^[\w.-]{1,60}$/
const keysOf = (c: McpServerConfig): string[] => [...(c.bearerSecret ? [c.bearerSecret] : []), ...(c.secretEnv ?? []), ...Object.values(c.headers ?? {}).flatMap((v) => [...String(v).matchAll(/\$\{([A-Za-z_]\w*)\}/g)].map((m) => m[1]!))]
const hostOf = (u: string): string => {
  try {
    return new URL(u).host
  } catch {
    return u
  }
}

export class Connections {
  constructor(private readonly d: ConnectionsDeps) {}

  async list(): Promise<ConnectionView[]> {
    const uses = await secretUses()
    const rules = sharingRules()
    const out: ConnectionView[] = []
    const gh = await this.d.github.status()
    if (gh.state === 'connected' || gh.state === 'choose') {
      const copies = (await this.d.github.copies()).filter((c) => existsSync(c.folder))
      out.push({
        id: 'github',
        name: 'GitHub',
        ...(gh.login ? { account: gh.login } : {}),
        host: 'github.com',
        state: gh.open.length ? 'on' : 'choose',
        matter: 'work',
        // Reading what is open is what it was opened for; a push always raises its own card (github/broker.ts).
        rules: { read: 'allow', change: gh.open.some((r) => r.access === 'write') ? 'ask' : 'never', remove: gh.open.some((r) => r.access === 'write') ? 'ask' : 'never' },
        fixed: true,
        places: gh.open,
        copies,
        ...(gh.endsAt ? { endsAt: gh.endsAt } : {}),
        ...(uses['VARA_GITHUB_TOKEN'] ? { lastUsed: uses['VARA_GITHUB_TOKEN'] } : {}),
      })
    }
    const servers = this.d.servers()
    for (const v of this.d.hub.view(servers)) {
      const known = findConnector(v.name)
      const tools = this.d.hub.toolsOf(v.name)
      const verbs = (verb: Verb): string[] => tools.filter((t) => verbOf(t) === verb).map((t) => t.name)
      const matter = matterFor(v.name, tools)
      const oauth = v.config.oauth ? await oauthStatus(v.name).catch(() => null) : null
      const last = keysOf(v.config).map((k) => uses[k]).filter(Boolean).sort().at(-1)
      out.push({
        id: v.name,
        name: known?.name ?? v.name,
        host: v.config.url ? hostOf(v.config.url) : 'this machine',
        state: v.status === 'ready' ? 'on' : v.status === 'disabled' ? 'off' : v.needsAuth ? 'ended' : v.status === 'error' ? 'error' : 'starting',
        ...(v.error ? { error: scrubAll(v.error).slice(0, 200) } : {}),
        matter,
        rules: Object.fromEntries(VERBS.map((verb) => [verb, answerFor({ connection: v.name, verb, matter }, rules)])) as Record<Verb, Answer>,
        can: { read: verbs('read'), change: verbs('change'), remove: verbs('remove') },
        ...(oauth?.expiresAt && !oauth.canRefresh ? { endsAt: new Date(oauth.expiresAt).toISOString() } : {}),
        ...(last ? { lastUsed: last } : {}),
      })
    }
    return out
  }

  /** `null`: back to the default. GitHub's are set repository by repository instead. */
  async rule(id: string, verb: string, answer: Answer | null): Promise<ConnectionView[]> {
    if (!ID.test(id) || !this.d.servers()[id]) throw new Error('There is no such connection.')
    setSharing('connections', id, verb, answer)
    audit({ who: 'owner', what: 'rule', kind: 'connect', text: `${id}: ${verb} ${answer ?? 'as usual'}`, to: id, result: 'done' })
    return this.list()
  }

  /**
   * Cut it now: sign out on the other side where that is offered, forget its keys, take it out of the settings.
   * `copies`: also delete the folders VARA copied from it, those that hold nothing which exists only there.
   */
  async cut(id: string, copies: boolean): Promise<{ ended: 'yes' | 'unsure' | 'local'; deleted: string[]; kept: Array<{ folder: string; why: string }> }> {
    const deleted: string[] = []
    const kept: Array<{ folder: string; why: string }> = []
    if (id === 'github') {
      const made = copies ? await this.d.github.copies() : []
      const { ended } = await this.d.github.signOut()
      for (const c of made) {
        const why = onlyHere(c.folder, c.repo)
        if (why) kept.push({ folder: c.folder, why })
        else if (existsSync(c.folder)) {
          await rm(c.folder, { recursive: true, force: true })
          deleted.push(c.folder)
          audit({ who: 'owner', what: 'did', kind: 'files', text: `Deleted the copy of ${c.repo} in ${c.folder}`, result: 'done' })
        }
      }
      return { ended, deleted, kept }
    }
    const c = ID.test(id) ? this.d.servers()[id] : undefined
    if (!c) throw new Error('There is no such connection.')
    let ended: 'yes' | 'unsure' | 'local' = 'local'
    if (c.oauth) ended = (await oauthLogout(id).catch(() => ({ revoked: false }))).revoked ? 'yes' : 'unsure'
    const others = Object.entries(this.d.servers()).filter(([n]) => n !== id).flatMap(([, o]) => keysOf(o))
    await this.d.removeServer(id)
    // A key another connection uses too stays.
    for (const k of keysOf(c)) if (!others.includes(k)) await deleteSecret(k)
    forgetSharing('connections', id)
    audit({ who: 'owner', what: 'disconnected', kind: 'connect', text: id, to: c.url ? hostOf(c.url) : 'this machine', result: ended === 'unsure' ? 'unsure' : 'done' })
    return { ended, deleted, kept }
  }
}

function matterFor(id: string, tools: Array<{ name: string; description: string }>): Matter {
  const of = tools.map((t) => matterOf(id, t.name, t.description))
  return of.find((m) => m !== 'work' && m !== 'files') ?? of.find((m) => m !== 'work') ?? matterOf(id, '')
}

/** Why a copy must not be deleted: work in it that is nowhere else, or it is no longer the copy VARA made. Null: nothing is lost. */
function onlyHere(folder: string, repo: string): string | null {
  if (!existsSync(folder)) return null
  const git = (...a: string[]): { ok: boolean; out: string } => {
    const r = spawnSync('git', a, { cwd: folder, encoding: 'utf8', timeout: 20_000, windowsHide: true })
    return { ok: r.status === 0, out: (r.stdout ?? '').trim() }
  }
  const top = git('rev-parse', '--show-toplevel')
  if (!top.ok || realpathSync(top.out) !== realpathSync(folder)) return 'it is no longer the copy VARA made'
  if (!git('remote', 'get-url', 'origin').out.toLowerCase().includes(repo.toLowerCase())) return 'it is no longer the copy VARA made'
  const dirty = git('status', '--porcelain')
  if (!dirty.ok || dirty.out) return 'it has changes that are not committed'
  const ahead = git('log', '--branches', '--not', '--remotes', '--oneline', '-1')
  if (!ahead.ok || ahead.out) return 'it has commits that are not on GitHub'
  return git('stash', 'list').out ? 'it has stashed changes' : null
}
