import { z } from 'zod'
import { execFile } from 'node:child_process'
import { spawn } from 'node:child_process'
import { promisify } from 'node:util'
import type { Tool, ToolResult } from './types.js'
import { scrubAll } from '../security/redact.js'
import { relative, resolve } from 'node:path'
import { staysInside } from './real-path.js'
import { hidesPrivate, privateGate } from '../security/private-access.js'

const run = promisify(execFile)

/** Left out of a whole-tree diff unless the owner opened private files (agent.privacy: open). */
const PRIVATE_PATHSPECS = ['**/.env', '**/.env.*', '**/.ssh/**', '**/.aws/**', '**/.secrets/**', '**/.npmrc', '**/.netrc', '**/.pypirc', '**/*.pem', '**/*.key', '**/*.p12', '**/*.pfx', '**/id_rsa*', '**/id_ed25519*', '**/credentials', '**/credentials.json', '**/secrets.*'].map((g) => `:(exclude,glob)${g}`)

async function git(args: string[], cwd: string): Promise<ToolResult> {
  try {
    const { stdout } = await run('git', args, { cwd, windowsHide: true, maxBuffer: 10 * 1024 * 1024 })
    return { ok: true, output: scrubAll(stdout.trim() || '(no output)') }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string }
    return { ok: false, output: scrubAll(`${e.stdout ?? ''}${e.stderr ?? e.message ?? ''}`.trim()) }
  }
}

export const gitStatusTool: Tool<Record<string, never>> = {
  name: 'git_status',
  description: 'Show the working tree status (read-only).',
  readonly: true,
  schema: z.object({}).describe('Git status'),
  execute: (_a, ctx) => git(['status', '--porcelain=v1', '--branch'], ctx.cwd),
}

export const gitDiffTool: Tool<{ staged?: boolean; path?: string }> = {
  name: 'git_diff',
  description: 'Show the diff (read-only). Optionally staged, or limited to a path.',
  readonly: true,
  schema: z
    .object({
      staged: z.boolean().optional().describe('Diff the index instead of the working tree'),
      path: z.string().optional().describe('Limit the diff to one path'),
    })
    .describe('Git diff'),
  execute: async (args, ctx) => {
    if (args.path) {
      // A diff of a private file shows its content: the person is asked first (security/private-access.ts).
      const abs = resolve(ctx.cwd, args.path)
      if (!staysInside(ctx.cwd, abs)) return { ok: false, output: `Path escapes the working directory: ${args.path}` }
      const refused = await privateGate(relative(ctx.cwd, abs), ctx, 'read')
      if (refused) return { ok: false, output: refused }
    }
    const cmd = ['diff', ...(args.staged ? ['--staged'] : []), '--', args.path ?? '.', ...(args.path || !hidesPrivate(ctx) ? [] : PRIVATE_PATHSPECS)]
    return git(cmd, ctx.cwd)
  },
}

export const gitLogTool: Tool<{ limit?: number }> = {
  name: 'git_log',
  description: 'Show recent commits (read-only).',
  readonly: true,
  schema: z.object({ limit: z.number().int().min(1).max(50).optional() }).describe('Git log'),
  execute: (args, ctx) => git(['log', `-${args.limit ?? 10}`, '--oneline', '--decorate'], ctx.cwd),
}

export const gitCommitTool: Tool<{ message: string; paths?: string[] }> = {
  name: 'git_commit',
  description:
    'Stage the given paths (or all changes) and commit. Commit messages must follow Conventional Commits: <type>: <description>.',
  readonly: false,
  schema: z
    .object({
      message: z.string().min(5).describe('Conventional commit message'),
      paths: z.array(z.string()).optional().describe('Paths to stage. Omit to stage all changes.'),
    })
    .describe('Git commit'),
  async execute(args, ctx): Promise<ToolResult> {
    const add = await git(['add', ...(args.paths ?? ['-A'])], ctx.cwd)
    if (!add.ok) return add
    return git(['commit', '-m', args.message], ctx.cwd)
  },
}

/**
 * `gh` subcommands that only read. Everything else counts as a write, whatever the model says: an unknown first word
 * may be an alias or an extension, which can run anything.
 */
// Also commands that only change local files (clone, checkout, download): they change nothing on GitHub.
const GH_READ: Record<string, ReadonlySet<string> | 'any'> = {
  repo: new Set(['view', 'list', 'clone']),
  issue: new Set(['list', 'view', 'status']),
  pr: new Set(['list', 'view', 'diff', 'checks', 'status', 'checkout']),
  run: new Set(['list', 'view', 'watch', 'download']),
  workflow: new Set(['list', 'view']),
  release: new Set(['list', 'view', 'download']),
  gist: new Set(['list', 'view']),
  label: new Set(['list']),
  search: 'any',
  status: 'any',
  browse: new Set(),
  auth: new Set(['status']),
}

/** Flags that make `gh api` send a body, which turns it into a POST. */
const GH_API_BODY = /^(-f|-F|--field|--raw-field|--input)(=|$)/

