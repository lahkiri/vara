import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, saveConfig, loadConfig, type VaraConfig } from '../src/config/config.js'
import { mergeDiscovered, setModelContext } from '../src/config/providers.js'
import { parseModelList } from '../src/llm/discovery.js'
import { computeCost } from '../src/llm/cost.js'
import { findModel, setOwnPrices } from '../src/llm/registry.js'

/** A custom provider's models are in no price list of ours: what they cost comes from the provider or the person, or stays unknown. */
const usage = { inputTokens: 1_000_000, outputTokens: 100_000, cachedInputTokens: null, cacheWriteTokens: null }
const mine = (): VaraConfig => ({
  ...DEFAULT_CONFIG,
  provider: { ...DEFAULT_CONFIG.provider, name: 'mine', model: 'house-model-7' },
  providers: { mine: { type: 'openai', baseUrl: 'https://llm.example/v1', apiKeySecret: '', apiKeyEnv: '', keyless: false, models: { 'house-model-7': { status: 'ok' } } } },
})

afterEach(() => setOwnPrices([]))

describe('what a model costs', () => {
  it('is unknown, never zero, until somebody who knows says it; then it is counted, also after a restart', async () => {
    await saveConfig(mine())
    expect(computeCost(usage, null, 'house-model-7').totalUsd).toBeNull()
    await saveConfig(setModelContext(mine(), 'mine', 'house-model-7', { price: { input: 0.5, output: 2 } }))
    expect(computeCost(usage, null, 'house-model-7').totalUsd).toBeCloseTo(0.7)
    setOwnPrices([])
    await loadConfig()
    expect(computeCost(usage, null, 'house-model-7').totalUsd).toBeCloseTo(0.7)
    await saveConfig(setModelContext(mine(), 'mine', 'house-model-7', { price: null }))
    expect(computeCost(usage, null, 'house-model-7').totalUsd).toBeNull()
  })

  it('comes from the provider’s own list when that has prices, and a typed one is not overwritten', () => {
    const found = parseModelList({ data: [
      { id: 'house-model-7', pricing: { prompt: '0.00000027', completion: '0.0000011', input_cache_read: '0.00000007' } },
      { id: 'odd', pricing: { prompt: '27', completion: '110' } },
      { id: 'none', pricing: { prompt: '', completion: '0.1' } },
    ] })
    expect(found.map((f) => [f.id, f.price])).toEqual([['house-model-7', { input: 0.27, output: 1.1, cached: 0.07 }], ['none', undefined], ['odd', undefined]])
    expect(mergeDiscovered(mine(), 'mine', found).providers['mine']!.models['house-model-7']).toMatchObject({ price: { input: 0.27, output: 1.1, cached: 0.07 }, priceSource: 'discovered' })
    const typed = setModelContext(mine(), 'mine', 'house-model-7', { price: { input: 1, output: 1 } })
    expect(mergeDiscovered(typed, 'mine', found).providers['mine']!.models['house-model-7']!.price).toEqual({ input: 1, output: 1 })
  })

  it('changes nothing else about a model that VARA knows', () => {
    const before = findModel('gpt-4o')!
    setOwnPrices([['gpt-4o', { inputPer1M: 9, outputPer1M: 9 }]])
    expect(findModel('gpt-4o')).toMatchObject({ contextWindow: before.contextWindow, pricing: { inputPer1M: 9 } })
  })
})

describe('a release', () => {
  it('lists the single file in its checksums too', () => {
    expect(readFileSync('.github/workflows/release.yml', 'utf8')).toMatch(/sha256sum vara-\* vara\.mjs > SHA256SUMS\.txt/)
  })
})
