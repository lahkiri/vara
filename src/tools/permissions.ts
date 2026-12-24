import type { Mode, PermissionMode } from '../core/types.js'
import type { Tool, ToolContext } from './types.js'
import { commandPolicyDenial, toolPolicyDenial } from '../core/modes.js'
import { DISK_TOOLS, tooWide, WIDE_FOLDER_REFUSAL } from '../security/wide-folders.js'
import { sendOutGate, shellReachGate } from '../security/shell-reach.js'
import { sendsOut } from '../security/untrusted.js'
import type { ApprovalFact } from '../core/types.js'
import { packagesIn } from './package-check.js'
import { withoutPushes } from '../github/broker.js'

/**
 * Permission enforcement.
 *
 * Plan mode must be enforced at the tool/command level, not by asking the model
 * nicely. A shell command is the escape hatch that would defeat a write-tool
 * ban, so plan mode denies the shell tool entirely and offers read-only
 * dedicated tools instead (read/list/grep/git_status/git_diff/git_log).
 */

export const PLAN_DENIED_TOOL_HINT =
  'Plan mode is read-only. Only read/list/grep/git-status/diff/log tools are available. ' +
  'The session switches to build mode when the user allows it.'

/** Commands that must never run unless the user explicitly enabled publishing. */
// `git` may carry global options before `push` (`git -c k=v push`, `git -C dir push`, `git --no-pager push`).
const PUBLISH_COMMANDS = /\b(git(\s+(-[cC]\s+\S+|--?[\w-]+(=\S+)?))*\s+push|gh\s+repo\s+(create|edit|delete)|gh\s+api\s+.*(POST|PATCH|DELETE)|npm\s+publish|yarn\s+publish|pnpm\s+publish|docker\s+push)\b/i

export const publishes = (command: string): boolean => PUBLISH_COMMANDS.test(command)

/** Destructive commands we refuse outright. */
const FORBIDDEN_COMMANDS = /\b(rm\s+-rf\s+\/(\s|$)|rm\s+-rf\s+~|mkfs|\bdd\s+[^|;&]*\bof=\/dev\/(sd|hd|nvme|disk|mmcblk|xvd|vd)|format\s+[cCdD]:|del\s+\/[fsq]\s+[cCdD]:\\|Remove-Item\s+-Recurse\s+-Force\s+[cCdD]:\\)/i

/** Paths that are never a reasonable target for `rm` or `find -delete`: the root, the home folder, or everything in them. */
const WHOLE_TREE = /^(\/|\/\*|~|~\/|~\/\*|\$\{?HOME\}?|\$\{?HOME\}?\/|\$\{?HOME\}?\/\*|--no-preserve-root)$/

/** Folders the whole machine or every account lives in. Deleting one of them entirely is never the task; a path inside may be. */
const SYSTEM_TREE = /^(\/(bin|boot|dev|etc|home|lib|lib32|lib64|opt|proc|root|sbin|srv|sys|usr|var|Applications|Library|System|Users)|[a-zA-Z]:[\\/](Windows|Users|Program Files))(\/|\\|\/\*|\\\*)?$/

/** Everything in the current folder, as an `rm` argument. */
const EVERYTHING_HERE = /^(\*|\.|\.\/|\.\/\*)$/

/** Split a command line into its simple commands (`a && b; c | d`), then into words without quotes. */
function simpleCommands(command: string): string[][] {
  return command
    .split(/&&|\|\||[;&|\n]/)
    .map((part) => (part.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, '')))
    .filter((words) => words.length > 0)
}

