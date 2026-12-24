import { browserOn } from '../server/features.js'
import { MAX_SWARM_PARALLEL, MAX_SWARM_TASKS } from '../core/swarm.js'
import React, { useMemo } from 'react'
import { Box, Text, useInput, useStdout } from 'ink'
import type { VaraConfig, SidebarSections } from '../config/config.js'
import { THEMES } from './theme.js'
import { parseTokens, useSync, windowStart } from './providers.js'
import { money, monthChart } from './cost-view.js'
import { Keys, truncate } from './entries.js'
import { glyph, theme } from './theme.js'
import { PRESETS, presetOf, rulesOf, withRules, type Kind as PermKind, type Rule } from '../security/kinds.js'
import { sharedMeter, monthReport } from '../core/usage-meter.js'
import { VERSION } from '../version.js'

export interface SkillRow {
  name: string
  description: string
  source: string
  enabled: boolean
}

type Kind = 'toggle' | 'choice' | 'number' | 'text' | 'action'

export interface SettingItem {
  id: string
  group: string
  label: string
  help: string
  kind: Kind
  /** Current value as displayed. */
  show(c: VaraConfig): string
  options?: string[]
  /** toggle/choice: next value. */
  cycle?(c: VaraConfig, dir: 1 | -1): VaraConfig
  /** number/text: parse typed text → new config, or an error string. */
  commit?(c: VaraConfig, text: string): VaraConfig | string
  /** Prefill for number/text editing. */
  edit?(c: VaraConfig): string
}

const onOff = (v: boolean) => (v ? 'on' : 'off')
const minutes = (ms: number) => String(Math.round(ms / 60_000))

function toggle(id: string, group: string, label: string, help: string, get: (c: VaraConfig) => boolean, set: (c: VaraConfig, v: boolean) => VaraConfig): SettingItem {
  return { id, group, label, help, kind: 'toggle', show: (c) => onOff(get(c)), cycle: (c) => set(c, !get(c)) }
}

function posInt(text: string, min = 1): number | undefined {
  const n = Number(text.trim())
  return Number.isInteger(n) && n >= min ? n : undefined
}
/** A work budget: a whole number, or 0 (also "off" / "none") for no limit. */
const budgetInt = (text: string): number | undefined => (/^(off|none|no limit|∞)$/i.test(text.trim()) ? 0 : posInt(text, 0))
const limitText = (n: number): string => (n > 0 ? String(n) : 'no limit')

/** The same eight questions as Settings → Permissions in the browser. */
const KIND_ROWS: Array<[PermKind, string, string]> = [
  ['files', 'Change files in the project', 'Every change can be undone. A command can still write files.'],
  ['commands', 'Run ordinary commands', 'Tests, builds, linters.'],
  ['risky', 'Run commands that can lose work', 'git reset --hard, rm -r, administrator rights.'],
  ['install', 'Install packages', 'Known malicious packages are always refused, whatever you choose here.'],
  ['send', 'Send data to another machine', 'Ask: once a session has read something from outside, such as a web page.'],
  ['publish', 'Push and publish', 'git push, npm publish, writing to GitHub.'],
  ['private', 'Open private files', 'Keys, .env files, anything outside the project.'],
  ['self', 'Change VARA itself', 'Settings, skills, memory, tools.'],
]

const SECTION_LABELS: Array<[keyof SidebarSections, string, string]> = [
  ['session', 'Session info', 'intent, mode, provider and model'],
  ['context', 'Context window', 'tokens used vs. the model window'],
  ['requirements', 'Requirements', 'what must be proven, and what already is'],
  ['files', 'Changed files', 'files the agent created, edited or deleted'],
  ['cost', 'Cost', 'spend and token counts'],
  ['budget', 'Budget & proof', 'turns, model calls, evidence, tool calls'],
  ['skills', 'Skills', 'skills available to the agent'],
  ['agents', 'Agents (sub-agents)', 'who works on what when the agent delegates; /agents opens the full view'],
]

/** A whole-number swarm limit, clamped to the built-in ceiling (limits can only be lowered). */
function swarmNumber(id: string, label: string, help: string, max: number | null, get: (c: VaraConfig) => number, set: (c: VaraConfig, n: number) => VaraConfig): SettingItem {
  return {
    id,
    group: 'Agents',
    label,
    help,
    kind: 'number',
    show: (c) => String(get(c)),
    edit: (c) => String(get(c)),
    commit: (c, t) => {
      const n = posInt(t)
      if (n === undefined) return 'Enter a whole number ≥ 1.'
      if (max !== null && n > max) return `At most ${max}.`
      return set(c, n)
    },
  }
}

