import type { VaraConfig } from '../config/config.js'
import { whereIs, type ClientInfo, type Place } from './surfaces.js'
import { browserOn } from '../server/features.js'

/**
 * What VARA can do, as a live map for the agent (`vara_system` topic "features"): each feature with what it is
 * for, whether it is on here, the agent's own tools for it, and where the person turns it on or changes it on the
 * screen they are using. Built from the configuration on every call, so it never goes stale like a prompt would.
 * Facts only: nothing here grants anything, and every change still goes through its tool's approval.
 */
export interface FeatureRow {
  feature: string
  what: string
  state: string
  agentTools: string[]
  change: string
}

const onOff = (b: boolean): string => (b ? 'on' : 'off')

export function featureMap(cfg: VaraConfig, client: ClientInfo | undefined, opts: { guest?: boolean } = {}): FeatureRow[] {
  const at = (p: Place): string => whereIs(p, client)
  const host = 'on the computer that runs VARA'
  const rows: FeatureRow[] = [
    {
      feature: 'memory',
      what: 'Short notes kept between turns and sessions, in three files: about the person (everywhere), about this project, and about this chat only. The agent saves a note only with approval (agentWrites "ask"); secrets are always refused.',
      state: opts.guest ? 'not available in a guest session' : cfg.memory.enabled ? `on (agent writes: ${cfg.memory.agentWrites}, ${cfg.memory.maxTokens} tokens in the prompt)` : 'off',
      agentTools: opts.guest || !cfg.memory.enabled ? [] : ['memory'],
      change: at('memory'),
    },
    {
      feature: 'skills',
      what: 'Reusable playbooks (SKILL.md). The person can call one by typing /name in the chat (web and app); the agent loads one with the skill tool. The agent can write, toggle and delete skills, each with approval, and propose new ones after long tasks.',
      state: `${cfg.skills.disabled.length} turned off; proposals ${onOff(cfg.skills.propose)}`,
      agentTools: ['skill', 'skill_write', 'skill_toggle', 'skill_delete', ...(cfg.skills.propose ? ['skill_propose'] : [])],
      change: at('skills'),
    },
    {
      feature: 'mcp',
      what: 'Extra tools from MCP servers (local commands or remote URLs, with a key or OAuth sign-in). Ready-made ones are connectors.',
      state: `${Object.keys(cfg.mcp.servers).length} server(s) set up`,
      agentTools: ['mcp_manage', 'connector_manage'],
      change: `${at('mcp')}; connectors: ${at('connectors')}`,
    },
    {
      feature: 'modes',
      what: 'How the agent works: plan / build and custom modes (own instructions and tool limits); permission modes ask / risky / auto / bypass decide which commands ask first.',
      state: `default ${cfg.agent.defaultMode}; ${Object.keys(cfg.modes).length} custom mode(s); commands: ${cfg.agent.shellApproval}`,
      agentTools: ['mode_manage', 'switch_mode'],
      change: `mode: ${at('mode')}; permissions: ${at('permissions')}`,
    },
    {
      feature: 'sub-agents',
      what: 'Parallel helpers for independent pieces of work (researcher, reviewer, implementer, tester), with their own call and cost limits.',
      state: `up to ${cfg.swarm.maxTasks} tasks, ${cfg.swarm.maxParallel} at once`,
      agentTools: ['delegate'],
      change: at('limits'),
    },
    {
      feature: 'outside agents',
      what: 'Coding agents of other makers that speak the Agent Client Protocol (from a public list, or any command). Each gets one piece of work on a copy of the project; VARA brings the change back through its own permissions and checks it itself. Without a container such a program runs with the rights of the person\'s account and can read what they can. Only the owner can add one.',
      state: opts.guest ? 'not available in a guest session' : `${Object.keys(cfg.outside.agents).length} added${Object.keys(cfg.outside.agents).length ? `: ${Object.keys(cfg.outside.agents).join(', ')}` : ''}`,
      agentTools: opts.guest || !Object.keys(cfg.outside.agents).length ? [] : ['outside_agent'],
      change: `${host}: Settings → Outside agents in the browser, or \`vara outside\` in a terminal (the owner only)`,
    },
    {
      feature: 'other chats',
      what: "Reading other chats' summaries, messages and evidence, and leaving a note for another chat (each note approved).",
      state: cfg.agent.otherChats,
      agentTools: cfg.agent.otherChats === 'off' || opts.guest ? [] : ['chat_read', 'chat_share', 'session_search'],
      change: at('otherChats'),
    },
    {
      feature: 'models and cost',
      what: 'Providers and models, a cheap model for simple steps, routing by difficulty, and spending limits with an eco mode.',
      state: `cheap model ${cfg.agent.cheapModel || 'none'}; routing ${onOff(cfg.routing.enabled)}; limit ${cfg.limits.amount ? `${cfg.limits.amount} ${cfg.limits.unit} per ${cfg.limits.window}` : 'none'}`,
      agentTools: ['model_use', 'setting_change'],
      change: `models: ${at('models')}; limits: ${at('limits')}`,
    },
    {
      feature: 'web',
      what: 'Web search and reading pages; a real browser of its own (the person watches it next to the chat and can take it over), and desktop control when the owner turns it on.',
      state: `search ${onOff(cfg.agent.webSearch.enabled)}, fetch ${onOff(cfg.agent.webSearch.fetch)}, browser ${onOff(browserOn(cfg.agent))}, desktop ${onOff(cfg.agent.desktop)}`,
      agentTools: [...(cfg.agent.webSearch.enabled ? ['web_search'] : []), ...(cfg.agent.webSearch.fetch ? ['web_fetch'] : []), ...(browserOn(cfg.agent) ? ['browser'] : []), ...(cfg.agent.desktop ? ['desktop'] : [])],
      change: `${host}: Settings → How it works (the owner only)`,
    },
    {
      feature: 'verification',
      what: 'A task ends with evidence. "Completed" says whether a command checked it (the verify command) or nothing did.',
      state: cfg.defaultVerifyCommand ? 'a default verify command is set' : 'no default verify command (each session may set one)',
      agentTools: ['complete'],
      change: `${host}: Settings → How it works (the owner only)`,
    },
    {
      feature: 'schedules',
      what: 'Runs that start by themselves at set times (headless, nobody approves, so risky steps are refused).',
      state: cfg.schedule.enabled ? `on (up to ${cfg.schedule.maxJobs} jobs)` : 'off',
      agentTools: [],
      change: `${at('schedule')} (the owner only; jobs run while that VARA host runs)`,
    },
    {
      feature: 'gateways',
      what: 'Talking to VARA from Telegram, Discord or Slack; each one is paired to the owner and can be removed.',
      state: `telegram ${onOff(cfg.gateway.telegram.enabled)}, discord ${onOff(cfg.gateway.discord.enabled)}, slack ${onOff(cfg.gateway.slack.enabled)}`,
      agentTools: [],
      change: at('gateways'),
    },
    {
      feature: 'team',
      what: 'Guests invited by link: watch or write in a shared session, or their own session, within limits on models, calls and cost. A guest never gets vault secrets, private files or the owner\'s memory.',
      state: 'see Team for invites and guests',
      agentTools: [],
      change: at('team'),
    },
    {
      feature: 'workspaces',
      what: 'Named groups of chats, each with instructions every chat in it follows and, if set, a folder its new chats work in. Deleting one keeps its chats.',
      state: 'see Workspaces for the list',
      agentTools: [],
      change: at('workspaces'),
    },
    {
      feature: 'phone',
      what: 'The VARA Android app: its own chats, chats on a paired computer, and VARA running in Linux on the phone.',
      state: 'pairing from Devices on the computer',
      agentTools: [],
      change: `${host}: Settings → Devices (pair by QR)`,
    },
    {
      feature: 'updates',
      what: 'New versions of VARA, from the official or the beta channel.',
      state: `check ${onOff(cfg.updates.check)} every ${cfg.updates.intervalMinutes} min, channel ${cfg.updates.channel}`,
      agentTools: [],
      change: `${host}: \`vara update\``,
    },
  ]
  return rows
}
