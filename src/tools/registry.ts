import { z } from 'zod'
import type { Tool, ToolContext } from './types.js'
import { rawToolDefinition, zodToJsonSchema } from './types.js'
import { deleteFileTool, editFileTool, listDirTool, readFileTool, writeFileTool } from './fs-tools.js'
import { globTool, grepTool } from './search.js'
import { shellTool } from './shell-tool.js'
import { ghTool, gitCommitTool, gitDiffTool, gitLogTool, gitStatusTool } from './git-tools.js'
import { askUserTool, completeTool, delegateTool, escalateTool, skillTool } from './control-tools.js'
import { mcpManageTool, skillToggleTool, skillWriteTool, switchModeTool, SELF_TOOL_NAMES } from './self-tools.js'
import { agentManageTool, githubConnectTool, undoChangeTool, connectorManageTool, modelUseTool, modeManageTool, settingChangeTool, skillDeleteTool, varaSystemTool, SYSTEM_READ_TOOL_NAME, SYSTEM_WRITE_TOOL_NAMES } from './system-tools.js'
import { checkCommandAllowed } from './permissions.js'
import { findToolTool, shelve, useToolTool } from './shelf.js'
import { todoTool } from './todo-tool.js'
import { outsideAgentTool, OUTSIDE_TOOL } from './outside-tool.js'
import { sessionSearchTool } from './session-search.js'
import { processTool } from './process-tool.js'
import { readSymbolTool, repoMapTool, toolOutputTool } from './repo-tools.js'
import { scrubAll } from '../security/redact.js'
import { filterByPolicy, type ModePolicy } from '../core/modes.js'

export const ALL_TOOLS: Tool<never>[] = [
  readFileTool,
  listDirTool,
  globTool,
  grepTool,
  repoMapTool,
  readSymbolTool,
  toolOutputTool,
  writeFileTool,
  editFileTool,
  deleteFileTool,
  shellTool,
  gitStatusTool,
  gitDiffTool,
  gitLogTool,
  gitCommitTool,
  ghTool,
  askUserTool,
  completeTool,
  skillTool,
  escalateTool,
  delegateTool,
  outsideAgentTool,
  todoTool,
  sessionSearchTool,
  processTool,
  skillWriteTool,
  skillToggleTool,
  mcpManageTool,
  switchModeTool,
  varaSystemTool,
  skillDeleteTool,
  modeManageTool,
  agentManageTool,
  undoChangeTool,
  settingChangeTool,
  modelUseTool,
  connectorManageTool,
  githubConnectTool,
] as unknown as Tool<never>[]

/** The two that reach the shelf. They are added where something is on it. */
const SHELF_TOOLS = [findToolTool, useToolTool] as unknown as Tool<never>[]

/**
 * Plan mode allows only tools that cannot mutate anything. The shell tool is
 * deliberately excluded: its command policy would have to be airtight, and a
 * whitelist that misses one mutating command silently breaks plan mode.
 * Read-only git status/diff/log tools exist precisely so planning can inspect
 * the repository without shell access.
 */
const PLAN_ALLOWED = new Set([
  // They touch no file of the project, and each has its own card.
  'setting_change',
  'undo_change',
  'read_file',
  'list_dir',
  'glob',
  'grep',
  'repo_map',
  'read_symbol',
  'tool_output',
  'git_status',
  'git_diff',
  'git_log',
  'ask_user',
  'skill',
  'delegate',
  'todo',
  'session_search',
  'switch_mode',
  'github_connect',
  SYSTEM_READ_TOOL_NAME,
])

/** Read-only investigation set used to answer questions. */
const QUESTION_TOOLS = new Set(['read_file', 'list_dir', 'glob', 'grep', 'repo_map', 'read_symbol', 'tool_output', 'git_status', 'git_diff', 'git_log', 'session_search', 'skill', 'escalate', 'delegate', 'github_connect', SYSTEM_READ_TOOL_NAME])

/** Work tools for a mode. `escalate` only exists outside work. */
export function toolsForMode(mode: 'plan' | 'build'): Tool<never>[] {
  const work = ALL_TOOLS.filter((t) => t.name !== 'escalate')
  if (mode === 'build') return work
  return work.filter((t) => PLAN_ALLOWED.has(t.name))
}