/** Every setting, in display order. Pure data: the screen below just renders it. */
export function settingItems(skills: SkillRow[]): SettingItem[] {
  const items: SettingItem[] = [
    {
      id: 'theme',
      group: 'Appearance',
      label: 'Theme',
      help: 'Applies instantly. ←/→ to preview.',
      kind: 'choice',
      options: THEMES.map((t) => t.name),
      show: (c) => THEMES.find((t) => t.name === c.ui.theme)?.label ?? c.ui.theme,
      cycle: (c, dir) => {
        const i = Math.max(0, THEMES.findIndex((t) => t.name === c.ui.theme))
        return { ...c, ui: { ...c.ui, theme: THEMES[(i + dir + THEMES.length) % THEMES.length]!.name } }
      },
    },
    toggle('fullscreen', 'Appearance', 'Full-screen mode', 'Own screen buffer: a stable frame, no ghost frames in the scrollback. Restart to apply.', (c) => c.ui.fullscreen, (c, v) => ({ ...c, ui: { ...c.ui, fullscreen: v } })),
    toggle('mouse', 'Appearance', 'Mouse wheel scrolling', 'Scroll the transcript with the wheel (hold Shift to select text). Restart to apply.', (c) => c.ui.mouse, (c, v) => ({ ...c, ui: { ...c.ui, mouse: v } })),
    toggle('showThinking', 'Appearance', 'Show model reasoning', 'A dim live line while the model thinks (when the provider streams it).', (c) => c.ui.showThinking, (c, v) => ({ ...c, ui: { ...c.ui, showThinking: v } })),
    toggle('toolDetails', 'Appearance', 'Tool call details', 'Show arguments / first output line after each tool name.', (c) => c.ui.toolDetails, (c, v) => ({ ...c, ui: { ...c.ui, toolDetails: v } })),
    toggle('sidebar', 'Side panel', 'Show side panel', 'Ctrl+B toggles it for the current run. Needs a wide terminal (100+ columns).', (c) => c.ui.sidebar, (c, v) => ({ ...c, ui: { ...c.ui, sidebar: v } })),
  ]
  for (const [key, label, help] of SECTION_LABELS) {
    items.push(toggle(`section-${key}`, 'Side panel', `  ${label}`, help, (c) => c.ui.sections[key], (c, v) => ({ ...c, ui: { ...c.ui, sections: { ...c.ui.sections, [key]: v } } })))
  }
  items.push(
    toggle('autoIntent', 'Agent', 'Understand each message', 'Chat → answer, question → read-only, task/goal → full work. Off: every message runs as the chosen kind.', (c) => c.agent.autoIntent, (c, v) => ({ ...c, agent: { ...c.agent, autoIntent: v } })),
    {
      id: 'defaultMode',
      group: 'Agent',
      label: 'Start in',
      help: 'PLAN reads only; BUILD can change files and run commands.',
      kind: 'choice',
      options: ['plan', 'build'],
      show: (c) => c.agent.defaultMode.replace(/^./, (x) => x.toUpperCase()),
      cycle: (c) => ({ ...c, agent: { ...c.agent, defaultMode: c.agent.defaultMode === 'build' ? 'plan' : 'build' } }),
    },
    {
      id: 'verify',
      group: 'Agent',
      label: 'Check after every task',
      help: 'Run before a task may complete, e.g. "npm test". Empty = none.',
      kind: 'text',
      show: (c) => c.defaultVerifyCommand || '(none)',
      edit: (c) => c.defaultVerifyCommand,
      commit: (c, t) => ({ ...c, defaultVerifyCommand: t.trim() }),
    },
    {
      id: 'cheapModel',
      group: 'Agent',
      label: 'Model for small jobs',
      help: 'Used for chat, questions and sub-agents (same provider). Big saving: empty = always the session model.',
      kind: 'text',
      show: (c) => c.agent.cheapModel || '(none — use the session model)',
      edit: (c) => c.agent.cheapModel,
      commit: (c, t) => ({ ...c, agent: { ...c.agent, cheapModel: t.trim() } }),
    },
    swarmNumber('swarmTasks', 'Agents in one team', `How many one run may start (1-${MAX_SWARM_TASKS}). Usually 4; more agents spend more at once.`, MAX_SWARM_TASKS, (c) => c.swarm.maxTasks, (c, n) => ({ ...c, swarm: { ...c.swarm, maxTasks: n } })),
    swarmNumber('swarmParallel', 'Working at the same time', `How many work together (1-${MAX_SWARM_PARALLEL}). 1 = one after another.`, MAX_SWARM_PARALLEL, (c) => c.swarm.maxParallel, (c, n) => ({ ...c, swarm: { ...c.swarm, maxParallel: n } })),
    swarmNumber('swarmCalls', 'Turns they share', 'Model calls one swarm may spend in total; no new sub-agent starts after it.', null, (c) => c.swarm.maxModelCalls, (c, n) => ({ ...c, swarm: { ...c.swarm, maxModelCalls: n } })),
    {
      id: 'swarmCost',
      group: 'Agents',
      label: 'What they may spend together',
      help: 'Stop starting sub-agents once the KNOWN cost reaches this. Empty = no cap. Unknown cost is never counted as zero.',
      kind: 'number',
      show: (c) => (c.swarm.maxCostUsd === null ? 'no cap' : `$${c.swarm.maxCostUsd}`),
      edit: (c) => (c.swarm.maxCostUsd === null ? '' : String(c.swarm.maxCostUsd)),
      commit: (c, t) => {
        if (!t.trim()) return { ...c, swarm: { ...c.swarm, maxCostUsd: null } }
        const n = Number(t.trim().replace(/^\$/, ''))
        return Number.isFinite(n) && n > 0 ? { ...c, swarm: { ...c.swarm, maxCostUsd: n } } : 'Enter an amount in USD like 0.50, or leave empty for no cap.'
      },
    },
    {
      id: 'updateChannel',
      group: 'Agent',
      label: 'Which updates',
      help: 'Stable: tested releases, about once a week. Beta: every development build as soon as it is out (changes often, may break). Applies to the notice and to: vara update.',
      kind: 'choice',
      options: ['stable', 'beta'],
      show: (c) => (c.updates.channel === 'beta' ? 'Beta' : 'Stable'),
      cycle: (c) => ({ ...c, updates: { ...c.updates, channel: c.updates.channel === 'beta' ? 'stable' : 'beta' } }),
    },
    toggle('updates', 'Agent', 'Check for updates', 'VARA keeps asking GitHub if a newer release exists (nothing else is sent) and tells you here. Update with: vara update.', (c) => c.updates.check, (c, v) => ({ ...c, updates: { ...c.updates, check: v } })),
    {
      id: 'updateInterval',
      group: 'Agent',
      label: 'Look for updates every',
      help: 'How often VARA looks for a newer release while it runs. The phone app has its own interval (Settings → Updates there), where a found update can also download itself.',
      kind: 'choice',
      options: ['5', '15', '30', '60', '180', '360', '720', '1440'],
      show: (c) => ({ 5: 'Every 5 min', 15: 'Every 15 min', 30: 'Every 30 min', 60: 'Every hour', 180: 'Every 3 hours', 360: 'Every 6 hours', 720: 'Every 12 hours', 1440: 'Once a day' } as Record<number, string>)[c.updates.intervalMinutes] ?? `Every ${c.updates.intervalMinutes} min`,
      cycle: (c, dir) => {
        const choices = [5, 15, 30, 60, 180, 360, 720, 1440]
        const at = choices.indexOf(c.updates.intervalMinutes)
        const next = choices[((at < 0 ? 3 : at) + dir + choices.length) % choices.length]!
        return { ...c, updates: { ...c.updates, intervalMinutes: next } }
      },
    },
    toggle('webSearch', 'Agent', 'Web search', 'Let the agent search the live internet (from this computer, no paid API needed). Results are untrusted text. Providers and optional Brave/Tavily/Serper keys: docs/WEB-SEARCH.md.', (c) => c.agent.webSearch.enabled, (c, v) => ({ ...c, agent: { ...c.agent, webSearch: { ...c.agent.webSearch, enabled: v } } })),
    toggle('webFetch', 'Agent', 'Read web pages', 'Let the agent read one web page as plain text. Private and local addresses are always refused.', (c) => c.agent.webSearch.fetch, (c, v) => ({ ...c, agent: { ...c.agent, webSearch: { ...c.agent.webSearch, fetch: v } } })),
    toggle('browser', 'Agent', 'Use a browser', 'A browser of VARA\'s own for the agent, with its own sign-ins. Each new site asks; passwords are yours to type.', (c) => browserOn(c.agent), (c, v) => ({ ...c, agent: { ...c.agent, browser: v, browserSet: true } })),
    toggle('desktop', 'Agent', 'Use the mouse and keyboard', 'Let the agent see the screen and use the mouse and keyboard (asks once per session; never in password or bank windows). Use only on a machine you can watch.', (c) => c.agent.desktop, (c, v) => ({ ...c, agent: { ...c.agent, desktop: v } })),
    {
      id: 'approvalTimeoutMin',
      group: 'Agent',
      label: 'An approval waits',
      help: 'How long a request to approve something waits for an answer (here, the browser, the phone or a gateway) before it is declined on its own. The agent never waits forever unless you choose "as long as the run".',
      kind: 'choice',
      options: ['5', '15', '60', '0'],
      show: (c) => (c.agent.approvalTimeoutMin === 0 ? 'As long as the run' : c.agent.approvalTimeoutMin === 60 ? '1 hour' : `${c.agent.approvalTimeoutMin} min`),
      cycle: (c) => ({ ...c, agent: { ...c.agent, approvalTimeoutMin: ({ 5: 15, 15: 60, 60: 0, 0: 5 } as Record<number, number>)[c.agent.approvalTimeoutMin] ?? 15 } }),
    },
    {
      id: 'otherChats',
      group: 'Agent',
      label: 'Other chats',
      help: "Whether a chat's agent may read other chats and leave notes for them (you approve each note). Off: never — reading another chat costs tokens. Workspace: chats in the same workspace. All: every chat on this machine. A guest's chat never reaches others, and nothing is shared into a guest's chat.",
      kind: 'choice',
      options: ['off', 'workspace', 'all'],
      show: (c) => ({ off: 'off', workspace: 'this folder', all: 'every folder' })[c.agent.otherChats],
      cycle: (c) => ({ ...c, agent: { ...c.agent, otherChats: ({ off: 'workspace', workspace: 'all', all: 'off' } as const)[c.agent.otherChats] } }),
    },
    {
      id: 'taskTurns',
      group: 'Budgets',
      label: 'A task, turns',
      help: 'A task pauses after this many turns in one run. 0 = no limit.',
      kind: 'number',
      show: (c) => limitText(c.budgets.task.maxTurns),
      edit: (c) => String(c.budgets.task.maxTurns),
      commit: (c, t) => {
        const n = budgetInt(t)
        return n === undefined ? 'Enter a whole number, 0 for no limit.' : { ...c, budgets: { ...c.budgets, task: { ...c.budgets.task, maxTurns: n } } }
      },
    },
    {
      id: 'taskMinutes',
      group: 'Budgets',
      label: 'A task, minutes',
      help: 'Wall-clock limit for one run of a task. 0 = no limit.',
      kind: 'number',
      show: (c) => (c.budgets.task.maxDurationMs > 0 ? `${minutes(c.budgets.task.maxDurationMs)} min` : 'no limit'),
      edit: (c) => minutes(c.budgets.task.maxDurationMs),
      commit: (c, t) => {
        const n = budgetInt(t)
        return n === undefined ? 'Enter a whole number of minutes, 0 for no limit.' : { ...c, budgets: { ...c.budgets, task: { ...c.budgets.task, maxDurationMs: n * 60_000 } } }
      },
    },
    {
      id: 'taskCalls',
      group: 'Budgets',
      label: 'A task, model calls',
      help: 'Hard cap on requests to the model in one run. 0 = no limit.',
      kind: 'number',
      show: (c) => limitText(c.budgets.task.maxModelCalls),
      edit: (c) => String(c.budgets.task.maxModelCalls),
      commit: (c, t) => {
        const n = budgetInt(t)
        return n === undefined ? 'Enter a whole number, 0 for no limit.' : { ...c, budgets: { ...c.budgets, task: { ...c.budgets.task, maxModelCalls: n } } }
      },
    },
    {
      id: 'goalTurns',
      group: 'Budgets',
      label: 'A goal, turns',
      help: 'A goal pauses after this many cycles in one run. 0 = no limit.',
      kind: 'number',
      show: (c) => limitText(c.budgets.goal.maxTurns),
      edit: (c) => String(c.budgets.goal.maxTurns),
      commit: (c, t) => {
        const n = budgetInt(t)
        return n === undefined ? 'Enter a whole number, 0 for no limit.' : { ...c, budgets: { ...c.budgets, goal: { ...c.budgets.goal, maxTurns: n } } }
      },
    },
    {
      id: 'goalMinutes',
      group: 'Budgets',
      label: 'A goal, minutes',
      help: 'Wall-clock limit for one goal run. 0 = no limit.',
      kind: 'number',
      show: (c) => (c.budgets.goal.maxDurationMs > 0 ? `${minutes(c.budgets.goal.maxDurationMs)} min` : 'no limit'),
      edit: (c) => minutes(c.budgets.goal.maxDurationMs),
      commit: (c, t) => {
        const n = budgetInt(t)
        return n === undefined ? 'Enter a whole number of minutes, 0 for no limit.' : { ...c, budgets: { ...c.budgets, goal: { ...c.budgets.goal, maxDurationMs: n * 60_000 } } }
      },
    },
    {
      id: 'ctxWindow',
      group: 'Context',
      label: 'How much a conversation holds',
      help: 'Forces a window for EVERY model (e.g. 128k). Empty = automatic per model (set per model in /models).',
      kind: 'number',
      show: (c) => (c.context.windowTokens ? `${c.context.windowTokens.toLocaleString()} tok` : 'automatic'),
      edit: (c) => (c.context.windowTokens ? String(c.context.windowTokens) : ''),
      commit: (c, t) => {
        const v = parseTokens(t)
        if (v === undefined) return 'Use a number like 128000, 128k or 1m — empty resets to automatic.'
        const { windowTokens: _drop, ...rest } = c.context
        return { ...c, context: v === null ? rest : { ...rest, windowTokens: v } }
      },
    },
    {
      id: 'ctxOutput',
      group: 'Context',
      label: 'Kept free for the answer',
      help: 'Tokens kept free for the model’s answer (clamped to ¼ of small windows).',
      kind: 'number',
      show: (c) => `${c.context.maxOutputTokens.toLocaleString()} tok`,
      edit: (c) => String(c.context.maxOutputTokens),
      commit: (c, t) => {
        const v = parseTokens(t)
        return v === undefined || v === null ? 'Use a number like 4096 or 8k.' : { ...c, context: { ...c.context, maxOutputTokens: v } }
      },
    },
  )
  for (const [k, label, help] of KIND_ROWS) {
    const order: Rule[] = k === 'self' ? ['ask', 'never'] : ['allow', 'ask', 'never']
    items.push({
      id: `perm-${k}`,
      group: 'Permissions',
      label,
      help,
      kind: 'choice',
      options: order,
      show: (c) => rulesOf(c)[k],
      cycle: (c, dir) => withRules(c, { [k]: order[(order.indexOf(rulesOf(c)[k]) + dir + order.length) % order.length]! }),
    })
  }
  items.push(
    toggle('memory', 'Memory', 'Use memory', 'Short notes kept between sessions. Off means nothing is added to requests.', (c) => c.memory.enabled, (c, v) => ({ ...c, memory: { ...c.memory, enabled: v } })),
    {
      id: 'memoryWrites',
      group: 'Memory',
      label: 'When VARA wants to save a note',
      help: 'You see the exact words first. Edit the notes themselves with /memory.',
      kind: 'choice',
      options: ['ask', 'auto', 'off'],
      show: (c) => ({ ask: 'ask me', auto: 'save', off: 'never' })[c.memory.agentWrites],
      cycle: (c) => ({ ...c, memory: { ...c.memory, agentWrites: ({ ask: 'auto', auto: 'off', off: 'ask' } as const)[c.memory.agentWrites] } }),
    },
    {
      id: 'limitUsd',
      group: 'Cost',
      label: 'Limit',
      help: 'Dollars each month, over all sessions. Empty = no limit. Other units and periods: /limit.',
      kind: 'number',
      show: (c) => (c.limits.unit === 'none' ? 'no limit' : c.limits.unit === 'usd' ? `$${c.limits.amount.toFixed(2)} each ${c.limits.window.kind === 'rolling' ? `${c.limits.window.hours} hours` : c.limits.window.kind}` : `${c.limits.amount} ${c.limits.unit}`),
      edit: (c) => (c.limits.unit === 'usd' ? String(c.limits.amount) : ''),
      commit: (c, t) => {
        if (!t.trim()) return { ...c, limits: { ...c.limits, unit: 'none' } }
        const n = Number(t.trim().replace(/^\$/, ''))
        return Number.isFinite(n) && n > 0 ? { ...c, limits: { ...c.limits, unit: 'usd', amount: n, window: c.limits.unit === 'usd' ? c.limits.window : { ...c.limits.window, kind: 'month' } } } : 'Enter an amount in dollars like 20, or leave it empty for no limit.'
      },
    },
    toggle('limitStop', 'Cost', 'Stop at the limit', 'VARA pauses and asks before going over.', (c) => c.limits.stop, (c, v) => ({ ...c, limits: { ...c.limits, stop: v } })),
    toggle('limitEco', 'Cost', 'Slow down near the limit', 'Close to the limit, simple turns use the cheap model.', (c) => c.limits.autoEco, (c, v) => ({ ...c, limits: { ...c.limits, autoEco: v } })),
    toggle('schedule', 'Schedule', 'Run scheduled work', 'Only while VARA is running on this computer. Add work in the browser (Settings, Schedule) or with: vara schedule add', (c) => c.schedule.enabled, (c, v) => ({ ...c, schedule: { ...c.schedule, enabled: v } })),
  )
  for (const s of skills) {
    items.push({
      id: `skill-${s.name}`,
      group: 'Skills',
      label: s.name,
      help: `${s.description} (${s.source})`,
      kind: 'toggle',
      show: (c) => onOff(!c.skills.disabled.includes(s.name)),
      cycle: (c) => {
        const off = c.skills.disabled.includes(s.name)
        return { ...c, skills: { ...c.skills, disabled: off ? c.skills.disabled.filter((n) => n !== s.name) : [...c.skills.disabled, s.name] } }
      },
    })
  }
  items.push(
    { id: 'providers', group: 'Models', label: 'Providers and models', help: 'Add providers, fetch and test models, edit context windows, set thinking levels.', kind: 'action', show: () => 'open' },
    { id: 'mcp', group: 'Tools', label: 'Connected tools', help: 'Connect external tool servers (filesystem, GitHub, browser, docs…).', kind: 'action', show: (c) => `${Object.keys(c.mcp.servers).length} configured` },
  )
  return items
}

