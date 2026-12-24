import { z } from 'zod'
import type { ApprovalAnswer, ApprovalAsk, Mode } from '../core/types.js'
import type { ModePolicy } from '../core/modes.js'
import type { AdminPort } from '../core/selfmanage.js'

export interface ToolContext {
  cwd: string
  mode: Mode
  sessionId: string
  /** Secret scope string, e.g. `session:<id>`. */
  scope: string
  /** Environment for spawned processes (base env + injected scoped secrets). */
  env: Record<string, string>
  allowPublish: boolean
  /** A guest's session: the owner's private files (dot-files, .env, keys) are out of reach of the file tools. */
  guest?: boolean
  /** A guest's id, or `guests`, when somebody besides the owner sees this chat (security/sharing.ts). */
  person?: string
  /** What the agent may do with private files (security/private-access.ts). Absent = ask. */
  privacy?: 'block' | 'ask' | 'open'
  /** What outside text this chat has read (a web page, an MCP reply, a guest's message…), or null (security/untrusted.ts). */
  outsideBy?: () => string | null
  /** The folder's own instructions, skills and memory are not used in this run (security/project-trust.ts). */
  projectOff?: boolean
  /** Ask a person (private files, and sending out after outside text). The owner's bypass answers yes; absent = refused. */
  approvePrivate?: (req: ApprovalAsk) => Promise<ApprovalAnswer>
  /** Restrictions of the session's custom mode (only ever narrows plan/build). */
  modePolicy?: ModePolicy
  /** Changes to the agent's own setup. Absent = the agent may not manage itself here. */
  admin?: AdminPort
  /** Ask the user to approve a change. Absent or refusing = denied: nothing is ever silent. */
  approve?: (req: ApprovalAsk) => Promise<ApprovalAnswer>
  /** The push in this command goes through VARA's door to GitHub and raises its own card there (github/broker.ts). */
  pushedHere?: (command: string, cwd: string) => boolean
  /** Put up the GitHub card and connect (github/connect.ts). Absent: nobody here can sign in. */
  github?: (want: { repo?: string; copy?: boolean; write?: boolean }) => Promise<import('../github/connect.js').GithubDone>
  /** What this run may do, kind by kind (security/kinds.ts). Absent = the older settings alone. */
  rules?: import('../security/kinds.js').SessionRules
  /** When a shell command needs the owner's yes (agent.shellApproval). Absent = risky. */
  shellApproval?: 'risky' | 'all' | 'off'
  /** Ask the person watching to allow one command. Absent (headless, guest, sub-agent) = nobody to ask = refused. */
  approveCommand?: (req: ApprovalAsk) => Promise<ApprovalAnswer>
  /** Long files read without a range come back as an outline (default on). */
  smartRead?: boolean
  /** Full text of tool outputs that were shortened (for the `tool_output` tool). */
  outputs?: { get(id: string): Promise<string | null> }
  /** Every tool with its state in this very turn (core/self.ts). */
  toolsNow?: () => import('../core/self.js').ToolNow[]
  /** Skills available to this session (for the `skill` tool). */
  skills?: Array<{ name: string; description: string; body: string }>
  /** Tools this turn may use that were not sent with the request (tools/shelf.ts). */
  shelf?: Tool<never>[]
  /** Agents of other makers the owner added (src/outside/). Absent for guests, sub-agents and scheduled runs, and when there are none. */
  outside?: {
    list(): string
    run(name: string, work: { task: string; files: string[] }): Promise<ToolResult>
    bringBack(run: string): Promise<ToolResult>
  }
  /** Run sub-agents in parallel (absent inside a sub-agent: no recursion). */
  spawn?: (tasks: Array<{ id?: string; title: string; prompt: string; kind?: 'explore' | 'work'; role?: string; dependsOn?: string[] }>) => Promise<string>
}

/** What the agent claims when it says it is done. The engine checks it; core/proof.ts says what is proven. */
export type CompletionClaim = Omit<NonNullable<import('../core/types.js').Session['completionClaim']>, 'at' | 'checkedBy'>

