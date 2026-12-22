/** Single source of truth for TUI commands: /help, the palette and dispatch. */
/** Where a command sits in /help, in the order the groups are shown. */
export type CommandGroup = 'session' | 'agent' | 'models' | 'files' | 'cost' | 'extend' | 'interface'

export const COMMAND_GROUPS: Array<{ id: CommandGroup; label: string }> = [
  { id: 'session', label: 'Sessions' },
  { id: 'agent', label: 'The agent' },
  { id: 'models', label: 'Providers and models' },
  { id: 'files', label: 'Files and preview' },
  { id: 'cost', label: 'Cost and context' },
  { id: 'extend', label: 'Skills, tools and connections' },
  { id: 'interface', label: 'Interface' },
]

export interface CommandDef {
  name: string
  group: CommandGroup
  args?: string
  description: string
  /** Keyboard shortcut hint, if any. */
  hint?: string
  /** True when picking the command should insert it into the input for the user to complete. */
  needsArgs?: boolean
}

export const COMMANDS: CommandDef[] = [
  { name: '/new', group: 'session', args: '[message]', description: 'Open the start screen in a new tab (nothing required)', hint: 'Ctrl+N', needsArgs: false },
  { name: '/palette', group: 'interface', description: 'Open the command palette', hint: 'Ctrl+K' },
  { name: '/sessions', group: 'session', args: '[--all]', description: 'List sessions in this directory' },
  { name: '/resume', group: 'session', args: '<id>', description: 'Switch to a saved session', needsArgs: true },
  { name: '/mode', group: 'agent', args: 'plan|build|<custom>', description: 'Switch the mode (your own modes: config.json → "modes", or Settings in the web UI)', hint: 'Tab' },
  { name: '/permissions', group: 'agent', args: 'ask|risky|auto|bypass', description: 'How freely the agent acts: ask before every command, only risky ones, never, or bypass (highest permission: nothing asks, at your own responsibility)' },
  { name: '/kind', group: 'agent', args: 'auto|task|goal', description: 'auto = the agent reads each message; task/goal pins it', hint: 'Ctrl+G' },
  { name: '/providers', group: 'models', description: 'Add providers, fetch models, test them (green = works)' },
  { name: '/provider', group: 'models', args: '<name> [model]', description: 'Switch provider', needsArgs: true },
  { name: '/model', group: 'models', args: '[model-id]', description: 'Switch model (no argument: pick from a list)', needsArgs: false },
  { name: '/models', group: 'models', description: 'Models of the current provider with status and context' },
  { name: '/context', group: 'models', description: 'Context window, usage estimate and source' },
  { name: '/settings', group: 'interface', description: 'Theme, side panel, budgets, context, skills…', hint: 'Ctrl+O' },
  { name: '/theme', group: 'interface', args: '<name>', description: 'Switch the color theme', needsArgs: true },
  { name: '/mcp', group: 'extend', description: 'Connect MCP servers (external tools for the agent)' },
  { name: '/agents', group: 'agent', args: '[cancel <id|all> | report | list]', description: 'Sub-agents of this session: roles, status, cost, reports; cancel one or all' },
  { name: '/connectors', group: 'extend', args: '[add <id>]', description: 'Ready-made connectors (GitHub, Notion, Sentry…); add one with its token' },
  { name: '/think', group: 'agent', args: '[off|low|medium|high]', description: 'Reasoning level for the current model (if it supports it)' },
  { name: '/gateway', group: 'extend', args: '[telegram|discord|slack] [pair|unpair]', description: 'Messaging gateways: status, make a pairing code, or disconnect a chat (full setup: vara gateway <name> setup, or Settings → Messaging apps in the browser)' },
  { name: '/undo', group: 'files', args: '[n]', description: 'Put back the last n file changes the agent made (default 1); /checkpoints lists them' },
  { name: '/diff', group: 'files', description: 'Every change this session made to the files, line by line' },
  { name: '/checkpoints', group: 'files', description: 'The file changes the agent made in this session that /undo can put back' },
  { name: '/compact', group: 'cost', description: 'Fold the older conversation into a summary now (optional: what to keep: /compact keep the DB schema decisions)' },
  { name: '/autocompact', group: 'cost', description: 'Turn automatic compaction on or off, or set the share of the window that triggers it: /autocompact on | off | 70' },
  { name: '/cost', group: 'cost', args: '[details]', description: 'What this month and this session cost; details adds what was saved in it', needsArgs: false },
  { name: '/limit', group: 'cost', args: '[5000000 tokens per 5h | $20 per month | percent 37 | eco on|off | off]', description: 'Your limit: see how much is used and how long it lasts, or set it' },
  { name: '/savings', group: 'cost', description: 'What VARA saved: this session, 7 days, all time (with the method)' },
  { name: '/route', group: 'models', args: '[floor <tier> | <tier> <model> [provider] | on|off]', description: 'Which model handles which turn, and the quality floor' },
  { name: '/attach', group: 'files', args: '<file>', description: 'Attach an image, PDF or text file to your next message (or type @path)', needsArgs: true },
  { name: '/preview', group: 'files', args: '[start <command> | stop | logs]', description: 'Run the dev server and print its live URL (the agent can start it too)' },
  { name: '/export', group: 'session', args: '[file]', description: 'Save this conversation as a markdown file' },
  { name: '/skills', group: 'extend', args: '[new <name> | proposals | show|approve|reject <id>]', description: 'List skills, create one, or review the ones the agent proposed' },
  { name: '/memory', group: 'extend', args: '[add|edit|remove|on|off]', description: 'Notes that persist between sessions: see, add, edit, remove (project, or user)' },
  { name: '/skill', group: 'extend', args: '<name> [about]', description: 'Make the agent apply a skill now', needsArgs: true },
  { name: '/status', group: 'agent', description: 'Budget and progress' },
  { name: '/evidence', group: 'agent', description: 'Recorded evidence' },
  { name: '/last', group: 'agent', description: 'Full output of the last tool call' },
  { name: '/pause', group: 'agent', description: 'Pause the running agent (state is saved)' },
  { name: '/enable', group: 'extend', args: '<skill|server>', description: 'Turn a skill or MCP server on for this session only', needsArgs: true },
  { name: '/disable', group: 'extend', args: '<skill|server>', description: 'Turn a skill or MCP server off for this session only', needsArgs: true },
  { name: '/approve', group: 'agent', args: '[id]', description: 'Allow the change the agent asked to make to itself' },
  { name: '/deny', group: 'agent', args: '[id]', description: 'Decline the change the agent asked for' },
  { name: '/stop', group: 'agent', description: 'Stop the session permanently' },
  { name: '/quit', group: 'session', description: 'Save the session and exit', hint: 'Ctrl+C' },
  { name: '/help', group: 'interface', args: '[word]', description: 'Commands and keyboard shortcuts; a word filters them (/help cost)', needsArgs: false },
]