/** The thirteen pages, in the four groups every VARA screen uses. */
export type Page = 'Models' | 'Permissions' | 'How it works' | 'Memory' | 'Skills' | 'Tools' | 'Messaging apps' | 'Devices' | 'Team' | 'Cost and limits' | 'Schedule' | 'Appearance' | 'About'
export const PAGES: Array<{ group: string; pages: Page[] }> = [
  { group: 'Agent', pages: ['Models', 'Permissions', 'How it works', 'Memory', 'Skills'] },
  { group: 'Connections', pages: ['Tools', 'Messaging apps', 'Devices', 'Team'] },
  { group: 'Usage', pages: ['Cost and limits', 'Schedule'] },
  { group: 'This computer', pages: ['Appearance', 'About'] },
]
const ALL_PAGES = PAGES.flatMap((g) => g.pages)
const ABOUT: Record<Page, string> = {
  Models: 'Keys are encrypted on this computer and never shown again.',
  Permissions: 'What VARA may do in your projects without asking.',
  'How it works': 'What VARA does when you send a message, and when it stops.',
  Memory: 'Short notes VARA keeps between sessions.',
  Skills: 'Written instructions VARA follows for a kind of work.',
  Tools: 'Services and programs VARA can use while it works.',
  'Messaging apps': 'Talk to VARA from an app you already use.',
  Devices: 'Phones and browsers that can reach this computer.',
  Team: 'People you invited to this computer.',
  'Cost and limits': 'What your work costs, from the providers’ own prices.',
  Schedule: 'Work that starts on its own on this computer.',
  Appearance: 'How VARA looks in this terminal.',
  About: `VARA ${VERSION}, and how it finds updates.`,
}
/** Where a page has nothing to switch here: what to type instead. */
const ELSEWHERE: Partial<Record<Page, string[]>> = {
  'Messaging apps': ['Set one up with  vara gateway setup telegram', 'or in the browser:  vara ui, then Settings, Messaging apps.'],
  Devices: ['Pair a phone with  vara devices pair', 'or in the browser:  vara ui, then Settings, Devices.'],
  Team: ['Invites need the browser:  vara ui, then Settings, Team.'],
}

