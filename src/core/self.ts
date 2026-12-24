import type { VaraConfig } from '../config/config.js'
import { visionFor, visionModels } from '../config/providers.js'
import { browsers } from '../browser/chats.js'
import { browserInWindow, browserUnseen } from '../browser/engine.js'
import { CHROME_MB } from '../browser/fetch-chrome.js'
import { rulesOf } from '../security/kinds.js'
import { browserOn } from '../server/features.js'
import { keptFiles, MAX_ATTACHMENTS, MAX_IMAGE_BYTES, MAX_UPLOAD_BYTES } from './attachments.js'
import { featureMap } from './feature-map.js'
import { surfaceFacts, whereIs } from './surfaces.js'
import { phoneApp } from './phone-app.js'
import type { Session } from './types.js'

/** A tool as this very turn has it: read from the engine, never from a description of it. */
export interface ToolNow {
  name: string
  does: string
  /** `now`: callable in this turn. Otherwise why not, and what would change that. */
  state: string
}

/**
 * `vara_system` topic "self": what the agent is and has at this moment, in one answer. Every line is read from what runs
 * (the engine's tool list, the settings, the browser, the files), so it holds when the model's memory does not.
 */
export async function selfReport(o: { session: Session; cfg: VaraConfig; version: string; tools: ToolNow[]; servers: Array<{ name: string; status: string; tools: number }>; github: boolean; changeable: Record<string, unknown>; ownerOnly: Record<string, string>; live: Record<string, string> }): Promise<unknown> {
  const { session: s, cfg } = o
  const guest = !!s.participant
  const model = s.config.model ?? cfg.provider.model
  const chat = browsers.has(s.id)
  const st = chat ? await chat.state() : null
  const on = browserOn(cfg.agent)
  const mb = (n: number): string => `${Math.round(n / 1024 / 1024)} MB`
  return {
    note: 'Read from the running program just now. Answer questions about yourself from this, name nothing that is not here, and never say a tool is missing that is listed as "now".',
    you: {
      version: o.version,
      ...surfaceFacts(s.config.client),
      chat: { id: s.id, folder: s.config.cwd, ownFolder: !!s.config.ownFolder, mode: s.config.customMode ?? s.config.mode, commands: s.config.permissions ?? cfg.agent.shellApproval, answering: s.intent ?? null, sharedWithGuests: !!s.shared },
      model: { id: model, seesPictures: visionFor(cfg, model), othersThatSee: visionModels(cfg), chosen: whereIs('models', s.config.client) },
    },
    tools: o.tools,
    browser: guest
      ? 'signed in nowhere, for this guest chat'
      : {
          have: on,
          ...(on ? {} : { turnOn: 'setting_change with key "agent.browser" and value true: a card asks the person' }),
          state: !st ? (browsers.available() ? 'closed; `browser` with action "open" opens it' : `no Chrome, Edge or Chromium here; \`browser\` open offers to fetch one (about ${CHROME_MB} MB)`) : st.status,
          ...(st?.status === 'open' ? { page: st.tabs.find((t) => t.id === st.active)?.url, tabs: st.tabs.length, heldBy: st.holder === 'person' ? 'the person: your calls wait until they give it back' : 'you', laidOutFor: st.view, account: st.account } : {}),
          seenBy: browserUnseen() ? 'nobody here (a terminal without a screen)' : browserInWindow() ? 'the person, in a window of its own' : 'the person, live in the Browser tab of this chat, where they can take control and give it back',
          youCan: 'open, read as text with numbered controls, click, type, pick, press keys, scroll, hover, drag, upload, download, tabs, screenshot, phone or computer layout, hand over: with real mouse, touch and keyboard events',
          asksFirst: 'each new site once; sending, buying, deleting, uploading and downloading every time',
          never: 'passwords, codes and card numbers (hand_over), banking and crypto sites, getting past "are you human" checks',
        },
    permissions: rulesOf(cfg),
    attachments: {
      ofThisChat: keptFiles(s.id).map((f) => ({ name: f.name, type: f.mime, bytes: f.size, at: f.path ?? 'kept by VARA; its path stands in the message' })),
      limits: { files: `${mb(MAX_UPLOAD_BYTES)} each, ${MAX_ATTACHMENTS} a message`, pictures: `shown to the model up to ${mb(MAX_IMAGE_BYTES)}, and only if it sees pictures; larger ones are kept as files` },
    },
    limits: {
      thisChat: s.config.budget,
      approvalWaitMinutes: cfg.agent.approvalTimeoutMin || 'as long as the run lives',
      subAgents: { tasks: cfg.swarm.maxTasks, atOnce: cfg.swarm.maxParallel },
      spending: cfg.limits.amount ? `${cfg.limits.amount} ${cfg.limits.unit} per ${cfg.limits.window}` : 'no limit set',
    },
    connected: { github: guest ? 'not for guests' : o.github ? 'offered here (github_connect says whether it is signed in)' : 'not here', servers: o.servers },
    otherChats: { messages: cfg.agent.otherChats, files: cfg.agent.otherChats !== 'off' && cfg.agent.otherFiles, change: whereIs('otherChats', s.config.client) },
    ...(guest ? {} : await phoneApp().then((p) => (p ? { phoneApp: typeof p === 'string' ? p : { ...p, change: 'setting_change with these keys; a card asks the person' } } : {}))),
    features: featureMap(cfg, s.config.client, { guest, live: o.live }).map((f) => ({ feature: f.feature, state: f.state, tools: f.agentTools, change: f.change })),
    change: {
      byYou: 'setting_change with one of these keys (shown with their value now; topic "settings" says what each means), when the person asks; a card shows the value now and after, and nothing happens without their yes. undo_change takes one back',
      keys: o.changeable,
      otherTools: 'skill_write, skill_toggle, skill_delete; mode_manage, switch_mode; agent_manage; mcp_manage, connector_manage, github_connect; model_use: each with its own card',
      onlyByHand: o.ownerOnly,
    },
  }
}
