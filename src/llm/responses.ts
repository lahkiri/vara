import type { FoundModel } from '../config/providers.js'
import { scrubAll } from '../security/redact.js'
import { jsonBody, argumentsForHistory } from './arguments.js'
import { withPatience, again } from './patience.js'
import type { ModelMessage, Provider, ProviderConfig, ProviderEvent, ProviderRequest } from './provider.js'
import { isRetryable, parseRetryAfter, retryDelay, sleep } from './retry.js'
import { readSSE } from './sse.js'
import { normalizeUsage, type NormalizedUsage } from './usage.js'

/**
 * OpenAI's Responses API, the one way OpenAI answers a person's ChatGPT plan
 * (developers.openai.com/siwc/token-sharing-open-source/models-and-inference): nothing is stored there, everything is
 * streamed, tools are declared in the input, and the fields that route refuses are not sent.
 */
export const CHATGPT_URL = 'chatgpt://plan'
export const isChatGpt = (baseUrl: string): boolean => baseUrl.startsWith('chatgpt:')
const API = 'https://api.openai.com/v1'

type Item = Record<string, unknown>
/** What the model produced in one answer, as it must be sent back: its thinking is encrypted and bound to its place. */
interface Kept {
  type: 'responses_items'
  model: string
  items: Item[]
}
const kept = (m: ModelMessage, model: string): Item[] | undefined => {
  const k = m.reasoning?.find((b): b is Kept => (b as { type?: unknown } | null)?.type === 'responses_items')
  // Another model's thinking is not taken, and neither are items of an answer whose calls VARA shortened since.
  if (!k || k.model !== model) return undefined
  const calls = k.items.filter((i) => i['type'] === 'function_call').map((i) => `${String(i['call_id'])}${String(i['arguments'])}`)
  return calls.join() === (m.toolCalls ?? []).map((c) => `${c.id}${c.arguments}`).join() ? k.items : undefined
}

export function responsesInput(req: ProviderRequest): Item[] {
  const tools = req.tools.map((t) => (t['function'] ?? t) as { name: string; description?: string; parameters?: unknown })
  return [
    ...(tools.length ? [{ type: 'additional_tools', role: 'developer', tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description ?? '', parameters: t.parameters ?? { type: 'object', properties: {} }, strict: false })) }] : []),
    ...req.messages.flatMap((m): Item[] => {
      if (m.role === 'tool') return [{ type: 'function_call_output', call_id: m.toolCallId ?? 'unknown_call', output: m.content }]
      if (m.role === 'user') return [{ role: 'user', content: [{ type: 'input_text', text: m.content || '(see the attached images)' }, ...(m.images ?? []).map((i) => ({ type: 'input_image', detail: 'auto', image_url: `data:${i.mime};base64,${i.data}` }))] }]
      return (
        kept(m, req.model) ?? [
          ...(m.content ? [{ role: 'assistant', content: [{ type: 'output_text', text: m.content }] }] : []),
          ...(m.toolCalls ?? []).map((c) => ({ type: 'function_call', call_id: c.id, name: c.name, arguments: argumentsForHistory(c.arguments) })),
        ]
      )
    }),
  ]
}

const WORDS: Record<string, string> = {
  subscription_sharing_usage_limit_exceeded: 'usage limit: your ChatGPT plan, or the share of it VARA may use, is used up for now. See chatgpt.com/settings/usage',
  subscription_sharing_user_not_eligible: 'your ChatGPT plan or workspace does not allow use in other programs. An API key works',
  subscription_sharing_usage_unavailable: '503: OpenAI could not check your plan just now',
  subscription_sharing_user_unavailable: '503: OpenAI could not check your plan just now',
}
const words = (code: string | undefined, message: string | undefined): string => (code && WORDS[code]) || [code, message].filter(Boolean).join(': ')

function refusal(status: number, text: string): string {
  try {
    const j = JSON.parse(text) as { error?: { code?: string; message?: string }; detail?: string }
    if (j.error || j.detail) return `${status} ${words(j.error?.code, j.error?.message ?? j.detail)}`
  } catch {
    /* plain words */
  }
  return `${status} ${text.slice(0, 300)}`
}

