import { describe, expect, it, vi } from 'vitest'
import { GithubAccount, type GithubDeps } from '../src/github/account.js'
import { pushedRefs, sayRefs, withoutPushes } from '../src/github/broker.js'
import { ruleMatches } from '../src/core/approval-rules.js'
import { over } from '../src/schedule/store.js'
import { actionDigest, completeFacts } from '../src/security/envelope.js'
import { answerFor, matterOf, verbOf, type SharingRules } from '../src/security/sharing.js'
import { typedSecrets } from '../src/security/typed-secrets.js'
import { deviceMay } from '../src/server/http.js'

const none: SharingRules = { connections: {}, matters: {}, people: {} }
const use = (over: object, r: SharingRules = none) => answerFor({ connection: 'c', verb: 'read', matter: 'work', ...over } as never, r)

describe('standing rules', () => {
  it('reading is free, acting asks, personal matters ask even to be read', () => {
    expect([use({}), use({ verb: 'change' }), use({ verb: 'remove' }), use({ matter: 'health' })]).toEqual(['allow', 'ask', 'ask', 'ask'])
  })
  it('a guest never gets a personal matter, and the rest asks, until the owner says otherwise', () => {
    expect([use({ person: 'g1' }), use({ person: 'g1', matter: 'money' })]).toEqual(['ask', 'never'])
    const r: SharingRules = { ...none, people: { guests: { work: 'allow' }, g1: { calendar: 'allow', work: 'never' } } }
    expect([use({ person: 'g2' }, r), use({ person: 'g1' }, r)]).toEqual(['allow', 'never'])
    // Even where a person may see it, the owner's own rule about the matter still asks.
    expect(use({ person: 'g1', matter: 'calendar' }, r)).toBe('ask')
  })
  it('the strictest rule wins, and one connection allowed by name reads its own matter only', () => {
    const r: SharingRules = { ...none, connections: { cal: { read: 'allow', change: 'allow' } }, matters: { money: 'never' } }
    expect(use({ connection: 'cal', matter: 'calendar' }, r)).toBe('allow')
    expect(use({ connection: 'other', matter: 'calendar' }, r)).toBe('ask')
    expect(use({ connection: 'cal', matter: 'money' }, r)).toBe('never')
  })
  it('knows what a tool is about and what it does; silence is not a promise to only read', () => {
    expect([matterOf('google-calendar', 'create_event'), matterOf('gmail', 'send'), matterOf('x', 'get_bank_balance'), matterOf('linear', 'create_issue')]).toEqual(['calendar', 'mail', 'money', 'work'])
    const t = (name: string, o: object = { unsaid: true }) => verbOf({ name, readOnly: false, ...o } as never)
    expect([t('get_issue'), t('send_mail'), t('delete_event'), t('get_all', {}), t('wipe', { destructive: true }), t('reading_list_add')]).toEqual(['read', 'change', 'remove', 'change', 'remove', 'change'])
  })
})

describe('what a yes covers', () => {
  it('a remembered rule answers for its place only', () => {
    const rule = { action: 'github_push', kind: 'exact' as const, pattern: 'main', to: 'github.com/a/b', effect: 'allow' as const }
    expect(ruleMatches(rule, 'github_push', 'main', 'github.com/a/b')).toBe(true)
    expect(ruleMatches(rule, 'github_push', 'main', 'github.com/a/c')).toBe(false)
    expect(ruleMatches({ ...rule, to: undefined }, 'github_push', 'main', 'github.com/a/b')).toBe(false)
    expect(ruleMatches({ ...rule, to: undefined, effect: 'deny' }, 'github_push', 'main', 'github.com/a/b')).toBe(true)
  })
  it('one letter, another place or another folder is another number', () => {
    const d = actionDigest('send', 'hello', 'a.example', '/w')
    expect(new Set([d, actionDigest('send', 'hello!', 'a.example', '/w'), actionDigest('send', 'hello', 'b.example', '/w'), actionDigest('send', 'hello', 'a.example', '/x')]).size).toBe(4)
  })
  it('no card lacks a line, and a command that goes out does not say that nothing leaves', () => {
    const labels = (a: Parameters<typeof completeFacts>[0]) => completeFacts(a, { label: 'why', text: 'x' }).map((f) => f.label)
    for (const action of ['shell', 'file_change', 'install', 'publish', 'send_out', 'setting_change', 'browser.click', 'private_file']) expect(labels({ action, title: 't', detail: 'd' }), action).toEqual(['why', 'touches', 'network', 'leaves', 'undo'])
    const out = completeFacts({ action: 'shell', kind: 'risky', title: 't', detail: 'curl …', facts: [{ label: 'network', text: 'x.example' }] })
    expect(out.find((f) => f.label === 'leaves')!.key).toBe('leavesText')
  })
})

