import { z } from 'zod'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { resolve, isAbsolute } from 'node:path'
import type { Tool, ToolResult } from './types.js'
import { maliciousPackages } from './package-check.js'
import { startBackground } from './process-registry.js'
import { approveShellCommand, checkCommandAllowed } from './permissions.js'
import { staysInside } from './real-path.js'
import { scrubAll } from '../security/redact.js'

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_OUTPUT = 40_000

/** The commands running in the foreground of each session right now. */
const running = new Map<string, Set<ChildProcess>>()

/** A process and everything it started: bash alone would leave the program it runs behind. */
function family(pid: number): number[] {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split(/\s+/).map(Number))
  const out = [pid]
  for (const p of out) for (const [child, parent] of rows) if (parent === p && child !== undefined) out.push(child)
  return out
}

/** Stop the commands a session is waiting for. For a client whose cancel means now (src/embed). */
export function stopCommands(sessionId: string): void {
  for (const child of running.get(sessionId) ?? []) {
    if (!child.pid) continue
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
      else
        for (const pid of family(child.pid))
          try {
            process.kill(pid, 'SIGTERM')
          } catch {
            /* it ended by itself in the meantime */
          }
    } catch {
      child.kill('SIGKILL') // no `ps` here
    }
  }
}

function runCommand(
  command: string,
  cwd: string,
  env: Record<string, string>,
  timeoutMs: number,
  sessionId?: string,
): Promise<{ exitCode: number | null; output: string; timedOut: boolean }> {
  return new Promise((resolvePromise) => {
    const isWin = process.platform === 'win32'
    const child = isWin
      ? spawn('cmd.exe', ['/d', '/s', '/c', command], {
          cwd,
          env,
          windowsHide: true,
          // Without this, libuv escapes inner quotes as \" which cmd.exe does not
          // understand, silently mangling commands like `node -e "process.exit(1)"`.
          windowsVerbatimArguments: true,
        })
      : spawn('bash', ['-lc', command], { cwd, env })
    if (sessionId) {
      const mine = running.get(sessionId) ?? new Set()
      running.set(sessionId, mine.add(child))
      child.once('close', () => mine.delete(child) && !mine.size && running.get(sessionId) === mine && running.delete(sessionId))
      child.once('error', () => mine.delete(child))
    }

    let out = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)

    child.stdout.on('data', (d: Buffer) => {
      out += d.toString('utf8')
      if (out.length > MAX_OUTPUT * 2) out = out.slice(-MAX_OUTPUT * 2)
    })
    child.stderr.on('data', (d: Buffer) => {
      out += d.toString('utf8')
      if (out.length > MAX_OUTPUT * 2) out = out.slice(-MAX_OUTPUT * 2)
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolvePromise({ exitCode: null, output: out + `\n[spawn error] ${err.message}`, timedOut })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolvePromise({ exitCode: code, output: out, timedOut })
    })
  })
}

