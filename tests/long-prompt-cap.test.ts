import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { contextSettingsFor, LONG_PROMPT_MARGIN } from '../src/config/providers.js'
import { contextStatus } from '../src/core/context.js'
import type { Session } from '../src/core/types.js'

const session = (model: string) => ({ config: { model } }) as unknown as Session
const budget = (config: typeof DEFAULT_CONFIG, model: string) => contextStatus(session(model), contextSettingsFor(config, model)).requestBudgetTokens

describe('long-prompt price threshold', () => {
  it('keeps Claude Haiku 5.5 requests under its 100K-token price step', () => {
    const b = budget(DEFAULT_CONFIG, 'claude-haiku-5-5')
    expect(b).toBe(Math.floor(100_000 * LONG_PROMPT_MARGIN))
    expect(b).toBeLessThan(100_000)
  })

  it('leaves models with one rate card alone', () => {
    expect(budget(DEFAULT_CONFIG, 'claude-sonnet-5-5')).toBeGreaterThan(100_000)
  })

  it('a window set by hand wins: the user chose to pay for it', () => {
    const config = { ...DEFAULT_CONFIG, context: { ...DEFAULT_CONFIG.context, windowTokens: 400_000 } }
    expect(budget(config, 'claude-haiku-5-5')).toBeGreaterThan(100_000)
  })
})