const PAGE_OF: Record<string, Page> = { Appearance: 'Appearance', 'Side panel': 'Appearance', Agent: 'How it works', Agents: 'How it works', Budgets: 'How it works', Context: 'How it works', Permissions: 'Permissions', Memory: 'Memory', Cost: 'Cost and limits', Schedule: 'Schedule', Skills: 'Skills', Models: 'Models', Tools: 'Tools' }
const UPDATE_IDS = new Set(['updateChannel', 'updates', 'updateInterval'])
const REACH_IDS = new Set(['webSearch', 'webFetch', 'browser', 'desktop', 'otherChats'])
export function pageOf(i: SettingItem): Page {
  if (UPDATE_IDS.has(i.id)) return 'About'
  if (i.id === 'cheapModel') return 'Models'
  return PAGE_OF[i.group] ?? 'How it works'
}
function sectionOf(i: SettingItem): string {
  if (REACH_IDS.has(i.id)) return 'What it can reach'
  return ({ 'Side panel': 'Side panel', Agents: 'Working in teams', Budgets: 'When to pause', Context: 'Room for the model' } as Record<string, string>)[i.group] ?? ''
}

/** Rows of one section together, sections in the order they first appear; the rows without one come first. */
function bySection(items: SettingItem[]): SettingItem[] {
  const names = [...new Set(items.map(sectionOf))].sort((a, b) => Number(!!a) - Number(!!b))
  return names.flatMap((n) => items.filter((i) => sectionOf(i) === n))
}