/** Keyboard shortcuts, one row each — /help shows them, KEYS_HELP is the plain-text form. */
export const KEYS: Array<{ keys: string; does: string }> = [
  { keys: 'Ctrl+N', does: 'new session (opens the start screen as a new tab)' },
  { keys: 'Ctrl+K', does: 'find a command, a setting or a session' },
  { keys: 'Ctrl+O', does: 'settings' },
  { keys: 'Ctrl+J', does: 'insert a newline in the message' },
  { keys: 'Tab', does: 'plan (read only) or build' },
  { keys: 'Alt+← / Alt+→', does: 'switch between open session tabs' },
  { keys: 'Ctrl+W', does: 'close the current tab (the session stays on disk)' },
  { keys: 'Ctrl+B', does: 'toggle the side panel' },
  { keys: 'Wheel / ↑ ↓', does: 'scroll the transcript (PgUp/PgDn: faster)' },
  { keys: 'Ctrl+G', does: 'latest entry (start screen: auto → task → goal)' },
  { keys: 'Esc', does: 'close an overlay, or press twice to interrupt the agent' },
  { keys: 'Ctrl+C', does: 'save the session and quit' },
  { keys: '?', does: 'this page, when the message is empty' },
  { keys: 'y / a / n', does: 'then Enter: allow once, always in this project, or decline what VARA asks' },
  { keys: 'Enter', does: 'send — multi-line pasted text keeps its line breaks' },
]

export const KEYS_HELP = `Keyboard:\n${KEYS.map((k) => `  ${k.keys.padEnd(16)}${k.does}`).join('\n')}`

/** One row of the /help screen. Built as data so the view can scroll by rows and tests can read it. */
export type HelpLine =
  | { kind: 'section'; text: string }
  | { kind: 'command'; head: string; name: string; text: string; hint?: string }
  | { kind: 'more'; text: string; hint?: string; under?: 'key' }
  | { kind: 'key'; keys: string; text: string }
  | { kind: 'blank' }
  | { kind: 'none'; text: string }