export type ToolIntent = 'chat' | 'question' | 'task' | 'goal'

export interface ToolSet {
  /** Tools from connected MCP servers (dynamic). */
  extra?: Tool<never>[]
  hasSkills?: boolean
  /** Sub-agents may not delegate. */
  canDelegate?: boolean
  /** The owner added outside agents, and this is the owner's own chat (src/outside/). */
  canOutside?: boolean
  /** The agent may manage its own setup here (an approver and an admin port exist). */
  canManage?: boolean
  /** A custom mode's restrictions: refused tools are hidden from the model. */
  policy?: ModePolicy
}

/**
 * Tools offered for one turn. Chat gets only `escalate` (it must be able to
 * say "this is actually work"); questions get read-only investigation tools;
 * tasks/goals get the mode's full set. `skill` / `delegate` / MCP tools are
 * offered only when they exist and make sense. MCP tools that do not declare
 * themselves read-only are withheld in PLAN mode and during questions.
 */
export function toolsFor(intent: ToolIntent, mode: 'plan' | 'build', set: ToolSet | boolean = false): Tool<never>[] {
  const opts: ToolSet = typeof set === 'boolean' ? { hasSkills: set } : set
  let list =
    intent === 'chat'
      ? ALL_TOOLS.filter((t) => t.name === 'escalate' || t.name === 'skill')
      : intent === 'question'
        ? ALL_TOOLS.filter((t) => QUESTION_TOOLS.has(t.name))
        : toolsForMode(mode)
  if (!opts.hasSkills) list = list.filter((t) => t.name !== 'skill')
  if (opts.canDelegate === false) list = list.filter((t) => t.name !== 'delegate')
  if (!opts.canOutside) list = list.filter((t) => t.name !== OUTSIDE_TOOL)
  // Self-management only in real work turns of a session that can ask the user.
  const writes: readonly string[] = [...SELF_TOOL_NAMES, ...SYSTEM_WRITE_TOOL_NAMES]
  if (!opts.canManage || intent === 'chat' || intent === 'question') list = list.filter((t) => !writes.includes(t.name))
  // Changing a setting needs no work around it: its card is the permission, in a question too.
  if (opts.canManage && intent === 'question') list = [...list, ...ALL_TOOLS.filter((t) => t.name === 'setting_change' || t.name === 'undo_change')]
  // Reading its own environment: only where an owner's admin port exists, and never in plain chat.
  if (!opts.canManage || intent === 'chat') list = list.filter((t) => t.name !== SYSTEM_READ_TOOL_NAME)
  if (!opts.canManage) list = list.filter((t) => t.name !== 'github_connect')
  if (intent !== 'chat' && opts.extra?.length) {
    const readOnlyOnly = intent === 'question' || mode === 'plan'
    list = [...list, ...opts.extra.filter((t) => !readOnlyOnly || t.readonly || t.anytime)]
  }
  return filterByPolicy(list, opts.policy)
}

/** What is sent to the model for one turn, and the tools that wait on the shelf (tools/shelf.ts). */
export function offerTools(mode: 'plan' | 'build', intent: ToolIntent = 'task', set: ToolSet | boolean = false): { definitions: Array<Record<string, unknown>>; shelf: Tool<never>[] } {
  const { sent, shelf } = shelve(toolsFor(intent, mode, set))
  return {
    definitions: sent.map((t) => (t.jsonSchema ? rawToolDefinition({ name: t.name, description: t.description, jsonSchema: t.jsonSchema }) : zodToJsonSchema(t.schema as z.ZodType, t.name, t.description))),
    shelf,
  }
}

export const toolDefinitions = (mode: 'plan' | 'build', intent: ToolIntent = 'task', set: ToolSet | boolean = false): Array<Record<string, unknown>> => offerTools(mode, intent, set).definitions

export function findTool(name: string, extra: Tool<never>[] = []): Tool<never> | undefined {
  return ALL_TOOLS.find((t) => t.name === name) ?? SHELF_TOOLS.find((t) => t.name === name) ?? extra.find((t) => t.name === name)
}

export { checkCommandAllowed }