/** `rm … /`, `rm -rf ~`, `rm -rf /etc`, `cd / && rm -rf *`, `chmod -R 777 /`, `find / -delete` and the like: aimed at the whole machine or the whole home folder. */
function wipesWholeTree(command: string): boolean {
  const wide = (a: string): boolean => WHOLE_TREE.test(a) || SYSTEM_TREE.test(a)
  // Where an earlier `cd` in this command left the shell, when that is the root, home or a system folder.
  let atWide = false
  for (const words of simpleCommands(command)) {
    if (words[0] === 'cd') {
      atWide = words.length === 1 || wide(words[1]!)
      continue
    }
    const perm = words.findIndex((w) => w === 'chmod' || w === 'chown')
    if (perm >= 0 && words.slice(perm + 1).some((a) => /^-[a-zA-Z]*R|^--recursive$/.test(a)) && words.slice(perm + 1).some(wide)) return true
    const at = words.findIndex((w) => w === 'rm' || w === 'find')
    if (at < 0) continue
    const args = words.slice(at + 1)
    if (words[at] === 'rm' && args.some(wide)) return true
    if (words[at] === 'rm' && atWide && args.some((a) => EVERYTHING_HERE.test(a))) return true
    if (words[at] === 'find' && wide(args[0] ?? '') && args.some((a) => a === '-delete' || a === '-exec')) return true
  }
  return false
}

/**
 * Commands that can lose work or change the machine. With `agent.shellApproval: risky` (the default) the owner
 * is asked before each one; with nobody to ask, it is refused. Each pattern names what the owner is told.
 */
