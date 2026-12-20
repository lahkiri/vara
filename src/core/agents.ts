import { AGENT_COLORS, type AgentColor } from '../config/config.js'
import { BUILTIN_ROLES } from './swarm.js'

/**
 * The user's own agents: a name, a role (instructions), a colour and a short description. Each one runs as a
 * sub-agent through `delegate` with `role` set to its name (the swarm already knows how to run named roles).
 * Kept agents live in `config.swarm.roles`; an agent for one chat only lives in that session's `config.agents`.
 * The person calls one by writing `@Name`; the main agent hands the request to it and reports back.
 */
export interface AgentDef {
  kind: 'explore' | 'work'
  instructions: string
  color: AgentColor
  description: string
}

export { AGENT_COLORS, type AgentColor }

/** Letters, digits, - and _ (starting with a letter, at most 24), and not one of the built-in roles. */
export function validAgentName(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(name) && !BUILTIN_ROLES[name.toLowerCase()]
}

/** A stored role (older configs have no colour or description) as a full agent. */
export function asAgent(r: { kind: 'explore' | 'work'; instructions: string; color?: AgentColor | undefined; description?: string | undefined }): AgentDef {
  return { kind: r.kind, instructions: r.instructions, color: r.color ?? 'purple', description: r.description ?? '' }
}

/** Kept agents and this chat's agents, by name (a chat's agent never shadows a kept one). */
export function allAgents(kept: Record<string, Parameters<typeof asAgent>[0]>, chat: Record<string, AgentDef> | undefined): Record<string, AgentDef & { scope: 'kept' | 'chat' }> {
  const out: Record<string, AgentDef & { scope: 'kept' | 'chat' }> = {}
  for (const [n, r] of Object.entries(kept)) out[n] = { ...asAgent(r), scope: 'kept' }
  for (const [n, r] of Object.entries(chat ?? {})) if (!out[n]) out[n] = { ...asAgent(r), scope: 'chat' }
  return out
}

/** The agents a message addresses with `@Name` (matched without regard to case), in their own spelling. */
export function mentioned(text: string, names: string[]): string[] {
  const byLower = new Map(names.map((n) => [n.toLowerCase(), n]))
  const found: string[] = []
  for (const m of text.matchAll(/(^|[^\w@])@([A-Za-z][\w-]{0,23})(?![\w-])/g)) {
    const n = byLower.get(m[2]!.toLowerCase())
    if (n && !found.includes(n)) found.push(n)
  }
  return found
}

/** What the main agent is told about the team (stable text: it only changes when an agent does). */
export function agentsBlock(agents: Record<string, AgentDef & { scope: 'kept' | 'chat' }>): string {
  const rows = Object.entries(agents)
  if (!rows.length) return ''
  const lines = rows.map(([n, a]) => `- @${n} (${a.color}, ${a.kind === 'work' ? 'may change files' : 'reads only'}${a.scope === 'chat' ? ', this chat only' : ''}): ${(a.description || a.instructions).replace(/\s+/g, ' ').slice(0, 200)}`)
  return (
    '# Your agents\n' +
    'The user set up these agents. Each one runs as a sub-agent through `delegate` with `role` set to its name; its own instructions go with it.\n' +
    lines.join('\n') +
    '\nWhen the user writes @Name for one of them, hand that request to it with `delegate` (role "Name", a self-contained prompt), then tell the user what it reported, naming it. Do not answer in its place or pretend to be it.'
  )
}
