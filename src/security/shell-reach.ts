import { existsSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { hiddenPath } from './secret-files.js'
import { privacyOf, type PrivacyContext } from './private-access.js'
import { attachmentsDir, isAttachmentId } from '../core/attachments.js'
import { basename } from 'node:path'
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
export function shellReach(command: string, cwd: string, sessionId?: string): string | null {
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
    // A file the user attached to this session, named by its exact stored path: the agent is
    // meant to inspect it (unzip, probe a video). Only that folder, only plain attachment ids.
    if (sessionId && resolve(attachmentsDir(sessionId), basename(abs)) === abs && isAttachmentId(basename(abs))) continue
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

/** What a gate decided: a refusal, or the command as approved (the person may have edited it on the card). */
export interface GateResult {
  refusal: string | null
  command: string
}

/**
 * Null refusal when the command may run, else the refusal. Asks a person when the owner's privacy setting says
 * ask. The card offers editing the command; an edited command goes back through every gate (tools/permissions.ts
 * `approveShellCommand`), so an edit can never slip past a check the original passed.
 */
export async function shellReachGate(
  command: string,
  cwd: string,
  ctx: PrivacyContext,
  opts: { alreadyApproved?: boolean } = {},
): Promise<GateResult> {
  const policy = privacyOf(ctx)
  if (policy === 'open') return { refusal: null, command }
  const why = shellReach(command, cwd, ctx.sessionId)
  if (!why) return { refusal: null, command }
  if (ctx.guest) return { refusal: `Refused: this command ${why}. A guest's agent works only inside the chat's folder.`, command }
  if (policy === 'block')
    return {
      refusal: `Refused: this command ${why}. The owner keeps the agent inside the chat's folder and away from private files (Settings → Permissions → Open private files). Do not try another way.`,
      command,
    }
  if (opts.alreadyApproved) return { refusal: null, command }
  if (!ctx.approvePrivate) return { refusal: `Refused: this command ${why}, and nobody is here to allow it. Do not try another way; ask the user.`, command }
  const answer = await ctx.approvePrivate({
    action: 'shell_reach',
    kind: 'private',
    title: `Run a command that ${why.replace(/^it /, '')}`,
    detail: command,
    editable: true,
    editLabel: 'Command',
    rulePattern: command,
  })
  if (answer.approved) return { refusal: null, command: answer.editedDetail ?? command }
  return { refusal: `The user did not allow this command${answer.note ? ` (${answer.note})` : ''}. Do not try another way to reach it.`, command }
}

/**
 * After the chat read outside text (security/untrusted.ts), a command that sends data to another machine needs a
 * person's yes; a headless run is refused. The owner's bypass mode gives that yes at once (nothing waits in
 * bypass; a guest never inherits it). Null refusal when the command may run.
 */
export async function sendOutGate(
  command: string,
  ctx: PrivacyContext & { outsideBy?: () => string | null; rules?: { send: 'allow' | 'ask' | 'never' } },
  opts: { alreadyApproved?: boolean } = {},
): Promise<GateResult> {
  // The owner's standing yes for sending (Settings → Permissions). A guest's words never get it.
  if (ctx.rules?.send === 'allow' && !ctx.guest) return { refusal: null, command }
  const by = ctx.outsideBy?.()
  if (!by) return { refusal: null, command }
  const why = sendsOut(command)
  if (!why) return { refusal: null, command }
  if (opts.alreadyApproved) return { refusal: null, command }
  if (!ctx.approvePrivate)
    return {
      refusal: `Refused: this command ${why}, and this chat has read ${by}; nobody is here to allow it. Outside text can try to make the agent send your files or keys away. Ask the user.`,
      command,
    }
  const answer = await ctx.approvePrivate({
    action: 'send_out',
    kind: 'send',
    title: `Run a command that ${why} — this chat read ${by}`.slice(0, 300),
    detail: command,
    editable: true,
    editLabel: 'Command',
    rulePattern: command,
  })
  if (answer.approved) return { refusal: null, command: answer.editedDetail ?? command }
  return { refusal: `The user did not allow this command${answer.note ? ` (${answer.note})` : ''}. Do not try another way to send it.`, command }
}
