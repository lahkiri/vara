/**
 * What can this model do about "thinking"? Detected from the model id and the
 * endpoint, never assumed: a model that is not recognised reports no support,
 * and the UI then hides the control instead of sending a parameter the
 * provider might reject.
 */

export type ThinkLevel = 'off' | 'low' | 'medium' | 'high'

export interface ThinkSupport {
  /** Levels the user can choose, lowest first. */
  levels: ThinkLevel[]
  /** Level used when the user chose nothing. */
  default: ThinkLevel
  /** How the level reaches the provider. */
  mechanism: 'effort' | 'budget' | 'openrouter' | 'adaptive'
  note: string
}

export const THINK_ORDER: ThinkLevel[] = ['off', 'low', 'medium', 'high']

/** Extended-thinking token budgets for budget-based providers (Anthropic). */
export const THINK_BUDGET: Record<Exclude<ThinkLevel, 'off'>, number> = { low: 2_048, medium: 8_192, high: 24_000 }

export interface ModelRef {
  /** Wire protocol of the provider entry. */
  type: 'openai' | 'anthropic'
  baseUrl: string
  model: string
  /** From the provider's own model list (OpenRouter `supported_parameters`), when known. */
  reasoningHint?: boolean
  /** From the provider's own model list (OpenRouter `architecture.input_modalities`) or the user: true/false overrides the id guess. */
  visionHint?: boolean
}

export function thinkingSupport(ref: ModelRef): ThinkSupport | null {
  const id = ref.model.toLowerCase()
  const base = ref.baseUrl.toLowerCase()

  if (ref.type === 'anthropic') {
    const style = claudeThinkStyle(id)
    if (style === 'opt-in' || style === 'default-on') {
      return { levels: ['off', 'low', 'medium', 'high'], default: 'off', mechanism: 'adaptive', note: 'adaptive thinking (effort)' }
    }
    if (style === 'always-on' || style === 'bound') {
      // Thinking cannot be switched off on these models: the lowest effort is the cheapest setting.
      return { levels: ['low', 'medium', 'high'], default: 'medium', mechanism: 'adaptive', note: 'adaptive thinking (effort; always on)' }
    }
    // Extended thinking: Claude 3.7 and every 4.x+ family.
    if (/claude-(3[-.]7|(sonnet|opus|haiku)-[4-9]|[4-9][-.]\d|[4-9]-)/.test(id) || /claude-[a-z]+-[4-9]/.test(id)) {
      return { levels: ['off', 'low', 'medium', 'high'], default: 'off', mechanism: 'budget', note: 'extended thinking (token budget)' }
    }
    return null
  }

  // OpenCode knows for each model whether it reasons and has its own words for how hard; what a model has no word for is left to it.
  if (base.startsWith('opencode:')) return ref.reasoningHint ? { levels: ['off', 'low', 'medium', 'high'], default: 'medium', mechanism: 'effort', note: 'effort, through OpenCode' } : null
  if (base.startsWith('chatgpt:')) return { levels: ['off', 'low', 'medium', 'high'], default: 'medium', mechanism: 'effort', note: 'reasoning effort' }

  if (base.includes('openrouter.ai')) {
    if (ref.reasoningHint === false) return null
    if (ref.reasoningHint || /(o[134](-|$)|gpt-[5-9]|claude-(3[-.]7|(sonnet|opus|haiku)-[4-9])|gemini-2\.5|deepseek-r1|qwen3|grok-[34]|reasoner|thinking)/.test(id)) {
      return { levels: ['off', 'low', 'medium', 'high'], default: 'off', mechanism: 'openrouter', note: 'reasoning effort via OpenRouter' }
    }
    return null
  }

  // OpenAI reasoning families.
  if (/(^|\/)(o[134](-|$)|gpt-[5-9])/.test(id)) {
    return { levels: ['low', 'medium', 'high'], default: 'medium', mechanism: 'effort', note: 'reasoning effort' }
  }
  // Gemini through its OpenAI-compatible endpoint.
  if (base.includes('generativelanguage.googleapis.com') && /gemini-2\.5/.test(id)) {
    return { levels: ['off', 'low', 'medium', 'high'], default: 'medium', mechanism: 'effort', note: 'thinking budget' }
  }
  return null
}

