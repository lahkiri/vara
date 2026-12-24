import { sessionRules } from '../security/kinds.js'
import type { EngineEvent, Session } from './types.js'
import type { Provider } from '../llm/provider.js'
import type { VaraConfig } from '../config/config.js'
import { budgetFor } from '../config/config.js'
import { limitOf } from './budget.js'
import { activeProviderName, chatConfig, contextSettingsFor, thinkingFor, visionFor, visionModels } from '../config/providers.js'
import { previewTool } from '../tools/preview-tool.js'
import { makeBrowserTool } from '../tools/browser-tool.js'
import { browsers } from '../browser/chats.js'
import { browserInWindow, browserUnseen } from '../browser/engine.js'
import { desktopTool } from '../tools/desktop-tool.js'
import { browserOn, disabledFeatures } from '../server/features.js'
import type { Tool } from '../tools/types.js'
import { SessionRunner } from './runner.js'
import { discoverSkills } from './skills.js'
import { policyFor } from './modes.js'
import { makeAdminPort, type AdminPort } from './selfmanage.js'
import type { McpHub } from '../mcp/hub.js'
import { listSessions, loadSession } from './store.js'
import { namesOnly, type HostStatus } from './systeminfo.js'
import { keySource, resolveApiKey } from '../runtime.js'
import { checkModel } from '../llm/discovery.js'
import { listSecrets } from '../security/vault.js'
import { VERSION } from '../version.js'
import { costExtras, providerByName } from './cost-wiring.js'
import { makeWebTools } from '../tools/web-tools.js'
import { makeMemoryTool } from '../tools/memory-tool.js'
import { skillProposeTool } from '../tools/proposal-tool.js'
import { chatReadTool, chatShareTool } from '../tools/system-tools.js'
import type { SharedNote } from './chat-inbox.js'
import { github, githubDoor } from '../github/index.js'
import { memoryBlock } from './memory.js'
import { internalSecretNames } from '../security/shell-env.js'

/**
 * The ONE place that wires a session to everything it needs: provider, live
 * context settings, skills, budgets, cheap-model routing, thinking level and
 * MCP tools. The TUI and the shared host both use it, so a feature added here
 * reaches every front end. Config/provider/hub are read through getters so a
 * model switch or an MCP change is seen on the next turn without rebuilding.
 */