export const shellTool: Tool<{ command: string; cwd?: string; timeoutMs?: number; background?: boolean; env?: Record<string, string> }> = {
  name: 'shell',
  description:
    'Run a shell command in the working directory. Session secrets are injected into the child environment automatically; never echo them. ' +
    'Use the cwd argument to run inside a subdirectory — do NOT build "cd /d ..." chains, they break on quoting and paths with spaces. ' +
    'Set background:true for a server or watcher that keeps running: it returns an id at once, and the process tool reads its output or stops it. ' +
    'Blocked in plan mode. Publishing commands (git push, gh write, npm publish) are blocked unless the user enabled publishing. ' +
    'Commands that can lose work (recursive deletes, git reset --hard, sudo, curl | sh, …) wait for the user\'s yes; prefer a safer command.',
  readonly: false,
  schema: z
    .object({
      command: z.string().min(1).describe('Command to run'),
      cwd: z
        .string()
        .optional()
        .describe('Subdirectory to run in, relative to the working directory. Preferred over cd/chdir in the command.'),
      timeoutMs: z.number().int().min(1000).max(600_000).optional().describe('Timeout, default 120000'),
      background: z.boolean().optional().describe('Start it and return at once; read it later with the process tool'),
      env: z
        .record(z.string(), z.string())
        .optional()
        .describe('Extra env vars for this command only (do NOT pass secrets literally; use vault names)'),
    })
    .describe('Run a shell command'),
  guard: (args, ctx) => checkCommandAllowed((args as { command: string }).command, ctx).reason || null,
  async execute(args, ctx): Promise<ToolResult> {
    // Every gate in one pipeline: hard refusals, the owner's yes for a risky command (the card can edit it,
    // and the edited command is checked again), reaching outside the folder, sending out after outside text.
    const approval = await approveShellCommand(args.command, args.cwd ? resolve(ctx.cwd, args.cwd) : ctx.cwd, ctx)
    if (approval.denied) return { ok: false, output: approval.reason }
    const command = approval.command
    const editedNote = command !== args.command ? `[the user edited the command before approving; this ran: ${command}]\n` : ''

    // A package that OSV lists as malware is never installed from here (offline or slow: the command just runs).
    const bad = await maliciousPackages(command)
    if (bad.length) {
      return { ok: false, output: `Refused: ${bad.map((b) => `${b.name} (${b.ecosystem}) is listed as malicious software in OSV (${b.advisory})`).join('; ')}. Check the package name for a typo; nothing was run.` }
    }

    // Resolve the run directory inside the session working directory.
    let runDir = ctx.cwd
    if (args.cwd) {
      const candidate = isAbsolute(args.cwd) ? args.cwd : resolve(ctx.cwd, args.cwd)
      if (!staysInside(ctx.cwd, candidate)) {
        return { ok: false, output: `cwd escapes the working directory: ${args.cwd}` }
      }
      runDir = candidate
    }

    const env = { ...ctx.env, ...(args.env ?? {}) }
    if (args.background) {
      const p = startBackground(ctx.sessionId, command, runDir, env)
      if ('error' in p) return { ok: false, output: p.error }
      return { ok: true, output: `Started ${p.id} in the background: ${command.slice(0, 100)}. Read its output with process {action:"log", id:"${p.id}"}; stop it with process {action:"stop", id:"${p.id}"}.` }
    }
    const { exitCode, output, timedOut } = await runCommand(
      command,
      runDir,
      env,
      args.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      ctx.sessionId,
    )
    let scrubbed = scrubAll(output.trim() || '(no output)')
    if (process.platform === 'win32' && exitCode !== 0) {
      const firstWord = command.trim().split(/[\s;>&|]+/)[0]?.toLowerCase() ?? ''
      const unixTranslations: Record<string, string> = {
        ls: 'dir',
        cat: 'type',
        grep: 'findstr',
        rm: 'del (or rmdir /s /q for directories)',
        touch: 'type nul > <filename>',
        clear: 'cls',
        mv: 'move',
        cp: 'copy (or xcopy)',
        which: 'where',
        export: 'set',
      }
      if (firstWord in unixTranslations) {
        scrubbed += `\n[Windows Hint] '${firstWord}' is a Unix command. On Windows cmd.exe use '${unixTranslations[firstWord]}' or use dedicated tools (list_dir, read_file, grep).`
      }
    }
    const header = timedOut ? `[timed out after ${args.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms]\n` : ''
    return {
      ok: exitCode === 0 && !timedOut,
      output: `${editedNote}${header}[exit ${exitCode}]\n${scrubbed}`.slice(0, MAX_OUTPUT),
    }
  },
}

/** Run a command outside the tool loop — used by the engine for verification. */
export async function runVerificationCommand(
  command: string,
  cwd: string,
  env: Record<string, string>,
  timeoutMs = 300_000,
): Promise<{ exitCode: number | null; output: string }> {
  const { exitCode, output } = await runCommand(command, cwd, env, timeoutMs)
  return { exitCode, output: scrubAll(output) }
}
