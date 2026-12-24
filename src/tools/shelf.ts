import { z } from 'zod'
import { SELF_TOOL_NAMES } from './self-tools.js'
import { SYSTEM_WRITE_TOOL_NAMES } from './system-tools.js'
import { rawToolDefinition, zodToJsonSchema, type Tool, type ToolResult } from './types.js'

/**
 * The shelf: tools that are rarely needed are not sent with every request. The model sees two small tools instead:
 * `find_tool` shows a tool's description and arguments, `use_tool` runs it. The engine opens `use_tool` before
 * anything else looks at it, so the real tool's rules, approvals, limits and records apply exactly as if it had been
 * called by name. The two are fixed text, so finding a tool never changes the start of the request and the
 * provider's prompt cache stays warm.
 */

/** Changing VARA itself comes up once in many sessions. `switch_mode` is part of ordinary work and stays; so does `setting_change`, which is short and which models did not find on the shelf. */
const MANAGEMENT: ReadonlySet<string> = new Set([...SELF_TOOL_NAMES, ...SYSTEM_WRITE_TOOL_NAMES].filter((n) => n !== 'switch_mode' && n !== 'setting_change' && n !== 'undo_change'))
/** Tools of MCP servers stay in the request while they are small; past this many characters of definitions they move. */
const MCP_ROOM = 10_000
export const USE_TOOL = 'use_tool'
export const FIND_TOOL = 'find_tool'

const define = (t: Tool<never>): Record<string, unknown> => (t.jsonSchema ? rawToolDefinition({ name: t.name, description: t.description, jsonSchema: t.jsonSchema }) : zodToJsonSchema(t.schema as z.ZodType, t.name, t.description))

/** Split what a turn may use into what is sent and what waits on the shelf. */
export function shelve(tools: Tool<never>[]): { sent: Tool<never>[]; shelf: Tool<never>[] } {
  const mcp = tools.filter((t) => t.mcp)
  const heavy = mcp.reduce((n, t) => n + JSON.stringify(define(t)).length, 0) > MCP_ROOM
  const away = (t: Tool<never>): boolean => MANAGEMENT.has(t.name) || (heavy && t.mcp === true)
  const shelf = tools.filter(away)
  // Two tools to reach one or two others would cost more than it saves.
  if (shelf.length < 3) return { sent: tools, shelf: [] }
  return { sent: [...tools.filter((t) => !away(t)), findToolTool as unknown as Tool<never>, useToolTool as unknown as Tool<never>], shelf }
}

const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)

/** Best matches first: a word in the name counts more than one in the description. */
export function searchShelf(shelf: Array<{ name: string; description: string }>, query: string): string[] {
  const exact = shelf.find((t) => t.name === query.trim())
  if (exact) return [exact.name]
  const q = [...new Set(words(query))]
  return shelf
    .map((t) => {
      const name = words(t.name)
      const text = t.description.toLowerCase()
      return { name: t.name, score: q.reduce((n, w) => n + (name.some((x) => x === w) ? 4 : name.some((x) => x.startsWith(w) || w.startsWith(x)) ? 2 : 0) + (text.includes(w) ? 1 : 0), 0) }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.name)
}

export const findToolTool: Tool<{ query: string }> = {
  name: FIND_TOOL,
  description:
    'Look up a tool that is not in your list: changing VARA itself (settings, modes, agents, skills, MCP servers, connectors, undoing such a change), and the tools of connected MCP servers when there are many. ' +
    'Returns the matching tools with their arguments; then run one with `use_tool`. An empty query lists all names.',
  readonly: true,
  schema: z.object({ query: z.string().describe('a name, or a few words about what you need, in English') }),
  async execute(args, ctx): Promise<ToolResult> {
    const shelf = ctx.shelf ?? []
    if (!shelf.length) return { ok: false, output: 'There are no other tools in this session.' }
    const names = (list: Tool<never>[]): string => list.map((t) => `- ${t.name}: ${t.description.split(/(?<=[.!?])\s/)[0]!.slice(0, 140)}`).join('\n')
    if (!args.query.trim()) return { ok: true, output: names(shelf) }
    const found = searchShelf(shelf, args.query).slice(0, 5)
    if (!found.length) return { ok: true, output: `Nothing matches "${args.query}". All of them:\n${names(shelf)}` }
    return { ok: true, output: found.map((n) => JSON.stringify((define(shelf.find((t) => t.name === n)!) as { function: unknown }).function)).join('\n') }
  },
}

export const useToolTool: Tool<{ name: string; arguments: Record<string, unknown> }> = {
  name: USE_TOOL,
  description: 'Run a tool found with `find_tool`, with exactly the arguments it lists. The same rules and approvals apply as for any other tool.',
  readonly: true,
  schema: z.object({ name: z.string().min(1), arguments: z.record(z.unknown()).describe("the tool's own arguments") }),
  // Reached only when the engine could not open the call (openShelf): the name or the arguments are missing.
  async execute(): Promise<ToolResult> {
    return { ok: false, output: 'Give `name` and `arguments` (an object). Look the tool up with `find_tool` first.' }
  },
}

/** A `use_tool` call as the call it stands for; anything else comes back as it is. */
export function openShelf<T extends { name: string; arguments: string }>(call: T): T {
  if (call.name !== USE_TOOL) return call
  try {
    const o = JSON.parse(call.arguments) as { name?: unknown; arguments?: unknown }
    if (typeof o.name !== 'string' || !o.name || o.name === USE_TOOL) return call
    const args = typeof o.arguments === 'string' ? o.arguments : JSON.stringify(o.arguments ?? {})
    return { ...call, name: o.name, arguments: args }
  } catch {
    return call
  }
}
