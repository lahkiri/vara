import { registerSecret } from '../security/redact.js'
import { deleteSecret, getSecretsForScope, setSecret } from '../security/vault.js'
import type { GithubStatus, GithubRepo } from '../core/github-status.js'
import { githubClientId, installPage, KEY_PAGE } from './app.js'

/**
 * The owner's GitHub on this machine: signed in with a code (GitHub's device flow, for VARA's GitHub App) or with a key
 * made on GitHub for chosen repositories. Kept in the encrypted vault; git and gh get it through the environment of the
 * owner's commands (never on a command line, in an address or in .git/config), a guest's never.
 */

/** One vault entry for all of it. Its name is VARA's own: commands never see the entry itself (shell-env.ts). */
export const GITHUB_SECRET = 'VARA_GITHUB_TOKEN'
/** Where a token given to the older GitHub connector is. */
const OLD_KEY = 'GITHUB_PERSONAL_ACCESS_TOKEN'
/** A sign-in lasts eight hours; it is renewed this long before its end, so that no push falls into the gap. */
const RENEW_MS = 20 * 60_000

interface Kept {
  kind: 'app' | 'key'
  token: string
  login: string
  id: number
  refresh?: string
  /** ms; absent: GitHub ends it on its own date. */
  expires?: number
}

export interface GithubDeps {
  fetch?: typeof fetch
  now?: () => number
  clientId?: () => string
  /** The vault (tests bring their own). */
  read?: () => Promise<Record<string, string>>
  write?: (value: string) => Promise<void>
  forget?: () => Promise<void>
  /** Tests: seconds are this many ms. */
  second?: number
}

/** `code` is one of core/problem.ts, for the words the person reads. */
export class GithubProblem extends Error {
  constructor(message: string, readonly code: 'key_refused' | 'provider_down' | 'gone' | 'not_allowed' | 'signed_out' | 'invalid') {
    super(message)
  }
}

export class GithubAccount {
  private waiting: { code: string; url: string; expiresAt: number; stopped: boolean } | null = null
  private failed: GithubStatus['failed']
  private renewing: Promise<Kept | null> | null = null
  private installed: boolean | null = null

  constructor(private readonly d: GithubDeps = {}) {}

  private get now(): number {
    return (this.d.now ?? Date.now)()
  }
  private get clientId(): string {
    return (this.d.clientId ?? githubClientId)()
  }

  private async vault(): Promise<Record<string, string>> {
    return (this.d.read ?? (() => getSecretsForScope('global')))()
  }

  private async kept(): Promise<Kept | null> {
    const raw = (await this.vault().catch(() => ({}) as Record<string, string>))[GITHUB_SECRET]
    if (!raw) return null
    try {
      const k = JSON.parse(raw) as Kept
      if (!k.token) return null
      registerSecret(k.token, GITHUB_SECRET)
      if (k.refresh) registerSecret(k.refresh, GITHUB_SECRET)
      return k
    } catch {
      return null
    }
  }

  private async keep(k: Kept): Promise<Kept> {
    registerSecret(k.token, GITHUB_SECRET)
    if (k.refresh) registerSecret(k.refresh, GITHUB_SECRET)
    await (this.d.write ?? ((v: string) => setSecret(GITHUB_SECRET, v).then(() => undefined)))(JSON.stringify(k))
    this.failed = undefined
    this.installed = null
    return k
  }

  async status(): Promise<GithubStatus> {
    const more = { signIn: !!this.clientId, keyUrl: KEY_PAGE }
    const k = await this.kept()
    if (k) {
      // Signed in, but no repository was opened to the app yet: GitHub asks that on a page of its own.
      if (k.kind === 'app' && this.installed !== true) this.installed = await this.hasInstall().catch(() => null)
      return { state: k.kind === 'app' && this.installed === false ? 'choose' : 'connected', login: k.login, installUrl: installPage(), ...more }
    }
    if (this.waiting) return { state: 'waiting', code: this.waiting.code, url: this.waiting.url, expiresAt: new Date(this.waiting.expiresAt).toISOString(), ...more }
    return { state: 'off', ...(this.failed ? { failed: this.failed } : {}), ...more }
  }

  /* ---------------- signing in ---------------- */

