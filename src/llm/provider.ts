import type { ToolCall } from '../core/types.js'
import { openaiProvider } from './openai.js'
import { anthropicProvider } from './anthropic.js'
import type { NormalizedUsage } from './usage.js'
import { chatGptProvider, isChatGpt } from './responses.js'
import { isOpenCode, openCodeProvider } from '../opencode/provider.js'

export interface ModelMessage {
  role: 'user' | 'assistant' | 'tool'
  content: string
  toolCalls?: ToolCall[]
  toolCallId?: string
  /** Reasoning blocks to replay with this assistant turn (provider-specific). */
  reasoning?: unknown[]
  /** Images that travel with a user message (base64, no data: prefix). Only set for models that can see. */
  images?: Array<{ mime: string; data: string }>
}

export interface ProviderRequest {
  system: string
  messages: ModelMessage[]
  tools: Array<Record<string, unknown>>
  model: string
  maxTokens?: number
  /** Reasoning effort for models that support it; undefined = provider default. */
  thinking?: 'off' | 'low' | 'medium' | 'high'
  signal?: AbortSignal
  /** Stable per-session key: lets OpenAI route the session's requests to the same prompt cache. Ignored elsewhere. */
  cacheKey?: string
}

export interface AssistantTurn {
  content: string
  toolCalls: ToolCall[]
  /** Provider reasoning blocks that must accompany the tool calls on the next request. */
  reasoning?: unknown[]
  /** The answer hit the length limit before it was complete. */
  cut?: true
}

/**
 * What an OpenAI-compatible server let us see of the model's thinking. It goes back with the conversation, in the field
 * it came in: such a model starts thinking from nothing at every step when it does not get it (measured: ten times the
 * output on the same task), and DeepSeek refuses the request.
 */
export interface OpenThinking {
  type: 'open_thinking'
  /** The model that thought it: another one does not get it. */
  model: string
  field: 'reasoning_content' | 'reasoning'
  text: string
  /** OpenRouter's structured form, for models whose thinking is signed or encrypted. Sent back untouched. */
  details?: Array<Record<string, unknown>>
}
export const openThinking = (blocks: unknown[] | undefined): OpenThinking | undefined => blocks?.find((b): b is OpenThinking => (b as { type?: unknown } | null)?.type === 'open_thinking')

export type ProviderEvent =
  | { type: 'text'; delta: string }
  /**
   * A slice of the model's private reasoning, streamed while it thinks.
   * Transient display-only content: it is NEVER persisted to the audit log
   * (like 'text', the transcript holds the final answer, not the deliberation).
   * Absent entirely for models/providers that do not expose reasoning.
   */
  | { type: 'thinking'; text: string }
  /**
   * Normalized usage for this call. Absent when the endpoint reported nothing
   * (or an older adapter omits it) — consumers must treat absent as UNKNOWN,
   * never as zero. Providers that never emit it are simply not measured.
   */
  /** `late`: this provider says what a call used only after its tools ran, so `usage` is that of the calls before this one. */
  | { type: 'done'; result: AssistantTurn; modelCalls?: number; usage?: NormalizedUsage; late?: true }
  /** The request did not get through and goes out again by itself after `inMs`: said, so that a wait is never a riddle. */
  | { type: 'retry'; reason: string; attempt: number; of: number; inMs: number }
  /** `usage`: what a failed call still consumed, when the provider reported it (a refusal is billed). */
  | { type: 'error'; message: string; usage?: NormalizedUsage }

export interface Provider {
  id: 'openai' | 'anthropic'
  chat(req: ProviderRequest): AsyncIterable<ProviderEvent>
}

export interface ProviderConfig {
  id: 'openai' | 'anthropic'
  baseUrl: string
  apiKey: string
  model: string
  maxTokens?: number
  /** How long it may say nothing (tests; the default is in patience.ts). */
  silenceMs?: number
}

export function createProvider(config: ProviderConfig): Provider {
  if (isOpenCode(config.baseUrl)) return openCodeProvider()
  if (isChatGpt(config.baseUrl)) return chatGptProvider(config)
  if (config.id === 'anthropic') return anthropicProvider(config)
  return openaiProvider(config)
}