/** Clamp a stored level to what the model supports. */
export function effectiveLevel(support: ThinkSupport | null, chosen: ThinkLevel | undefined): ThinkLevel | undefined {
  if (!support) return undefined
  if (!chosen) return support.default
  return support.levels.includes(chosen) ? chosen : support.default
}

/** Next level in the model's own list (wraps around). */
export function nextLevel(support: ThinkSupport, current: ThinkLevel | undefined): ThinkLevel {
  const cur = effectiveLevel(support, current) ?? support.default
  const i = support.levels.indexOf(cur)
  return support.levels[(i + 1) % support.levels.length]!
}

/**
 * Request-body fields for an OpenAI-compatible endpoint. Empty when the model
 * has no thinking control — nothing unknown is ever sent.
 */
export function openaiThinkingParams(ref: ModelRef, level: ThinkLevel | undefined): Record<string, unknown> {
  const support = thinkingSupport(ref)
  const eff = effectiveLevel(support, level)
  if (!support || !eff) return {}
  if (support.mechanism === 'openrouter') {
    return eff === 'off' ? { reasoning: { effort: 'low', exclude: true } } : { reasoning: { effort: eff } }
  }
  if (eff === 'off') return ref.baseUrl.includes('generativelanguage') ? { reasoning_effort: 'none' } : {}
  return { reasoning_effort: eff }
}

/**
 * Anthropic budget-style extended-thinking field, or null for "off /
 * unsupported / not a budget model". Models that take adaptive thinking get
 * their fields from `anthropicThinkingPlan` instead.
 */
export function anthropicThinking(ref: ModelRef, level: ThinkLevel | undefined): { type: 'enabled'; budget_tokens: number } | null {
  const support = thinkingSupport(ref)
  if (support?.mechanism !== 'budget') return null
  const eff = effectiveLevel(support, level)
  if (!eff || eff === 'off') return null
  return { type: 'enabled', budget_tokens: THINK_BUDGET[eff] }
}

/**
 * Can this model look at images? An explicit hint (the provider's own list, or
 * the user's setting) wins; otherwise it is guessed from the model id. A model
 * that is not recognised reports no vision — the image is then described to the
 * model as "not viewable" instead of being sent to an endpoint that may reject it.
 */
export function visionSupport(ref: ModelRef): boolean {
  if (ref.visionHint !== undefined) return ref.visionHint
  const id = ref.model.toLowerCase()
  if (ref.type === 'anthropic') return /claude-(3|[a-z]+-[3-9]|[4-9])/.test(id)
  if (/(^|[/:-])(vision|vl|llava|pixtral|minicpm-v|moondream|bakllava)([/:.\d-]|$)|llama-?3\.2-(11|90)b|qwen\d*(\.\d+)?-?vl|gemma-?3(?!n)|internvl/.test(id)) return true
  if (/(^|\/)(gpt-4o|gpt-4\.1|gpt-4\.5|gpt-4-turbo|gpt-4-vision|gpt-[5-9]|chatgpt-4o|o1(?!-mini|-preview)|o3(?!-mini)|o4)/.test(id)) return true
  if (/(^|\/)gemini/.test(id)) return true
  if (/claude-(3|[a-z]+-[3-9]|[4-9])/.test(id)) return true
  if (/(^|\/)(grok-(2-vision|4|vision)|mistral-(medium|small)-(3|2506)|llama-4|pixtral)/.test(id)) return true
  return false
}

/**
 * How a Claude model takes its thinking setting. Read from the model id:
 *
 * - `budget`     Claude 3.7 and 4.0–4.5: `{type:'enabled', budget_tokens}`.
 * - `opt-in`     Opus 4.6–4.8, Sonnet 4.6: `{type:'adaptive'}` + `output_config.effort`; no field = no thinking.
 * - `default-on` Opus 5, Sonnet 5: adaptive by default; "off" is `{type:'disabled'}`.
 * - `always-on`  Fable 5 / Mythos 5: adaptive only; `disabled` and `budget_tokens` are rejected.
 * - `bound`      Haiku 5.5, Sonnet 5.5, Opus 5.5, Fable/Mythos 5.1+, and any later generation:
 *                adaptive, and each thinking block is bound to the conversation that produced it
 *                ("preserved thinking"), so a request that replays blocks after an earlier turn was
 *                compacted or trimmed must say what to do with them (`block_binding`).
 *
 * `null` for an id that is not a Claude model of these families (older 3.x ids
 * keep the regex path in `thinkingSupport`).
 */