export function makeSessionRunner(opts: {
  session: Session
  provider: () => Provider
  config: () => VaraConfig
  hub: McpHub
  onEvent: (event: EngineEvent) => void
  /** Applies and saves a changed config (and makes it live). Without it the agent cannot manage itself. */
  github?: import('../github/account.js').GithubAccount
  browsers?: import('../browser/chats.js').Browsers
  githubDoor?: import('../github/broker.js').GithubBroker
  applyConfig?: (next: VaraConfig) => Promise<VaraConfig | void>
  /** A person can be asked, but this session does not change VARA's own setup (another program drives it: src/embed). */
  interactive?: true
  /** A newer release, when the quiet check found one. */
  update?: () => { current: string; latest: string; url: string } | undefined
  /** What the running web host reports about itself (absent in the terminal). */
  host?: () => HostStatus | undefined
  /** A note this chat's agent left for another chat (the web host shows it there). */
  onShared?: (targetId: string, note: SharedNote) => void
  /** At most this many model calls per run (a guest's grant), on top of the configured budget. */
  callCap?: () => number | undefined
  /** The session's total cost may not reach this (what is left of a guest's spending limit). */
  costCeiling?: () => number | undefined
}): SessionRunner {
  const { session: s, hub } = opts
  // What this chat reads. What it CHANGES (the admin port below) starts from the settings as they are.
  const config = (): VaraConfig => chatConfig(opts.config(), s.config)
  const own = s.config.provider && s.config.provider !== activeProviderName(opts.config()) ? providerByName(opts.config(), s.config.provider) : undefined
  const model = () => s.config.model ?? config().provider.model
  const memoryTool = makeMemoryTool(() => config().memory)
  const ownNotes = (): boolean => !s.participant && s.shared !== true
  const browserTool = makeBrowserTool(opts.browsers)
  const web = makeWebTools({ settings: () => config().agent.webSearch, browserEnabled: () => browserOn(config().agent), ...(opts.browsers ? { browsers: opts.browsers } : {}) })
  const runner = new SessionRunner(
    s,
    own ?? opts.provider(),
    model(),
    opts.onEvent,
    () => contextSettingsFor(config(), model()),
    {
      loadSkills: () => discoverSkills(s.config.cwd, [...config().skills.disabled, ...(s.config.disabledSkills ?? [])]),
      budgetFor: (k) => {
        const b = budgetFor(k, config())
        const cap = opts.callCap?.()
        return cap === undefined ? b : { ...b, maxModelCalls: Math.min(limitOf(b.maxModelCalls), cap) }
      },
      ...(opts.costCeiling ? { costCeiling: opts.costCeiling } : {}),
      routeModel: () => config().agent.cheapModel || undefined,
      ...costExtras(config),
      thinkingLevel: (m) => thinkingFor(config(), m).level,
      shellApproval: () => config().agent.shellApproval,
      privacy: () => config().agent.privacy,
      rules: (mode, bypass) => sessionRules(config(), mode, bypass),
      approvalTimeoutMs: () => config().agent.approvalTimeoutMin * 60_000,
      modePolicy: () => policyFor(config().modes, s.config.customMode),
      swarm: () => config().swarm,
      ...(!s.participant && !disabledFeatures().has('outside') ? { outside: () => config().outside.agents } : {}),
      vision: (m) => visionFor(config(), m),
      visionModels: () => visionModels(config()),
      ...(opts.applyConfig ? { admin: makeAdminPort({
              session: s,
              config: opts.config,
              apply: opts.applyConfig,
              system: {
                hub,
                version: VERSION,
                // NAMES only: the vault's own listing also carries a hint with the first characters, which is never passed on.
                secretNames: async () => namesOnly(await listSecrets()),
                keyState: (e) => keySource(e),
                checkModel: async (e, model) => checkModel({ type: e.type, baseUrl: e.baseUrl, apiKey: await resolveApiKey(e), ...(e.flavor ? { flavor: e.flavor } : {}) }, model),
                listSessions,
                loadSession,
                ...(opts.update ? { update: opts.update } : {}),
                ...(opts.host ? { host: opts.host } : {}),
                ...(opts.onShared ? { onShared: opts.onShared } : {}),
              },
            }) as AdminPort, interactive: true } : opts.interactive ? { interactive: true } : {}),
      extraTools: () => [...hub.tools(new Set(s.config.disabledMcp ?? [])), previewTool as unknown as Tool<never>, ...(config().agent.webSearch.enabled ? [web.search as unknown as Tool<never>] : []), ...(config().agent.webSearch.fetch ? [web.fetch as unknown as Tool<never>] : []), ...(browserOn(config().agent) ? [browserTool as unknown as Tool<never>] : []), ...(config().agent.desktop && opts.applyConfig && !disabledFeatures().has('desktop') ? [desktopTool as unknown as Tool<never>] : []), ...(config().memory.enabled && ownNotes() ? [memoryTool as unknown as Tool<never>] : []), ...(config().skills.propose && opts.applyConfig ? [skillProposeTool as unknown as Tool<never>] : []), ...(config().agent.otherChats !== 'off' && opts.applyConfig && !s.participant ? [chatReadTool as unknown as Tool<never>, chatShareTool as unknown as Tool<never>] : [])],
      ...(opts.applyConfig && !s.participant && browserOn(config().agent)
        ? {
            openBrowser: async () => {
              const all = opts.browsers ?? browsers
              if (!all.available() || browserUnseen()) return false
              await all.chat(s.id).ensure()
              return { window: browserInWindow() }
            },
          }
        : {}),
      ...((opts.applyConfig || opts.interactive) && !s.participant && !disabledFeatures().has('connectors') ? { github: opts.github ?? github, githubDoor: opts.githubDoor ?? githubDoor } : {}),
      internalSecretNames: () => internalSecretNames(config()),
      // Only the owner's private sessions get the owner's notes (prompt and tool): never a guest's own session, and
      // never a shared one, where guests write and watch. Checked every turn, so sharing a chat takes effect at once.
      memoryBlock: (o) => (config().memory.enabled && ownNotes() ? memoryBlock(s.config.cwd, config().memory.maxTokens, s.id, o) : ''),
      mcpSummary: () => hub.summary(new Set(s.config.disabledMcp ?? [])),
    },
  )
  runner.notesAllowed = () => config().agent.otherChats !== 'off' && !!opts.applyConfig && !s.participant
  return runner
}
