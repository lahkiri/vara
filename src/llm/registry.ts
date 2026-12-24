import { resolveWindow } from '../core/context.js'

/**
 * Minimal model registry.
 *
 * Only the fields this milestone needs: identity, limits, and PRICING.
 * Everything is optional and explicit. We never invent a price, a context
 * window, or a capability: an absent field means "unknown", and the cost layer
 * reports `null` rather than a fabricated number.
 *
 * Pricing is USD per 1,000,000 tokens, matching how providers publish rates.
 * Each entry carries an `asOf` date so a stale price is visible as stale.
 */

export interface ModelPricing {
  /** USD per 1M regular input tokens. */
  inputPer1M: number
  /** USD per 1M generated tokens. */
  outputPer1M: number
  /** USD per 1M cached input tokens (cache read). Falls back to inputPer1M when absent. */
  cachedInputPer1M?: number
  /** USD per 1M cache-write tokens. Falls back to inputPer1M when absent. */
  cacheWritePer1M?: number
}

export interface ModelSpec {
  /** Canonical model id as the provider expects it. */
  id: string
  providerId: 'openai' | 'anthropic' | 'openai-compatible'
  /** Context window in tokens, when known. */
  contextWindow?: number
  /** Maximum output tokens the model accepts, when known. */
  maxOutputTokens?: number
  supportsTools?: boolean
  pricing?: ModelPricing
  /**
   * A second rate card for long prompts (Claude Haiku 5.5: prompts over 100K
   * tokens). "Prompt" = input + cache-read + cache-write tokens of one call.
   */
  longPrompt?: { aboveTokens: number; pricing: ModelPricing }
  /** When the pricing above was last confirmed. */
  pricingAsOf?: string
}

/**
 * Registry entries we are confident about. Deliberately conservative: a wrong
 * price is worse than no price, because a wrong price silently corrupts the
 * cost signal the whole efficiency engine will be built on.
 */
const MODELS: ModelSpec[] = [
  {
    id: 'gpt-4o',
    providerId: 'openai',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    pricing: { inputPer1M: 2.5, outputPer1M: 10, cachedInputPer1M: 1.25 },
    pricingAsOf: '2024-11-01',
  },
  {
    id: 'gpt-4o-mini',
    providerId: 'openai',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    pricing: { inputPer1M: 0.15, outputPer1M: 0.6, cachedInputPer1M: 0.075 },
    pricingAsOf: '2024-11-01',
  },
  {
    id: 'gpt-4.1',
    providerId: 'openai',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    pricing: { inputPer1M: 2.0, outputPer1M: 8.0, cachedInputPer1M: 0.5 },
    pricingAsOf: '2025-04-14',
  },
  {
    id: 'claude-3-5-sonnet',
    providerId: 'anthropic',
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    supportsTools: true,
    pricing: { inputPer1M: 3, outputPer1M: 15, cachedInputPer1M: 0.3, cacheWritePer1M: 3.75 },
    pricingAsOf: '2024-10-22',
  },
  {
    id: 'claude-3-5-haiku',
    providerId: 'anthropic',
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    supportsTools: true,
    pricing: { inputPer1M: 0.8, outputPer1M: 4, cachedInputPer1M: 0.08, cacheWritePer1M: 1 },
    pricingAsOf: '2024-11-04',
  },
  {
    id: 'claude-3-7-sonnet',
    providerId: 'anthropic',
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    supportsTools: true,
    pricing: { inputPer1M: 3, outputPer1M: 15, cachedInputPer1M: 0.3, cacheWritePer1M: 3.75 },
    pricingAsOf: '2025-02-24',
  },
  {
    id: 'claude-3-opus',
    providerId: 'anthropic',
    contextWindow: 200_000,
    maxOutputTokens: 4_096,
    supportsTools: true,
    pricing: { inputPer1M: 15, outputPer1M: 75, cachedInputPer1M: 1.5, cacheWritePer1M: 18.75 },
    pricingAsOf: '2024-03-01',
  },
  {
    id: 'o3-mini',
    providerId: 'openai',
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    supportsTools: true,
    pricing: { inputPer1M: 1.1, outputPer1M: 4.4, cachedInputPer1M: 0.55 },
    pricingAsOf: '2025-01-31',
  },
  {
    id: 'o1',
    providerId: 'openai',
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    supportsTools: true,
    pricing: { inputPer1M: 15, outputPer1M: 60, cachedInputPer1M: 7.5 },
    pricingAsOf: '2024-12-17',
  },
  {
    id: 'deepseek-chat',
    providerId: 'openai-compatible',
    contextWindow: 64_000,
    maxOutputTokens: 8_192,
    supportsTools: true,
    pricing: { inputPer1M: 0.27, outputPer1M: 1.1, cachedInputPer1M: 0.07 },
    pricingAsOf: '2024-12-26',
  },
  {
    id: 'deepseek-reasoner',
    providerId: 'openai-compatible',
    contextWindow: 64_000,
    maxOutputTokens: 8_192,
    supportsTools: true,
    pricing: { inputPer1M: 0.55, outputPer1M: 2.19, cachedInputPer1M: 0.14 },
    pricingAsOf: '2025-01-20',
  },
  // Claude models current in December 2026. Rates from
  // https://platform.claude.com/docs/en/about-claude/pricing (5-minute cache writes).
  ...claude('claude-haiku-5-5', 1_000_000, 128_000, { inputPer1M: 0.1, outputPer1M: 0.5, cachedInputPer1M: 0.01, cacheWritePer1M: 0.125 },
    { aboveTokens: 100_000, pricing: { inputPer1M: 0.5, outputPer1M: 2.5, cachedInputPer1M: 0.05, cacheWritePer1M: 0.625 } }),
  ...claude('claude-haiku-4-5', 200_000, 64_000, { inputPer1M: 1, outputPer1M: 5, cachedInputPer1M: 0.1, cacheWritePer1M: 1.25 }),
  ...claude('claude-sonnet-5-5', 1_000_000, 128_000, { inputPer1M: 2, outputPer1M: 10, cachedInputPer1M: 0.1, cacheWritePer1M: 2.5 }),
  ...claude('claude-sonnet-5', 1_000_000, 128_000, { inputPer1M: 2, outputPer1M: 10, cachedInputPer1M: 0.2, cacheWritePer1M: 2.5 }),
  ...claude('claude-sonnet-4-6', 1_000_000, 64_000, { inputPer1M: 3, outputPer1M: 15, cachedInputPer1M: 0.3, cacheWritePer1M: 3.75 }),
  ...claude('claude-sonnet-4-5', 200_000, 64_000, { inputPer1M: 3, outputPer1M: 15, cachedInputPer1M: 0.3, cacheWritePer1M: 3.75 }),
  ...claude('claude-opus-5-5', 1_000_000, 128_000, { inputPer1M: 4, outputPer1M: 20, cachedInputPer1M: 0.2, cacheWritePer1M: 5 }),
  ...claude('claude-opus-5', 1_000_000, 128_000, { inputPer1M: 5, outputPer1M: 25, cachedInputPer1M: 0.5, cacheWritePer1M: 6.25 }),
  ...claude('claude-opus-4-8', 1_000_000, 128_000, { inputPer1M: 5, outputPer1M: 25, cachedInputPer1M: 0.5, cacheWritePer1M: 6.25 }),
  ...claude('claude-opus-4-7', 1_000_000, 128_000, { inputPer1M: 5, outputPer1M: 25, cachedInputPer1M: 0.5, cacheWritePer1M: 6.25 }),
  ...claude('claude-opus-4-6', 1_000_000, 128_000, { inputPer1M: 5, outputPer1M: 25, cachedInputPer1M: 0.5, cacheWritePer1M: 6.25 }),
  ...claude('claude-fable-5-2', 1_000_000, 128_000, { inputPer1M: 8, outputPer1M: 40, cachedInputPer1M: 0.2, cacheWritePer1M: 10 }),
]

