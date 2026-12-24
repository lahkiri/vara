/**
 * Some models emit tool arguments whose JSON is truncated mid-stream (a common
 * trait of small/fast models). Before giving up, try to salvage it by closing
 * any dangling string/object/array. Returns null when it cannot be repaired.
 */
export function repairTruncatedJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim()
  if (!trimmed) return {}
  try {
    const direct = JSON.parse(trimmed) as unknown
    return direct && typeof direct === 'object' && !Array.isArray(direct)
      ? (direct as Record<string, unknown>)
      : null
  } catch {
    /* fall through to repair */
  }

  // Strip markdown code fences if the model wrapped it in ```json ... ```
  let cleaned = trimmed
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    try {
      const parsed = JSON.parse(cleaned) as unknown
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      /* continue */
    }
  }

  if (!cleaned.startsWith('{')) {
    return null
  }

  const stack: string[] = []
  let inString = false
  let escaped = false
  for (const ch of cleaned) {
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') stack.push('}')
    else if (ch === '[') stack.push(']')
    else if (ch === '}' || ch === ']') {
      if (stack.length && stack[stack.length - 1] === ch) stack.pop()
      else if (stack.length) stack.pop()
    }
  }

  let candidate = cleaned
  if (inString) candidate += '"'

  candidate = candidate.trimEnd()
  // Clean dangling comma outside strings: e.g. {"a": 1, -> {"a": 1
  candidate = candidate.replace(/,\s*$/, '')
  // Clean dangling key or colon: e.g. {"a": 1, "b": -> {"a": 1, "b": ""
  if (/:\s*$/.test(candidate)) {
    candidate += '""'
  }

  while (stack.length) candidate += stack.pop()

  try {
    const repaired = JSON.parse(candidate) as unknown
    return repaired && typeof repaired === 'object' && !Array.isArray(repaired)
      ? (repaired as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/**
 * A tool call as it goes back to a provider in the history. Providers want an object there and refuse the WHOLE
 * conversation otherwise ("arguments must be a JSON object"), so one call a model wrote badly would end the chat for
 * good. What cannot be read goes back empty: the answer to that call already says what was wrong with it.
 */
export function argumentsForHistory(raw: string | undefined): string {
  const text = (raw ?? '').trim()
  let value: unknown
  try {
    value = JSON.parse(text)
    // Some models write the object as a string inside a string.
    if (typeof value === 'string') value = JSON.parse(value)
  } catch {
    value = repairTruncatedJson(text)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '{}'
  // Sent word for word when it is good as it is: the provider's cache knows it by its letters.
  return text.startsWith('{') && isJson(text) && !/\\ud[89a-f]/i.test(text) ? text : jsonBody(value)
}

/** An old call without the long texts it carried (a whole file it wrote), still an object with the same fields. */
export function shortArguments(raw: string): string {
  if (raw.length <= 400) return raw
  const short = (v: unknown): unknown => {
    if (typeof v === 'string') return v.length > 200 ? `${v.slice(0, 80)}… [${v.length} characters, trimmed to save context]` : v
    if (Array.isArray(v)) return v.slice(0, 20).map(short)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, short(x)]))
    return v
  }
  return jsonBody(short(JSON.parse(argumentsForHistory(raw))))
}

/**
 * JSON every provider can read. A text shortened in the middle of an emoji keeps half of it, JavaScript writes that half
 * out, and strict readers refuse the whole request as invalid JSON, now and with every later message of the chat.
 */
export function jsonBody(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'string' ? wellFormed(v) : v))
}

const HALF = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g
export const wellFormed = (s: string): string => s.replace(HALF, '\ufffd')

function isJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}