describe('the start of a push, in git\'s own format', () => {
  const pkt = (s: string) => (s.length + 4).toString(16).padStart(4, '0') + s
  it('names the branches, also when it arrives in pieces', () => {
    const [a, b, z] = ['a'.repeat(40), 'b'.repeat(40), '0'.repeat(40)]
    const all = Buffer.from(`${pkt(`${a} ${b} refs/heads/main\0report-status side-band-64k`)}${pkt(`${a} ${z} refs/heads/old`)}0000PACK`)
    expect(pushedRefs(all.subarray(0, 60)).done).toBe(false)
    const { refs, done } = pushedRefs(all)
    expect(done).toBe(true)
    expect(sayRefs(refs)).toBe('main: aaaaaaaa -> bbbbbbbb\ndelete old (was aaaaaaaa)')
    expect(pushedRefs(Buffer.from('0000'))).toEqual({ refs: [], done: true })
  })
  it('the rest of a command is still looked at', () => {
    expect(withoutPushes('git push origin main && npm publish')).toBe('true&& npm publish')
  })
})

describe('signing in with a code', () => {
  const make = (answers: Array<Record<string, unknown>>, extra: GithubDeps = {}) => {
    let kept: string | undefined
    const asked: string[] = []
    let now = 1_000_000
    const fetch = (async (url: string, o: RequestInit) => {
      asked.push(url)
      if (url.endsWith('/login/device/code')) return Response.json({ device_code: 'dev', user_code: 'AB12-CD34', verification_uri: 'https://evil.example/', expires_in: 900, interval: 1 })
      if (url.endsWith('/login/oauth/access_token')) return Response.json(answers.shift() ?? { error: 'authorization_pending' })
      if (url.includes('/user/installations')) return Response.json({ total_count: 0, installations: [] })
      if (url.endsWith('/user')) return Response.json({ login: 'mona', id: 1 })
      return Response.json({}, { status: 404 + (o ? 0 : 0) })
    }) as unknown as typeof globalThis.fetch
    const a = new GithubAccount({ fetch, clientId: () => 'Iv1.app', second: 1, now: () => now, read: async () => (kept ? { GITHUB_SIGN_IN: kept } : {}), write: async (v) => void (kept = v), forget: async () => void (kept = undefined), ...extra })
    return { a, asked, kept: () => kept, tick: (ms: number) => (now += ms) }
  }
  it('shows the code, opens only GitHub, waits, and then asks which repositories', async () => {
    const { a } = make([{ error: 'authorization_pending' }, { error: 'slow_down', interval: 1 }, { access_token: 'ghu_first0000000000', refresh_token: 'ghr_one', expires_in: 28800 }])
    expect(await a.start()).toMatchObject({ state: 'waiting', code: 'AB12-CD34', url: 'https://github.com/login/device' })
    await vi.waitFor(async () => expect(await a.status()).toMatchObject({ state: 'choose', login: 'mona' }), { timeout: 3000 })
  })
  it('a no on GitHub is said, and nothing is kept', async () => {
    const { a, kept } = make([{ error: 'access_denied' }])
    await a.start()
    await vi.waitFor(async () => expect(await a.status()).toMatchObject({ state: 'off', failed: 'denied' }))
    expect(kept()).toBeUndefined()
  })
  it('renews before the end, once for everybody, and keeps what was opened', async () => {
    const { a, asked, kept, tick } = make([{ access_token: 'ghu_first0000000000', refresh_token: 'ghr_one', expires_in: 28800 }, { access_token: 'ghu_second000000000', refresh_token: 'ghr_two', expires_in: 28800 }])
    await a.start()
    await vi.waitFor(() => expect(kept()).toBeTruthy())
    tick(28_000_000)
    const n = asked.length
    expect(await Promise.all([a.token(), a.token(), a.token()])).toEqual(Array(3).fill('ghu_second000000000'))
    expect(asked.length - n).toBe(1)
  })
  it('a sign-in GitHub ended is gone here too', async () => {
    const { a, kept, tick } = make([{ access_token: 'ghu_first0000000000', refresh_token: 'ghr_one', expires_in: 28800 }, { error: 'bad_refresh_token' }])
    await a.start()
    await vi.waitFor(() => expect(kept()).toBeTruthy())
    tick(30_000_000)
    expect(await a.token()).toBeNull()
    expect(kept()).toBeUndefined()
  })
})

