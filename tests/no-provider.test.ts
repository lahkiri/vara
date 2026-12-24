import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, NO_PROVIDER, withoutMadeUp, type VaraConfig } from '../src/config/config.js'
import { activeProviderName, addCustomProvider, addModel, addProviderFromPreset, activate, ensureProviders, setModelContext } from '../src/config/providers.js'
import { findPreset } from '../src/llm/presets.js'
import { buildProvider } from '../src/runtime.js'

/** VARA used to put OpenAI with one old model into every install, without anyone asking for it. */
const old = (): VaraConfig => ensureProviders({ ...DEFAULT_CONFIG })
const nobody = async (): Promise<boolean> => false

describe('the provider nobody added', () => {
  it('goes, where it never had a key', async () => {
    const c = await withoutMadeUp(old(), nobody)
    expect(c.providers).toEqual({})
    expect(activeProviderName(c)).toBe('')
    await expect(buildProvider(c)).rejects.toThrow(/No model provider is set up yet/)
  })
  it('goes beside a provider the person did add, and that one takes over if none was in use', async () => {
    const mine = addModel(addCustomProvider(old(), { name: 'mine', type: 'openai', baseUrl: 'https://mine.test/v1' }), 'mine', 'm-1')
    const used = await withoutMadeUp(activate(mine, 'mine', 'm-1'), nobody)
    expect(Object.keys(used.providers)).toEqual(['mine'])
    expect(used.provider).toMatchObject({ name: 'mine', model: 'm-1' })
    expect((await withoutMadeUp(mine, async (e) => e.baseUrl.includes('mine'))).provider).toMatchObject({ name: 'mine', model: 'm-1' })
  })
  it('stays when it has a key, or when the person made it or changed it', async () => {
    expect(await withoutMadeUp(old(), async () => true)).toEqual(old())
    const added = addProviderFromPreset({ ...DEFAULT_CONFIG, provider: NO_PROVIDER }, findPreset('openai')!)
    expect(Object.keys((await withoutMadeUp(added, nobody)).providers)).toEqual(['openai'])
    const more = addModel(old(), 'openai', 'another')
    expect(await withoutMadeUp(more, nobody)).toBe(more)
    const priced = setModelContext(old(), 'openai', 'gpt-4o', { price: { input: 1, output: 1 } } as never)
    expect(await withoutMadeUp(priced, nobody)).toBe(priced)
  })
  it('is not offered with models of two years ago', () => {
    expect(findPreset('openai')!.suggestedModels.some((m) => /gpt-4/.test(m))).toBe(false)
  })
})

describe('a first start', () => {
  const start = (env: Record<string, string>, before?: unknown): VaraConfig => {
    const home = mkdtempSync(join(tmpdir(), 'vara-first-'))
    try {
      if (before) writeFileSync(join(home, 'config.json'), JSON.stringify(before))
      const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_API_KEY$/.test(k)))
      const file = join(process.cwd(), 'src/config/config.ts').replace(/\\/g, '/')
      const url = process.platform === 'win32' ? `file:///${file}` : file
      const out = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `const { loadConfig } = await import(${JSON.stringify(url)}); console.log('=>' + JSON.stringify(await loadConfig()))`], { env: { ...clean, VARA_HOME: home, ...env } as NodeJS.ProcessEnv, encoding: 'utf8' })
      if (!before) expect(readFileSync(join(home, 'config.json'), 'utf8')).toContain('"providers"')
      return JSON.parse(out.split('=>')[1]!) as VaraConfig
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  }
  it('has no provider, and an old file loses the made-up one', () => {
    for (const c of [start({}), start({}, DEFAULT_CONFIG), start({}, old())]) {
      expect(c.providers).toEqual({})
      expect(c.provider.model).toBe('')
    }
  }, 60_000)
  it('takes a key in the usual variable as the choice', () => {
    expect(start({ ANTHROPIC_API_KEY: 'k' }).provider).toMatchObject({ name: 'anthropic', model: 'claude-sonnet-5-5' })
    expect(start({ OPENAI_API_KEY: 'k' }).provider.model).toBe('gpt-6.2-sol')
    // Someone who used the old default with a key keeps exactly what they had.
    expect(start({ OPENAI_API_KEY: 'k' }, old()).provider.model).toBe('gpt-4o')
  }, 60_000)
})
