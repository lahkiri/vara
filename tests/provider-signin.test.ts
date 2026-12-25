import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { VARA_HOME } from '../src/config/paths.js'
import { DEFAULT_CONFIG, NO_PROVIDER, type VaraConfig } from '../src/config/config.js'
import { activate } from '../src/config/providers.js'
import { chatGptProvider, chatGptModels, responsesInput } from '../src/llm/responses.js'
import type { ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { buildProvider, keySource, resolveApiKey } from '../src/runtime.js'
import { deleteSecret, getSecretsForScope, setSecret } from '../src/security/vault.js'
import { Manager, type ManagerDeps } from '../src/server/manage.js'
import { chatGptSignIn, openRouterSignIn, ownSignIn } from '../src/signin/flows.js'
import { freshToken, keepSignIn, signedIn, signOut, type SignedIn } from '../src/signin/tokens.js'

/** OpenAI, as far as a program signing in sees it: registration, tokens, signed identities, the plan route. */
let server: Server
let at: string
let key: KeyObject
let other: KeyObject
let jwk: Record<string, unknown>
let seen: Array<{ path: string; body: string; auth?: string }> = []
const plan = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
let scope = plan
let nonce = ''
let signWith: 'right' | 'other' = 'right'
let lasts = 3600
let refreshed = 0
let answer: (body: Record<string, unknown>, res: ServerResponse) => void = () => undefined
const b64 = (x: unknown): string => Buffer.from(JSON.stringify(x)).toString('base64url')
const identity = (aud: string): string => {
  const head = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: at, aud, sub: 'user-1', email: 'me@example.test', nonce, exp: Math.floor(Date.now() / 1000) + 600 })}`
  return `${head}.${sign('sha256', Buffer.from(head), signWith === 'right' ? key : other).toString('base64url')}`
}
const read = async (req: IncomingMessage): Promise<string> => {
  let b = ''
  for await (const c of req) b += String(c)
  return b
}
beforeAll(async () => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  key = pair.privateKey
  other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1' }
  server = createServer(async (req, res) => {
    const body = await read(req)
    const path = req.url!.split('?')[0]!
    seen.push({ path, body, ...(req.headers.authorization ? { auth: req.headers.authorization } : {}) })
    const json = (v: unknown, status = 200): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v))
    if (path === '/.well-known/openid-configuration') return json({ jwks_uri: `${at}/jwks` })
    if (path === '/jwks') return json({ keys: [jwk] })
    if (path === '/api/accounts/oauth/token' || path === '/token') {
      const f = new URLSearchParams(body)
      if (f.get('code') === 'bad' || f.get('refresh_token') === 'used') return json({ error: 'invalid_grant' }, 400)
      if (f.get('grant_type') === 'refresh_token') refreshed++
      return json({ access_token: `access-${refreshed}`, refresh_token: `refresh-${refreshed}`, expires_in: lasts, scope, ...(path === '/token' ? {} : { id_token: identity(f.get('client_id')!) }) })
    }
    if (path === '/api/accounts/oauth/revoke') return json({})
    if (path === '/api/v1/auth/keys') return json({ key: 'sk-or-made' })
    if (path === '/v1/models') return json({ models: [{ slug: 'gpt-6.2-sol', visibility: 'list' }, { slug: 'hidden', visibility: 'hide' }] })
    if (path === '/v1/responses') return answer(JSON.parse(body) as Record<string, unknown>, res)
    res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => void server.close())
const hostFile = join(VARA_HOME, 'chatgpt-host.json')
beforeEach(() => ((seen = []), (scope = plan), (signWith = 'right'), (lasts = 3600), (refreshed = 0), rmSync(hostFile, { force: true })))
afterEach(async () => void (await deleteSecret('CHATGPT_API_KEY')))

const chatgpt = () => chatGptSignIn(fetch, { issuer: at, ports: [0] })
/** The person signs in: the browser comes back to the door with what the provider gave it. */
const back = (url: string, more: Record<string, string>): Promise<Response> => {
  const q = new URL(url).searchParams
  nonce = q.get('nonce') ?? ''
  return fetch(`${q.get('redirect_uri')}?${new URLSearchParams({ state: q.get('state') ?? '', ...more })}`)
}

describe('signing in with ChatGPT, the way OpenAI describes for open-source programs', () => {
  it('registers VARA by its own name, keeps the registration, and has a checked identity and the plan', async () => {
    const a = await chatgpt()
    const q = new URL(a.url).searchParams
    expect(Object.fromEntries(q)).toMatchObject({ client_id: 'dynamic_agent_client', agent_name_hint: 'VARA', response_type: 'code', resource: 'https://api.openai.com/v1', code_challenge_method: 'S256', scope: plan })
    expect(q.get('ext_agent_host_id')).toMatch(/^urn:uuid:/)
    expect(q.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/)
    const page = await back(a.url, { code: 'good', client_id: 'oaiapp_1' })
    expect(await page.text()).toContain('You are signed in')
    expect(await a.done).toMatchObject({ access: 'access-0', refresh: 'refresh-0', clientId: 'oaiapp_1', who: 'me@example.test' })
    // The next time it is the same installation and registration, and the name is not proposed again.
    const again = new URL((await chatgpt()).url).searchParams
    expect(again.get('client_id')).toBe('oaiapp_1')
    expect(again.get('agent_name_hint')).toBeNull()
    expect(again.get('ext_agent_host_id')).toBe(q.get('ext_agent_host_id'))
    expect(readFileSync(hostFile, 'utf8')).not.toContain('access')
  })
  it('takes the address by hand when the browser is on another device', async () => {
    const a = await chatgpt()
    const q = new URL(a.url).searchParams
    nonce = q.get('nonce')!
    await a.paste(`${a.redirect}?code=good&client_id=oaiapp_2&state=${q.get('state')}`)
    expect((await a.done).clientId).toBe('oaiapp_2')
  })
  it('refuses an answer that is not for it, and goes on waiting for the right one', async () => {
    const a = await chatgpt()
    const wrong = await fetch(`${a.redirect}?code=good&client_id=x&state=somebody-elses`)
    expect(wrong.status).toBe(400)
    expect((await fetch(a.redirect.replace('/auth/callback', '/other'))).status).toBe(404)
    await back(a.url, { code: 'good', client_id: 'oaiapp_3' })
    expect((await a.done).clientId).toBe('oaiapp_3')
  })
  it.each([
    ['an identity somebody else signed', () => void (signWith = 'other'), { code: 'good', client_id: 'c' }, /not signed by the provider/],
    ['a sign-in without the plan', () => void (scope = 'openid email'), { code: 'good', client_id: 'c' }, /did not allow VARA to use your ChatGPT plan/],
    ['a no', () => undefined, { error: 'access_denied' }, /you did not allow it/],
    ['no registration', () => undefined, { code: 'good' }, /did not register/],
    ['a code that is over', () => undefined, { code: 'bad', client_id: 'c' }, /refused \(400\): invalid_grant/],
  ])('%s is no sign-in', async (_n, set, params, why) => {
    set()
    const a = await chatgpt()
    expect((await back(a.url, params as Record<string, string>)).status).toBe(400)
    await expect(a.done).rejects.toThrow(why)
  })
  it('an identity for another attempt is refused', async () => {
    const a = await chatgpt()
    const q = new URL(a.url).searchParams
    nonce = 'from-another'
    await fetch(`${a.redirect}?${new URLSearchParams({ state: q.get('state')!, code: 'good', client_id: 'c' })}`)
    await expect(a.done).rejects.toThrow(/not for this sign-in/)
  })
  it('closes its door when it is cancelled', async () => {
    const a = await chatgpt()
    a.cancel()
    await expect(a.done).rejects.toThrow('cancelled')
    await expect(fetch(a.redirect)).rejects.toThrow()
  })
})

describe('what was signed in with lasts', () => {
  const s = (over: Partial<SignedIn> = {}): SignedIn => ({ oauth: 1, access: 'old', refresh: 'r', expires: Date.now() - 1000, tokenUrl: `${at}/token`, clientId: 'c', ...over })
  it('is encrypted in the vault and stands where a key would', async () => {
    await keepSignIn('CHATGPT_API_KEY', s({ expires: Date.now() + 3_600_000 }))
    const fields = { apiKeySecret: 'CHATGPT_API_KEY', apiKeyEnv: '' }
    expect(await resolveApiKey(fields)).toBe('old')
    expect(await keySource(fields)).toBe('vault')
    const files = (readdirSync(VARA_HOME, { recursive: true }) as string[]).map((f) => join(VARA_HOME, f)).filter((f) => statSync(f).isFile())
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) expect(readFileSync(f, 'latin1'), f).not.toContain('"access":"old"')
    expect(signedIn('sk-just-a-key')).toBeNull()
  })
  it('is renewed once, however many ask, and the new pair is kept', async () => {
    await keepSignIn('CHATGPT_API_KEY', s())
    const got = await Promise.all([1, 2, 3].map(() => resolveApiKey({ apiKeySecret: 'CHATGPT_API_KEY', apiKeyEnv: '' })))
    expect(got).toEqual(['access-1', 'access-1', 'access-1'])
    expect(refreshed).toBe(1)
    expect(signedIn((await getSecretsForScope('global'))['CHATGPT_API_KEY']!)).toMatchObject({ access: 'access-1', refresh: 'refresh-1', clientId: 'c' })
  })
  it('says so when it is over, in words that are about signing in', async () => {
    await keepSignIn('CHATGPT_API_KEY', s({ refresh: 'used' }))
    await expect(freshToken('CHATGPT_API_KEY', s({ refresh: 'used' }))).rejects.toThrow(/401: this sign-in has ended. Sign in again/)
  })
  it('signing out tells the provider and forgets it here', async () => {
    await keepSignIn('CHATGPT_API_KEY', s({ revokeUrl: `${at}/api/accounts/oauth/revoke` }))
    expect(await signOut('CHATGPT_API_KEY')).toEqual({ told: true })
    expect(seen.at(-1)!.body).toContain('token=r&token_type_hint=refresh_token&client_id=c')
    expect((await getSecretsForScope('global'))['CHATGPT_API_KEY']).toBeUndefined()
  })
  it('a provider in use for hours asks for a token that is good now, each time', async () => {
    lasts = 1
    await keepSignIn('CHATGPT_API_KEY', s())
    let c: VaraConfig = { ...DEFAULT_CONFIG, provider: NO_PROVIDER, providers: { mine: { type: 'openai', baseUrl: `${at}/v1`, apiKeySecret: 'CHATGPT_API_KEY', apiKeyEnv: '', keyless: false, models: { m: { status: 'unknown' } } } } } as VaraConfig
    c = activate(c, 'mine', 'm')
    const { provider } = await buildProvider(c)
    for (let i = 0; i < 2; i++) for await (const _ of provider.chat({ system: '', messages: [{ role: 'user', content: 'x' }], tools: [], model: 'm' })) void _
    const used = seen.filter((x) => x.path === '/v1/chat/completions').map((x) => x.auth)
    expect(new Set(used).size).toBe(2)
  })
})

describe('other sign-ins', () => {
  it('OpenRouter makes a key of its own', async () => {
    const a = await openRouterSignIn(fetch, at)
    const u = new URL(a.url)
    await fetch(`${u.searchParams.get('callback_url')}?code=abc`)
    expect(await a.done).toBe('sk-or-made')
    expect(JSON.parse(seen.at(-1)!.body)).toMatchObject({ code: 'abc', code_challenge_method: 'S256' })
  })
  it('any provider with OAuth, by its two addresses', async () => {
    const a = await ownSignIn({ authorizeUrl: `${at}/authorize?audience=x`, tokenUrl: `${at}/token`, clientId: 'vara-app', clientSecret: 'shh', scope: 'models' }, fetch, { port: 0, loopback: true })
    const q = new URL(a.url).searchParams
    expect(Object.fromEntries(q)).toMatchObject({ audience: 'x', client_id: 'vara-app', scope: 'models', code_challenge_method: 'S256' })
    expect(a.url).not.toContain('shh')
    await back(a.url, { code: 'good' })
    expect(await a.done).toMatchObject({ access: 'access-0', refresh: 'refresh-0', clientSecret: 'shh' })
  })
  it('is refused at addresses that are not safe to send a secret to', async () => {
    for (const bad of ['http://example.test/token', 'https://169.254.169.254/token', 'ftp://x/y', 'nothing'])
      await expect(ownSignIn({ authorizeUrl: 'https://example.test/a', tokenUrl: bad, clientId: 'c' })).rejects.toThrow(/token address/)
  })
})

describe('from the settings', () => {
  const manager = (): { m: Manager; config: () => VaraConfig } => {
    let c: VaraConfig = { ...DEFAULT_CONFIG, provider: NO_PROVIDER, providers: {} }
    const m = new Manager({
      config: () => c,
      apply: async (n: VaraConfig) => void (c = n),
      keyState: keySource,
      endpoint: async (e: { type: 'openai'; baseUrl: string; apiKeySecret: string; apiKeyEnv: string }) => ({ type: e.type, baseUrl: e.baseUrl, apiKey: await resolveApiKey(e) }),
      discover: async (ep: { apiKey: string }) => chatGptModels(ep.apiKey, fetch, `${at}/v1`),
      saveKey: async (n: string, v: string) => void (await setSecret(n, v)),
      deleteKey: deleteSecret,
      signIn: { chatgpt, openrouter: () => openRouterSignIn(fetch, at), own: (p: Parameters<typeof ownSignIn>[0]) => ownSignIn(p, fetch, { port: 0, loopback: true }) },
    } as unknown as ManagerDeps)
    return { m, config: () => c }
  }
  const value = async <T,>(r: Promise<unknown>): Promise<T> => ((await r) as { value: T }).value
  it('ends with the provider in the list, its models read, and in use when nothing was', async () => {
    const { m, config } = manager()
    const v = await value<{ id: string; url: string; state: string; paste: string }>(m.route('POST', ['sign-in'], { what: 'chatgpt' }))
    expect(v).toMatchObject({ state: 'waiting', paste: 'address' })
    await back(v.url, { code: 'good', client_id: 'oaiapp_9' })
    await expect.poll(async () => (await value<{ state: string }>(m.route('GET', ['sign-in', v.id], {}))).state).toBe('done')
    expect(config().provider).toMatchObject({ name: 'chatgpt', model: 'gpt-6.2-sol' })
    const state = await value<{ providers: Array<{ name: string; signedIn?: { who?: string } }> }>(m.route('GET', ['providers'], {}))
    expect(state.providers[0]).toMatchObject({ name: 'chatgpt', key: 'vault', signedIn: { who: 'me@example.test' } })
    // No token leaves the host.
    expect(JSON.stringify(state)).not.toMatch(/access-0|refresh-0/)
    expect(JSON.stringify(await m.route('GET', ['sign-in', v.id], {}))).not.toMatch(/access-0|refresh-0/)
    await m.route('DELETE', ['providers', 'chatgpt', 'key'], {})
    expect(seen.some((x) => x.path.endsWith('/revoke'))).toBe(true)
  })
  it('tells why it failed, and says no to what cannot work before a browser opens', async () => {
    const { m, config } = manager()
    const v = await value<{ id: string; url: string }>(m.route('POST', ['sign-in'], { what: 'chatgpt' }))
    await back(v.url, { error: 'access_denied' })
    expect(await value(m.route('GET', ['sign-in', v.id], {}))).toMatchObject({ state: 'failed', error: 'you did not allow it' })
    expect(config().providers).toEqual({})
    expect(await m.route('POST', ['sign-in'], { what: 'own', own: { name: 'openai', baseUrl: 'https://x.test' } })).toMatchObject({ ok: false, error: expect.stringContaining('is the name of OpenAI') })
    expect(await m.route('POST', ['sign-in'], { what: 'something' })).toMatchObject({ ok: false })
    expect(await m.route('GET', ['sign-in', 'nope'], {})).toMatchObject({ ok: false, status: 404 })
  })
})

describe('the plan route of the Responses API', () => {
  const req = (over: Partial<ProviderRequest> = {}): ProviderRequest => ({ system: 'Be brief.', messages: [{ role: 'user', content: 'hi' }], tools: [{ type: 'function', function: { name: 'read_file', description: 'Read', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }], model: 'gpt-6.2-sol', ...over })
  const p = () => chatGptProvider({ id: 'openai', baseUrl: 'chatgpt://plan', apiKey: 'tok', model: 'gpt-6.2-sol' }, `${at}/v1`)
  const run = async (r: ProviderRequest): Promise<ProviderEvent[]> => {
    const out: ProviderEvent[] = []
    for await (const e of p().chat(r)) out.push(e)
    return out
  }
  const stream = (res: ServerResponse, events: unknown[]): void => void res.writeHead(200, { 'content-type': 'text/event-stream' }).end(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''))
  const call = { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'read_file', arguments: '{"path":"a"}' }
  const thought = { type: 'reasoning', id: 'rs_1', encrypted_content: 'xyz', summary: [] }

  it('sends what that route takes and nothing it refuses', async () => {
    let body: Record<string, unknown> = {}
    answer = (b, res) => ((body = b), stream(res, [{ type: 'response.reasoning_summary_text.delta', delta: 'hm' }, { type: 'response.output_text.delta', delta: 'Hel' }, { type: 'response.output_text.delta', delta: 'lo' }, { type: 'response.output_item.done', item: thought }, { type: 'response.output_item.done', item: call }, { type: 'response.completed', response: { usage: { input_tokens: 100, output_tokens: 7, input_tokens_details: { cached_tokens: 60 } } } }]))
    const out = await run(req({ thinking: 'high', maxTokens: 900, cacheKey: 'chat' }))
    expect(body).toMatchObject({ store: false, stream: true, instructions: 'Be brief.', reasoning: { effort: 'high' }, prompt_cache_key: 'chat' })
    for (const no of ['max_output_tokens', 'temperature', 'metadata', 'user', 'tools', 'previous_response_id']) expect(body).not.toHaveProperty(no)
    expect((body['input'] as Array<{ type: string; tools: unknown[] }>)[0]).toMatchObject({ type: 'additional_tools', tools: [{ type: 'function', name: 'read_file' }] })
    expect(seen.at(-1)!.auth).toBe('Bearer tok')
    const done = out.at(-1) as ProviderEvent & { type: 'done' }
    expect(out.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('')).toBe('Hello')
    expect(done.result).toMatchObject({ content: 'Hello', toolCalls: [{ id: 'call_1', name: 'read_file', arguments: '{"path":"a"}' }] })
    expect(done.usage).toMatchObject({ inputTokens: 40, cachedInputTokens: 60, outputTokens: 7 })
    // Its thinking goes back in its place, unread; to another model only the words do.
    const next = [...req().messages, { role: 'assistant' as const, content: 'Hello', toolCalls: done.result.toolCalls, reasoning: done.result.reasoning! }, { role: 'tool' as const, content: 'text', toolCallId: 'call_1' }]
    expect(responsesInput(req({ messages: next, tools: [] })).slice(1)).toEqual([thought, call, { type: 'function_call_output', call_id: 'call_1', output: 'text' }])
    expect(JSON.stringify(responsesInput(req({ messages: next, tools: [], model: 'gpt-6-luna' })))).not.toContain('xyz')
  })
  it('a plan that is used up is said once, in words, with the place to look', async () => {
    answer = (_b, res) => void res.writeHead(429, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'x' } }))
    const out = await run(req())
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ type: 'error', message: expect.stringMatching(/ChatGPT plan.*used up.*chatgpt\.com\/settings\/usage/) })
    answer = (_b, res) => stream(res, [{ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }])
    expect((await run(req())).at(-1)).toMatchObject({ type: 'error', message: expect.stringContaining('used up') })
  })
  it('an answer that breaks off is not taken for a whole one', async () => {
    answer = (_b, res) => stream(res, [{ type: 'response.output_text.delta', delta: 'half' }])
    await expect(run(req())).rejects.toThrow(/ended before/)
  })
  it('lists the models meant to be shown', async () => {
    expect((await chatGptModels('tok', fetch, `${at}/v1`)).map((m) => m.id)).toEqual(['gpt-6.2-sol'])
  })
})