  private async post(url: string, body: Record<string, string>): Promise<Record<string, unknown>> {
    const r = await this.reach(url, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return ((await r.json().catch(() => null)) as Record<string, unknown> | null) ?? {}
  }

  private async reach(url: string, init: RequestInit): Promise<Response> {
    try {
      return await (this.d.fetch ?? fetch)(url, { ...init, signal: AbortSignal.timeout(20_000) })
    } catch {
      throw new GithubProblem('GitHub did not answer', 'provider_down')
    }
  }

  /** Get a code for the person to type on GitHub, and wait for their yes in the background. */
  async start(): Promise<GithubStatus> {
    if (!this.clientId) throw new GithubProblem('this VARA has no GitHub App to sign in with', 'invalid')
    if (this.waiting && this.waiting.expiresAt - this.now > 60_000) return this.status()
    if (this.waiting) this.waiting.stopped = true
    this.failed = undefined
    const a = await this.post('https://github.com/login/device/code', { client_id: this.clientId })
    const device = String(a['device_code'] ?? '')
    const code = String(a['user_code'] ?? '')
    if (!device || !code) throw new GithubProblem(String(a['error_description'] ?? a['error'] ?? 'GitHub gave no code'), 'provider_down')
    // Only GitHub's own page is ever opened, whatever the answer says.
    const said = String(a['verification_uri'] ?? '')
    const run = { code, url: said.startsWith('https://github.com/') ? said : 'https://github.com/login/device', expiresAt: this.now + Number(a['expires_in'] ?? 900) * 1000, stopped: false }
    this.waiting = run
    void this.wait(run, device, Math.max(1, Number(a['interval'] ?? 5)))
    return this.status()
  }

  private async wait(run: NonNullable<GithubAccount['waiting']>, device: string, interval: number): Promise<void> {
    const over = (failed?: GithubStatus['failed']): void => {
      if (this.waiting !== run) return
      this.waiting = null
      this.failed = failed
    }
    while (!run.stopped) {
      await new Promise((r) => setTimeout(r, interval * (this.d.second ?? 1000)).unref?.())
      if (run.stopped) return
      if (this.now >= run.expiresAt) return over('expired')
      let a: Record<string, unknown>
      try {
        a = await this.post('https://github.com/login/oauth/access_token', { client_id: this.clientId, device_code: device, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' })
      } catch {
        continue // the network came and went: the code is still good
      }
      if (typeof a['access_token'] === 'string') {
        try {
          const who = await this.who(a['access_token'])
          if (!run.stopped) await this.keep(this.fromAnswer(a, who))
          over()
        } catch {
          over('refused')
        }
        return
      }
      const e = String(a['error'] ?? '')
      if (e === 'authorization_pending') continue
      if (e === 'slow_down') interval = Math.max(interval + 5, Number(a['interval'] ?? 0))
      else if (e === 'access_denied') return over('denied')
      else if (e === 'expired_token') return over('expired')
      else if (e) return over('refused')
    }
  }

  private fromAnswer(a: Record<string, unknown>, who: { login: string; id: number }): Kept {
    return {
      kind: 'app',
      token: String(a['access_token']),
      ...who,
      ...(typeof a['refresh_token'] === 'string' ? { refresh: a['refresh_token'] } : {}),
      ...(Number(a['expires_in']) > 0 ? { expires: this.now + Number(a['expires_in']) * 1000 } : {}),
    }
  }

  cancel(): void {
    if (this.waiting) this.waiting.stopped = true
    this.waiting = null
    this.failed = undefined
  }

  /** A key the person made on GitHub: asked before it is kept. */
  async useKey(typed: string): Promise<GithubStatus> {
    const token = typed.trim()
    if (!/^[\w-]{20,400}$/.test(token)) throw new GithubProblem('that is not a GitHub key', 'invalid')
    registerSecret(token, GITHUB_SECRET)
    const who = await this.who(token)
    this.cancel()
    await this.keep({ kind: 'key', token, ...who })
    return this.status()
  }

  /** The key of the older GitHub connector does the same work: nobody should make a second one. */
  async adopt(): Promise<void> {
    if (await this.kept()) return
    const old = (await this.vault().catch(() => ({}) as Record<string, string>))[OLD_KEY]
    if (old) await this.useKey(old).catch(() => undefined)
  }

  async signOut(): Promise<void> {
    this.cancel()
    this.installed = null
    await (this.d.forget ?? (() => deleteSecret(GITHUB_SECRET).then(() => undefined)))()
  }

  /* ---------------- using it ---------------- */

  private async who(token: string): Promise<{ login: string; id: number }> {
    const u = (await this.api('/user', token)) as { login?: string; id?: number }
    if (!u.login) throw new GithubProblem('GitHub did not say whose key this is', 'key_refused')
    return { login: u.login, id: Number(u.id ?? 0) }
  }

  private async api(path: string, token: string): Promise<unknown> {
    const r = await this.reach(`https://api.github.com${path}`, { headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'user-agent': 'vara', 'x-github-api-version': '2022-11-28' } })
    if (r.status === 401) throw new GithubProblem('GitHub refused this key', 'key_refused')
    if (r.status === 403 || r.status === 429) throw new GithubProblem('GitHub refused: this key does not open that, or too many requests were made', 'not_allowed')
    if (r.status === 404) throw new GithubProblem('GitHub does not show that to this account', 'gone')
    if (!r.ok) throw new GithubProblem(`GitHub answered ${r.status}`, 'provider_down')
    return r.json()
  }

  /** The token to use now, renewed when it is about to end. Null: not connected (any more). */
  private async fresh(): Promise<Kept | null> {
    const k = await this.kept()
    if (!k || k.kind === 'key' || !k.expires || k.expires - this.now > RENEW_MS) return k
    // A refresh key works once: two sessions that start together share one renewal.
    this.renewing ??= this.renew(k).finally(() => (this.renewing = null))
    return this.renewing
  }

  private async renew(k: Kept): Promise<Kept | null> {
    const still = k.expires! > this.now ? k : null
    if (!k.refresh) return still
    try {
      const a = await this.post('https://github.com/login/oauth/access_token', { client_id: this.clientId, grant_type: 'refresh_token', refresh_token: k.refresh })
      if (typeof a['access_token'] === 'string') return await this.keep(this.fromAnswer(a, { login: k.login, id: k.id }))
      // GitHub ended the sign-in (not used for months, or taken back there): the card comes again next time.
      if (a['error']) await this.signOut()
      return null
    } catch {
      return still
    }
  }

  private async need(): Promise<Kept> {
    const k = await this.fresh()
    if (!k) throw new GithubProblem('not connected to GitHub', 'signed_out')
    return k
  }

  private async hasInstall(): Promise<boolean> {
    const k = await this.need()
    return ((await this.api('/user/installations?per_page=1', k.token)) as { total_count?: number }).total_count !== 0
  }

  /** The repositories this sign-in opens, the ones worked on last first. */
  async repos(): Promise<GithubRepo[]> {
    const k = await this.need()
    type Row = { full_name?: string; private?: boolean; pushed_at?: string; description?: string | null; permissions?: { push?: boolean } }
    const rows: Row[] = []
    if (k.kind === 'app') {
      const list = ((await this.api('/user/installations?per_page=100', k.token)) as { installations?: Array<{ id: number }> }).installations ?? []
      this.installed = list.length > 0
      for (const i of list.slice(0, 20)) {
        for (let page = 1; page <= 3; page++) {
          const got = ((await this.api(`/user/installations/${i.id}/repositories?per_page=100&page=${page}`, k.token)) as { repositories?: Row[] }).repositories ?? []
          rows.push(...got)
          if (got.length < 100) break
        }
      }
    } else {
      for (let page = 1; page <= 3; page++) {
        const got = (await this.api(`/user/repos?per_page=100&sort=pushed&page=${page}`, k.token)) as Row[]
        rows.push(...got)
        if (got.length < 100) break
      }
    }
    return rows
      .filter((r) => r.full_name)
      .sort((a, b) => String(b.pushed_at ?? '').localeCompare(String(a.pushed_at ?? '')))
      .map((r) => ({ name: r.full_name!, private: !!r.private, ...(r.pushed_at ? { pushedAt: r.pushed_at } : {}), ...(r.description ? { about: r.description.slice(0, 200) } : {}), ...(r.permissions && !r.permissions.push ? { readOnly: true as const } : {}) }))
  }

  /**
   * What git and gh need to work as the owner. The helper reads the token from the environment, so it is on no command
   * line and in no file; it answers for github.com over HTTPS only. Empty when not connected.
   */
  async env(base: NodeJS.ProcessEnv = {}): Promise<Record<string, string>> {
    const k = await this.fresh().catch(() => null)
    if (!k) return {}
    const n = Math.max(0, Number(base['GIT_CONFIG_COUNT'] ?? 0) || 0)
    const git = (i: number, key: string, value: string): Record<string, string> => ({ [`GIT_CONFIG_KEY_${n + i}`]: key, [`GIT_CONFIG_VALUE_${n + i}`]: value })
    return {
      GH_TOKEN: k.token,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: String(n + 2),
      // The empty one first: a helper of the machine (a keychain, another account) is not asked for github.com.
      ...git(0, 'credential.https://github.com.helper', ''),
      ...git(1, 'credential.https://github.com.helper', '!f() { test "$1" = get && printf "username=x-access-token\\npassword=%s\\n" "$GH_TOKEN"; }; f'),
    }
  }

  /** Name and address for commits made here, GitHub's private address, so that they count as the owner's. */
  async author(): Promise<{ name: string; email: string } | null> {
    const k = await this.kept()
    return k ? { name: k.login, email: k.id ? `${k.id}+${k.login}@users.noreply.github.com` : `${k.login}@users.noreply.github.com` } : null
  }
}

/** One per VARA process: the card, the settings and every session's commands share it. */
export const github = new GithubAccount()
