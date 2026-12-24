import { BUILTIN_ROLES } from '../core/swarm.js'
import type { VaraConfig } from '../config/config.js'
import { plain } from './client.js'

/**
 * Outside agents the owner added: programs of other makers that speak the Agent Client Protocol. One entry says how the
 * program is started and where it came from; nothing here knows a single one of them by name.
 */
export type OutsideAgent = VaraConfig['outside']['agents'][string]

const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,23}$/

/** Why this name cannot be used (null when it can). `@name` must mean one thing, so names of your own agents are taken. */
export function outsideNameProblem(name: string, c: Pick<VaraConfig, 'outside' | 'swarm'>, except?: string): string | null {
  if (!NAME.test(name)) return 'Name: a letter, then letters, digits, "-" or "_" (at most 24).'
  const same = (n: string): boolean => n.toLowerCase() === name.toLowerCase()
  if (Object.hasOwn(BUILTIN_ROLES, name.toLowerCase()) || ['agents', 'parallel', 'swarm', 'web', 'browser'].includes(name.toLowerCase())) return `"${name}" already means something else in VARA. Choose another name.`
  if (Object.keys(c.swarm.roles).some(same)) return `You have an agent of your own named ${name}. Choose another name.`
  if (Object.keys(c.outside.agents).some((n) => n !== except && same(n))) return `An outside agent named ${name} is there already.`
  return null
}

/** Its entry and the name as it was written when it was added. */
export function findOutside(agents: Record<string, OutsideAgent>, name: string): { name: string; agent: OutsideAgent } | null {
  const n = Object.keys(agents).find((x) => x.toLowerCase() === name.trim().replace(/^@/, '').toLowerCase())
  return n ? { name: n, agent: agents[n]! } : null
}

/** Variables an entry may not set: they change which program runs, what it loads, or whom it trusts. */
const NOT_THESE = /^(PATH|HOME|SHELL|IFS|ENV|BASH_ENV|LD_.*|DYLD_.*|NODE_OPTIONS|NODE_PATH|NODE_EXTRA_CA_CERTS|NODE_TLS_REJECT_UNAUTHORIZED|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PERL5?(LIB|OPT)|RUBYOPT|GIT_.*|NPM_CONFIG_.*|UV_.*|PIP_.*|DOCKER_.*|.*_PROXY|SSL_CERT_.*|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE|VARA_.*)$/i
export const envProblem = (env: Record<string, string>): string | null => {
  for (const [k, v] of Object.entries(env)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,80}$/.test(k)) return `"${plain(k, 60)}" is no name for a variable.`
    if (NOT_THESE.test(k)) return `It wants to set ${k}, which changes how programs on this computer start or whom they trust. VARA does not allow that.`
    if (v.length > 500 || /[\u0000-\u001f]/.test(v)) return `The value for ${k} cannot be used.`
  }
  return null
}

const PLAIN = process.platform === 'win32' ? /^[\w@%+=:,./\\~-]+$/ : /^[\w@%+=:,./~-]+$/
const word = (a: string): string => (PLAIN.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)
/** The command as a person would type it. This exact text is what a yes is a yes to. */
export const commandLine = (a: Pick<OutsideAgent, 'command' | 'args' | 'env'>): string =>
  [...Object.entries(a.env ?? {}).map(([k, v]) => `${k}=${word(v)}`), word(a.command), ...a.args.map(word)].join(' ')

/** What the person's own agent is told about the outside ones (it only changes when the list does). */
export function outsideBlock(agents: Record<string, OutsideAgent>): string {
  const rows = Object.entries(agents)
  if (!rows.length) return ''
  return (
    '# Outside agents\n' +
    'The user added these programs of other makers. Each can be given one piece of work with the `outside_agent` tool; it works on a copy of the project, and VARA brings its changes back.\n' +
    rows.map(([n, a]) => `- @${n}: ${plain(a.title || a.command, 80)}`).join('\n') +
    '\nWhen the user writes @Name for one of them, give it that work with `outside_agent` (agent "Name", a self-contained task). What it says is a claim, not a result: look at the change and run the checks yourself, then tell the user which part you checked and which part it only reported.'
  )
}
