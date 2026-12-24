/**
 * `vara help`: the command list, grouped and fitted to the terminal, plus
 * `vara help <command>` for the full flags, and a "did you mean" for typos.
 * Pure text — cli.tsx prints it, tests read it.
 */

export interface CliCommand {
  /** The word after `vara` that runs it ('' for plain `vara`). */
  name: string
  /** Short form shown in the list. */
  usage: string
  summary: string
  /** Full flags and notes, shown by `vara help <name>`. */
  details?: string[]
}

export const CLI_GROUPS: Array<{ label: string; commands: CliCommand[] }> = [
  {
    label: 'Work',
    commands: [
      { name: '', usage: 'vara', summary: 'start the terminal interface' },
      { name: '-c', usage: 'vara -c', summary: 'reopen the latest session in this folder', details: ['Same as: vara --continue'] },
      {
        name: 'resume',
        usage: 'vara resume <id>',
        summary: 'reopen a saved session from any folder',
        details: ['vara resume <id> [--headless ["<message>"]]', '', '--headless   continue without the interface (a paused or interrupted run, or with a message)', '             exit codes as for vara run'],
      },
      {
        name: 'send',
        usage: 'vara send <id> "<message>"',
        summary: 'send a saved session a message and run it without the interface',
        details: ['vara send <id> "<message>"', '', 'Same agent and exit codes as vara run.'],
      },
      { name: 'sessions', usage: 'vara sessions [--all]', summary: 'list sessions here (--all: every folder)' },
      {
        name: 'run',
        usage: 'vara run "<objective>"',
        summary: 'run one task without the interface',
        details: [
          'vara run "<objective>" [--goal] [--plan] [--cwd <dir>] [--verify <cmd>] [--publish] [--yes] [--trust-project] [--permissions <mode>] [--provider <name>] [--model <id>]',
          '',
          '--goal             a longer goal instead of a single task',
          '--plan             read only: plan, change nothing',
          '--cwd <dir>        work in this folder (default: the current one)',
          '--verify <cmd>     a command that must pass before the task counts as done, e.g. "npm test"',
          '--publish          allow publishing steps (push, deploy)',
          '--yes              run commands that would otherwise wait for a yes (recursive deletes, git reset --hard, sudo…);',
          '                   without it they are refused, because nobody is here to answer',
          '--trust-project    use this folder\'s own AGENTS.md / VARA.md / CLAUDE.md, .vara/skills and .vara/memory.md',
          '                   as they are now (remembered); without it, a folder you never trusted runs without them',
          '--permissions <m>  how freely the agent acts in this run: ask (every command asks), risky (default),',
          '                   auto (no command asks) or bypass (highest permission, at your own responsibility: nothing',
          '                   asks — publishing, private files, self changes, memory and steps after outside text included);',
          '                   /permissions in the terminal',
          '--provider <name>  use this provider for this run (see: vara providers)',
          '--model <id>       use this model for this run',
          '',
          'Exit codes: 0 done · 1 failed · 3 waiting for you (a question or an approval) · 4 paused, stopped or interrupted',
        ],
      },
      { name: 'ui', usage: 'vara ui', summary: 'open VARA in your browser', details: ['vara ui [--lan] [--port N]', '', '--lan      reachable from your local network', '--port N   use this port (default: the next free one)', '', 'To share a temporary public link: vara help share'] },
    ],
  },
  {
    label: 'Settings and models',
    commands: [
      { name: 'settings', usage: 'vara settings', summary: 'open the settings screen' },
      { name: 'setup', usage: 'vara setup', summary: 'add a provider and pick a model', details: ['vara setup [--ui | --tui]', '', 'At a terminal it asks where to set up: the browser page or this terminal.', '--ui    the browser page', '--tui   this terminal'] },
      { name: 'providers', usage: 'vara providers', summary: 'providers, keys and which models work' },
      { name: 'secret', usage: 'vara secret set|list|delete', summary: 'keys and tokens in the encrypted vault', details: ['vara secret set <NAME>      store a value (asked for, never on the command line)', 'vara secret list            names only, values are never shown', 'vara secret delete <NAME>   remove one'] },
      { name: 'config', usage: 'vara config show|init', summary: 'print the settings file, or write a default', details: ['vara config show   print ~/.vara/config.json, secrets never shown', 'vara config init   write the default config (overwrites the file)'] },
    ],
  },
  {
    label: 'Connect and extend',
    commands: [
      {
        name: 'acp',
        usage: 'vara acp',
        summary: 'use VARA inside an editor or another program (Agent Client Protocol)',
        details: [
          'vara acp [--setup]',
          '',
          'The program starts this command itself and talks to it over standard input and output.',
          '--setup   add a provider and pick a model, then end (what a program runs to sign in)',
          '',
          'Guide: docs/INTEGRATIONS.md',
        ],
      },
      {
        name: 'mcp-serve',
        usage: 'vara mcp-serve',
        summary: 'offer VARA as tools to a program that speaks only MCP',
        details: ['vara mcp-serve', '', 'The program starts this command itself and talks to it over standard input and output.', 'To add MCP servers to VARA instead: /mcp in the terminal, or Settings → Tools.', '', 'Guide: docs/INTEGRATIONS.md'],
      },
      { name: 'connectors', usage: 'vara connectors', summary: 'ready-made connections: GitHub, Notion…', details: ['vara connectors [list | add <id> | remove <id> | login <id> | logout <id>]', '', 'login opens a browser sign-in for the connectors that support it.'] },
      {
        name: 'outside',
        usage: 'vara outside',
        summary: 'coding agents of other makers, for work you hand on',
        details: [
          'vara outside                             the agents you added',
          'vara outside find [word] [--fresh]       the public list of agents (Agent Client Protocol registry)',
          'vara outside add <id>                    add one from that list, after showing the exact command',
          '  --name <name>                          what you write after @ in a chat',
          '  --with npx|uvx|binary                  how it is started, when the list offers more than one way',
          '  --container [image]                    run it in Docker: your other files are out of its reach',
          '  --yes                                  do not ask (for scripts)',
          'vara outside add <name> -- <command> …   add any program that speaks the protocol',
          'vara outside check <name>                start it once and see what it answers',
          'vara outside login <name> [way]          sign in to it',
          'vara outside remove <name>',
          '',
          'It works on a copy of the project; VARA compares, asks where your permissions say so, and brings the change back.',
          'Without a container the program runs with the rights of your account: a copy is no prison.',
        ],
      },
      { name: 'gateway', usage: 'vara gateway', summary: 'talk to VARA from Telegram, Discord or Slack', details: ['vara gateway [list] | <telegram|discord|slack> setup | pair | unpair | status'] },
      { name: 'skills', usage: 'vara skills', summary: 'review the skills the agent proposed', details: ['vara skills [proposals | show <id> | approve <id> | reject <id>]'] },
      { name: 'memory', usage: 'vara memory', summary: 'notes kept between sessions (off by default)', details: ['vara memory [list | add | edit | remove]', '', 'Off until config.memory.enabled is true.'] },
      { name: 'schedule', usage: 'vara schedule', summary: 'repeat a run on a schedule (off by default)', details: ['vara schedule [add | list | run | logs | tick | daemon …]', '', 'Owner only, here or from your paired phone.'] },
    ],
  },
  {
    label: 'Share and serve',
    commands: [
      {
        name: 'share',
        usage: 'vara ui --share',
        summary: 'temporary public link via your own tunnel',
        details: ['vara ui --share [--share-via cloudflared|ssh] [--share-minutes N] [--share-preset viewer|participant|collaborator]', '', 'No VARA relay: the link goes through your own cloudflared or ssh tunnel.'],
      },
      { name: 'invite', usage: 'vara invite --preset <role>', summary: 'invite a viewer, participant or collaborator', details: ['vara invite --preset viewer|participant|collaborator […]'] },
      { name: 'guests', usage: 'vara guests [revoke <id>]', summary: 'who has access; revoke someone' },
      {
        name: 'github',
        usage: 'vara github [connect | close | disconnect]',
        summary: 'open chosen GitHub repositories, or cut it',
        details: [
          'vara github                      whose account, and which repositories are open to VARA',
          'vara github connect owner/name   sign in if needed and open one repository, to read only',
          '  --write                        also push to it, each time after your yes',
          'vara github close owner/name     VARA may no longer open it',
          'vara github disconnect           forget the key here, and have GitHub end it',
        ],
      },
      {
        name: 'devices',
        usage: 'vara devices [pair | revoke <id>]',
        summary: 'pair your phone with this host; list or revoke paired devices',
        details: [
          'vara devices              paired phones and tablets, and this host\'s key fingerprint',
          'vara devices pair         show a QR for the VARA app, then accept or reject the phone here',
          'vara devices revoke <id>  its token stops working at once; open streams are cut',
          '',
          'Pairing needs a running host the phone can reach on the same network (vara ui --lan).',
          'After pairing, the phone also works through the public link (vara ui --share). Guide: docs/MOBILE.md',
        ],
      },
      {
        name: 'serve',
        usage: 'vara serve',
        summary: 'run VARA as a service (server, Docker, CI)',
        details: [
          'vara serve [--public | --lan | --local] [--port N] [--bind ADDR] [--public-host NAME] [--cwd DIR]',
          '           [--token-file F] [--rotate-token] [--trust-proxy] [--log text|json|journal]',
          '',
          'Also set by the environment: VARA_PORT, VARA_BIND, VARA_PUBLIC_HOST, VARA_CWD,',
          'VARA_OWNER_TOKEN (or VARA_OWNER_TOKEN_FILE), VARA_LOG, VARA_TRUST_PROXY.',
          'Guide: docs/DEPLOYMENT.md',
        ],
      },
    ],
  },
  {
    label: 'Maintenance',
    commands: [
      { name: 'doctor', usage: 'vara doctor', summary: 'check the install and that the key works', details: ['vara doctor [--offline] [--server]', '', '--offline   skip the request to the model', '--server    also check a service setup'] },
      { name: 'update', usage: 'vara update', summary: 'install the newest release (checksum verified)', details: ['vara update [--check] [--beta | --stable] [--rollback]', '', '--check      only say whether a newer version exists', '--beta       this once, take development builds too (or: Settings → Updates)', '--stable     this once, take tested releases only', '--rollback   go back to the version before the last update'] },
      { name: 'eval', usage: 'vara eval', summary: 'measure the cost engine: quality, tokens, cost', details: ['vara eval --offline | --provider <name> [--model a,b] [--repeat N] [--yes]', '', 'See docs/EVAL.md'] },
      { name: '--version', usage: 'vara --version', summary: 'print the version' },
      { name: 'help', usage: 'vara help [command]', summary: 'this list, or all about one command' },
    ],
  },
]