/** Greedy word wrap; a word longer than the width is cut rather than overflow the box. */
export function wrapWords(text: string, width: number): string[] {
  const w = Math.max(8, width)
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word
    else if (line.length + 1 + word.length <= w) line += ' ' + word
    else {
      out.push(line)
      line = word
    }
    while (line.length > w) {
      out.push(line.slice(0, w))
      line = line.slice(w)
    }
  }
  if (line) out.push(line)
  return out.length ? out : ['']
}

function matches(query: string, haystack: string): boolean {
  const hay = haystack.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((term) => hay.includes(term))
}

/**
 * Lay /help out for a box `width` characters wide: commands by group, then the
 * keyboard. The command column takes what the commands need, capped so the
 * description column stays readable; a command too long for it (/limit with
 * its arguments) gets rows of its own with the description below. `query`
 * keeps the rows whose command, arguments, description or group contain every
 * word of it.
 */
export function helpLines(width: number, query = ''): HelpLine[] {
  const lines: HelpLine[] = []
  const headOf = (c: CommandDef): string => c.name + (c.args ? ' ' + c.args : '')
  const groupLabel = (c: CommandDef): string => COMMAND_GROUPS.find((g) => g.id === c.group)?.label ?? ''
  const shown = COMMANDS.filter((c) => matches(query, `${headOf(c)} ${c.description} ${groupLabel(c)}`))
  const keys = KEYS.filter((k) => matches(query, `${k.keys} ${k.does} keyboard`))
  const cap = Math.max(14, Math.min(30, Math.floor(width * 0.38)))
  const left = Math.min(cap, Math.max(0, ...shown.map((c) => headOf(c).length).filter((n) => n <= cap)))
  const gap = 2
  const right = Math.max(12, width - left - gap)

  const push = (c: CommandDef, head: string, texts: string[]): void => {
    const hint = c.hint
    const last = texts.length - 1
    const hintFits = !hint || texts[last]!.length + 2 + hint.length <= right
    texts.forEach((text, i) => {
      const withHint = i === last && hint && hintFits ? hint : undefined
      if (i === 0 && head) lines.push({ kind: 'command', head, name: c.name, text, ...(withHint ? { hint: withHint } : {}) })
      else lines.push({ kind: 'more', text, ...(withHint ? { hint: withHint } : {}) })
    })
    if (hint && !hintFits) lines.push({ kind: 'more', text: '', hint })
  }

  for (const group of COMMAND_GROUPS) {
    const cmds = shown.filter((c) => c.group === group.id)
    if (!cmds.length) continue
    if (lines.length) lines.push({ kind: 'blank' })
    lines.push({ kind: 'section', text: group.label })
    for (const c of cmds) {
      const head = headOf(c)
      const desc = wrapWords(c.description, right)
      if (head.length <= left) push(c, head, desc)
      else {
        // Too long for the column: the command (wrapped if it must be) on rows of its own.
        wrapWords(head, width).forEach((part, i) => lines.push({ kind: 'command', head: part, name: i === 0 ? c.name : '', text: '' }))
        push(c, '', desc)
      }
    }
  }

  if (keys.length) {
    if (lines.length) lines.push({ kind: 'blank' })
    lines.push({ kind: 'section', text: 'Keyboard' })
    const kw = Math.max(...keys.map((k) => k.keys.length))
    for (const k of keys) {
      wrapWords(k.does, Math.max(12, width - kw - gap)).forEach((text, i) =>
        lines.push(i === 0 ? { kind: 'key', keys: k.keys, text } : { kind: 'more', text, under: 'key' }),
      )
    }
  }

  if (!lines.length) lines.push({ kind: 'none', text: `Nothing matches “${query.trim()}”.` })
  return lines
}

/** Plain-text /help, for places without the interactive view. */
export function helpText(width = 100): string {
  const rows = helpLines(width)
  const left = Math.max(0, ...rows.map((r) => (r.kind === 'command' && r.text ? r.head.length : 0)))
  const kw = Math.max(...KEYS.map((k) => k.keys.length))
  const out = rows.map((r) => {
    switch (r.kind) {
      case 'section':
        return `${r.text}:`
      case 'command':
        return r.text ? `  ${r.head.padEnd(left + 2)}${r.text}${r.hint ? `  [${r.hint}]` : ''}` : `  ${r.head}`
      case 'more':
        return `  ${''.padEnd(r.under === 'key' ? kw + 2 : left + 2)}${r.text}${r.hint ? `  [${r.hint}]` : ''}`
      case 'key':
        return `  ${r.keys.padEnd(kw + 2)}${r.text}`
      case 'blank':
        return ''
      case 'none':
        return r.text
    }
  })
  return [...out, '', 'Any other text is sent to the agent as a follow-up instruction.'].join('\n')
}
