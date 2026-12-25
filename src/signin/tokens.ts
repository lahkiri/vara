import { registerSecret, scrubAll } from '../security/redact.js'
import { deleteSecret, getSecretsForScope, setSecret } from '../security/vault.js'

/**
 * A provider used with a sign-in instead of a key. What the sign-in gave lies in the vault, encrypted, under the name the
 * provider's key would have: `resolveApiKey` meets it there and gets a token that is valid now. Nothing in the settings
 * says more than that name, so an older VARA that reads them only finds a key it cannot use.
 */
export interface SignedIn {
  oauth: 1
  access: string
  refresh?: string
  /** When `access` ends (ms). Absent: it does not say. */
  expires?: number
  tokenUrl: string
  clientId: string
  clientSecret?: string
  resource?: string
  revokeUrl?: string
  /** Who signed in, as the provider names them. */
  who?: string
  idToken?: string
}

export function signedIn(value: string): SignedIn | null {
  if (!value.startsWith('{"oauth":1,')) return null
  try {
    const v = JSON.parse(value) as SignedIn
    return typeof v.access === 'string' && typeof v.tokenUrl === 'string' && typeof v.clientId === 'string' ? v : null
  } catch {
    return null
  }
}

/** Kept in this order, so that it is recognised by its first letters. */
export async function keepSignIn(name: string, s: SignedIn): Promise<void> {
  const { oauth: _o, ...rest } = s
  for (const v of [s.access, s.refresh, s.idToken, s.clientSecret]) if (v) registerSecret(v, name)
  await setSecret(name, JSON.stringify({ oauth: 1, ...rest }))
}

const MARGIN_MS = 3 * 60_000
/** Words for "this sign-in is over", which only the person can change. */
const ENDED = /invalid_grant|invalid_refresh_token|token_expired|refresh_token_(?:expired|invalidated|reused)/

export interface TokenAnswer {
  access: string
  refresh?: string
  expires?: number
  idToken?: string
  scope?: string
}

export async function askToken(url: string, body: Record<string, string>, get: typeof fetch = fetch): Promise<TokenAnswer> {
  const res = await get(url, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), redirect: 'error', signal: AbortSignal.timeout(30_000) })
  const text = await res.text()
  let j: Record<string, unknown> = {}
  try {
    j = JSON.parse(text) as Record<string, unknown>
  } catch {
    // Some answer in the form of an address (GitHub's older way).
    j = Object.fromEntries(new URLSearchParams(text))
  }
  const said = (v: unknown): string => (typeof v === 'string' ? v : v && typeof v === 'object' ? String((v as { code?: unknown; message?: unknown }).code ?? (v as { message?: unknown }).message ?? '') : '')
  if (!res.ok || typeof j['access_token'] !== 'string') throw new Error(scrubAll(`the sign-in was refused (${res.status}): ${[said(j['error']), said(j['error_description'])].filter(Boolean).join(', ').slice(0, 200) || 'no reason given'}`))
  const lasts = Number(j['expires_in'])
  return {
    access: j['access_token'],
    ...(typeof j['refresh_token'] === 'string' ? { refresh: j['refresh_token'] } : {}),
    ...(lasts > 0 ? { expires: Date.now() + lasts * 1000 } : {}),
    ...(typeof j['id_token'] === 'string' ? { idToken: j['id_token'] } : {}),
    ...(typeof j['scope'] === 'string' ? { scope: j['scope'] } : {}),
  }
}

const renewing = new Map<string, Promise<string>>()

/** A token that is valid now, renewed when it is about to end. One renewal at a time: a used refresh token is gone. */
export function freshToken(name: string, s: SignedIn, get: typeof fetch = fetch): Promise<string> {
  for (const v of [s.access, s.refresh, s.clientSecret]) if (v) registerSecret(v, name)
  if (!s.expires || s.expires - MARGIN_MS > Date.now()) return Promise.resolve(s.access)
  const under = renewing.get(name)
  if (under) return under
  const run = (async () => {
    // Another VARA on this machine may have done it meanwhile.
    const now = signedIn((await getSecretsForScope('global'))[name] ?? '') ?? s
    if (now.access !== s.access && (now.expires ?? 0) - MARGIN_MS > Date.now()) return now.access
    if (!now.refresh) throw new Error('401: this sign-in has ended. Sign in again in Settings → Models.')
    const t = await askToken(now.tokenUrl, { grant_type: 'refresh_token', refresh_token: now.refresh, client_id: now.clientId, ...(now.clientSecret ? { client_secret: now.clientSecret } : {}), ...(now.resource ? { resource: now.resource } : {}) }, get).catch((e: Error) => {
      throw new Error(ENDED.test(e.message) ? '401: this sign-in has ended. Sign in again in Settings → Models.' : `could not renew the sign-in: ${e.message}`)
    })
    await keepSignIn(name, { ...now, access: t.access, ...(t.refresh ? { refresh: t.refresh } : {}), ...(t.expires ? { expires: t.expires } : {}), ...(t.idToken ? { idToken: t.idToken } : {}) })
    return t.access
  })().finally(() => renewing.delete(name))
  renewing.set(name, run)
  return run
}

/** Is this name a sign-in, and whose? */
export async function whoIsIn(name: string): Promise<{ who?: string } | null> {
  if (!name) return null
  const s = signedIn((await getSecretsForScope('global').catch(() => ({}) as Record<string, string>))[name] ?? '')
  return s ? { ...(s.who ? { who: s.who } : {}) } : null
}

/** Sign out: told to the provider where it takes that, and forgotten here in any case. */
export async function signOut(name: string, get: typeof fetch = fetch): Promise<{ told: boolean }> {
  const s = signedIn((await getSecretsForScope('global'))[name] ?? '')
  let told = false
  if (s?.revokeUrl && s.refresh) {
    told = await get(s.revokeUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: s.refresh, token_type_hint: 'refresh_token', client_id: s.clientId }), signal: AbortSignal.timeout(15_000) }).then((r) => r.ok, () => false)
  }
  await deleteSecret(name)
  return { told }
}
