/**
 * Redaction: keeps secret values out of transcripts, event logs and TUI output.
 *
 * Register every secret that is in scope for a session; every string the engine
 * stores or displays passes through scrub() first.
 */

const registered = new Map<string, string>() // value -> label
const MIN_SECRET_LENGTH = 6

export function registerSecret(value: string, label: string): void {
  if (!value || value.length < MIN_SECRET_LENGTH) return
  registered.set(value, label)
}

export function clearSecrets(): void {
  registered.clear()
}

export function scrub(input: string): string {
  if (!input) return input
  let out = input
  for (const [value, label] of registered) {
    if (out.includes(value)) {
      out = out.split(value).join(`⟦${label}⟧`)
    }
    // Also catch URL-embedded credentials: scheme://user:pass@host
    try {
      const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      out = out.replace(new RegExp(`://${escaped}`, 'g'), `://⟦${label}⟧`)
    } catch {
      /* regex construction should never fail for escaped literals */
    }
  }
  return out
}

/** Common credential shapes the model or tools may echo without us registering them. */
const PATTERNS: Array<[RegExp, string]> = [
  [/ghp_[A-Za-z0-9]{20,}/g, 'github-token'],
  [/github_pat_[A-Za-z0-9_]{20,}/g, 'github-token'],
  [/sk-[A-Za-z0-9_-]{20,}/g, 'api-key'],
  [/AKIA[0-9A-Z]{16}/g, 'aws-key'],
  [/Bearer\s+[A-Za-z0-9._-]{20,}/g, 'bearer-token'],
]

export function scrubPatterns(input: string): string {
  let out = input
  for (const [re, label] of PATTERNS) out = out.replace(re, `⟦${label}⟧`)
  return out
}

/** Full scrub used by the engine before anything is persisted or rendered. */
export function scrubAll(input: string): string {
  return scrubPatterns(scrub(input))
}

/** `name: value` / `name=value` pairs whose NAME says it is a secret: keep the name, drop the value. */
const ASSIGNMENT = /\b((?:[A-Za-z0-9_.-]*)(?:api[_-]?key|apikey|token|secret|passw(?:or)?d|passwd|authorization|bearer)[A-Za-z0-9_.-]*["']?\s*[:=]\s*["']?)(?:Bearer\s+)?(?![\d.,_]+(?:[\s"',;`)\]}]|$))[^\s"',;`)]{6,}/gi
const OTHER_TOKENS: Array<[RegExp, string]> = [
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, 'jwt'],
  [/xox[abprs]-[A-Za-z0-9-]{10,}/g, 'slack-token'],
  [/AIza[0-9A-Za-z_-]{30,}/g, 'google-key'],
  [/gh[ousr]_[A-Za-z0-9]{20,}/g, 'github-token'],
]
/** A 43+ character base64url blob with upper, lower and a digit: the shape of VARA's own owner / invite / access tokens. */
const BLOB = /(?<![A-Za-z0-9_/.-])(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{43,}(?![A-Za-z0-9_/.-])/g

/**
 * The strictest scrub, for text the agent is shown ABOUT its own environment (other sessions' transcripts,
 * settings, server definitions): everything `scrubAll` removes, plus secret-looking assignments, JWTs, other
 * well-known token shapes and VARA's own token format. It may over-redact; that is the right side to err on.
 */
export function scrubSystem(input: string): string {
  if (!input) return input
  let out = scrubAll(input)
  for (const [re, label] of OTHER_TOKENS) out = out.replace(re, `⟦${label}⟧`)
  out = out.replace(ASSIGNMENT, (_m, head: string) => `${head}⟦secret⟧`)
  return out.replace(BLOB, '⟦token⟧')
}

/**
 * A copy of `value` with every string passed through `scrubAll`, for writing to disk (state.json, events.jsonl).
 * Objects and arrays are copied, other values kept. `keep(key, value)` may return a replacement for one
 * property (`undefined` drops it) — used for signed reasoning blocks, which cannot be edited.
 */
export function scrubDeep<T>(value: T, keep?: (key: string, value: unknown) => { value: unknown } | null): T {
  const walk = (v: unknown): unknown => {
    // Inline images (data URLs) are binary in text form: a pattern could match by chance and corrupt them.
    if (typeof v === 'string') return /^data:[\w/+.-]+;base64,/.test(v) ? v : scrubAll(v)
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        const special = keep?.(k, x)
        if (special) {
          if (special.value !== undefined) out[k] = special.value
        } else out[k] = walk(x)
      }
      return out
    }
    return v
  }
  return walk(value) as T
}

/**
 * Signed reasoning blocks (thinking) cannot be redacted without breaking their signature: a block that
 * holds a secret is dropped from the stored copy instead (the reply works without it), the rest are kept as they are.
 */
export function reasoningForDisk(_key: string, value: unknown): { value: unknown } | null {
  if (_key !== 'reasoning' || !Array.isArray(value)) return null
  const clean = value.filter((block) => {
    const text = JSON.stringify(block)
    return scrubAll(text) === text
  })
  return { value: clean.length ? clean : undefined }
}
