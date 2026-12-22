/**
 * Terminal ↔ browser parity, as data. `tests/ui-workbench.test.ts` checks it three ways:
 *   1. every command in `src/tui/commands.ts` and every key action in `src/tui/keymap.ts` has a row here;
 *   2. every `slash` named here exists in the browser's command list (a literal `slash: '…'` in ui/src);
 *   3. the parity tables in docs/ARCHITECTURE.md and docs/ar/ARCHITECTURE.md list the same commands.
 * `same` = the same thing; `adapted` = the same job done the browser's way; `na` = it makes no sense in a browser;
 * `planned` = the terminal has it and the browser does not yet (its web side lands with another change; the
 * test fails the moment a `slash` of that name exists, so the row cannot be forgotten).
 */
export type ParityStatus = 'same' | 'adapted' | 'na' | 'planned'

export interface CommandParity {
  /** The terminal command, with its slash. */
  tui: string
  /** The command typed in the browser (without slash), when the same name exists. */
  slash?: string
  status: ParityStatus
  /** Where it lives in the browser, in plain words (also the English docs text). */
  web: string
}

export const COMMAND_PARITY: CommandParity[] = [
  { tui: '/new', slash: 'new', status: 'same', web: 'New session (Ctrl Shift O) at the top of the sidebar' },
  { tui: '/palette', slash: 'palette', status: 'same', web: 'Command palette (Ctrl K)' },
  { tui: '/sessions', slash: 'sessions', status: 'same', web: 'The sidebar: what needs you first, then by day; Search (Ctrl K); /sessions --all for every folder' },
  { tui: '/resume', slash: 'resume', status: 'same', web: 'Open by the start of an id, or click a session in the sidebar' },
  { tui: '/mode', slash: 'mode', status: 'same', web: 'Mode menu in the message box; Alt M flips plan/build' },
  { tui: '/permissions', slash: 'permissions', status: 'same', web: 'Permissions menu in the message box (owner); /permissions in the palette' },
  { tui: '/kind', slash: 'kind', status: 'adapted', web: 'In a session: task or goal; Auto is chosen on the start screen' },
  { tui: '/providers', slash: 'providers', status: 'same', web: 'Settings → Models' },
  { tui: '/provider', slash: 'provider', status: 'same', web: 'Makes another provider (and optionally a model) the default' },
  { tui: '/model', slash: 'model', status: 'same', web: 'Model menu in the message box' },
  { tui: '/models', slash: 'models', status: 'same', web: 'Settings → Models: which model does what, each provider’s list, size, thinking, price, tests' },
  { tui: '/context', slash: 'context', status: 'same', web: 'The Context gauge in the header; the Cost tab says what fills it and where the size comes from' },
  { tui: '/settings', slash: 'settings', status: 'same', web: 'Settings (Ctrl O)' },
  { tui: '/theme', slash: 'theme', status: 'same', web: 'Settings → Appearance: Match system, Dark, Light, High contrast, and seven palettes' },
  { tui: '/agents', slash: 'agents', status: 'same', web: 'The Agents tab (Ctrl Shift A): who worked, when, for how long, at what cost, what they found; stop one or all' },
  { tui: '/mcp', slash: 'mcp', status: 'same', web: 'Settings → Tools (add, switch, reconnect, remove)' },
  { tui: '/connectors', slash: 'connectors', status: 'same', web: 'Settings → Tools, under Add a tool' },
  { tui: '/think', slash: 'think', status: 'same', web: 'Thinking menu in the message box' },
  { tui: '/gateway', slash: 'gateway', status: 'same', web: 'Settings → Messaging apps: token, pairing code and switch on one page' },
  { tui: '/undo', slash: 'undo', status: 'same', web: '/undo; Undo on a file in Changes; Undo all in Proof' },
  { tui: '/diff', slash: 'diff', status: 'same', web: 'The Changes tab beside the conversation' },
  { tui: '/checkpoints', slash: 'checkpoints', status: 'planned', web: 'The list is not shown in the browser yet; /undo works' },
  { tui: '/compact', slash: 'compact', status: 'same', web: '/compact in the message box or the palette; auto-compact runs on its own' },
  { tui: '/autocompact', slash: 'autocompact', status: 'planned', web: 'On by default; the web switch for it is not built yet (config context.autoCompact)' },
  { tui: '/cost', slash: 'cost', status: 'same', web: 'The Cost tab of a session; Settings → Cost and limits for the month' },
  { tui: '/limit', slash: 'limit', status: 'same', web: 'Settings → Cost and limits: amount, period, stop at the limit' },
  { tui: '/savings', slash: 'savings', status: 'same', web: 'Settings → Cost and limits: saved this month; the Cost tab for one session' },
  { tui: '/route', slash: 'route', status: 'same', web: 'Settings → Models: which model does what' },
  { tui: '/attach', slash: 'attach', status: 'same', web: 'Clip button, drag and drop, paste; /attach opens the file picker' },
  { tui: '/preview', slash: 'preview', status: 'same', web: 'The Preview tab, at the width of a computer, a tablet or a phone; /preview start <command>, stop, logs' },
  { tui: '/export', slash: 'export', status: 'adapted', web: 'Downloads the conversation as a markdown file (the browser picks the folder)' },
  { tui: '/skills', slash: 'skills', status: 'same', web: 'Settings → Skills (list, create, edit, switch; skills the agent proposed wait at the top for your approval)' },
  { tui: '/memory', slash: 'memory', status: 'same', web: 'Settings → Memory (edit both note files, switch memory on or off)' },
  { tui: '/skill', slash: 'skill', status: 'same', web: 'Makes the agent apply a skill now; each skill is also its own /name' },
  { tui: '/status', slash: 'status', status: 'same', web: 'The words beside the title, and the Proof tab' },
  { tui: '/evidence', slash: 'evidence', status: 'same', web: 'The Proof tab: what must be true, what changed, how it was checked' },
  { tui: '/last', slash: 'last', status: 'same', web: 'The Terminal tab, at the last command' },
  { tui: '/pause', slash: 'pause', status: 'same', web: 'The stop button in the message box; Esc twice' },
  { tui: '/enable', slash: 'enable', status: 'same', web: 'More → Tools, for this session; /enable <skill|server>' },
  { tui: '/disable', slash: 'disable', status: 'same', web: 'More → Tools, for this session; /disable <skill|server>' },
  { tui: '/approve', slash: 'approve', status: 'same', web: 'The card at the end of the conversation, or Y; /approve [id]' },
  { tui: '/deny', slash: 'deny', status: 'same', web: 'The card at the end of the conversation, or N; /deny [id]' },
  { tui: '/stop', slash: 'stop', status: 'same', web: 'Session menu → Stop (the page stays open)' },
  { tui: '/quit', status: 'na', web: 'Close the tab; the session is saved as it runs (guests: Sign out)' },
  { tui: '/help', slash: 'help', status: 'same', web: 'Help and shortcuts (commands and both keyboards)' },
]