/** True when this `gh` call may change something on GitHub (decided from the arguments, never from the model). */
export function ghWrites(args: string): boolean {
  const words = args.trim().split(/\s+/).filter(Boolean)
  // Global flags before the subcommand (`-R owner/repo`, `--repo x`) do not change what it does.
  let i = 0
  while (i < words.length && words[i]!.startsWith('-')) i += /^(-R|--repo|--hostname)$/.test(words[i]!) ? 2 : 1
  const [cmd, sub] = [words[i], words[i + 1]]
  if (!cmd) return true
  if (cmd === 'api') {
    const rest = words.slice(i + 1)
    for (let k = 0; k < rest.length; k++) {
      const w = rest[k]!
      const method = /^(-X|--method)$/.test(w) ? rest[k + 1] : /^(-X|--method)=?(.+)$/.exec(w)?.[2]
      if (method !== undefined && method.toUpperCase() !== 'GET') return true
      if (GH_API_BODY.test(w)) return true
      if (/^--method$|^-X$/.test(w)) k++
    }
    // GraphQL goes through POST and can mutate.
    return rest.some((w) => /^graphql$/i.test(w))
  }
  const read = GH_READ[cmd]
  if (!read) return true
  if (read === 'any') return false
  return sub === undefined ? read.size > 0 : !read.has(sub)
}

export const ghTool: Tool<{ args: string; write?: boolean }> = {
  name: 'gh',
  description:
    'Run the GitHub CLI (gh) with the session token injected as GH_TOKEN. Example args: "repo view", "issue list". ' +
    'Anything that is not a known read (repo/issue/pr view or list, search, run view…) counts as a write and requires publishing to be enabled.',
  readonly: false,
  schema: z
    .object({
      args: z.string().min(1).describe('Arguments passed to gh, without the binary name'),
      write: z.boolean().optional().describe('Ignored: VARA decides from the arguments whether a call writes'),
    })
    .describe('GitHub CLI'),
  guard: (args, ctx) => {
    // The arguments decide, not the model's own `write` flag: `repo delete o/r --yes` with write:false is still a write.
    const a = args as { args: string; write?: boolean }
    if ((a.write || ghWrites(a.args)) && !ctx.allowPublish && (ctx.rules?.publish !== 'ask' || !ctx.approveCommand)) {
      return 'GitHub write operations are disabled for this session. Ask the user to enable publishing.'
    }
    return null
  },
  async execute(args, ctx): Promise<ToolResult> {
    let said = false
    if (ghWrites(args.args) && !ctx.allowPublish) {
      if (ctx.rules?.publish !== 'ask' || !ctx.approveCommand) return { ok: false, output: 'GitHub write operations are disabled for this session. Ask the user to enable publishing.' }
      const a = await ctx.approveCommand({ action: 'publish', kind: 'publish', title: 'Write to GitHub', detail: `gh ${args.args}`, editable: true, editLabel: 'gh arguments', editValue: args.args, rulePattern: `gh ${args.args}`, facts: [{ label: 'network', text: 'github.com' }] })
      if (!a.approved) return { ok: false, output: `The user declined this GitHub call${a.note ? ` (${a.note})` : ''}. Do not retry it; ask what they prefer.` }
      if (a.editedDetail !== undefined) args = { ...args, args: a.editedDetail.trim() }
      // A remembered rule is not a person reading this call: after outside text it still asks below.
      said = a.by !== 'rule'
    }
    // After outside text, a GitHub write (an issue, a gist, a release) is a way to send the code out: a person says yes.
    const by = ctx.outsideBy?.()
    if (by && !said && ghWrites(args.args) && ctx.rules?.send !== 'allow') {
      if (!ctx.approvePrivate) return { ok: false, output: `Refused: this GitHub call writes, and this chat has read ${by}; nobody is here to allow it. Ask the user.` }
      const a = await ctx.approvePrivate({ action: 'send_out', title: `Run gh ${args.args.split(/\s+/).slice(0, 3).join(' ')} — this chat read ${by}`.slice(0, 300), detail: `gh ${args.args}`, editable: true, editLabel: 'gh arguments', editValue: args.args, rulePattern: `gh ${args.args}` })
      if (!a.approved) return { ok: false, output: `The user did not allow this GitHub call${a.note ? ` (${a.note})` : ''}. Do not try another way to send it.` }
      if (a.editedDetail !== undefined) {
        if (ghWrites(a.editedDetail) && !ctx.allowPublish) return { ok: false, output: 'The edited gh call writes, and publishing is disabled for this session; it was not run.' }
        args = { ...args, args: a.editedDetail.trim() }
      }
    }
    return new Promise((resolvePromise) => {
      const child = spawn('gh', args.args.split(/\s+/), {
        cwd: ctx.cwd,
        env: ctx.env,
        windowsHide: true,
        windowsVerbatimArguments: process.platform === 'win32',
      })
      let out = ''
      child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')))
      child.stderr.on('data', (d: Buffer) => (out += d.toString('utf8')))
      child.on('error', (err) => resolvePromise({ ok: false, output: `gh failed to start: ${err.message}` }))
      child.on('close', (code) =>
        resolvePromise({ ok: code === 0, output: scrubAll(out.trim() || '(no output)').slice(0, 40_000) }),
      )
    })
  },
}
