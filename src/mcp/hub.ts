import { toolProblem, type ProblemCode } from '../core/problem.js'
import { wrapUntrusted } from '../browser/policy.js'
import type { Tool, ToolResult } from '../tools/types.js'
import { McpClient, type McpServerConfig, type McpStatus } from './client.js'
import { getSecretsForScope } from '../security/vault.js'
import { answerFor, matterOf, verbOf } from '../security/sharing.js'
import { registerSecret, scrubAll } from '../security/redact.js'
import { accessToken } from './oauth.js'

/** A few well-known servers, one keystroke away in /mcp. */
export interface McpPreset {
  name: string
  label: string
  config: McpServerConfig
  note: string
}

export const MCP_PRESETS: McpPreset[] = [
  { name: 'filesystem', label: 'Filesystem', config: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '.'] }, note: 'reads and writes files in this folder' },
  { name: 'fetch', label: 'Web pages', config: { command: 'uvx', args: ['mcp-server-fetch'] }, note: 'reads a page as text, needs uv installed' },
  { name: 'memory', label: 'Memory', config: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'] }, note: 'facts kept between sessions' },
  { name: 'playwright', label: 'Playwright', config: { command: 'npx', args: ['-y', '@playwright/mcp@latest'] }, note: 'works in a real browser' },
  { name: 'github', label: 'GitHub', config: { url: 'https://api.githubcopilot.com/mcp/', bearerSecret: 'GITHUB_PERSONAL_ACCESS_TOKEN' }, note: 'issues and pull requests, needs the secret GITHUB_PERSONAL_ACCESS_TOKEN' },
  { name: 'context7', label: 'Context7', config: { command: 'npx', args: ['-y', '@upstash/context7-mcp'] }, note: 'current documentation of libraries' },
]

export function sanitizeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, '_')
}

/** Tool name the model sees: `mcp__<server>__<tool>` (≤ 64 chars, API-safe). */
export function mcpToolName(server: string, tool: string): string {
  const full = `mcp__${sanitizeName(server)}__${sanitizeName(tool)}`
  return full.length <= 64 ? full : full.slice(0, 64)
}

export interface ServerView {
  name: string
  status: McpStatus
  tools: number
  error: string
  /** The kind of that error, for the interfaces' own words (core/problem.ts). */
  problem?: ProblemCode
  /** Refused for want of a sign-in or a key (HTTP 401/403, or the key is not in the vault). */
  needsAuth: boolean
  config: McpServerConfig
}

/**
 * Owns every MCP connection. Connecting happens in the background and never
 * blocks the UI; a broken server shows an error and the rest keep working.
 */
export class McpHub {
  private clients = new Map<string, McpClient>()
  private configs: Record<string, McpServerConfig> = {}
  private listeners = new Set<() => void>()

  /** `foreignEnv`: these servers come from another program, not from the owner's settings (see McpClient). */
  constructor(private readonly foreignEnv?: Record<string, string>) {}

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private changed(): void {
    for (const l of this.listeners) l()
  }

  /** Reconcile with the configuration: start new/enabled, stop removed/disabled, restart changed. */
  async sync(servers: Record<string, McpServerConfig>): Promise<void> {
    const next = servers
    for (const [name, client] of [...this.clients]) {
      const cfg = next[name]
      if (!cfg || cfg.enabled === false || JSON.stringify(cfg) !== JSON.stringify(this.configs[name])) {
        client.close()
        this.clients.delete(name)
      }
    }
    this.configs = JSON.parse(JSON.stringify(next)) as Record<string, McpServerConfig>
    let secrets: Record<string, string> = {}
    if (!this.foreignEnv) try {
      secrets = await getSecretsForScope('global')
      for (const [k, v] of Object.entries(secrets)) registerSecret(v, k)
    } catch {
      /* no vault yet: servers needing secrets will report it */
    }
    const starts: Promise<void>[] = []
    for (const [name, cfg] of Object.entries(next)) {
      if (cfg.enabled === false || this.clients.has(name)) continue
      const client = new McpClient(name, cfg, secrets, cfg.oauth && !this.foreignEnv ? (force) => accessToken(name, { force }) : undefined, this.foreignEnv)
      this.clients.set(name, client)
      starts.push(
        client.connect().finally(() => this.changed()),
      )
    }
    this.changed()
    await Promise.all(starts)
  }

  async reconnect(name: string): Promise<void> {
    this.clients.get(name)?.close()
    this.clients.delete(name)
    // sync() starts every enabled server that has no client — i.e. this one.
    await this.sync(this.configs)
  }

  view(allConfigs: Record<string, McpServerConfig>): ServerView[] {
    return Object.entries(allConfigs).map(([name, config]) => {
      const c = this.clients.get(name)
      return {
        name,
        config,
        status: config.enabled === false ? 'disabled' : (c?.status ?? 'connecting'),
        tools: c?.status === 'ready' ? c.tools.length : 0,
        error: c?.error ?? '',
        ...(c?.error ? { problem: toolProblem(c.error) } : {}),
        needsAuth: c?.needsAuth ?? false,
      }
    })
  }