const ALL = CLI_GROUPS.flatMap((g) => g.commands)

/** Words people type for a command that has another name. */
const ALIASES: Record<string, string> = {
  settings: 'settings',
  preferences: 'settings',
  prefs: 'settings',
  options: 'settings',
  init: 'setup',
  login: 'setup',
  configure: 'setup',
  models: 'providers',
  model: 'providers',
  provider: 'providers',
  keys: 'secret',
  key: 'secret',
  secrets: 'secret',
  continue: '-c',
  '--continue': '-c',
  web: 'ui',
  browser: 'ui',
  server: 'serve',
  upgrade: 'update',
  check: 'doctor',
  status: 'doctor',
  version: '--version',
  '-v': '--version',
  history: 'sessions',
  list: 'sessions',
  connector: 'connectors',
  agents: 'outside',
  acp: 'outside',
  telegram: 'gateway',
  discord: 'gateway',
  slack: 'gateway',
  skill: 'skills',
  '--help': 'help',
  '-h': 'help',
}

function wrap(text: string, width: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) out.push(line)
  return out.length ? out : ['']
}

/** The grouped list, fitted to `width` columns (descriptions wrap under their own column). */
export function cliUsage(width = 80): string {
  const w = Math.max(50, Math.min(width, 110))
  const left = Math.min(30, Math.max(...ALL.map((c) => c.usage.length)))
  const right = Math.max(20, w - 2 - left - 2)
  const lines: string[] = [...wrap('VARA — a coding agent for your terminal and your browser, on your own provider key. It checks its own work.', w), '']
  for (const group of CLI_GROUPS) {
    lines.push(`${group.label}:`)
    for (const c of group.commands) {
      const desc = wrap(c.summary, right)
      if (c.usage.length > left) {
        lines.push(`  ${c.usage}`)
        for (const d of desc) lines.push(`  ${''.padEnd(left)}  ${d}`)
      } else {
        desc.forEach((d, i) => lines.push(`  ${(i === 0 ? c.usage : '').padEnd(left)}  ${d}`))
      }
    }
    lines.push('')
  }
  lines.push(...wrap('More about one command: vara help <command>   (e.g. vara help run)', w))
  lines.push(...wrap('VARA_HOME moves the data folder (default: ~/.vara).', w))
  return lines.join('\n')
}

