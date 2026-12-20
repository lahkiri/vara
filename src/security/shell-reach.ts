import { existsSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { hiddenPath } from './secret-files.js'
import { privacyOf, type PrivacyContext } from './private-access.js'
import { sendsOut } from './untrusted.js'

/**
 * What a shell command reaches beyond the chat's folder: the home folder (~, $HOME), a path outside the folder that
 * exists (/root/x, ../other-project, /etc/passwd), or a private file by name (.env, .ssh/…, *.pem). Read from the
 * command's words — a guard against the agent wandering or being told to, NOT a sandbox: a command can still build
 * a path at run time ($(echo …), a script it wrote). That limit is written down in docs/ARCHITECTURE.md.
 */

/** System places a command may name without asking: programs, temp files, device streams, harmless facts. */
const SYSTEM_OK = ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/tmp', '/var/tmp', '/dev/null', '/dev/zero', '/dev/stdin', '/dev/stdout', '/dev/stderr', '/dev/tty', '/dev/urandom', '/dev/random', '/dev/fd', '/proc/self/fd', '/proc/cpuinfo', '/proc/meminfo', '/proc/version', '/proc/loadavg', '/proc/uptime', '/etc/os-release', '/etc/hosts', '/etc/hostname', '/etc/resolv.conf', '/etc/timezone', '/etc/localtime', '/system/bin', '/data/data/com.termux/files/usr']

const HOME_WORD = /(^|[^\w])(~(?=[/\s'"]|$)|~[a-z_][\w-]*|\$\{?HOME\}?|\$\{?USERPROFILE\}?|%USERPROFILE%|%HOMEPATH%)/i

function within(dir: string, p: string): boolean {
  const r = relative(dir, p)
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

function systemOk(p: string): boolean {
  return SYSTEM_OK.some((s) => p === s || p.startsWith(s + sep) || p.startsWith(s + '/'))
}

/** The words of a command with quotes, redirections and `--opt=` prefixes taken off. */
function words(command: string): string[] {
  const raw = command.match(/"[^"]*"|'[^']*'|[^\s;&|()<>`]+/g) ?? []
  return raw
    .map((w) => w.replace(/^["']|["']$/g, ''))
    .map((w) => w.replace(/^\d?[<>]+/, ''))
    .flatMap((w) => (/^-{1,2}[\w-]+=/.test(w) ? [w.slice(w.indexOf('=') + 1)] : [w]))
    .flatMap((w) => w.split(':').length > 1 && !/^[a-z][a-z0-9+.-]*:\/\//i.test(w) && !/^[a-z]:[\\/]/i.test(w) ? w.split(':') : [w])
    .filter(Boolean)
}

/** Why the command reaches outside the chat's folder, or null. */
export function shellReach(command: string, cwd: string): string | null {
  if (HOME_WORD.test(command)) return 'it names your home folder'
  // In sh, `cd` alone goes to the home folder and `cd -` back to wherever the shell was (cmd's `cd` only prints).
  if (process.platform !== 'win32' && /(^|[;&|(]\s*)cd(\s+-)?\s*($|[;&|)])/.test(command)) return "it leaves this chat's folder"
  const ws = words(command)
  for (const w of ws) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(w)) continue // a URL
    if (hiddenPath(w.replace(/^\.\//, '')) && !/^\.{1,2}$/.test(w)) return `it names a private file (${w})`
    const pathish = isAbsolute(w) || w === '..' || w.startsWith('../') || w.startsWith('..\\') || /[\\/]\.\.([\\/]|$)/.test(w)
    if (!pathish) continue
    const abs = resolve(cwd, w)
    if (within(cwd, abs)) continue
    if (systemOk(abs)) continue
    // Only what exists (a pattern like "/api/users" in a grep is not a place on this machine).
    let probe = abs
    while (!existsSync(probe)) {
      const up = resolve(probe, '..')
      if (up === probe) break
      probe = up
    }
    // Only the root of a drive exists (C:\\, /): the word is not a place here (a cmd switch like /s, a URL path).
    if (!existsSync(probe) || (dirname(probe) === probe && abs !== probe)) continue
    return `it reaches outside this chat's folder (${w})`
  }
  return null
}

/** Null when the command may run, else the refusal. Asks a person when the owner's privacy setting says ask. */
export async function shellReachGate(command: string, cwd: string, ctx: PrivacyContext): Promise<string | null> {
  const policy = privacyOf(ctx)
  if (policy === 'open') return null
  const why = shellReach(command, cwd)
  if (!why) return null
  if (ctx.guest) return `Refused: this command ${why}. A guest's agent works only inside the chat's folder.`
  if (policy === 'block') return `Refused: this command ${why}. The owner keeps the agent inside the chat's folder and away from private files (Settings → Agent → Private files). Do not try another way.`
  if (!ctx.approvePrivate) return `Refused: this command ${why}, and nobody is here to allow it. Do not try another way; ask the user.`
  const answer = await ctx.approvePrivate({ action: 'shell_reach', title: `Run a command that ${why}`, detail: command })
  if (answer.approved) return null
  return `The user did not allow this command${answer.note ? ` (${answer.note})` : ''}. Do not try another way to reach it.`
}

/**
 * After the chat read outside text (security/untrusted.ts), a command that sends data to another machine needs a
 * person's yes — bypass mode does not give it, a headless run is refused. Null when the command may run.
 */
export async function sendOutGate(command: string, ctx: PrivacyContext & { outsideBy?: () => string | null }): Promise<string | null> {
  const by = ctx.outsideBy?.()
  if (!by) return null
  const why = sendsOut(command)
  if (!why) return null
  if (!ctx.approvePrivate) return `Refused: this command ${why}, and this chat has read ${by}; nobody is here to allow it. Outside text can try to make the agent send your files or keys away. Ask the user.`
  const answer = await ctx.approvePrivate({ action: 'send_out', title: `Run a command that ${why} — this chat read ${by}`.slice(0, 300), detail: command })
  if (answer.approved) return null
  return `The user did not allow this command${answer.note ? ` (${answer.note})` : ''}. Do not try another way to send it.`
}