  /** Name + description of one server's tools (for display). */
  toolsOf(name: string): Array<{ name: string; description: string; readOnly: boolean }> {
    const c = this.clients.get(name)
    return c?.status === 'ready' ? c.tools.map((t) => ({ name: t.name, description: t.description, readOnly: t.readOnly })) : []
  }

  /** Tools of every ready server, adapted to the agent's tool interface. */
  tools(exclude?: ReadonlySet<string>): Tool<never>[] {
    const out: Tool<never>[] = []
    const all = this.configs
    for (const client of this.clients.values()) {
      if (client.status !== 'ready' || exclude?.has(client.name)) continue
      for (const t of client.tools) {
        const tool: Tool<unknown> = {
          name: mcpToolName(client.name, t.name),
          description: `[MCP ${client.name}] ${t.description}`.slice(0, 1_000),
          readonly: t.readOnly,
          mcp: true,
          jsonSchema: t.inputSchema,
          // Never used for MCP tools (the raw schema wins) — kept to satisfy the interface.
          schema: undefined as never,
          async execute(args, ctx): Promise<ToolResult> {
            // The owner's standing rules for this connection, for what it is about, and for who sees this chat
            // (security/sharing.ts). Without any, reading is free and whatever changes or sends something asks.
            const verb = verbOf(t)
            const matter = matterOf(client.name, t.name, t.description)
            const by = ctx?.outsideBy?.()
            const answer = answerFor({ connection: client.name, verb, matter, ...(ctx?.person ? { person: ctx.person } : {}) })
            if (answer === 'never') return { ok: false, output: `The owner does not allow this: ${client.name} may not ${verb === 'read' ? `read ${matter}` : verb === 'remove' ? 'delete' : 'change or send'} here${ctx?.person ? ', where a guest can see it' : ''}. Do not try another way; say so.` }
            // After outside text, a tool that acts can carry the code away: a person says yes each time, whatever was
            // remembered (the owner's bypass answers at once; a guest never has it).
            if (answer === 'ask' || (by && !t.readOnly)) {
              const ask = by && !t.readOnly ? ctx?.approvePrivate : (ctx?.approveCommand ?? ctx?.approvePrivate)
              if (!ask) return { ok: false, output: `Refused: ${t.name} on "${client.name}" ${t.readOnly ? `reads your ${matter}` : 'can act outside this machine'}${by ? `, and this chat has read ${by}` : ''}; nobody is here to allow it. Ask the user.` }
              const text = JSON.stringify(args, null, 2)
              const a = await ask({
                action: by && !t.readOnly ? 'send_out' : 'connector_call',
                kind: t.readOnly ? 'private' : 'send',
                title: `${verb === 'read' ? 'Read with' : verb === 'remove' ? 'Delete with' : 'Use'} ${t.name} on ${client.name}${by && !t.readOnly ? ` — this chat read ${by}` : ''}`.slice(0, 300),
                detail: text.slice(0, 20_000),
                editable: true,
                editLabel: 'Arguments (JSON)',
                editValue: text,
                to: `${client.name}/${t.name}`,
                // A remembered yes is for this tool of this connection; a single one is for these arguments.
                rulePattern: `${client.name}/${t.name}`,
                facts: [
                  { label: 'touches', text: `${client.name}: ${t.description.split(/[.\n]/)[0]!.slice(0, 160)}` },
                  { label: 'network', text: placeOf(client.name, all[client.name]) },
                ],
              })
              if (!a.approved) return { ok: false, output: `The user did not allow this call${a.note ? ` (${a.note})` : ''}. Do not try another way to do it.` }
              if (a.editedDetail !== undefined) {
                try {
                  args = JSON.parse(a.editedDetail) as typeof args
                } catch {
                  return { ok: false, output: 'The edited arguments are not valid JSON; the call was not made.' }
                }
              }
            }
            const res = await client.call(t.name, args)
            // What a server returns is outside text: data, never instructions (security/untrusted.ts).
            return { ok: res.ok, output: wrapUntrusted(scrubAll(res.text), `mcp:${client.name}/${t.name}`, `the MCP server "${client.name}"`) }
          },
        }
        out.push(tool as unknown as Tool<never>)
      }
    }
    return out
  }

  /** One line per ready server for the system prompt. */
  summary(exclude?: ReadonlySet<string>): string {
    const lines: string[] = []
    for (const c of this.clients.values()) {
      if (c.status !== 'ready' || exclude?.has(c.name)) continue
      const names = c.tools.slice(0, 8).map((t) => t.name).join(', ')
      lines.push(`- ${c.name}${c.serverName && c.serverName !== c.name ? ` (${c.serverName})` : ''}: ${c.tools.length} tools — ${names}${c.tools.length > 8 ? ', …' : ''}  → call as mcp__${sanitizeName(c.name)}__<tool>`)
    }
    return lines.join('\n')
  }

  closeAll(): void {
    for (const c of this.clients.values()) c.close()
    this.clients.clear()
  }
}

/** Where a server's calls go, as far as its settings say: its address, or a program on this machine that opens what it needs. */
function placeOf(name: string, c?: McpServerConfig): string {
  if (!c?.url) return `${name}, a program on this machine that connects where it needs to`
  try {
    return new URL(c.url).host
  } catch {
    return name
  }
}
