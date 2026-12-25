import type { VaraConfig } from '../config/config.js'
import { whereIs, type ClientInfo, type Place } from './surfaces.js'
import { browserOn } from '../server/features.js'
import { ownFolderOn } from './own-folders.js'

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

export function featureMap(cfg: VaraConfig, client: ClientInfo | undefined, opts: { guest?: boolean; /** What is there right now, by feature (live-state.ts). */ live?: Record<string, string> } = {}): FeatureRow[] {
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
      what: 'Parallel helpers for independent pieces of work (researcher, reviewer, implementer, tester), with their own call and cost limits. The person can have agents of their own, called with @name; the agent makes or changes one after a yes.',
      state: `up to ${cfg.swarm.maxTasks} tasks, ${cfg.swarm.maxParallel} at once`,
      agentTools: ['delegate', 'agent_manage'],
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
      feature: 'where models come from',
      what: 'Any number of providers, all of them in every chat\'s list of models: with a key, on this computer (Ollama, LM Studio), with an account (ChatGPT Plus or Pro plan, OpenRouter, any provider with OAuth), or through the person\'s OpenCode, which VARA can fetch and whose sign-ins (GitHub Copilot, GitLab and more) it can start. A Claude subscription cannot be used: Anthropic does not permit it to other programs.',
      state: `${Object.keys(cfg.providers).length} provider(s)${cfg.providers['opencode'] ? ', OpenCode among them' : ''}`,
      agentTools: ['model_use'],
      change: `${at('models')}; only the owner adds a provider or signs in`,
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
      what: 'Searching the web and reading a public page as text. Neither opens anything the person can see: that is the browser.',
      state: `search ${onOff(cfg.agent.webSearch.enabled)}, reading pages ${onOff(cfg.agent.webSearch.fetch)}`,
      agentTools: [...(cfg.agent.webSearch.enabled ? ['web_search'] : []), ...(cfg.agent.webSearch.fetch ? ['web_fetch'] : [])],
      change: `ask the agent (a card confirms it), or ${host}: Settings → Agent`,
    },
    {
      feature: 'browser',
      what: 'A real browser of its own with lasting sign-ins: the agent reads a page as text with numbered controls and clicks and types with real input; the person watches it live in the Browser tab, takes control, gives it back, and chooses phone or computer layout there. Each new site asks once; sending, buying, deleting, uploading and downloading ask every time.',
      state: onOff(browserOn(cfg.agent)),
      agentTools: browserOn(cfg.agent) ? ['browser'] : [],
      change: `ask the agent (a card confirms it), or ${host}: Settings → Agent`,
    },
    {
      feature: 'desktop control',
      what: "The agent uses this computer's own screen, mouse and keyboard, approved once per chat.",
      state: onOff(cfg.agent.desktop),
      agentTools: cfg.agent.desktop ? ['desktop'] : [],
      change: `${host}: Settings → Agent (the owner only)`,
    },
    {
      feature: 'attached files',
      what: 'Pictures, PDFs, text, video, archives: any file up to 500 MB, 20 a message. They lie in the chat\'s own `uploads` folder (or in VARA\'s store, when the chat works in a project), are listed under Files and can be removed there. A picture is shown to the model only if that model sees pictures.',
      state: 'on',
      agentTools: ['read_file'],
      change: 'nothing to set; the model is chosen under the message box',
    },
    {
      feature: 'folders of chats',
      what: 'Each new chat works in a folder of its own (on the phone from the start), or all in the open folder.',
      state: ownFolderOn(cfg) ? 'a folder for every chat' : 'chats work in the open folder',
      agentTools: ['list_dir', 'read_file', 'write_file', 'edit_file', 'delete_file', 'glob', 'grep', 'repo_map', 'read_symbol'],
      change: `ask the agent (a card confirms it), or ${host}: Settings → Agent`,
    },
    {
      feature: 'GitHub',
      what: "The person's GitHub from one card in the chat: sign in, pick a repository, read only or also push. The key stays in the vault; every push shows its commits first.",
      state: opts.guest ? 'not available in a guest session' : 'Settings → Connections shows whether it is signed in',
      agentTools: opts.guest ? [] : ['github_connect', 'git_status', 'git_diff', 'git_log', 'git_commit', 'gh'],
      change: 'say "connect my GitHub", or Settings → Connections',
    },
    {
      feature: 'permissions, connections and activity',
      what: 'What the agent may do without asking, kind by kind; what each connection and guest may do; the vault with keys (never readable here); and a record of everything done in the person\'s name.',
      state: 'topic "self" lists the rule for each kind',
      agentTools: [],
      change: `${at('permissions')}; Settings → Connections; Settings → Activity (by the owner's hand only)`,
    },
    {
      feature: 'commands and live preview',
      what: 'Commands in the project (risky ones ask), long-running ones, and a dev server shown live next to the chat.',
      state: `commands: ${cfg.agent.shellApproval}`,
      agentTools: ['shell', 'process', 'preview'],
      change: at('permissions'),
    },
    {
      feature: 'VARA in other tools',
      what: 'An editor can use VARA through the Agent Client Protocol (`vara acp`), and any MCP client through `vara mcp-serve`. New and little tested.',
      state: 'ready to be started by that tool',
      agentTools: [],
      change: 'docs/INTEGRATIONS.md has the one general setup',
    },
    {
      feature: 'tasks and goals',
      what: 'A task ends when it is done and checked; a goal goes on (watch this, keep it green) until it is stopped. Which one a message is, is understood from its words.',
      state: `understanding messages: ${onOff(cfg.agent.autoIntent)}; a task may take ${cfg.budgets.task.maxModelCalls || 'any number of'} model calls, a goal ${cfg.budgets.goal.maxModelCalls || 'any number of'}`,
      agentTools: ['escalate', 'complete', 'todo', 'ask_user'],
      change: at('limits'),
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
      change: `on or off and its limits: ask the agent (a card confirms it). Adding, changing or removing a job: ${at('schedule')} (the owner by hand; jobs run while that VARA host runs)`,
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
      what: 'Guests invited by link, for this network or, through a temporary public link, from anywhere: watch or write in a shared session, or their own session, within limits on models, calls and cost. A guest never gets vault secrets, private files or the owner\'s memory.',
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
      change: `Settings → About and updates, "Update now"; or ${host}: \`vara update\``,
    },
  ]
  return rows.map((r) => (opts.live?.[r.feature] ? { ...r, state: opts.live[r.feature]! } : r))
}