export interface ToolResult {
  ok: boolean
  output: string
  /** Image markers (see core/attachments.ts) the model should SEE after this result, e.g. a browser screenshot. */
  images?: string[]
  /** Set when the tool wants the session to pause for a user decision. */
  pauseForUser?: string
  /** Set when the model claims the objective is met; the engine then verifies. */
  completeClaim?: CompletionClaim
  /** Set by `todo`: what must be true at the end, point by point. The engine makes them the requirements. */
  mustBeTrue?: string[]
  /** Set by `escalate`: the conversation turned out to need real work. */
  escalate?: { to: 'task' | 'goal'; objective: string }
}

export interface Tool<A = unknown> {
  name: string
  description: string
  schema: z.ZodType
  /** True when the tool cannot change anything (allowed in plan mode). */
  readonly: boolean
  /** Touches no file of the project and asks for itself before it sends anything: also offered while planning and answering. */
  anytime?: boolean
  /** Raw JSON Schema for the arguments (MCP tools bring their own; zod is skipped). */
  jsonSchema?: Record<string, unknown>
  /** True for tools served by an MCP server. */
  mcp?: boolean
  /** Optional extra guard: mode-independent policy (e.g. publish blocking). */
  guard?: (args: unknown, ctx: ToolContext) => string | null
  execute: (args: A, ctx: ToolContext) => Promise<ToolResult>
}

/* ---------- minimal zod -> JSON Schema conversion ---------- */

type Json = Record<string, unknown>

export function rawToolDefinition(tool: { name: string; description: string; jsonSchema: Record<string, unknown> }): Json {
  return { type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.jsonSchema } }
}

/** `description` is what the model reads to choose the tool: always the tool's own. */
export function zodToJsonSchema(schema: z.ZodType, name: string, description?: string): Json {
  const properties: Record<string, Json> = {}
  const required: string[] = []
  const desc = description ?? schema.description
  const inner = unwrap(schema)
  if (inner instanceof z.ZodObject) {
    for (const [key, value] of Object.entries(inner.shape)) {
      const field = value as z.ZodType
      properties[key] = { ...(fieldToSchema(field) as Json) }
      if (field.description) properties[key]!['description'] = field.description
      if (!field.isOptional()) required.push(key)
    }
  }
  return {
    type: 'function',
    function: {
      name,
      description: desc ?? '',
      parameters: { type: 'object', properties, required, additionalProperties: false },
    },
  }
}

function unwrap(schema: z.ZodType): z.ZodType {
  let s = schema
  for (;;) {
    if (s instanceof z.ZodOptional) s = s.unwrap()
    else if (s instanceof z.ZodDefault) s = s.removeDefault()
    else if (s instanceof z.ZodEffects) s = s.innerType()
    else return s
  }
}

function fieldToSchema(schema: z.ZodType): Json {
  const s = unwrap(schema)
  if (s instanceof z.ZodString) {
    const out: Json = { type: 'string' }
    if (s instanceof z.ZodString && 'checks' in s) {
      for (const check of (s as unknown as { checks: Array<{ kind: string; value?: unknown }> }).checks) {
        if (check.kind === 'min') out['minLength'] = check.value
        if (check.kind === 'max') out['maxLength'] = check.value
      }
    }
    return out
  }
  if (s instanceof z.ZodNumber) return { type: 'number' }
  if (s instanceof z.ZodBoolean) return { type: 'boolean' }
  if (s instanceof z.ZodEnum) return { type: 'string', enum: (s as z.ZodEnum<[string, ...string[]]>).options }
  if (s instanceof z.ZodArray) return { type: 'array', items: fieldToSchema(s.element as z.ZodType) }
  if (s instanceof z.ZodObject) {
    const props: Record<string, Json> = {}
    const req: string[] = []
    for (const [k, v] of Object.entries(s.shape)) {
      const field = v as z.ZodType
      props[k] = fieldToSchema(field)
      if (!field.isOptional()) req.push(k)
    }
    return { type: 'object', properties: props, required: req }
  }
  if (s instanceof z.ZodRecord) return { type: 'object' }
  if (s instanceof z.ZodOptional) return fieldToSchema(s.unwrap())
  if (s instanceof z.ZodDefault) return fieldToSchema(s.removeDefault())
  return {}
}