function claude(id: string, contextWindow: number, maxOutputTokens: number, pricing: ModelPricing, longPrompt?: ModelSpec['longPrompt']): ModelSpec[] {
  return [{ id, providerId: 'anthropic', contextWindow, maxOutputTokens, supportsTools: true, pricing, ...(longPrompt ? { longPrompt } : {}), pricingAsOf: '2026-12-13' }]
}

/**
 * Find a registry entry for a model id. Matching is exact after normalisation,
 * then a longest-prefix match so `gpt-4o-2024-08-06` resolves to `gpt-4o`
 * pricing. Returns null when nothing matches — we do not guess.
 */
export function findModel(modelId: string, providerId?: string): ModelSpec | null {
  if (!modelId) return null
  const id = modelId.trim().toLowerCase()
  const spec = findListed(id, providerId)
  const price = ownPrices.get(id)
  if (!price) return spec
  const { longPrompt: _, ...rest } = spec ?? { providerId: 'openai-compatible' as const }
  return { ...rest, id: modelId.trim(), pricing: price }
}

/** Prices the person typed, or the provider's own list gave: a custom provider's models are in no list of ours. */
let ownPrices = new Map<string, ModelPricing>()
export function setOwnPrices(prices: Iterable<[model: string, price: ModelPricing]>): void {
  ownPrices = new Map([...prices].map(([m, p]) => [m.trim().toLowerCase(), p]))
}

function findListed(id: string, providerId?: string): ModelSpec | null {
  const candidates = providerId
    ? MODELS.filter((m) => m.providerId === providerId || m.providerId === 'openai-compatible')
    : MODELS

  const pool = candidates.length ? candidates : MODELS

  const exact = pool.find((m) => m.id.toLowerCase() === id)
  if (exact) return exact

  // Longest prefix match: "gpt-4o-2024-08-06" → "gpt-4o".
  let best: ModelSpec | null = null
  for (const m of pool) {
    const base = m.id.toLowerCase()
    if (id.startsWith(base) && (!best || base.length > best.id.length)) best = m
  }
  return best
}

/** All registered models, for `/models` style listings and router input. */
export function listModels(): ModelSpec[] {
  return [...MODELS]
}

/** Context window: registry entry first, then the context.ts heuristic, else null. */
export function contextWindowFor(modelId: string, providerId?: string): number | null {
  const spec = findModel(modelId, providerId)
  if (spec?.contextWindow) return spec.contextWindow
  // Reuse the existing conservative heuristic (returns a marked fallback).
  const { windowTokens, source } = resolveWindow(modelId, { maxOutputTokens: 4096 })
  return source === 'fallback' ? null : windowTokens
}
