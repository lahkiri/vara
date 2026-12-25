import React from 'react'
import { render, cleanup } from 'ink-testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { addCustomProvider, addModel, ensureProviders } from '../src/config/providers.js'
import { ProviderManager, type ManagerDeps } from '../src/tui/providers.js'

afterEach(() => cleanup())

const savedKeys: Array<[string, string]> = []
const deps = (over: Partial<ManagerDeps> = {}): Partial<ManagerDeps> => ({
  discover: async () => [{ id: 'good-model', contextWindow: 32_000 }, { id: 'bad-model' }],
  check: async (_ep, model) =>
    model === 'good-model'
      ? { status: 'ok', detail: 'answered in 5ms', latencyMs: 5 }
      : { status: 'fail', detail: 'HTTP 404 model not found', latencyMs: 5 },
  endpoint: async (e) => ({ type: e.type, baseUrl: e.baseUrl, apiKey: 'k' }),
  saveKey: async (n, v) => void savedKeys.push([n, v]),
  keyState: async () => 'vault',
  ...over,
})

const cfg: VaraConfig = ensureProviders({ ...DEFAULT_CONFIG })
const settle = () => new Promise((r) => setTimeout(r, 60))

async function mount(props: Partial<React.ComponentProps<typeof ProviderManager>> = {}) {
  const onChange = vi.fn()
  const onUse = vi.fn()
  const onClose = vi.fn()
  const inst = render(<ProviderManager config={cfg} deps={deps()} onChange={onChange} onUse={onUse} onClose={onClose} {...props} />)
  await settle() // let ink attach stdin
  return { ...inst, onChange, onUse, onClose }
}