export function chatGptProvider(config: ProviderConfig, api = API): Provider {
  const url = `${api}/responses`
  return {
    id: 'openai',
    chat: (req) =>
      withPatience(req, config, async function* (patience): AsyncGenerator<ProviderEvent> {
        const effort = req.thinking === undefined ? undefined : req.thinking === 'off' ? 'none' : req.thinking
        const body = jsonBody({
          model: req.model || config.model,
          instructions: req.system,
          input: responsesInput(req),
          store: false,
          stream: true,
          include: ['reasoning.encrypted_content'],
          ...(req.cacheKey ? { prompt_cache_key: req.cacheKey.slice(0, 64) } : {}),
          ...(effort ? { reasoning: { effort, ...(effort === 'none' ? {} : { summary: 'auto' }) } } : {}),
        })
        let res: Response | undefined
        for (let attempt = 0; attempt < 4; attempt++) {
          patience.heard()
          res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}`, 'user-agent': 'vara' }, body, signal: patience.signal })
          if (res.ok) break
          const text = await res.text().catch(() => '')
          // A plan that is used up does not fill again by asking.
          if (!isRetryable(res.status) || attempt === 3 || /usage_limit_exceeded|not_eligible/.test(text)) return void (yield { type: 'error', message: `Model error ${refusal(res.status, text)}` })
          const wait = parseRetryAfter(res) ?? retryDelay(attempt, { baseDelayMs: 1_000, maxDelayMs: 30_000 })
          patience.rest()
          yield again(refusal(res.status, text), attempt + 1, 3, wait)
          await sleep(wait, req.signal)
        }

        let content = ''
        const items: Item[] = []
        let usage: NormalizedUsage | undefined
        let over: 'completed' | 'cut' | undefined
        for await (const payload of readSSE(res!, patience.heard)) {
          let e: { type?: string; delta?: string; item?: Item; code?: string; message?: string; response?: { usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } }; error?: { code?: string; message?: string }; incomplete_details?: { reason?: string } } }
          try {
            e = JSON.parse(payload) as typeof e
          } catch {
            continue
          }
          if (e.type === 'response.output_text.delta' || e.type === 'response.refusal.delta') (content += e.delta ?? ''), yield { type: 'text', delta: e.delta ?? '' }
          else if (e.type === 'response.reasoning_summary_text.delta') yield { type: 'thinking', text: e.delta ?? '' }
          else if (e.type === 'response.output_item.done' && e.item) items.push(e.item)
          else if (e.type === 'error') return void (yield { type: 'error', message: `Model error ${words(e.code, e.message)}` })
          else if (e.type === 'response.failed') return void (yield { type: 'error', message: `Model error ${words(e.response?.error?.code, e.response?.error?.message) || 'the answer failed'}` })
          else if (e.type === 'response.completed' || e.type === 'response.incomplete') {
            const u = e.response?.usage
            if (u) usage = normalizeUsage({ totalInput: u.input_tokens, output: u.output_tokens, cachedInput: u.input_tokens_details?.cached_tokens })
            const why = e.response?.incomplete_details?.reason
            if (e.type === 'response.incomplete' && why !== 'max_output_tokens') return void (yield { type: 'error', message: `Model error: the answer was broken off (${why ?? 'no reason given'})`, ...(usage ? { usage } : {}) })
            over = e.type === 'response.completed' ? 'completed' : 'cut'
          }
        }
        if (!over) throw new Error('stream ended before the answer was complete')
        const toolCalls = items.filter((i) => i['type'] === 'function_call').map((i) => ({ id: String(i['call_id']), name: String(i['name']), arguments: String(i['arguments'] ?? '') || '{}' }))
        const block: Kept = { type: 'responses_items', model: req.model || config.model, items }
        yield { type: 'done', result: { content, toolCalls, ...(items.some((i) => i['type'] === 'reasoning') ? { reasoning: [block] } : {}), ...(over === 'cut' ? { cut: true as const } : {}) }, ...(usage ? { usage } : {}) }
      }),
  }
}

/** The models this ChatGPT account may use here, in OpenAI's own order. */
export async function chatGptModels(token: string, get: typeof fetch = fetch, api = API): Promise<FoundModel[]> {
  const res = await get(`${api}/models`, { headers: { authorization: `Bearer ${token}`, 'user-agent': 'vara' }, signal: AbortSignal.timeout(20_000) })
  const text = await res.text()
  if (!res.ok) throw new Error(scrubAll(`Model list failed: ${refusal(res.status, text)}`))
  const { models } = JSON.parse(text) as { models?: Array<{ slug?: string; visibility?: string; context_window?: number }> }
  return (models ?? []).filter((m) => m.slug && (m.visibility ?? 'list') === 'list').map((m) => ({ id: m.slug!, reasoning: true, vision: true, ...(m.context_window ? { contextWindow: m.context_window } : {}) }))
}
