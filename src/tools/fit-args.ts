import { z } from 'zod'
import type { Tool } from './types.js'

/**
 * Arguments as the tool takes them, or what is wrong with them in words the model can act on. Small slips that leave no
 * doubt are put right: a number or a list sent as text, a null for something optional. Unknown extra fields are left out.
 */
export function fitArgs(tool: Pick<Tool<never>, 'schema' | 'mcp' | 'jsonSchema'>, args: unknown): { ok: true; args: unknown } | { ok: false; why: string } {
  // Another program's tool checks its own arguments, by its own rules.
  if (tool.mcp || tool.jsonSchema) return { ok: true, args }
  const schema = tool.schema as z.ZodType
  const first = schema.safeParse(args)
  if (first.success) return { ok: true, args: first.data }
  const mended = mend(args, first.error.issues)
  const second = schema.safeParse(mended)
  if (second.success) return { ok: true, args: second.data }
  // Shorter than hoped for is not wrong: a title of one letter is still a title. Only an empty one is refused.
  if (second.error.issues.every((i) => i.code === 'too_small' && i.type === 'string' && valueAt(mended, i.path))) return { ok: true, args: mended }
  const said = second.error.issues.slice(0, 5).map((i) => {
    const at = i.path.join('.')
    if (i.code === 'invalid_type' && i.received === 'undefined') return `\`${at}\` is missing (${i.expected})`
    return at ? `\`${at}\`: ${i.message}` : i.message
  })
  return { ok: false, why: [...new Set(said)].join('; ') }
}

const valueAt = (from: unknown, path: Array<string | number>): unknown => path.reduce<unknown>((at, p) => (at && typeof at === 'object' ? (at as Record<string | number, unknown>)[p] : undefined), from)

function mend(args: unknown, issues: z.ZodIssue[]): unknown {
  if (!args || typeof args !== 'object') return args
  const copy = structuredClone(args) as Record<string, unknown>
  for (const i of issues) {
    if ((i.code !== 'invalid_type' && i.code !== 'too_big') || !i.path.length) continue
    let at: unknown = copy
    for (const p of i.path.slice(0, -1)) at = at && typeof at === 'object' ? (at as Record<string | number, unknown>)[p] : undefined
    if (!at || typeof at !== 'object') continue
    const box = at as Record<string | number, unknown>
    const key = i.path.at(-1)!
    const v = box[key]
    // Too long is cut, not refused: what matters stands first.
    if (i.code === 'too_big') {
      if ((typeof v === 'string' || Array.isArray(v)) && typeof i.maximum === 'number') box[key] = v.slice(0, i.maximum)
    } else if (v === null) delete box[key]
    else if (typeof v === 'string') {
      if (i.expected === 'number' && v.trim() && Number.isFinite(Number(v))) box[key] = Number(v)
      else if (i.expected === 'boolean' && /^(true|false)$/i.test(v.trim())) box[key] = /^true$/i.test(v.trim())
      else if (i.expected === 'array' || i.expected === 'object') {
        try {
          box[key] = JSON.parse(v)
        } catch {
          if (i.expected === 'array') box[key] = [v]
        }
      }
    } else if (i.expected === 'string' && (typeof v === 'number' || typeof v === 'boolean')) box[key] = String(v)
    else if (i.expected === 'array' && v !== undefined) box[key] = [v]
  }
  return copy
}