describe('ProviderManager', () => {
  it('lists configured providers and the built-in ones to add', async () => {
    const { lastFrame, unmount } = await mount()
    const f = lastFrame()!
    expect(f).toContain('Provider')
    expect(f).toContain('in use')
    expect(f).toContain('VARA thinks with gpt-4o.')
    expect(f).toContain('+ Anthropic')
    expect(f).toContain('+ Your own')
    unmount()
  })

  it('adds a preset: key (masked) → models fetched → status tested → use', async () => {
    const { lastFrame, stdin, onChange, onUse, unmount } = await mount()
    // Rows: openai, Custom provider, then presets — Anthropic is the third.
    stdin.write('\u001B[B')
    await settle()
    stdin.write('\u001B[B')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('Key for Anthropic'))
    stdin.write('sk-ant-secret-value')
    await vi.waitFor(() => expect(lastFrame()).toContain('•••'))
    expect(lastFrame()).not.toContain('sk-ant-secret-value')
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('Models'))
    await vi.waitFor(() => expect(lastFrame()).toContain('good-model'))
    expect(savedKeys).toContainEqual(['ANTHROPIC_API_KEY', 'sk-ant-secret-value'])
    expect(lastFrame()).toContain('32k, from the provider')

    stdin.write('a') // test all
    await vi.waitFor(() => expect(onChange.mock.calls.at(-1)![0].providers.anthropic.models['bad-model'].status).toBe('fail'))
    expect(onChange.mock.calls.at(-1)![0].providers.anthropic.models['good-model'].status).toBe('ok')

    // Sorted: bad-model, good-model — pick the second.
    await settle()
    stdin.write('\u001B[B')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(onUse).toHaveBeenCalled())
    expect(onUse.mock.calls[0]![0].provider).toMatchObject({ name: 'anthropic', id: 'anthropic', model: 'good-model' })
    unmount()
  })

  it('edits a model context window by hand', async () => {
    const { lastFrame, stdin, onChange, unmount } = await mount({ initial: 'models' })
    expect(lastFrame()).toContain('gpt-4o')
    stdin.write('c')
    await vi.waitFor(() => expect(lastFrame()).toContain('How many tokens fit in a conversation?'))
    stdin.write('64k')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('keep free for the answer?'))
    stdin.write('\r') // empty → automatic
    await vi.waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(onChange.mock.calls.at(-1)![0].providers.openai.models['gpt-4o']).toMatchObject({ contextWindow: 64_000, contextSource: 'manual' })
    await vi.waitFor(() => expect(lastFrame()).toContain('64k, set by you'))
    unmount()
  })

  it('/model lists every provider with a key, the one in use first, and uses the one the row belongs to', async () => {
    let two = addModel(addCustomProvider(cfg, { name: 'second', type: 'openai', baseUrl: 'https://second.test/v1' }), 'second', 'alpha-first')
    two = addModel(addCustomProvider(two, { name: 'locked', type: 'openai', baseUrl: 'https://locked.test/v1' }), 'locked', 'never-shown')
    const { lastFrame, stdin, onUse, unmount } = await mount({ initial: 'models', config: two, deps: deps({ keyState: async (e) => (e.baseUrl.includes('locked') ? 'none' : 'vault') }) })
    await vi.waitFor(() => expect(lastFrame()).toContain('alpha-first'))
    const f = lastFrame()!
    expect(f).toContain('Models, all providers')
    expect(f.indexOf('gpt-4o')).toBeLessThan(f.indexOf('alpha-first'))
    expect(f).not.toContain('never-shown')
    stdin.write('\u001B[B')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(onUse).toHaveBeenCalled())
    expect(onUse.mock.calls[0]![0].provider).toMatchObject({ name: 'second', model: 'alpha-first' })
    unmount()
  })

  it('signs in with ChatGPT: shows the address, waits, takes a pasted one, and has its models then', async () => {
    let yes!: (s: unknown) => void
    const pasted: string[] = []
    let cancelled = 0
    const signIn = async () => ({ url: 'https://auth.openai.com/api/accounts/authorize?x=1', redirect: '', done: new Promise((a, b) => ((yes = a), void b)), paste: async (t: string) => (pasted.push(t), yes({ oauth: 1, access: 'a', tokenUrl: 't', clientId: 'c', who: 'me@example.test' })), cancel: () => void cancelled++ }) as never
    const { lastFrame, stdin, onChange, unmount } = await mount({ config: { ...cfg, providers: { ...cfg.providers, chatgpt: { type: 'openai', baseUrl: 'chatgpt://plan', apiKeySecret: 'CHATGPT_API_KEY', apiKeyEnv: '', keyless: false, models: {} } } }, deps: deps({ signIn, keyState: async (e) => (e.baseUrl.startsWith('chatgpt') ? 'none' : 'vault') }) })
    await settle()
    stdin.write('\u001B[B')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('auth.openai.com/api/accounts/authorize'))
    stdin.write('http://127.0.0.1:1455/auth/callback?code=1')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].providers.chatgpt.models['good-model']).toBeTruthy())
    expect(pasted).toEqual(['http://127.0.0.1:1455/auth/callback?code=1'])
    expect(cancelled).toBe(0)
    unmount()
  })

  it('shows a provider failure instead of crashing', async () => {
    const { lastFrame, stdin, unmount } = await mount({
      initial: 'models',
      deps: deps({
        discover: async () => {
          throw new Error('Could not reach https://x: ECONNREFUSED')
        },
      }),
    })
    stdin.write('r')
    await vi.waitFor(() => expect(lastFrame()).toContain('ECONNREFUSED'))
    unmount()
  })

  it('Esc goes back one screen, then closes', async () => {
    const { lastFrame, stdin, onClose, unmount } = await mount()
    stdin.write('\r') // open openai
    await vi.waitFor(() => expect(lastFrame()).toContain('Models of'))
    stdin.write('\u001B')
    await vi.waitFor(() => expect(lastFrame()).toContain('Address'))
    expect(onClose).not.toHaveBeenCalled()
    await settle()
    stdin.write('\u001B')
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    unmount()
  })

  it('adds a custom provider and fetches all its models', async () => {
    const { lastFrame, stdin, onChange, unmount } = await mount()
    stdin.write('\u001B[B') // Custom provider sits right under the configured ones
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('What should it be called?'))
    stdin.write('my-llm')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('Which protocol'))
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('Its address'))
    stdin.write('https://llm.test/v1')
    await settle()
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('Its key, or nothing'))
    stdin.write('\r') // no key → keyless local server
    await vi.waitFor(() => expect(lastFrame()).toContain('Enter asks the provider for all'))
    stdin.write('\r')
    await vi.waitFor(() => expect(lastFrame()).toContain('good-model'))
    const last = onChange.mock.calls.at(-1)![0]
    expect(last.providers['my-llm']).toMatchObject({ keyless: true, baseUrl: 'https://llm.test/v1' })
    unmount()
  })
})