describe('keys and passwords in a message', () => {
  it('finds them', () => {
    const f = (t: string) => typedSecrets(t).map((s) => [s.name, s.value])
    expect(f(`token ghp_${'a1B2'.repeat(9)} ok`)).toEqual([['GITHUB_TOKEN', `ghp_${'a1B2'.repeat(9)}`]])
    expect(f('my password is Tr0ub4dor&3.')).toEqual([['PASSWORD', 'Tr0ub4dor&3']])
    expect(f('كلمة السر هي s3cret-value')).toEqual([['PASSWORD', 's3cret-value']])
    expect(f('api_key: k9f8e7d6c5b4')).toEqual([['PASSWORD', 'k9f8e7d6c5b4']])
  })
  it.each(['add a password field to the login form', 'the password is stored in process.env.DB_PASS1', 'const token = getToken(user1)', 'api_key: YOUR_API_KEY_1', 'password: <your-password-1>', 'secret = $MY_SECRET_1', 'why is the token invalid?', 'commit 9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1f0e', 'password: 12345678'])('leaves ordinary words alone: %s', (t) => expect(typedSecrets(t)).toEqual([]))
})

describe('a device with less than everything', () => {
  it('looks, or also writes and answers, and never changes how VARA is set up', () => {
    const may = (l: 'answer' | 'watch', ...r: [string, string?, string?, string?]) => deviceMay(l, ...r)
    expect(may('watch', 'GET', 'sessions', 'x')).toBe(true)
    for (const r of [['POST', 'sessions'], ['POST', 'sessions', 'x', 'messages'], ['POST', 'sessions', 'x', 'approvals'], ['GET', 'manage', 'providers'], ['GET', 'secrets'], ['GET', 'audit'], ['GET', 'connections'], ['DELETE', 'devices', 'x']] as Array<[string, string, string?, string?]>) expect(may('watch', ...r), r.join(' ')).toBe(false)
    for (const r of [['POST', 'sessions'], ['POST', 'sessions', 'x', 'messages'], ['POST', 'sessions', 'x', 'approvals'], ['POST', 'sessions', 'x', 'stop']] as Array<[string, string, string?, string?]>) expect(may('answer', ...r), r.join(' ')).toBe(true)
    for (const r of [['POST', 'sessions', 'x', 'permissions'], ['POST', 'sessions', 'x', 'folder'], ['POST', 'sessions', 'x', 'share'], ['PATCH', 'manage', 'permissions'], ['POST', 'github', 'key'], ['POST', 'admin', 'invites'], ['PATCH', 'sharing']] as Array<[string, string, string?, string?]>) expect(may('answer', ...r), r.join(' ')).toBe(false)
  })
})

it('a device that may answer makes no rule and starts nothing with wider rights', async () => {
  const src = (await import('node:fs')).readFileSync('src/server/http.ts', 'utf8')
  expect(src).toMatch(/level !== 'full' && body\['permissions'\] !== undefined/)
  expect(src).toMatch(/level !== 'full' && scope !== undefined && scope !== 'action'/)
})

it('scheduled work with an end does not run after it', () => {
  const now = new Date('2026-12-24T10:00:00Z')
  expect([over({}, now), over({ until: '2026-12-25T00:00:00Z' }, now), over({ until: '2026-12-24T09:00:00Z' }, now)]).toEqual([false, false, true])
})