/** The month in a few lines, for the top of Cost and limits. */
function monthLines(c: VaraConfig, width: number): string[] {
  const m = monthReport(sharedMeter().all())
  const usd = money
  const chart = monthChart(m.days, 4).map((l) => (width > 70 ? [...l].join(' ') : l))
  const cap = c.limits.unit === 'usd' && c.limits.window.kind === 'month' && c.limits.amount > 0 ? ` of ${usd(c.limits.amount)}` : ''
  return [`This month  ${usd(m.spent)}${cap}     Today  ${usd(m.today)}${m.saved !== null ? `     Saved  ${usd(m.saved)}, an estimate` : ''}`, m.forecast !== null ? `On this pace the month ends near ${usd(m.forecast)}.` : 'A forecast needs a few days of work.', ...chart, ...m.models.slice(0, 3).map((x) => `${x.model.padEnd(28)}${`${x.turns} turns`.padStart(12)}${(x.usd === 0 ? 'free' : usd(x.usd)).padStart(14)}`)]
}

/**
 * /settings: the pages down the side, one page beside them. Tab goes from one to the other; ↑/↓ move, ←/→ change,
 * Enter edits, letters search every page. Changes are saved the moment they are made.
 */
export function SettingsScreen({ config, skills, maxRows = 14, initialPage = 'How it works', onChange, onAction, onClose }: {
  config: VaraConfig
  skills: SkillRow[]
  maxRows?: number
  initialPage?: Page
  onChange: (config: VaraConfig) => void
  onAction: (id: string) => void
  onClose: () => void
}): React.ReactElement {
  const all = useMemo(() => settingItems(skills), [skills])
  const [cfg, setCfg, cfgR] = useSync(config)
  const [page, setPage, pageR] = useSync<Page>(initialPage)
  const [side, setSide, sideR] = useSync<'pages' | 'list'>('list')
  const [idx, setIdx, idxR] = useSync(0)
  const [query, setQuery, queryR] = useSync('')
  const [editing, setEditing, editR] = useSync<string | null>(null)
  const [error, setError] = useSync<string | null>(null)
  const { stdout } = useStdout()
  const width = Math.max(40, (stdout?.columns ?? 100) - 4)
  const narrow = width < 76
  const right = narrow ? width : width - 24

  const itemsOf = (p: Page, q: string): SettingItem[] => {
    const words = q.trim().toLowerCase()
    return words ? all.filter((i) => `${i.label} ${pageOf(i)} ${i.help}`.toLowerCase().includes(words)) : bySection(all.filter((i) => pageOf(i) === p))
  }
  const apply = (next: VaraConfig): void => {
    setCfg(next)
    onChange(next)
  }

  useInput((raw, key) => {
    const list = itemsOf(pageR.current, queryR.current)
    const i = Math.min(idxR.current, Math.max(0, list.length - 1))
    const item = list[i]
    const ed = editR.current
    if (ed !== null && item) {
      if (key.escape) return setEditing(null), setError(null)
      if (key.return) {
        const res = item.commit?.(cfgR.current, ed)
        if (typeof res === 'string') return setError(res)
        if (res) apply(res)
        setEditing(null)
        return setError(null)
      }
      if (key.backspace || key.delete) return setEditing((e) => (e ?? '').slice(0, -1))
      if (raw && !key.ctrl && !key.meta && raw >= ' ') setEditing((e) => (e ?? '') + raw.replace(/[\r\n]/g, ''))
      return
    }
    if (key.escape) return queryR.current ? (setQuery(''), setIdx(0)) : onClose()
    if (key.tab) return setSide(sideR.current === 'pages' ? 'list' : 'pages')
    if (sideR.current === 'pages' && !queryR.current) {
      const at = ALL_PAGES.indexOf(pageR.current)
      if (key.upArrow || key.downArrow) return setPage(ALL_PAGES[Math.max(0, Math.min(ALL_PAGES.length - 1, at + (key.upArrow ? -1 : 1)))]!), setIdx(0)
      if (key.return || key.rightArrow) return setSide('list')
    }
    if (key.upArrow) return setIdx(Math.max(0, i - 1))
    if (key.downArrow) return setIdx(Math.min(list.length - 1, i + 1))
    if (key.pageUp) return setIdx(Math.max(0, i - maxRows))
    if (key.pageDown) return setIdx(Math.min(list.length - 1, i + maxRows))
    // 1 2 3 on the permissions page are its three presets.
    if (pageR.current === 'Permissions' && !queryR.current && /^[123]$/.test(raw)) return apply(withRules(cfgR.current, PRESETS[(['careful', 'balanced', 'handsoff'] as const)[Number(raw) - 1]!]))
    if (key.backspace || key.delete) return setQuery((q) => q.slice(0, -1)), setIdx(0)
    if (item && (key.leftArrow || key.rightArrow || key.return || (raw === ' ' && !queryR.current))) {
      if (item.kind === 'toggle' || item.kind === 'choice') return apply(item.cycle!(cfgR.current, key.leftArrow ? -1 : 1))
      if (item.kind === 'action') return onAction(item.id)
      if (key.return || raw === ' ') return setError(null), setEditing(item.edit?.(cfgR.current) ?? '')
      return
    }
    if (raw && !key.ctrl && !key.meta && raw >= ' ') setQuery((q) => q + raw), setSide('list'), setIdx(0)
  })

  const items = itemsOf(page, query)
  const sel = Math.min(idx, Math.max(0, items.length - 1))
  const current = items[sel]
  type Row = { head: string } | { item: SettingItem; i: number }
  const rows: Row[] = []
  let last = ''
  items.forEach((item, i) => {
    const s = query ? pageOf(item) : sectionOf(item)
    if (s !== last) rows.push(...(i ? [{ head: '' }] : []), { head: s })
    last = s
    rows.push({ item, i })
  })
  const lead = page === 'Cost and limits' && !query ? monthLines(cfg, right) : []
  const room = Math.max(3, maxRows - lead.length - (page === 'Permissions' && !query ? 2 : 0))
  const start = windowStart(Math.max(0, rows.findIndex((r) => 'item' in r && r.i === sel)), room, rows.length)
  const label = Math.min(38, Math.max(16, ...items.map((i) => i.label.trim().length)) + 2)
  const nav: Array<{ text: string; page?: Page }> = PAGES.flatMap((g, i) => [...(i && maxRows > 16 ? [{ text: '' }] : []), { text: g.group }, ...g.pages.map((p) => ({ text: `  ${p}`, page: p }))])
  const navAt = nav.findIndex((n) => n.page === page)
  const navRows = Math.max(maxRows + 2, 6)
  const navStart = windowStart(Math.max(0, navAt), navRows, nav.length)
  const preset = presetOf(rulesOf(cfg))

  return (
    <Box flexDirection="column" flexGrow={1}>
      <Box justifyContent="space-between">
        <Text bold>Settings</Text>
        <Text color={query ? undefined : theme.muted}>{query ? `find: ${query}` : 'type to find a setting'}</Text>
      </Box>
      <Box marginTop={1} flexGrow={1}>
        {narrow ? null : (
          <Box flexDirection="column" width={22} flexShrink={0} borderStyle="single" borderColor={theme.border} borderTop={false} borderBottom={false} borderLeft={false}>
            {nav.slice(navStart, navStart + navRows).map((n, i) => (
              <Text key={i} color={n.page === page && !query ? theme.brand : n.page ? theme.soft : theme.muted} {...(n.page === page && !query ? { backgroundColor: theme.sel } : {})}>
                {n.text.padEnd(20)}
              </Text>
            ))}
          </Box>
        )}
        <Box flexDirection="column" flexGrow={1} paddingLeft={narrow ? 0 : 2}>
          <Text bold>{query ? 'Found' : page}{side === 'pages' ? <Text color={theme.muted}>   ↑↓ choose a page</Text> : null}</Text>
          <Text color={theme.muted} wrap="truncate-end">{query ? `${items.length} settings` : ABOUT[page]}</Text>
          {page === 'Permissions' && !query ? (
            <Box marginY={1}><Text>
              {(['careful', 'balanced', 'handsoff', 'custom'] as const).map((p, i) => (
                <Text key={p} color={preset === p ? theme.brand : theme.muted} bold={preset === p}>{preset === p ? '● ' : '  '}{p === 'custom' ? 'Custom' : `${i + 1} ${p === 'handsoff' ? 'Hands off' : p[0]!.toUpperCase() + p.slice(1)}`}    </Text>
              ))}
            </Text></Box>
          ) : <Text> </Text>}
          {lead.map((l, i) => <Text key={`l${i}`} wrap="truncate-end" color={i === 0 ? theme.brand : i < 2 ? theme.soft : i < 6 ? theme.muted : undefined}>{l || ' '}</Text>)}
          {rows.slice(start, start + room).map((r, n) => {
            if ('head' in r) return <Text key={`h${n}`} color={theme.muted}>{r.head || ' '}</Text>
            const at = r.i === sel && side === 'list'
            const v = r.item.show(cfg)
            const value = at && editing !== null ? `${editing}▏` : v
            const quiet = v === 'off' || v === 'never' || v.startsWith('(none') || v === 'no limit' || v === 'automatic'
            const color = pageOf(r.item) === 'Permissions' ? (v === 'ask' ? theme.warn : v === 'never' ? theme.err : undefined) : quiet ? theme.muted : undefined
            return (
              <Text key={r.item.id} wrap="truncate-end" {...(at ? { backgroundColor: theme.sel } : {})}>
                {truncate(r.item.label.trim(), label - 1).padEnd(label)}
                <Text color={color}>{truncate(value, Math.max(6, right - label - 3)).padStart(Math.max(6, right - label - 3))}</Text>
              </Text>
            )
          })}
          {!items.length && !query ? (ELSEWHERE[page] ?? ['Nothing to set here.']).map((l) => <Text key={l} color={theme.soft}>{l}</Text>) : null}
          {rows.length > room ? <Text color={theme.muted}>{sel + 1} of {items.length}</Text> : null}
        </Box>
      </Box>
      <Box marginTop={1} flexDirection="column">
        <Text bold>{current?.label.trim() ?? ' '}</Text>
        <Text color={error ? theme.err : theme.soft} wrap="truncate-end">{error ?? current?.help ?? ' '}</Text>
      </Box>
      <Box marginTop={1}>
        <Keys list={editing !== null ? [['Enter', 'save'], ['Esc', 'cancel']] : [['↑↓', 'move'], ['←→', 'change'], ['Enter', 'edit'], ['Tab', side === 'pages' ? 'settings' : 'pages'], ['Esc', query ? 'clear' : 'back']]} />
      </Box>
    </Box>
  )
}
