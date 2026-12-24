import { spawn } from 'node:child_process'
import { access, constants, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { compareVersions, packagedRoot, prevDir, rollback, runUpdate, type UpdateChannel, type UpdateDeps, type UpdateResult } from './updater.js'
import { VERSION } from '../version.js'

/**
 * Updating VARA from its own page (Settings → About and updates). The work is the one `vara update` does: the release's
 * own download, its checksum, a trial start of the new version, and the old one kept next to it. What is added here is
 * knowing whether this copy can do it at all, one step at a time, and starting again as the new version.
 */

/** Why this copy cannot replace itself; every interface has words for each. */
export type CannotUpdate = 'source' | 'managed' | 'app' | 'readonly'
export type UpdatePhase = 'idle' | 'downloading' | 'checking' | 'installing' | 'installed' | 'failed' | 'restarting'

export interface SelfUpdateState {
  current: string
  phase: UpdatePhase
  /** A newer version, as the last look found it. */
  newer?: { latest: string; url: string }
  /** The version that is on disk now and starts next time. */
  installed?: string
  error?: string
  cannot?: CannotUpdate
  /** The version `rollback` would bring back. */
  previous?: string
  /** What a restart would interrupt: it is asked for then, never done by itself. */
  busy: { chats: number; publicLink: boolean }
  /** Where the new version opens: in the place of this one, or (Windows) in a window of its own. */
  opens: 'same' | 'window'
}

export interface SelfUpdateDeps {
  channel: () => UpdateChannel
  /** The host is run by someone else (VARA_DISABLE=expert): they decide which version runs. */
  managed?: () => boolean
  busy: () => { chats: number; publicLink: boolean }
  /** What the last look found; and look now, whatever the clock says. */
  newer?: () => { latest: string; url: string } | null
  look?: () => Promise<void>
  /** Stop cleanly and start again with what is on disk. */
  restart: () => void
  env?: NodeJS.ProcessEnv
  root?: string | null
  platform?: NodeJS.Platform
  update?: (opts: { apply: boolean; force?: boolean }, deps: UpdateDeps) => Promise<UpdateResult>
  undo?: typeof rollback
  log?: (line: string) => void
}

export class SelfUpdate {
  private phase: UpdatePhase = 'idle'
  private installed: string | undefined
  private error: string | undefined
  constructor(private readonly d: SelfUpdateDeps) {}

  private get root(): string | null {
    return this.d.root !== undefined ? this.d.root : packagedRoot()
  }

  private async cannot(): Promise<CannotUpdate | undefined> {
    if (this.d.managed?.()) return 'managed'
    if ((this.d.env ?? process.env)['VARA_RUNTIME']) return 'app'
    const root = this.root
    if (!root) return 'source'
    try {
      // The old version is kept next to the folder, so both must be writable.
      await access(root, constants.W_OK)
      await access(dirname(root), constants.W_OK)
    } catch {
      return 'readonly'
    }
    return undefined
  }

  async state(): Promise<SelfUpdateState> {
    const cannot = await this.cannot()
    const previous = !cannot && this.root ? await readFile(join(prevDir(this.root), 'VERSION'), 'utf8').then((s) => s.trim(), () => '') : ''
    return {
      current: VERSION,
      phase: this.phase,
      ...(this.d.newer?.() ? { newer: { latest: this.d.newer()!.latest, url: this.d.newer()!.url } } : {}),
      ...(this.installed ? { installed: this.installed } : {}),
      ...(this.error ? { error: this.error } : {}),
      ...(cannot ? { cannot } : {}),
      ...(previous && previous !== VERSION ? { previous } : {}),
      busy: this.d.busy(),
      opens: (this.d.platform ?? process.platform) === 'win32' ? 'window' : 'same',
    }
  }

  private get working(): boolean {
    return this.phase === 'downloading' || this.phase === 'checking' || this.phase === 'installing' || this.phase === 'restarting'
  }

  /** Ask now for a newer version. */
  async look(): Promise<string | null> {
    try {
      await this.d.look?.()
      return null
    } catch (e) {
      return (e as Error).message
    }
  }

  /** Starts the update and returns; `state` says how far it is. A second press while it works changes nothing. */
  async start(): Promise<string | null> {
    if (this.working) return null
    if (this.installed) return `VARA ${this.installed} is installed already. Restart VARA to use it.`
    const cannot = await this.cannot()
    if (cannot) return `This copy of VARA cannot update itself (${cannot}).`
    this.phase = 'downloading'
    this.error = undefined
    const said = (line: string): void => {
      this.d.log?.(line)
      if (/checksum|unpack|checking/i.test(line)) this.phase = 'checking'
      else if (/^installing/i.test(line)) this.phase = 'installing'
    }
    void (this.d.update ?? runUpdate)({ apply: true }, { log: said, channel: this.d.channel() }).then(
      (r) => {
        this.phase = r.status === 'updated' ? 'installed' : 'idle'
        if (r.status === 'updated') this.installed = r.latest
      },
      (e: Error) => {
        this.phase = 'failed'
        this.error = e.message
        this.d.log?.(`update failed: ${e.message}`)
      },
    )
    return null
  }

  async back(): Promise<string | null> {
    if (this.working) return 'An update is at work: wait until it is done.'
    const cannot = await this.cannot()
    if (cannot) return `This copy of VARA cannot change its version (${cannot}).`
    try {
      const { restored } = await (this.d.undo ?? rollback)(this.d.root ? { root: this.d.root } : {})
      this.error = undefined
      // Back to the version that runs now (an update not yet started): there is nothing to restart for.
      this.installed = compareVersions(restored, VERSION) === 0 ? undefined : restored
      this.phase = this.installed ? 'installed' : 'idle'
      return null
    } catch (e) {
      return (e as Error).message
    }
  }

  /** `sure`: the person saw what stops. Without it, a restart that would interrupt something is refused. */
  restart(sure: boolean): string | null {
    if (!this.installed) return 'There is no new version to start.'
    const b = this.d.busy()
    if (!sure && (b.chats || b.publicLink)) return 'Something is at work here: restarting stops it. Confirm to restart anyway.'
    this.phase = 'restarting'
    // After the answer to this request is out.
    setTimeout(() => this.d.restart(), 300)
    return null
  }
}

/** What the next process has to know so that open pages find it again: the port, and whether the network door was open. */
export interface Restarted {
  port: number
  lan?: boolean
}
const KEY = 'VARA_RESTARTED'

export function takeRestarted(env: NodeJS.ProcessEnv = process.env): Restarted | null {
  const raw = env[KEY]
  // Read once: programs VARA starts must not inherit it.
  delete env[KEY]
  try {
    const v = JSON.parse(raw ?? '') as Restarted
    return Number.isInteger(v.port) && v.port > 0 && v.port < 65_536 ? { port: v.port, ...(v.lan === true ? { lan: true } : {}) } : null
  } catch {
    return null
  }
}

/** Start this program again, as it is on disk now, with the same words. Called when everything has been stopped. */
export function startAgain(args: string[], cwd: string, r: Restarted, o: { platform?: NodeJS.Platform; exec?: string; script?: string } = {}): void {
  const exec = o.exec ?? process.execPath
  const all = [o.script ?? process.argv[1]!, ...args]
  const env = { ...process.env, [KEY]: JSON.stringify(r) }
  if ((o.platform ?? process.platform) === 'win32') {
    // A program cannot take its own place on Windows, and waiting for the new one would keep the old files in use (the
    // next update could not remove them). So it opens in a window of its own and this one ends.
    const q = (s: string): string => `"${s.replace(/"/g, '')}"`
    spawn(process.env['ComSpec'] ?? 'cmd.exe', ['/d', '/s', '/c', `"start "VARA" ${[exec, ...all].map(q).join(' ')}"`], { cwd, env, detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref()
    return
  }
  process.chdir(cwd)
  // The same process goes on as the new version: a service manager and a terminal notice nothing.
  const execve = (process as { execve?: (file: string, args: string[], env: NodeJS.ProcessEnv) => never }).execve
  if (execve) execve.call(process, exec, [exec, ...all], env)
  spawn(exec, all, { cwd, env, detached: true, stdio: 'inherit' }).unref()
}