export interface KeyParity {
  /** The terminal's key action (`type` in src/tui/keymap.ts). */
  action: string
  status: ParityStatus
  /** Plain-words description of the browser equivalent. */
  web: string
}

export const KEY_PARITY: KeyParity[] = [
  { action: 'quit', status: 'na', web: 'Not needed: the host keeps running; close the tab' },
  { action: 'overlay-input', status: 'same', web: 'Dialogs and menus own the keyboard while open' },
  { action: 'close-overlay', status: 'same', web: 'Esc closes a dialog or menu' },
  { action: 'open-palette', status: 'same', web: 'Ctrl K' },
  { action: 'open-help', status: 'adapted', web: '/help, or the menu of the account' },
  { action: 'open-settings', status: 'same', web: 'Ctrl O' },
  { action: 'open-home', status: 'adapted', web: 'Ctrl Shift O (the browser keeps Ctrl N)' },
  { action: 'close-home', status: 'same', web: 'Close the tab, or open a session' },
  { action: 'home-move', status: 'same', web: 'Tab and arrow keys through the recent list' },
  { action: 'arm-interrupt', status: 'same', web: 'Esc once in the message box while an agent runs' },
  { action: 'interrupt', status: 'same', web: 'Esc a second time pauses it' },
  { action: 'toggle-sidebar', status: 'adapted', web: 'Ctrl B hides the sidebar; Ctrl . the work beside the conversation' },
  { action: 'close-tab', status: 'adapted', web: 'Alt W (the browser keeps Ctrl W)' },
  { action: 'switch-tab', status: 'same', web: 'Alt ← / Alt →; Alt Shift ← / → moves a tab' },
  { action: 'scroll', status: 'same', web: 'Page Up / Page Down in the conversation' },
  { action: 'scroll-line', status: 'same', web: 'Arrow keys and the wheel' },
  { action: 'complete', status: 'same', web: 'The / and @ menus in the message box (Tab or Enter picks)' },
  { action: 'click', status: 'same', web: 'Click (the browser is mouse-first)' },
  { action: 'wheel', status: 'same', web: 'Mouse wheel and touch scrolling' },
  { action: 'scroll-latest', status: 'same', web: 'Ctrl G, or the "New messages" button' },
  { action: 'toggle-mode', status: 'adapted', web: 'Alt M (Tab stays for moving focus)' },
  { action: 'toggle-kind', status: 'adapted', web: 'The Kind menu on the start screen' },
  { action: 'submit', status: 'same', web: 'Enter' },
  { action: 'newline', status: 'same', web: 'Shift Enter or Ctrl J' },
  { action: 'delete-back', status: 'same', web: 'Backspace (native text field)' },
  { action: 'text', status: 'same', web: 'Typing and pasting (native text field)' },
  { action: 'none', status: 'same', web: 'No effect' },
]

