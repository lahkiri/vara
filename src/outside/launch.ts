import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { VARA_HOME } from '../config/paths.js'
import { buildShellEnv, VARA_OWN_NAMES } from '../security/shell-env.js'
import type { OutsideAgent } from './agents.js'

/**
 * Starting an outside agent's program, and making sure it is gone afterwards.
 *
 * It gets the few variables a program needs to run and none of the owner's: no keys from VARA's vault, none of VARA's
 * own credentials, nothing else that happens to be set (security/shell-env.ts, the same list a guest's commands get).
 * That keeps secrets from being handed over; it does not keep the program from reading files. Without a container it
 * runs with the rights of the person's account, sign-ins of its own included, which is why they work.
 *
 * In a container only the copy and a folder of its own (its sign-in and what it downloads) are mounted.
 */
const run = promisify(execFile)

export const outsideHome = (): string => join(process.env['VARA_HOME'] ?? VARA_HOME, 'outside')
/** Where an agent in a container keeps its sign-in: a folder of its own, not the person's home. */
export const containerHome = (name: string): string => join(outsideHome(), 'homes', name)

export const DEFAULT_IMAGE: Record<string, string> = { npx: 'node:22-slim', uvx: 'ghcr.io/astral-sh/uv:python3.12-bookworm-slim' }
export const WORK = '/work'

/** Paths a program needs to find its own settings and the network; a proxy address with a password in it stays out. */
const ALSO = /^(XDG_(CONFIG|DATA|CACHE|STATE)_HOME|NVM_DIR|NVM_BIN|VOLTA_HOME|FNM_DIR|BUN_INSTALL|DENO_DIR|COLORTERM|DISPLAY|WAYLAND_DISPLAY|DBUS_SESSION_BUS_ADDRESS|XDG_RUNTIME_DIR|SSH_CONNECTION|(HTTPS?|NO|ALL)_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|PREFIX)$/i

export function outsideEnv(agent: Pick<OutsideAgent, 'env'>, base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const { env } = buildShellEnv(base, {}, { internal: VARA_OWN_NAMES, guest: true })
  delete env['PWD']
  for (const [k, v] of Object.entries(base)) if (v !== undefined && ALSO.test(k) && !/:\/\/[^/@\s]+@/.test(v)) env[k] = v
  return { ...env, ...(agent.env ?? {}) }
}

/** Windows cannot start `npx` or `uvx` without a shell. */
const needsShell = (command: string): boolean => process.platform === 'win32' && !/\.exe$/i.test(command)
const quoted = (a: string): string => (/[\s"&|<>^()%!]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)

export interface Started {
  child: ChildProcessWithoutNullStreams
  id: string
  /** End it and everything it started. Resolves when nothing of it that can be found is left. */
  end: () => Promise<{ left: number }>
}

export interface StartOptions {
  name: string
  agent: OutsideAgent
  /** The folder it works in. */
  cwd: string
}

/** Programs that are running now, so that VARA's own end takes them along. */
const running = new Map<string, () => void>()
process.on('exit', () => running.forEach((f) => f()))

export function startAgent(o: StartOptions): Started {
  const id = randomBytes(8).toString('hex')
  const mark = `STARTED_BY_VARA_AS=${id}`
  if (o.agent.isolation === 'container') return startContainer(o, id)
  const env = { ...outsideEnv(o.agent), STARTED_BY_VARA_AS: id }
  const shell = needsShell(o.agent.command)
  const child = spawn(shell ? quoted(o.agent.command) : o.agent.command, shell ? o.agent.args.map(quoted) : o.agent.args, {
    cwd: o.cwd,
    env,
    shell,
    windowsHide: true,
    // A group of its own, so that what it starts can be ended with it.
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams
  const signal = (s: NodeJS.Signals): void => {
    if (!child.pid) return
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
      else process.kill(-child.pid, s)
    } catch {
      /* nothing of the group is left */
    }
  }
  const strays = (s: NodeJS.Signals): number => {
    const pids = marked(mark)
    for (const pid of pids) {
      try {
        process.kill(pid, s)
      } catch {
        /* gone meanwhile */
      }
    }
    return pids.length
  }
  running.set(id, () => (signal('SIGKILL'), strays('SIGKILL')))
  return {
    child,
    id,
    end: async () => {
      signal('SIGTERM')
      strays('SIGTERM')
      if (!(await closed(child, 1_500))) signal('SIGKILL')
      // Something it started may have left the group; it still carries the mark in its environment (Linux shows that).
      let left = 0
      for (let i = 0; i < 10; i++) {
        left = strays('SIGKILL')
        if (!left && groupGone(child.pid)) break
        signal('SIGKILL')
        await new Promise((r) => setTimeout(r, 100))
      }
      running.delete(id)
      return { left }
    },
  }
}

const closed = (child: ChildProcessWithoutNullStreams, ms: number): Promise<boolean> =>
  new Promise((r) => {
    if (child.exitCode !== null || child.signalCode !== null) return r(true)
    const t = setTimeout(() => r(false), ms)
    child.once('exit', () => (clearTimeout(t), r(true)))
  })

function groupGone(pid: number | undefined): boolean {
  if (!pid || process.platform === 'win32') return true
  try {
    process.kill(-pid, 0)
    return false
  } catch {
    return true
  }
}

/** Processes with this mark in their environment. Linux only: elsewhere the process group is all there is. */
function marked(mark: string): number[] {
  if (process.platform !== 'linux') return []
  const out: number[] = []
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d) || Number(d) === process.pid) continue
    try {
      if (`\0${readFileSync(`/proc/${d}/environ`, 'latin1')}`.includes(`\0${mark}\0`)) out.push(Number(d))
    } catch {
      /* another account's process, or it ended */
    }
  }
  return out
}

