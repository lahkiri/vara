import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { Engine } from '../src/core/engine.js'
import { createSession, CreateSessionInput } from '../src/core/session.js'
import { buildShellEnv, internalSecretNames, VARA_OWN_NAMES } from '../src/security/shell-env.js'
import { GATEWAY_PROVIDERS } from '../src/gateway/providers.js'
import { setSecret } from '../src/security/vault.js'
import { scrubAll } from '../src/security/redact.js'

class Scripted implements Provider {
  id = 'openai' as const
  constructor(private readonly script: AssistantTurn[]) {}
  async *chat(_req: ProviderRequest): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: this.script.shift() ?? { content: 'done', toolCalls: [] } }
  }
}

let work: string
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'vara-env-'))
})
afterAll(async () => {
  await rm(work, { recursive: true, force: true })
})

const session = (participant?: { id: string; name: string }) => {
  const s = createSession(CreateSessionInput.parse({ kind: 'task', mode: 'build', objective: 'print the environment', acceptance: ['x'], cwd: work, auto: false }), DEFAULT_CONFIG)
  if (participant) s.participant = participant
  return s
}

describe('the shell environment', () => {
  const config = {
    ...DEFAULT_CONFIG,
    provider: { ...DEFAULT_CONFIG.provider, apiKeySecret: 'MY_LLM_KEY', apiKeyEnv: 'MY_LLM_KEY_ENV' },
    mcp: { servers: { docs: { command: 'x', args: [], env: {}, secretEnv: ['DOCS_TOKEN'], headers: {}, enabled: true, bearerSecret: 'REMOTE_BEARER' } } },
  } as unknown as VaraConfig

  it("keeps VARA's own credentials out and the owner's project secrets in", () => {
    const internal = internalSecretNames(config, { VARA_PLAN_KEY_ENV: 'ONYX_PLAN_KEY' })
    expect(internal).toEqual(expect.arrayContaining(['MY_LLM_KEY', 'MY_LLM_KEY_ENV', 'DOCS_TOKEN', 'REMOTE_BEARER', 'BRAVE_API_KEY', 'ONYX_PLAN_KEY']))
    const base = { PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'sk-ant-xxxxxxxx', VARA_OWNER_TOKEN: 'owner-token-1', ONYX_PLAN_KEY: 'plan-key-123', VARA_DEVICE_SECRET: 'dev-secret-1', VARA_FOLDER_ROOT: '/data' }
    const vault = { GITHUB_TOKEN: 'ghp_projecttoken1', TELEGRAM_BOT_TOKEN: '123456:abcdefghijklmnopqrst', MY_LLM_KEY: 'llm-key-value', DOCS_TOKEN: 'docs-token-1' }
    const { env, values } = buildShellEnv(base, vault, { internal, guest: false })
    expect(env).toMatchObject({ PATH: '/bin', HOME: '/h', VARA_FOLDER_ROOT: '/data', GITHUB_TOKEN: 'ghp_projecttoken1' })
    for (const n of ['ANTHROPIC_API_KEY', 'VARA_OWNER_TOKEN', 'ONYX_PLAN_KEY', 'VARA_DEVICE_SECRET', 'TELEGRAM_BOT_TOKEN', 'MY_LLM_KEY', 'DOCS_TOKEN']) expect(env[n], n).toBeUndefined()
    // Everything hidden is still scrubbed from output.
    expect(values.map((v) => v.name)).toEqual(expect.arrayContaining(['ANTHROPIC_API_KEY', 'VARA_OWNER_TOKEN', 'TELEGRAM_BOT_TOKEN', 'GITHUB_TOKEN']))
  })

  it('MCP sign-in tokens, OAuth app credentials and keys sent in an MCP header never reach the shell', () => {
    const c = {
      ...config,
      mcp: { servers: { ...config.mcp.servers, linear: { url: 'https://mcp.linear.app/mcp', args: [], env: {}, secretEnv: [], headers: { 'X-API-Key': '${MCP_LINEAR_KEY}' }, enabled: true } } },
      agent: { ...config.agent, shellPassthrough: ['OAUTH_TOKENS_GITHUB'] },
    } as unknown as VaraConfig
    const internal = internalSecretNames(c, {})
    expect(internal).toContain('MCP_LINEAR_KEY')
    const vault = {
      OAUTH_TOKENS_GITHUB: '{"accessToken":"gho_access1","refreshToken":"ghr_refresh1"}',
      OAUTH_CLIENT_ID_NOTION: 'client-1',
      OAUTH_CLIENT_SECRET_NOTION: 'client-secret-1',
      MCP_LINEAR_KEY: 'lin_api_key_1',
      GITHUB_TOKEN: 'ghp_projecttoken1',
    }
    const { env, values } = buildShellEnv({ PATH: '/bin' }, vault, { internal, guest: false })
    expect(env).toEqual({ PATH: '/bin', GITHUB_TOKEN: 'ghp_projecttoken1' })
    // Hidden, not forgotten: still scrubbed from anything a command prints.
    expect(values.map((v) => v.name)).toEqual(expect.arrayContaining(['OAUTH_TOKENS_GITHUB', 'OAUTH_CLIENT_SECRET_NOTION', 'MCP_LINEAR_KEY']))
  })

  it("a guest's session gets no vault secrets and only the basic variables", () => {
    const { env } = buildShellEnv({ PATH: '/bin', HOME: '/h', LANG: 'C.UTF-8', AWS_SECRET_ACCESS_KEY: 'owner-aws', DATABASE_URL: 'postgres://owner' }, { GITHUB_TOKEN: 'ghp_projecttoken1' }, { internal: [], guest: true })
    expect(env).toEqual({ PATH: '/bin', HOME: '/h', LANG: 'C.UTF-8' })
  })

  it('the owner can let a provider key back into the shell, never a VARA credential', () => {
    const c = { ...config, agent: { ...config.agent, shellPassthrough: ['OPENAI_API_KEY', 'VARA_OWNER_TOKEN', 'VARA_PLAN_KEY'] } } as VaraConfig
    const internal = internalSecretNames(c, {})
    expect(internal).not.toContain('OPENAI_API_KEY')
    const { env } = buildShellEnv({ OPENAI_API_KEY: 'sk-proj-x', VARA_OWNER_TOKEN: 'o', VARA_PLAN_KEY: 'p' }, {}, { internal, guest: false })
    expect(env).toEqual({ OPENAI_API_KEY: 'sk-proj-x' })
  })

  it('every gateway bot token is on the list', () => {
    for (const g of GATEWAY_PROVIDERS) for (const s of g.secrets) expect(VARA_OWN_NAMES, s.name).toContain(s.name)
  })

  it('a real shell command cannot see a bot token or the provider key; a guest sees no vault secret', async () => {
    await setSecret('TELEGRAM_BOT_TOKEN', '987654:zyxwvutsrqponmlkjihg', 'global')
    await setSecret('PROJECT_DB_URL', 'postgres://user:projpass@db/x', 'global')
    const had = process.env['ANTHROPIC_API_KEY']
    process.env['ANTHROPIC_API_KEY'] = 'sk-ant-process-env-key-1'
    try {
      const shell = (id: string) => ({ content: '', toolCalls: [{ id, name: 'shell', arguments: JSON.stringify({ command: 'env | cut -d= -f1 | sort' }) }] })
      const owner = session()
      // A background command goes through the same environment.
      const bg = { content: '', toolCalls: [{ id: 'bg', name: 'shell', arguments: JSON.stringify({ command: 'env > bg-env.txt', background: true }) }] }
      await new Engine({ session: owner, provider: new Scripted([shell('a'), bg, { content: 'done', toolCalls: [] }]) }).run()
      await new Promise((r) => setTimeout(r, 300))
      const bgEnv = readFileSync(join(work, 'bg-env.txt'), 'utf8')
      expect(bgEnv).toContain('PATH=')
      expect(bgEnv).not.toContain('TELEGRAM_BOT_TOKEN')
      expect(bgEnv).not.toContain('ANTHROPIC_API_KEY')
      const out = owner.transcript.filter((m) => m.toolName === 'shell').map((m) => m.content).join('\n')
      expect(out).toContain('PATH')
      expect(out).toContain('PROJECT_DB_URL')
      expect(out).not.toContain('TELEGRAM_BOT_TOKEN')
      expect(out).not.toContain('ANTHROPIC_API_KEY')

      const guest = session({ id: 'g1', name: 'Noor' })
      await new Engine({ session: guest, provider: new Scripted([shell('b'), { content: 'done', toolCalls: [] }]) }).run()
      const gout = guest.transcript.find((m) => m.toolName === 'shell')!.content
      expect(gout).toContain('PATH')
      expect(gout).not.toContain('PROJECT_DB_URL')
    } finally {
      if (had === undefined) delete process.env['ANTHROPIC_API_KEY']
      else process.env['ANTHROPIC_API_KEY'] = had
    }
  })

  it("one session starting does not stop another session's secrets from being scrubbed", async () => {
    const a = session()
    const value = 'session-a-secret-value-42'
    await setSecret('A_ONLY', value, `session:${a.id}`)
    await new Engine({ session: a, provider: new Scripted([{ content: 'done', toolCalls: [] }]) }).run()
    expect(scrubAll(`leak ${value}`)).not.toContain(value)
    const b = session()
    await new Engine({ session: b, provider: new Scripted([{ content: 'done', toolCalls: [] }]) }).run()
    expect(scrubAll(`leak ${value}`)).not.toContain(value)
  })
})