export type ClaudeThinkStyle = 'budget' | 'opt-in' | 'default-on' | 'always-on' | 'bound'

export function claudeThinkStyle(modelId: string): ClaudeThinkStyle | null {
  const m = /claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:[-.](\d+))?/.exec(modelId.toLowerCase())
  if (!m) return null
  const family = m[1]!
  const major = Number(m[2])
  // A trailing date (claude-sonnet-4-20250514) is not a minor version.
  const minor = m[3] !== undefined && m[3].length <= 2 ? Number(m[3]) : 0
  if (major >= 6) return 'bound'
  if (major === 5) {
    if (family === 'fable' || family === 'mythos') return minor >= 1 ? 'bound' : 'always-on'
    if (family === 'haiku') return 'bound'
    return minor >= 5 ? 'bound' : 'default-on'
  }
  if (major === 4) {
    if ((family === 'opus' && minor >= 6) || (family === 'sonnet' && minor >= 6)) return 'opt-in'
    return 'budget'
  }
  return null
}

/** Beta header that lets a request carry `thinking.block_binding`. */
export const THINKING_BINDING_BETA = 'thinking-binding-controls-2026-08-01'

export interface AnthropicThinkingPlan {
  /** The request's `thinking` field; absent = do not send it. */
  thinking?: Record<string, unknown>
  /** `output_config.effort`, when the model takes an effort level. */
  effort?: Exclude<ThinkLevel, 'off'>
  /** Beta headers the fields above need. */
  betas: string[]
  /** Send the signed thinking blocks of earlier tool turns back. */
  replayReasoning: boolean
  /** Thinking counts against max_tokens: never send less than this. */
  minMaxTokens?: number
}

/** Room for adaptive thinking plus the answer. */
const ADAPTIVE_MIN_MAX_TOKENS = 16_000

/**
 * Everything the Anthropic request needs for thinking, for this model and
 * level. `level` undefined means "no thinking wanted for this turn" (the engine
 * keeps chat and questions cheap): on models that cannot switch thinking off
 * that becomes the lowest effort, never a field the model would reject.
 */
export function anthropicThinkingPlan(ref: ModelRef, level: ThinkLevel | undefined): AnthropicThinkingPlan {
  const style = claudeThinkStyle(ref.model)
  if (style === null || style === 'budget') {
    const thinking = level === undefined ? null : anthropicThinking(ref, level)
    return thinking
      ? { thinking, betas: [], replayReasoning: true, minMaxTokens: thinking.budget_tokens + 4096 }
      : { betas: [], replayReasoning: false }
  }
  const support = thinkingSupport(ref)
  const chosen = level === undefined ? undefined : effectiveLevel(support, level)
  const on = chosen !== undefined && chosen !== 'off'
  // `display: 'summarized'` changes what is shown, not what is billed; without it the stream is empty.
  const adaptive = { type: 'adaptive', display: 'summarized' }
  if (style === 'opt-in') {
    return on ? { thinking: adaptive, effort: chosen, betas: [], replayReasoning: true, minMaxTokens: ADAPTIVE_MIN_MAX_TOKENS } : { betas: [], replayReasoning: false }
  }
  if (style === 'default-on') {
    return on
      ? { thinking: adaptive, effort: chosen, betas: [], replayReasoning: true, minMaxTokens: ADAPTIVE_MIN_MAX_TOKENS }
      : { thinking: { type: 'disabled' }, betas: [], replayReasoning: false }
  }
  const effort = on ? chosen : 'low'
  if (style === 'always-on') {
    return { thinking: adaptive, effort, betas: [], replayReasoning: true, minMaxTokens: ADAPTIVE_MIN_MAX_TOKENS }
  }
  // bound: VARA compacts and trims old turns, which changes what came before a
  // replayed block. `drop_block` makes the API drop such a block instead of
  // failing the whole request with a 400.
  return {
    thinking: { ...adaptive, block_binding: { prefix_mismatch_behavior: 'drop_block' } },
    effort,
    betas: [THINKING_BINDING_BETA],
    replayReasoning: true,
    minMaxTokens: ADAPTIVE_MIN_MAX_TOKENS,
  }
}