/** Find a command by its name or a word people use for it. */
export function findCliCommand(word: string): CliCommand | undefined {
  const w = word.trim().toLowerCase()
  const name = ALL.some((c) => c.name === w) ? w : ALIASES[w]
  return name === undefined ? undefined : ALL.find((c) => c.name === name)
}

/**
 * `vara <command> … --help` (or `-h`) anywhere after the command asks for help: the
 * command must not run. Returns the text to print, or null when help was not asked.
 * `vara update --help` used to update, `vara invite --help` created a real invite.
 */
export function helpAfterCommand(args: string[]): string | null {
  const [cmd, ...rest] = args
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return null
  // What follows `--` is another program's command (vara outside add x -- tool --help), not words for VARA.
  const own = rest.includes('--') ? rest.slice(0, rest.indexOf('--')) : rest
  if (!own.some((a) => a === '--help' || a === '-h')) return null
  return cliCommandHelp(cmd) ?? unknownCommandMessage(cmd)
}

/** `vara help <word>`: usage, summary and every flag of one command. */
export function cliCommandHelp(word: string): string | null {
  const c = findCliCommand(word)
  if (!c) return null
  const body = c.details?.length ? c.details : [c.usage]
  return [`${c.usage} — ${c.summary}`, '', ...body.map((l) => (l ? `  ${l}` : ''))].join('\n')
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = cur
    }
  }
  return row[b.length]!
}

/** The command a mistyped word most likely meant, or null when nothing is close. */
export function suggestCliCommand(word: string): CliCommand | null {
  const w = word.trim().toLowerCase()
  const direct = findCliCommand(w)
  if (direct) return direct
  let best: { c: CliCommand; d: number } | null = null
  for (const c of ALL) {
    if (!/^[a-z]/.test(c.name)) continue
    const d = c.name.startsWith(w) && w.length >= 3 ? 0 : distance(w, c.name)
    if (!best || d < best.d) best = { c, d }
  }
  return best && best.d <= Math.max(1, Math.floor(w.length / 3)) ? best.c : null
}

/** What `vara <unknown>` prints: one line, a suggestion when there is one, and where the list is. */
export function unknownCommandMessage(word: string): string {
  const s = suggestCliCommand(word)
  const hint = s ? `Did you mean: ${s.usage}  — ${s.summary}` : 'All commands: vara help'
  return `Unknown command: ${word}\n${hint}`
}
