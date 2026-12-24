import { z } from 'zod'
import type { Tool, ToolResult } from './types.js'

/**
 * `outside_agent`: give one piece of work to a coding agent of another maker (src/outside/). Offered only in the owner's
 * own chat at the top level, and only when the owner has added one: the engine leaves `ctx.outside` out everywhere else.
 */
export const OUTSIDE_TOOL = 'outside_agent'

type Args = { action?: 'run' | 'list' | 'bring_back'; agent?: string; task?: string; files?: string[]; run?: string }

export const outsideAgentTool: Tool<Args> = {
  name: OUTSIDE_TOOL,
  description:
    'Give one self-contained piece of work to an outside agent (a coding agent of another maker that the user added). It works on a copy of the project; when it ends, VARA compares the copy with the project and brings the changes back as normal file changes. ' +
    'Use it when the user asks for that agent (often as @Name). The user is asked before it starts. One run can take many minutes and is paid on that agent\'s own account. ' +
    'It does not see this conversation: put everything it needs into `task`. What it reports is a claim: read the change and run the checks yourself afterwards. ' +
    'action "list" names the agents; "bring_back" tries again with the kept copy of an earlier `run`.',
  readonly: false,
  schema: z
    .object({
      action: z.enum(['run', 'list', 'bring_back']).optional().describe('default run'),
      agent: z.string().max(40).optional().describe('its name, without @'),
      task: z.string().max(20_000).optional().describe('the work, complete in itself: goal, limits, how it will be checked'),
      files: z.array(z.string().max(500)).max(50).optional().describe('files that matter, relative to the project'),
      run: z.string().max(40).optional().describe('bring_back only: the run named in the earlier answer'),
    })
    .describe('Give work to an outside agent'),
  async execute(args, ctx): Promise<ToolResult> {
    if (!ctx.outside) return { ok: false, output: "Outside agents can only be given work in the owner's own chat." }
    if (args.action === 'list') return { ok: true, output: ctx.outside.list() }
    if (args.action === 'bring_back') return args.run ? ctx.outside.bringBack(args.run) : { ok: false, output: 'Which run? Its name is in the answer of that run.' }
    if (!args.agent?.trim()) return { ok: false, output: `Name the agent.\n${ctx.outside.list()}` }
    if (!args.task?.trim()) return { ok: false, output: 'Say what the work is, in `task`. The agent sees nothing of this conversation.' }
    return ctx.outside.run(args.agent, { task: args.task, files: args.files ?? [] })
  },
}