export interface ScreenParity {
  /** A terminal screen or one of its keys. */
  tui: string
  status: ParityStatus
  web: string
}

/** Keys inside the terminal's full-screen forms (providers, MCP, sessions) and where each lives in the browser. */
export const SCREEN_PARITY: ScreenParity[] = [
  { tui: 'Providers: Enter use · k key · d remove', status: 'same', web: 'Settings → Models: Use, key field, remove provider' },
  { tui: 'Models: t test · a test all · r refresh', status: 'same', web: 'Test, Test all, Fetch models' },
  { tui: 'Models: c context · h thinking', status: 'same', web: 'Context dialog, Thinking menu on each model' },
  { tui: 'Models: n add · x remove', status: 'same', web: 'Add a model field, Remove' },
  { tui: 'Models: / filter', status: 'same', web: 'Filter field above the model list (more than six models)' },
  { tui: 'MCP: Enter add · t on/off · r reconnect · d remove', status: 'same', web: 'Settings → Tools: Add, switch, Reconnect, Remove' },
  { tui: 'Changes (/diff): ↑↓ file · Space scroll', status: 'same', web: 'The Changes tab: the files on the left, the lines on the right' },
  { tui: 'Cost (/cost): l change the limit', status: 'same', web: 'Settings → Cost and limits' },
  { tui: 'Sessions overlay: type to filter · Tab scope · Enter open', status: 'same', web: 'Search (Ctrl K) · the folder menu in the sidebar · Enter opens the first match' },
  { tui: 'Settings: theme, mode, verify command, cheap model, budgets, context, skills', status: 'same', web: 'Settings → How it works, Models, Skills, Appearance' },
  { tui: 'Start screen: recent sessions, Ctrl N tabs', status: 'same', web: 'Home page, the sidebar, and session tabs when switched on in Appearance' },
]