/** The arguments for `docker run`; `tty` for signing in at a terminal. */
export function containerArgs(o: StartOptions, containerName: string, tty = false): string[] {
  const image = o.agent.image || DEFAULT_IMAGE[o.agent.how]
  if (!image) throw new Error('A container needs an image that has this program in it.')
  const home = containerHome(o.name)
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const me = process.getuid && process.getgid ? ['--user', `${process.getuid()}:${process.getgid()}`] : []
  return [
    'run', '--rm', '-i', ...(tty ? ['-t'] : []), '--init', '--name', containerName,
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '512', '--memory', '2g',
    ...me,
    '-v', `${o.cwd}:${WORK}`, '-v', `${home}:/agent`, '-w', WORK, '-e', 'HOME=/agent',
    ...Object.entries(o.agent.env ?? {}).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    image, o.agent.command, ...o.agent.args,
  ]
}

function startContainer(o: StartOptions, id: string): Started {
  const name = `vara-outside-${id}`
  const child = spawn('docker', containerArgs(o, name), { cwd: o.cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }) as ChildProcessWithoutNullStreams
  const away = (): void => void spawn('docker', ['rm', '-f', name], { windowsHide: true, stdio: 'ignore', detached: true }).on('error', () => {}).unref()
  running.set(id, away)
  return {
    child,
    id,
    end: async () => {
      await run('docker', ['rm', '-f', name], { windowsHide: true, timeout: 30_000 }).catch(() => {})
      const { stdout } = await run('docker', ['ps', '-aq', '--filter', `name=^${name}$`], { windowsHide: true, timeout: 15_000 }).catch(() => ({ stdout: '?' }))
      child.kill('SIGKILL')
      running.delete(id)
      return { left: stdout.trim() ? 1 : 0 }
    },
  }
}

let docker: { at: number; ok: boolean } | null = null
/** Whether containers can be used here: Docker is installed and answers. Asked at most once a minute. */
export async function hasContainers(): Promise<boolean> {
  if (docker && Date.now() - docker.at < 60_000) return docker.ok
  const ok = await run('docker', ['version', '--format', '{{.Server.Version}}'], { windowsHide: true, timeout: 5_000 }).then((r) => r.stdout.trim().length > 0, () => false)
  docker = { at: Date.now(), ok }
  return ok
}

/** Whether a program can be found, the way the system will look for it. */
export function programFound(command: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const names = process.platform === 'win32' ? ['', ...(env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';')].map((e) => command + e) : [command]
  const is = (p: string): boolean => {
    try {
      return existsSync(p) && statSync(p).isFile()
    } catch {
      return false
    }
  }
  if (isAbsolute(command)) return names.some(is)
  if (/[\\/]/.test(command)) return false
  return (env['PATH'] ?? '').split(delimiter).some((d) => d && names.some((n) => is(join(d, n))))
}
