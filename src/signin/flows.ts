import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify, type JsonWebKey } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { VARA_HOME } from '../config/paths.js'
import { checkEndpoint, parsePasted } from '../mcp/oauth.js'
import { scrubAll } from '../security/redact.js'
import { askToken, type SignedIn } from './tokens.js'

/**
 * Signing in to a provider in the browser. Each attempt opens a door on this machine only, for the browser to come back
 * to, with a secret of its own (state) and a proof that the one who began it is the one who ends it (PKCE). Where the
 * browser is on another device, the address it ended up on is pasted instead.
 */
export interface Attempt<T> {
  /** To open in the browser. */
  url: string
  redirect: string
  done: Promise<T>
  /** The address the browser ended up on, when it could not reach this machine. */
  paste(text: string): Promise<void>
  cancel(): void
}

export const LIMIT_MS = 10 * 60_000
const b64 = (n: number): string => randomBytes(n).toString('base64url')
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

const PAGE = (title: string, body: string): string =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>VARA</title><body style="font:16px/1.5 system-ui;max-width:30rem;margin:18vh auto;padding:0 1rem"><h1 style="font-size:1.4rem">${title}</h1><p>${body}</p></body></html>`

async function open(ports: number[]): Promise<{ server: Server; port: number }> {
  let last: Error | undefined
  for (const port of ports) {
    const server = createServer()
    try {
      await new Promise<void>((done, fail) => (server.once('error', fail), server.listen(port, '127.0.0.1', done)))
      return { server, port: (server.address() as AddressInfo).port }
    } catch (e) {
      last = e as Error
    }
  }
  throw new Error(`could not open a door for the browser: ${last?.message ?? 'no port is free'}`)
}

interface Door<T> {
  /** Ports to try, in order; 0 is any. */
  ports: number[]
  path: string
  /** Checked against the answer; absent where the provider gives none back (the path is the secret then). */
  state?: string
  address: (redirect: string) => string
  finish: (answer: URLSearchParams, redirect: string) => Promise<T>
  limitMs?: number
}

export async function door<T>(d: Door<T>): Promise<Attempt<T>> {
  const { server, port } = await open(d.ports)
  const redirect = `http://127.0.0.1:${port}${d.path}`
  let settled = false
  let yes!: (v: T) => void
  let no!: (e: Error) => void
  const done = new Promise<T>((a, b) => ((yes = a), (no = b)))
  done.catch(() => undefined)
  const shut = (): void => {
    clearTimeout(limit)
    server.close()
    // The browser gets its page first; connections it holds open for later are cut.
    setTimeout(() => server.closeAllConnections(), 1_500).unref()
  }
  const end = (e: Error): void => {
    if (settled) return
    settled = true
    shut()
    no(e)
  }
  const limit = setTimeout(() => end(new Error('nobody finished the sign-in in time')), d.limitMs ?? LIMIT_MS)
  limit.unref()
  const take = async (answer: URLSearchParams): Promise<void> => {
    if (settled) throw new Error('this sign-in is over; start it again')
    if (d.state !== undefined && !same(answer.get('state') ?? '', d.state)) throw new Error('this answer does not belong to this sign-in')
    const said = answer.get('error')
    if (said) {
      const e = new Error(said === 'access_denied' ? 'you did not allow it' : scrubAll(`the provider said: ${said}${answer.get('error_description') ? ` (${answer.get('error_description')!.slice(0, 200)})` : ''}`))
      end(e)
      throw e
    }
    if (!answer.get('code')) throw new Error('there is no code in this address')
    // A code works once: whatever comes after it is not listened to.
    settled = true
    try {
      yes(await d.finish(answer, redirect))
    } catch (e) {
      no(e as Error)
      throw e
    } finally {
      shut()
    }
  }
  server.on('request', (req, res) => {
    const u = new URL(req.url ?? '/', redirect)
    const page = (status: number, title: string, body: string): void => void res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", connection: 'close' }).end(PAGE(title, body))
    if (req.method !== 'GET' || u.pathname !== d.path) return page(404, 'Nothing here', 'This address is only for a sign-in that VARA began.')
    take(u.searchParams).then(
      () => page(200, 'You are signed in', 'You can close this page and go back to VARA.'),
      (e: Error) => page(400, 'That did not work', e.message.replace(/[<>&"]/g, ' ')),
    )
  })
  server.on('error', (e) => end(e))
  return {
    url: d.address(redirect),
    redirect,
    done,
    paste: (text) => take(parsePasted(text)),
    cancel: () => end(new Error('cancelled')),
  }
}

const pkce = (): { verifier: string; challenge: string } => {
  const verifier = b64(48)
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

/* ---------------- OpenRouter: the sign-in makes a key of the person's own ---------------- */

export async function openRouterSignIn(get: typeof fetch = fetch, at = 'https://openrouter.ai'): Promise<Attempt<string>> {
  const { verifier, challenge } = pkce()
  return door<string>({
    ports: [0],
    path: `/openrouter/${randomUUID()}`,
    address: (redirect) => `${at}/auth?${new URLSearchParams({ callback_url: redirect, code_challenge: challenge, code_challenge_method: 'S256' })}`,
    finish: async (answer) => {
      const res = await get(`${at}/api/v1/auth/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: answer.get('code'), code_verifier: verifier, code_challenge_method: 'S256' }), signal: AbortSignal.timeout(30_000) })
      const j = (await res.json().catch(() => ({}))) as { key?: string; error?: { message?: string } }
      if (!res.ok || !j.key) throw new Error(scrubAll(`OpenRouter gave no key (${res.status})${j.error?.message ? `: ${j.error.message}` : ''}`))
      return j.key
    },
  })
}

/* ---------------- ChatGPT: OpenAI's way for open-source programs ---------------- */

/** developers.openai.com/siwc/token-sharing-open-source: the program registers itself under its own name while the person signs in. */
const OPENAI = { issuer: 'https://auth.openai.com', resource: 'https://api.openai.com/v1', first: 'dynamic_agent_client', scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', plan: 'chatgpt.tokens.use.direct' }
export const CHATGPT_USAGE = 'https://chatgpt.com/settings/usage'

/** What OpenAI knows this VARA by: made once, no secret, and kept through signing out. */
interface Host { hostId: string; clientId?: string; subject?: string }
const hostFile = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'chatgpt-host.json')
function host(): Host {
  try {
    const h = JSON.parse(readFileSync(hostFile(), 'utf8')) as Host
    if (/^urn:uuid:[0-9a-f-]{36}$/.test(h.hostId)) return h
  } catch {
    /* the first time */
  }
  const h: Host = { hostId: `urn:uuid:${randomUUID()}` }
  keepHost(h)
  return h
}
function keepHost(h: Host): void {
  if (!existsSync(join(hostFile(), '..'))) mkdirSync(join(hostFile(), '..'), { recursive: true })
  writeFileSync(hostFile(), JSON.stringify(h), { mode: 0o600 })
}

/** Is this identity really from there, for this sign-in, and still valid? Throws otherwise. */
export async function checkIdentity(token: string, want: { issuer: string; audience: string; nonce: string }, get: typeof fetch = fetch): Promise<{ sub: string; email?: string }> {
  const [h, p, s] = token.split('.')
  if (!h || !p || !s) throw new Error('the identity in the answer cannot be read')
  const read = (x: string): Record<string, unknown> => JSON.parse(Buffer.from(x, 'base64url').toString('utf8')) as Record<string, unknown>
  const [head, body] = [read(h), read(p)]
  const conf = (await (await get(`${want.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(20_000) })).json()) as { jwks_uri?: string }
  if (!conf.jwks_uri || new URL(conf.jwks_uri).protocol !== new URL(want.issuer).protocol) throw new Error('the provider does not say how its identities are signed')
  const { keys } = (await (await get(conf.jwks_uri, { signal: AbortSignal.timeout(20_000) })).json()) as { keys: Array<JsonWebKey & { kid?: string }> }
  const key = keys.find((k) => k.kid === head['kid'])
  const alg = { RS256: { key: {}, hash: 'sha256' }, ES256: { key: { dsaEncoding: 'ieee-p1363' as const }, hash: 'sha256' } }[String(head['alg'])]
  if (!key || !alg || !verify(alg.hash, Buffer.from(`${h}.${p}`), { key: createPublicKey({ key, format: 'jwk' }), ...alg.key }, Buffer.from(s, 'base64url'))) throw new Error('the identity in the answer is not signed by the provider')
  const aud = Array.isArray(body['aud']) ? body['aud'] : [body['aud']]
  if (body['iss'] !== want.issuer || !aud.includes(want.audience) || body['nonce'] !== want.nonce || Number(body['exp']) * 1000 < Date.now() || typeof body['sub'] !== 'string') throw new Error('the identity in the answer is not for this sign-in')
  return { sub: body['sub'], ...(typeof body['email'] === 'string' ? { email: body['email'] } : {}) }
}

export async function chatGptSignIn(get: typeof fetch = fetch, o: { issuer?: string; ports?: number[] } = {}): Promise<Attempt<SignedIn>> {
  const issuer = o.issuer ?? OPENAI.issuer
  const { verifier, challenge } = pkce()
  const [state, nonce] = [b64(32), b64(32)]
  const h = host()
  const tokenUrl = `${issuer}/api/accounts/oauth/token`
  return door<SignedIn>({
    // OpenAI's own example port first; only the port may differ from sign-in to sign-in.
    ports: o.ports ?? [1455, 0],
    path: '/auth/callback',
    state,
    address: (redirect) =>
      `${issuer}/api/accounts/authorize?${new URLSearchParams({
        client_id: h.clientId ?? OPENAI.first,
        ...(h.clientId ? {} : { agent_name_hint: 'VARA' }),
        ext_agent_host_id: h.hostId,
        response_type: 'code',
        redirect_uri: redirect,
        scope: OPENAI.scope,
        resource: OPENAI.resource,
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })}`,
    finish: async (answer, redirect) => {
      const given = answer.get('client_id')?.trim()
      if (h.clientId && given && given !== h.clientId) throw new Error('the answer is for another registration')
      const clientId = h.clientId ?? given
      if (!clientId || clientId === OPENAI.first) throw new Error('OpenAI did not register VARA; start the sign-in again')
      // Kept before the code is used: a code can fail, the registration stays.
      if (!h.clientId) keepHost({ ...h, clientId })
      const t = await askToken(tokenUrl, { grant_type: 'authorization_code', client_id: clientId, code: answer.get('code')!, code_verifier: verifier, redirect_uri: redirect, resource: OPENAI.resource }, get)
      if (!t.idToken) throw new Error('OpenAI did not say who signed in')
      const who = await checkIdentity(t.idToken, { issuer, audience: clientId, nonce }, get)
      if (!(t.scope ?? '').split(/\s+/).includes(OPENAI.plan)) throw new Error('you signed in, but did not allow VARA to use your ChatGPT plan. Sign in again and allow it, or use an API key')
      return { oauth: 1, access: t.access, ...(t.refresh ? { refresh: t.refresh } : {}), ...(t.expires ? { expires: t.expires } : {}), tokenUrl, clientId, resource: OPENAI.resource, revokeUrl: `${issuer}/api/accounts/oauth/revoke`, ...(who.email ? { who: who.email } : {}), idToken: t.idToken }
    },
  })
}

/* ---------------- any other provider with OAuth ---------------- */

export interface OwnOAuth {
  authorizeUrl: string
  tokenUrl: string
  clientId: string
  clientSecret?: string
  scope?: string
}
/** Said on the form: many providers want to know the way back beforehand, so it never changes. */
export const OWN_PORT = 17455
export const OWN_REDIRECT = `http://127.0.0.1:${OWN_PORT}/callback`

export async function ownSignIn(p: OwnOAuth, get: typeof fetch = fetch, o: { port?: number; loopback?: boolean } = {}): Promise<Attempt<SignedIn>> {
  for (const [url, what] of [[p.authorizeUrl, 'the sign-in address'], [p.tokenUrl, 'the token address']] as const) checkEndpoint(url, what, o.loopback ?? false)
  if (!p.clientId.trim()) throw new Error('the client ID is missing')
  const { verifier, challenge } = pkce()
  const state = b64(32)
  const client = { client_id: p.clientId.trim(), ...(p.clientSecret ? { client_secret: p.clientSecret } : {}) }
  return door<SignedIn>({
    ports: [o.port ?? OWN_PORT],
    path: '/callback',
    state,
    address: (redirect) => {
      const u = new URL(p.authorizeUrl)
      for (const [k, v] of Object.entries({ response_type: 'code', client_id: client.client_id, redirect_uri: redirect, state, code_challenge: challenge, code_challenge_method: 'S256', ...(p.scope?.trim() ? { scope: p.scope.trim() } : {}) })) u.searchParams.set(k, v)
      return u.toString()
    },
    finish: async (answer, redirect) => {
      const t = await askToken(p.tokenUrl, { grant_type: 'authorization_code', code: answer.get('code')!, redirect_uri: redirect, code_verifier: verifier, ...client }, get)
      return { oauth: 1, access: t.access, ...(t.refresh ? { refresh: t.refresh } : {}), ...(t.expires ? { expires: t.expires } : {}), tokenUrl: p.tokenUrl, clientId: client.client_id, ...(p.clientSecret ? { clientSecret: p.clientSecret } : {}) }
    },
  })
}
