import { providerProblem, type ProblemCode } from '../core/problem.js'
import type { FoundModel } from '../config/providers.js'
import type { CheckResult, Endpoint } from './discovery.js'

/**
 * A provider is proven before it is kept: the address answers, the key is accepted and a model really speaks. What a
 * person pastes on the first day is often right for another service, so a refusal says which part is wrong and, where
 * the key itself tells, whose key it is.
 */

/** Keys that carry their owner's name. A key that says nothing (a bare `sk-…`) belongs to nobody we can name. */
const OWNERS: Array<[RegExp, string]> = [
  [/^sk-ant-/, 'anthropic'],
  [/^sk-or-/, 'openrouter'],
  [/^sk-(?:proj|svcacct|admin)-/, 'openai'],
  [/^gsk_/, 'groq'],
  [/^xai-/, 'xai'],
  [/^AIza/, 'gemini'],
]
export const keyOwner = (key: string): string | null => OWNERS.find(([re]) => re.test(key.trim()))?.[1] ?? null

/** Models that answer with something else than words (vectors, sound, pictures, scores): an agent cannot work with them. */
const NOT_CHAT = /(?:^|[/\-_.:])(?:embed(?:ding|dings)?|text-embedding|bge|e5|gte|rerank(?:er)?|whisper|transcribe|tts|speech|audio|realtime|dall-?e|imagen?|images?|flux|sdxl|stable-diffusion|veo|sora|video|moderation|guard|ocr)(?:$|[/\-_.:\d])/i
export const isChatModel = (id: string): boolean => !NOT_CHAT.test(id)

/** A list this short may be tried from the top. Out of hundreds none is chosen for the person: the first is as likely the dearest. */
export const FEW = 20

export type Refusal = { ok: false; code: ProblemCode; detail: string; /** The provider the key belongs to, when it says so. */ provider?: string }
export type Proof =
  | {
      ok: true
      /** The provider's own list; null when it has none to give. */
      found: FoundModel[] | null
      /** The model that answered (or was asked, when `note` says why it did not). */
      model?: string
      check?: CheckResult
      /** Kept, but something still stands in the way: no credit, busy, slow. */
      note?: ProblemCode
      /** The address that worked, when it is not the one that was typed. */
      baseUrl?: string
    }
  | Refusal

export interface ProveDeps {
  discover(ep: Endpoint): Promise<FoundModel[]>
  check(ep: Endpoint, model: string): Promise<CheckResult>
}

const no = (code: ProblemCode, detail: string): Refusal => ({ ok: false, code, detail })
/** The address leads nowhere an AI service would be: a web page, a 404, a name that does not exist. */
const WRONG_PLACE = /not found \(wrong base URL|did not return (?:JSON|a list)|ENOTFOUND|HTTP 405/i

export async function proveProvider(ep: Endpoint, want: { model?: string; suggested?: string[] }, d: ProveDeps): Promise<Proof> {
  let found: FoundModel[] | null = null
  let why = ''
  /** Only an address a person typed can be wrong: a ready-made one that is not reached is a network that is down. */
  const wrong = (text: string): boolean => !want.suggested && WRONG_PLACE.test(text)
  let at = ep
  const list = async (e: Endpoint): Promise<boolean> => {
    try {
      found = await d.discover(e)
      at = e
      return true
    } catch (err) {
      why ||= (err as Error).message
      return false
    }
  }
  if (!(await list(ep)) && ep.type === 'openai' && wrong(why) && !/\/v\d/.test(ep.baseUrl)) {
    // The most common slip in an address: the /v1 at its end.
    await list({ ...ep, baseUrl: `${ep.baseUrl.replace(/\/+$/, '')}/v1` })
  }
  const listed = (found as FoundModel[] | null)?.map((m) => m.id) ?? null
  const moved = at.baseUrl !== ep.baseUrl ? { baseUrl: at.baseUrl } : {}
  const usual = want.suggested?.find((id) => !listed || listed.includes(id))
  const model = want.model || usual || (listed && listed.length <= FEW ? listed.find(isChatModel) : want.suggested?.[0])

  if (!model) {
    if (listed) return { ok: true, found, ...moved }
    const code = providerProblem(why)
    if (code === 'key_refused' || code === 'no_credit') return no(code, why)
    return no(wrong(why) ? 'wrong_address' : code, why)
  }

  const check = await d.check(at, model)
  if (check.status === 'ok') return { ok: true, found, model, check, ...moved }
  const code = providerProblem(check.detail)
  // Busy or slow is not a refusal: the key was taken.
  if (check.status === 'unknown') return listed || code === 'provider_busy' ? { ok: true, found, model, check, note: code === 'unknown' ? 'provider_silent' : code, ...moved } : no('provider_silent', check.detail)
  if (code === 'no_credit') return { ok: true, found, model, check, note: code, ...moved }
  if (code === 'key_refused') return no(code, check.detail)
  if (code === 'model_gone') {
    if (want.model) return listed ? no(code, check.detail) : no(wrong(why) ? 'wrong_address' : code, check.detail)
    return listed ? { ok: true, found, check, note: code, ...moved } : no(want.suggested ? code : 'wrong_address', check.detail)
  }
  return listed ? { ok: true, found, model, check, note: code, ...moved } : no(code, check.detail)
}