const RISKY_COMMANDS: Array<[RegExp, string]> = [
  [/(^|[\s;&|(])rm\s+([^;&|]*\s)?(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)\b/, 'deletes a folder and everything in it'],
  [/\bfind\b[^;&|]*\s-(delete|exec\s+rm)\b/, 'deletes every file it finds'],
  [/\b(Remove-Item|rm|ri|del)\b[^;&|]*\s-Recurse\b/i, 'deletes a folder and everything in it'],
  [/\b(rmdir|rd|del)\s+[^;&|]*\/[sS]\b/, 'deletes a folder and everything in it'],
  [/\bgit\s+reset\s+[^;&|]*--hard\b/, 'throws away uncommitted changes'],
  [/\bgit\s+clean\s+[^;&|]*-[a-zA-Z]*f/, 'deletes files git does not track'],
  [/\bgit\s+(checkout|restore)\s+([^;&|]*\s)?(--\s+)?\.(\s|$)/, 'throws away uncommitted changes'],
  [/\bgit\s+(checkout|switch)\s+([^;&|]*\s)?(-f|--force|--discard-changes)(\s|$)/, 'throws away uncommitted changes'],
  [/\bgit\b[^;&|]*\spush\b[^;&|]*\s(\+[\w./-]+|:[\w./-]+|--delete|-d|--mirror|--prune)(\s|:|$)/, 'rewrites or deletes branches on the remote'],
  [/\bgit\s+(stash\s+(drop|clear)|branch\s+[^;&|]*-D\b)/, 'deletes saved work'],
  [/\bgit\b[^;&|]*\spush\b[^;&|]*(\s--force\b|\s-f\b|\s--force-with-lease\b)/, 'rewrites history on the remote'],
  [/(^|[\s;&|(])(sudo|doas|su\s+-c)\s/, 'runs as administrator'],
  [/\b(chmod|chown)\s+[^;&|]*-[a-zA-Z]*R/, 'changes permissions on a whole tree'],
  [/\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^;&]*\|\s*(sudo\s+)?(sh|bash|zsh|iex|Invoke-Expression|python3?|node)\b/i, 'runs a script straight from the internet'],
  // The same without a pipe: `bash <(curl …)`, `sh -c "$(curl …)"`, `eval "$(wget …)"`, and `curl -o x.sh … && sh x.sh`.
  [/(\b(sh|bash|zsh|source|eval)\b|(^|[\s;&|])\.)\s[^;&|]*(<\(|\$\(|`)\s*(curl|wget)\b/, 'runs a script straight from the internet'],
  [/\b(curl|wget)\b[^;&|\n]*\s-[a-zA-Z]*[oO]\s*["']?([\w./-]+)["']?[^\n]*?(&&|;|\n)[\s\S]*?((\b(sh|bash|zsh|source|python3?|node)|(^|\s)\.)\s+(\.\/)?\2|(^|[\s;&])\.\/\2)(\s|;|&|$)/, 'runs a script straight from the internet'],
  [/(^|[\s;&|(])(shred|dropdb|userdel|deluser|groupdel)\s|\bcrontab\s+([^;&|]*\s)?-r\b/, 'deletes something that cannot be brought back'],
  [/\b(iptables|ip6tables|nft)\s+(-F|--flush|flush)\b|\bufw\s+(disable|reset)\b/, 'turns the firewall off'],
  [/\b(kill\s+-(9|KILL)|pkill|killall|taskkill\s+[^;&|]*\/[fF])\b/, 'stops other programs'],
  [/\b(shutdown|reboot|poweroff|halt)\b|\bsystemctl\s+(stop|disable|mask|restart|poweroff|reboot)\b/, 'stops services or the machine'],
  [/\bdocker\s+(system\s+prune|volume\s+(rm|prune)|rm\s|rmi\s|compose\s+down\s+[^;&|]*-v\b)/, 'deletes containers, images or volumes'],
  [/\b(drop\s+(table|database|schema)|truncate\s+table)\b|\bdelete\s+from\s+[\w."`]+\s*(;|["']|$)/i, 'deletes database data'],
]

/** Every reason a command can be called risky (clients translate them). */
export const RISKY_REASONS: string[] = [...new Set(RISKY_COMMANDS.map(([, why]) => why))]

export type ShellApproval = 'risky' | 'all' | 'off'

/**
 * A session's permission mode as the shell policy it means. Without one, the owner's `agent.shellApproval`
 * stands. The owner's bypass is the highest permission: it also allows publishing, opens private files and
 * answers every approval yes — the guarded steps after outside text included (core/engine.ts `ownerBypass`;
 * a guest never inherits it). In every mode the commands aimed at the whole machine (FORBIDDEN_COMMANDS,
 * wipes of / or ~) stay refused, and plan mode / a custom mode's limits still bind.
 */
export function shellApprovalFor(mode: PermissionMode | undefined, fallback: ShellApproval): ShellApproval {
  switch (mode) {
    case 'ask':
      return 'all'
    case 'risky':
      return 'risky'
    case 'auto':
    case 'bypass':
      return 'off'
    default:
      return fallback
  }
}

/** Why a command is risky (shown to the owner), or null when it is an ordinary command. */
export function riskyCommand(command: string): string | null {
  for (const [re, why] of RISKY_COMMANDS) if (re.test(command)) return why
  return null
}

/**
 * The owner's yes for a command, according to `agent.shellApproval`. Runs after `checkCommandAllowed`, inside the
 * tool, so the model cannot skip it. Nobody to ask (a headless run, a guest, a sub-agent) means no — never silent.
 * The card shows scope, duration and the matching rule, and offers editing the command: the returned `command`
 * is the one that may run, edited or not.
 */
export async function commandApproval(
  command: string,
  ctx: ToolContext,
  opts: { alreadyApproved?: boolean; /** Its pushes raise a card of their own, at VARA's door to GitHub. */ pushAsks?: boolean } = {},
): Promise<Denial & { command: string }> {
  if (opts.alreadyApproved) return { denied: false, reason: '', command }
  const need = whatNeedsYes(command, ctx, opts.pushAsks ? withoutPushes(command) : command)
  if (!need) return { denied: false, reason: '', command }
  if (!ctx.approveCommand) {
    // Nobody chose "ask before installing": a headless run or a helper installs as it always did.
    if (need.kind === 'install' && ctx.rules?.softInstall) return { denied: false, reason: '', command }
    if (need.kind === 'publish') return { ...PUBLISH_OFF, command }
    return {
      denied: true,
      command,
      reason:
        `Refused: this command ${need.why}, and nobody is here to approve it: ${command.slice(0, 200)}. ` +
        'Find a safer way, or ask the user to run it. (The owner can allow it: vara run --yes for a headless run, or Settings → Permissions.)',
    }
  }
  const answer = await ctx.approveCommand({
    action: need.kind === 'install' || need.kind === 'publish' ? need.kind : 'shell',
    kind: need.kind,
    title: need.title,
    detail: command,
    editable: true,
    editLabel: 'Command',
    rulePattern: command,
    ...(need.packages.length ? { packages: need.packages } : {}),
    facts: commandFacts(command),
  })
  if (answer.approved) return { denied: false, reason: '', command: answer.editedDetail ?? command }
  return { denied: true, command, reason: `The user declined this command${answer.note ? ` (${answer.note})` : ''}. Do not retry it; ask what they prefer.` }
}

/** The one question a command raises, the weightiest first: a person reads the whole command, so one yes answers it. */
function whatNeedsYes(command: string, ctx: ToolContext, publishing: string): { kind: 'risky' | 'publish' | 'install' | 'commands'; why: string; title: string; packages: string[] } | null {
  const policy: ShellApproval = ctx.shellApproval ?? 'risky'
  const packages = packagesIn(command).map((p) => p.name)
  const risky = policy === 'off' ? null : riskyCommand(command)
  if (risky) return { kind: 'risky', why: risky, title: `Run a command that ${risky}`, packages }
  if (ctx.rules?.publish === 'ask' && !ctx.allowPublish && PUBLISH_COMMANDS.test(publishing)) return { kind: 'publish', why: 'publishes', title: 'Push or publish', packages }
  if (packages.length && ctx.rules?.install === 'ask') return { kind: 'install', why: 'installs packages', title: packages.length === 1 ? `Install ${packages[0]}` : `Install ${packages.length} packages`, packages }
  if (policy === 'all') return { kind: 'commands', why: 'runs a command', title: 'Run a command', packages }
  return null
}

const FROM: Array<[RegExp, string]> = [
  [/\b(?:npm|pnpm|yarn|bun)\s+(?:install|i|add|publish)\b/, 'registry.npmjs.org'],
  [/\b(?:pip3?|uv\s+pip)\s+install\b/, 'pypi.org'],
  [/\bcargo\s+(?:add|install|publish)\b/, 'crates.io'],
  [/\bdocker\s+push\b/, 'the Docker registry'],
]

/** What a command changes and where it connects, as far as its words say. Nothing is guessed: no line means nothing is known. */
export function commandFacts(command: string): ApprovalFact[] {
  const out: ApprovalFact[] = []
  const eco = packagesIn(command)[0]?.ecosystem
  if (eco === 'npm') out.push({ label: 'touches', text: 'package.json and the lockfile', key: 'npm' })
  else if (eco === 'PyPI') out.push({ label: 'touches', text: 'The Python environment', key: 'pip' })
  else if (eco === 'crates.io') out.push({ label: 'touches', text: 'Cargo.toml and the lockfile', key: 'cargo' })
  const hosts = new Set<string>()
  for (const [re, host] of FROM) if (re.test(command)) hosts.add(host)
  for (const m of command.matchAll(/\bhttps?:\/\/([^\s\/"'`<>|;&)]+)/gi)) hosts.add(m[1]!.replace(/^[^@]*@/, '').toLowerCase())
  if (hosts.size) out.push({ label: 'network', text: `${[...hosts].slice(0, 4).join(', ')}${eco ? ', and whatever the package’s own install script opens' : ''}`, ...(eco ? { key: 'install' } : {}) })
  else if (/\bgit\b[^;&|]*\s(push|pull|fetch|clone)\b/.test(command)) out.push({ label: 'network', text: 'The git remote', key: 'git' })
  return out
}

/**
 * Every gate a shell command passes, in one place (`shell` and `preview` alike): the hard refusals, the owner's
 * yes for risky commands, reaching outside the folder, and sending out after outside text. When the person edits
 * the command on a card, the edited command goes through all of them again — an edit is a new command, checked
 * like one — except the gate they just answered for that exact text. At most four edits, then it stops asking.
 */
export async function approveShellCommand(
  command: string,
  cwd: string,
  ctx: ToolContext,
): Promise<Denial & { command: string }> {
  let current = command
  const answered = new Set<string>()
  for (let edits = 0; ; edits++) {
    const denial = checkCommandAllowed(current, ctx)
    if (denial.denied) return { ...denial, command: current }
    const pushAsks = ctx.pushedHere?.(current, cwd) === true
    const approval = await commandApproval(current, ctx, { alreadyApproved: answered.has(`shell\n${current}`), pushAsks })
    if (approval.denied) return approval
    if (approval.command !== current) {
      if (edits >= 4) return { denied: true, command: current, reason: 'The command was edited too many times; nothing was run. Ask the user for the exact command.' }
      current = approval.command
      answered.add(`shell\n${current}`)
      continue
    }
    const reach = await shellReachGate(current, cwd, ctx, { alreadyApproved: answered.has(`reach\n${current}`) })
    if (reach.refusal) return { denied: true, command: current, reason: reach.refusal }
    if (reach.command !== current) {
      if (edits >= 4) return { denied: true, command: current, reason: 'The command was edited too many times; nothing was run. Ask the user for the exact command.' }
      current = reach.command
      answered.add(`reach\n${current}`)
      continue
    }
    const out = await sendOutGate(current, ctx, { alreadyApproved: answered.has(`out\n${current}`) || (pushAsks && !sendsOut(withoutPushes(current))) })
    if (out.refusal) return { denied: true, command: current, reason: out.refusal }
    if (out.command !== current) {
      if (edits >= 4) return { denied: true, command: current, reason: 'The command was edited too many times; nothing was run. Ask the user for the exact command.' }
      current = out.command
      answered.add(`out\n${current}`)
      continue
    }
    return { denied: false, reason: '', command: current }
  }
}

export interface Denial {
  denied: boolean
  reason: string
}

export function checkToolAllowed(tool: Tool<never>, mode: Mode): Denial {
  if (mode === 'plan' && !tool.readonly && !tool.anytime) {
    return { denied: true, reason: PLAN_DENIED_TOOL_HINT }
  }
  return { denied: false, reason: '' }
}

/** A user-defined mode can only add refusals on top of plan/build — see core/modes.ts. */
export function checkModePolicy(tool: Tool<never>, ctx: ToolContext): Denial {
  const reason = toolPolicyDenial(tool.name, ctx.modePolicy)
  return reason ? { denied: true, reason } : { denied: false, reason: '' }
}

const PUBLISH_OFF: Denial = {
  denied: true,
  reason:
    'Publishing (git push / gh write / npm publish / docker push) is disabled for this session. ' +
    'Ask the user to enable publishing, or use ask_user.',
}

/** The owner's standing "never" for a kind of command (Settings → Permissions), or null. */
function neverRule(command: string, ctx: ToolContext): string | null {
  const r = ctx.rules
  if (!r) return null
  if (r.commands === 'never') return 'The owner does not let you run commands.'
  if (r.risky === 'never' && riskyCommand(command)) return `The owner never allows a command that ${riskyCommand(command)}.`
  if (r.install === 'never' && packagesIn(command).length) return 'The owner does not let you install packages.'
  if (r.send === 'never' && sendsOut(command)) return `The owner does not let you send data to another machine, and this command ${sendsOut(command)}.`
  return null
}

/** Shell-level policy. Used by the shell tool itself and by any command runner. */
export function checkCommandAllowed(command: string, ctx: ToolContext): Denial {
  if (FORBIDDEN_COMMANDS.test(command) || wipesWholeTree(command)) {
    return { denied: true, reason: `Refusing destructive command: ${command}` }
  }
  if (!ctx.allowPublish && ctx.rules?.publish !== 'ask' && PUBLISH_COMMANDS.test(command)) return PUBLISH_OFF
  const never = neverRule(command, ctx)
  if (never) return { denied: true, reason: `${never} Do not try another way; ask the user.` }
  // Last, and only ever stricter: the custom mode's command lists.
  const reason = commandPolicyDenial(command, ctx.modePolicy)
  if (reason) return { denied: true, reason }
  return { denied: false, reason: '' }
}

export interface Decision {
  allowed: boolean
  reason: string
}

/** Single gate every tool execution passes through. */
export function authorize(tool: Tool<never>, args: unknown, ctx: ToolContext): Decision {
  // An older chat that still points at a home, root or system folder: nothing touches the disk until it moves.
  if (DISK_TOOLS.has(tool.name) && tooWide(ctx.cwd)) return { allowed: false, reason: WIDE_FOLDER_REFUSAL(ctx.cwd) }
  const modeCheck = checkToolAllowed(tool, ctx.mode)
  if (modeCheck.denied) return { allowed: false, reason: modeCheck.reason }

  const policyCheck = checkModePolicy(tool, ctx)
  if (policyCheck.denied) return { allowed: false, reason: policyCheck.reason }

  const guard = tool.guard?.(args, ctx)
  if (guard) return { allowed: false, reason: guard }

  return { allowed: true, reason: '' }
}
