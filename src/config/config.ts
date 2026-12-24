import { MAX_SWARM_PARALLEL, MAX_SWARM_TASKS } from '../core/swarm.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import { configFile } from './paths.js'
import { configRef, CONFIG_REF_EXPECTATION } from './refs.js'
import type { Budget } from '../core/types.js'
import { activate, activeProviderName, addProviderFromPreset, defaultModelFor, ensureProviders } from './providers.js'
import { PRESETS } from '../llm/presets.js'
import { setOwnPrices, type ModelPricing } from '../llm/registry.js'

/** The colours a custom agent's tag can have (named, so every screen draws them from its own palette). */
export const AGENT_COLORS = ['blue', 'green', 'purple', 'orange', 'red', 'teal', 'pink', 'yellow', 'gray'] as const
export type AgentColor = (typeof AGENT_COLORS)[number]

/** Exported for tests: the provider block's validation (incl. NAME-only refs). */
/** Per-model settings and last-known health. Every field is optional/explicit. */
export const ModelEntrySchema = z.object({
  /** Context window. `contextSource` says whether it is manual or came from the API. */
  contextWindow: z.number().int().positive().optional(),
  contextSource: z.enum(['manual', 'discovered']).optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  /** Chosen reasoning level (only meaningful when the model supports it). */
  thinking: z.enum(['off', 'low', 'medium', 'high']).optional(),
  /** The provider's own model list says the model reasons (OpenRouter `supported_parameters`). */
  reasoning: z.boolean().optional(),
  /** The model accepts images (provider list or the user's override); unset = guessed from the id. */
  vision: z.boolean().optional(),
  /** Dollars per million tokens: typed by the person, or from the provider's own list. Nobody guesses one. */
  price: z.object({ input: z.number().min(0).max(100_000), output: z.number().min(0).max(100_000), cached: z.number().min(0).max(100_000).optional() }).optional(),
  priceSource: z.enum(['manual', 'discovered']).optional(),
  /** ok = last test call succeeded, fail = it failed, unknown = never tested. */
  status: z.enum(['ok', 'fail', 'unknown']).default('unknown'),
  statusDetail: z.string().optional(),
  checkedAt: z.string().optional(),
})
export type ModelEntry = z.infer<typeof ModelEntrySchema>

const RefField = (field: string) =>
  z
    .string()
    .default('')
    .refine((v) => v === '' || configRef(v), `${field} ${CONFIG_REF_EXPECTATION}`)

/** A configured provider: connection details plus its models. */
export const ProviderEntrySchema = z.object({
  /** Wire protocol: every OpenAI-compatible service uses 'openai'. */
  type: z.enum(['openai', 'anthropic']),
  label: z.string().optional(),
  baseUrl: z.string(),
  apiKeySecret: RefField('apiKeySecret'),
  apiKeyEnv: RefField('apiKeyEnv'),
  /** Local servers (Ollama, LM Studio) need no key. */
  keyless: z.boolean().default(false),
  /** Enables extra native lookups, e.g. context size from Ollama's /api/show. */
  flavor: z.enum(['ollama']).optional(),
  models: z.record(ModelEntrySchema).default({}),
})
export type ProviderEntry = z.infer<typeof ProviderEntrySchema>

export const ProviderSchema = z.object({
  id: z.enum(['openai', 'anthropic']),
  /** Name of the entry in `providers` this block was activated from. */
  name: z.string().optional(),
  keyless: z.boolean().default(false),
  baseUrl: z.string().default(''),
  /** Name of the secret in the vault that holds the API key. Never the key itself. */
  apiKeySecret: z
    .string()
    .default('')
    .refine((v) => v === '' || configRef(v), `apiKeySecret ${CONFIG_REF_EXPECTATION}`),
  /** Fallback: read the key from this env var if the vault has nothing. */
  apiKeyEnv: z
    .string()
    .default('')
    .refine((v) => v === '' || configRef(v), `apiKeyEnv ${CONFIG_REF_EXPECTATION}`),
  model: z.string(),
  maxTokens: z.number().int().optional(),
})

/** Sidebar sections — each one can be switched off in /settings. */
export const SidebarSectionsSchema = z.object({
  session: z.boolean().default(true),
  context: z.boolean().default(true),
  requirements: z.boolean().default(true),
  files: z.boolean().default(true),
  cost: z.boolean().default(true),
  budget: z.boolean().default(false),
  skills: z.boolean().default(false),
  /** Sub-agents / swarm: who is working on what, live. Only shows while there is something to show. */
  agents: z.boolean().default(true),
})
export type SidebarSections = z.infer<typeof SidebarSectionsSchema>

export const UiSchema = z.object({
  theme: z.string().default('vara'),
  /** Full-screen alternate buffer: the UI stays put, the shell scrollback stays clean. */
  fullscreen: z.boolean().default(true),
  /** Mouse wheel scrolls the transcript (hold Shift to select text in most terminals). */
  mouse: z.boolean().default(true),
  sidebar: z.boolean().default(true),
  sections: SidebarSectionsSchema.default({}),
  /** Show the model's reasoning stream (when the provider exposes it). */
  showThinking: z.boolean().default(true),
  /** Show the tool-call detail line under each tool. */
  toolDetails: z.boolean().default(true),
})
export type UiSettings = z.infer<typeof UiSchema>

export const McpServerSchema = z.object({
  command: z.string().optional(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string()).default({}),
  /** Vault secret NAMES injected as environment variables — never values. */
  secretEnv: z.array(z.string()).default([]),
  cwd: z.string().optional(),
  url: z.string().optional(),
  bearerSecret: z.string().optional(),
  /** Signed in with OAuth (tokens in the vault, never here). */
  oauth: z.boolean().optional(),
  headers: z.record(z.string()).default({}),
  enabled: z.boolean().default(true),
  timeoutMs: z.number().int().positive().optional(),
})
export type McpServerConfigEntry = z.infer<typeof McpServerSchema>

const TierTargetSchema = z.union([z.string().min(1).max(200), z.object({ model: z.string().min(1).max(200), provider: z.string().min(1).max(32).optional() })])

/** The model router (core/router.ts): per-turn choice of strong / standard / cheap. */
export const RoutingSchema = z.object({
  enabled: z.boolean().default(true),
  /** A model (or { provider, model } on another configured provider) per tier. Unset: strong and standard = the session model; cheap = agent.cheapModel. */
  tiers: z.object({ strong: TierTargetSchema.optional(), standard: TierTargetSchema.optional(), cheap: TierTargetSchema.optional() }).default({}),
  /** The lowest tier work turns may use. Default standard: cheap models never touch work unless you lower this. */
  floor: z.enum(['cheap', 'standard', 'strong']).default('standard'),
  escalateOnFailure: z.boolean().default(true),
})

/** Your limit: what the meter counts against (core/usage-meter.ts). */
export const LimitsSchema = z.object({
  unit: z.enum(['none', 'tokens', 'usd', 'percent']).default('none'),
  amount: z.number().min(0).default(0),
  window: z.object({ kind: z.enum(['rolling', 'day', 'week', 'month']).default('rolling'), hours: z.number().min(0.25).max(24 * 31).default(5) }).default({}),
  warnAt: z.array(z.number().min(1).max(100)).length(3).default([70, 85, 95]),
  /** Opt-in: near ecoAt percent, routing tightens (one tier lower on mechanical turns, never below your floor). */
  autoEco: z.boolean().default(false),
  ecoAt: z.number().min(1).max(100).default(85),
  /** Pause a session when the limit is reached; its next message goes on anyway. */
  stop: z.boolean().default(false),
  cachedWeight: z.number().min(0).max(1).default(0.1),
  readings: z.array(z.object({ at: z.string(), percent: z.number().min(0).max(100) })).max(200).default([]),
})

/**
 * Live web lookup (src/web/*, tools `web_search` and `web_fetch`). Read-only, runs from THIS machine (your own IP), no paid
 * API needed. `providers` is the order tried; the optional API ones (brave, tavily, serper) are used only if listed AND
 * a key is stored in the vault under the name in `keyNames`.
 */
export const WebProviderIds = ['duckduckgo', 'mojeek', 'searxng', 'browser', 'brave', 'tavily', 'serper'] as const
export const WebSearchSchema = z.object({
  /** Offer `web_search` (read-only). On by default. */
  enabled: z.boolean().default(true),
  /** Offer `web_fetch`, which reads one page as text. On by default. */
  fetch: z.boolean().default(true),
  providers: z.array(z.enum(WebProviderIds)).max(7).default(['duckduckgo', 'mojeek', 'searxng', 'browser']),
  /** SearXNG servers (ideally your own) tried by the `searxng` provider; it needs JSON output enabled. Empty = the provider is skipped. Public ones mostly refuse bots, so none is bundled. */
  searxngInstances: z.array(z.string().url().max(200)).max(20).default([]),
  /** Vault secret names holding the optional API keys. The keys themselves are never in this file. */
  keyNames: z.object({ brave: z.string().max(80).default('BRAVE_API_KEY'), tavily: z.string().max(80).default('TAVILY_API_KEY'), serper: z.string().max(80).default('SERPER_API_KEY') }).default({}),
  maxResults: z.number().int().min(1).max(20).default(8),
  /** Most characters of one page returned to the model (about 4 per token). */
  maxPageChars: z.number().int().min(1000).max(40000).default(12000),
  cacheMinutes: z.number().int().min(0).max(240).default(10),
  /** Searches allowed per minute, to stay polite to the free search sites. */
  perMinute: z.number().int().min(1).max(120).default(20),
})
export type WebSearchSettings = z.infer<typeof WebSearchSchema>

export const AgentSchema = z.object({
  /** Cheaper model for chat, questions and sub-agents ("provider's own id"). Empty = use the session model. */
  cheapModel: z.string().default(''),
  /** Route every message: chat / question / task / goal. Off = always run as the chosen kind. */
  autoIntent: z.boolean().default(true),
  defaultMode: z.enum(['plan', 'build']).default('build'),
  /** Ask the owner before shell commands: risky = only those that can lose work or change the machine; all = every one; off = never. */
  shellApproval: z.enum(['risky', 'all', 'off']).default('risky'),
  /**
   * Private files (dot-folders, .env, keys, credentials) and the agent: ask = hidden from listings and searches, and
   * opening one needs your yes every time (also in auto mode); block = never; open = like any file. The owner's
   * bypass mode opens them for that session whatever this says (highest permission, their responsibility).
   */
  privacy: z.enum(['ask', 'block', 'open']).default('ask'),
  /** What the settings above do not say, kind by kind (security/kinds.ts, Settings → Permissions). Absent = the default. */
  kinds: z
    .object({
      files: z.enum(['ask', 'never']).optional(),
      commands: z.literal('never').optional(),
      risky: z.literal('never').optional(),
      install: z.enum(['allow', 'ask', 'never']).optional(),
      send: z.enum(['allow', 'never']).optional(),
      publish: z.enum(['ask', 'never']).optional(),
      self: z.literal('never').optional(),
    })
    .default({}),
  /** Minutes an approval waits for an answer before it is declined on its own (0 = wait as long as the run lives). */
  approvalTimeoutMin: z.number().int().min(0).max(24 * 60).default(15),
  /** Offer the `browser` tool: VARA's own browser, which the person can watch and take over. Every new site asks.
   *  Unset: on, except where an operator holds the settings (features.ts, browserOn). */
  browser: z.boolean().optional(),
  /** The owner turned that switch. Until 0.9.2-beta.61 every saved file held `false`, though nobody had chosen it. */
  browserSet: z.boolean().optional(),
  /** Offer the `desktop` tool (screen, mouse and keyboard). Off until the owner turns it on; still asks once per session. */
  desktop: z.boolean().default(false),
  /**
   * Whether a chat's agent may read other chats and share notes with them (owner only). off: never (reading another
   * chat's messages costs tokens); workspace: chats in the same workspace; all: every chat on this machine.
   */
  otherChats: z.enum(['off', 'workspace', 'all']).default('off'),
  /** With `otherChats`: the files in those chats' folders too, to read (never private ones). */
  otherFiles: z.boolean().default(false),
  /** A folder for every new chat (core/own-folders.ts). Unset: on in the phone's Linux, off elsewhere. */
  ownFolder: z.boolean().optional(),
  /**
   * Names the owner lets back into the agent's shell although VARA uses them itself (security/shell-env.ts), e.g.
   * OPENAI_API_KEY for a project whose tests call the API. Owner only; never VARA_* credentials.
   */
  shellPassthrough: z.array(z.string().min(1).max(80)).max(30).default([]),
  webSearch: WebSearchSchema.default({}),
})

/** A user-defined mode: a named restriction of plan or build (see core/modes.ts). */
export const ModeSchema = z.object({
  description: z.string().max(300).default(''),
  base: z.enum(['plan', 'build']).default('build'),
  allowTools: z.array(z.string().min(1).max(80)).max(100).default([]),
  denyTools: z.array(z.string().min(1).max(80)).max(100).default([]),
  allowCommands: z.array(z.string().min(1).max(200)).max(100).default([]),
  denyCommands: z.array(z.string().min(1).max(200)).max(100).default([]),
})

/** Cross-session memory: two small editable files (yours, and one per project) injected into the prompt within a token budget. */
export const MemorySchema = z.object({
  enabled: z.boolean().default(false),
  /** ask = every agent write needs your approval (no approver = refused); auto = the agent writes freely; off = the agent can only read. */
  agentWrites: z.enum(['ask', 'auto', 'off']).default('ask'),
  /** Most tokens (estimated, 4 characters each) of memory put into the prompt. Older notes stay on disk, out of the prompt. */
  maxTokens: z.number().int().min(50).max(2000).default(400),
})
export type MemorySettings = z.infer<typeof MemorySchema>

/** A program of another maker that speaks the Agent Client Protocol (src/outside/): how it is started and where it came from. */
export const OutsideAgentSchema = z.object({
  /** What the person sees; the key it is kept under is what they write after @. */
  title: z.string().max(80).default(''),
  /** `custom`: a command the owner typed. The others came from the public registry. */
  how: z.enum(['npx', 'uvx', 'binary', 'custom']).default('custom'),
  command: z.string().min(1).max(1000),
  args: z.array(z.string().max(2000)).max(50).default([]),
  /** Plain settings only. A key never belongs here: the agent signs in by itself. */
  env: z.record(z.string()).default({}),
  /** Its id in the registry, with what the registry said when it was added. */
  registry: z.object({ id: z.string(), version: z.string(), license: z.string().default(''), by: z.string().default(''), url: z.string().default('') }).optional(),
  /** `copy`: on a copy of the project, with the rights of your account. `container`: your other files are out of its reach. */
  isolation: z.enum(['copy', 'container']).default('copy'),
  image: z.string().max(200).optional(),
  addedAt: z.string().default(''),
})

/** Scheduled tasks: a prompt run headlessly in a folder on an interval or a cron-like spec. */
export const ScheduleSchema = z.object({
  enabled: z.boolean().default(false),
  maxJobs: z.number().int().min(1).max(50).default(10),
  /** A run is stopped after this long. */
  maxRunMinutes: z.number().int().min(1).max(240).default(20),
  /** The shortest repeat interval accepted. */
  minIntervalMinutes: z.number().int().min(1).max(1440).default(5),
})
export type ScheduleSettings = z.infer<typeof ScheduleSchema>

export const ConfigSchema = z.object({
  /** The ACTIVE provider/model. Written by `activate()`; everything else reads it. */
  provider: ProviderSchema,
  /** Every configured provider, keyed by name, with its models. */
  providers: z.record(ProviderEntrySchema).default({}),
  context: z
    .object({
      /** Auto-detect the window from the model registry when unset. */
      windowTokens: z.number().int().positive().optional(),
      /** Reserve for the model's answer. */
      maxOutputTokens: z.number().int().positive().default(4096),
      /** Fold old turns into a cheap-model summary once they are large (needs a cheap model; see docs/COST.md). */
      summarize: z.boolean().default(true),
      /** Fold old turns into a summary automatically once the conversation fills this share of the window (any model). */
      autoCompact: z.boolean().default(true),
      autoCompactAt: z.number().min(0.4).max(0.95).default(0.8),
      /** Characters of one command's output kept in the conversation; the rest stays retrievable with tool_output. */
      toolOutputChars: z.number().int().min(1000).max(60_000).default(16_000),
      /** Long files read without a range come back as an outline + first lines. */
      smartRead: z.boolean().default(true),
    })
    .default({ maxOutputTokens: 4096 }),
  budgets: z
    .object({
      task: z.object({ maxTurns: z.number(), maxDurationMs: z.number(), maxModelCalls: z.number() }),
      goal: z.object({ maxTurns: z.number(), maxDurationMs: z.number(), maxModelCalls: z.number() }),
    })
    .default({
      task: { maxTurns: 200, maxDurationMs: 2 * 60 * 60_000, maxModelCalls: 600 },
      goal: { maxTurns: 400, maxDurationMs: 4 * 60 * 60_000, maxModelCalls: 1500 },
    }),
  defaultVerifyCommand: z.string().default(''),
  allowPublish: z.boolean().default(false),
  /** How the terminal UI looks and behaves. */
  ui: UiSchema.default({}),
  /** How the agent decides what to do. */
  agent: AgentSchema.default({}),
  /** Which model handles which turn (strong / standard / cheap) and the quality floor. */
  routing: RoutingSchema.default({}),
  /** The limit you want VARA to watch and stretch. */
  limits: LimitsSchema.default({}),
  /** MCP servers (Model Context Protocol): extra tools from local or remote servers. */
  mcp: z.object({ servers: z.record(McpServerSchema).default({}) }).default({}),
  /** The size of a team of agents (`delegate`): 4 and 3 unless you say otherwise, up to the ceilings in core/swarm.ts. */
  swarm: z
    .object({
      maxTasks: z.number().int().min(1).max(MAX_SWARM_TASKS).default(4),
      maxParallel: z.number().int().min(1).max(MAX_SWARM_PARALLEL).default(3),
      /** Model calls the whole swarm may spend (the guard that works even when cost is unknown). */
      maxModelCalls: z.number().int().min(1).default(120),
      /** Stop starting sub-agents once the KNOWN cost reaches this. null = no cost cap. */
      maxCostUsd: z.number().positive().nullable().default(null),
      /** Your own agents: { name: { kind: 'explore' | 'work', instructions, color, description } } (core/agents.ts). */
      roles: z.record(z.object({ kind: z.enum(['explore', 'work']), instructions: z.string().max(1000), color: z.enum(AGENT_COLORS).default('purple'), description: z.string().max(200).default('') })).default({}),
    })
    .default({}),
  /** Coding agents of other makers the owner added, by the name written after @ (src/outside/). */
  outside: z.object({ agents: z.record(OutsideAgentSchema).default({}) }).default({}),
  /** Custom modes beyond plan / build, by name. */
  modes: z.record(ModeSchema).default({}),
  /** Automatic "update available" notice: one quiet request to GitHub per interval; nothing else is sent. */
  updates: z
    .object({
      check: z.boolean().default(true),
      /** Minutes between checks while VARA runs (Settings → About and updates). The phone app keeps its own. */
      intervalMinutes: z.number().int().min(5).max(1440).default(60),
      /** `stable`: tested releases only, about once a week. `beta`: every development build as it is published. */
      channel: z.enum(['stable', 'beta']).default('stable'),
    })
    .default({}),
  skills: z
    .object({
      /** Skill names the agent must not see. */
      disabled: z.array(z.string()).default([]),
      /** Let the agent PROPOSE a new or improved skill after a multi-step task. A proposal is only a file: nothing is installed until the owner approves it. */
      propose: z.boolean().default(false),
    })
    .default({}),
  /** Small notes that survive between sessions (core/memory.ts). Off until you turn it on. */
  memory: MemorySchema.default({}),
  /** Recurring headless runs (schedule/). Off until you turn it on; only you, the owner, can add or run jobs (CLI or paired phone). */
  schedule: ScheduleSchema.default({}),
  /** Talk to VARA from a messaging app. Off until you turn it on and pair one chat (see docs/GATEWAY.md). */
  gateway: z
    .object({
      telegram: z.object({ enabled: z.boolean().default(false) }).default({}),
      discord: z.object({ enabled: z.boolean().default(false) }).default({}),
      slack: z.object({ enabled: z.boolean().default(false) }).default({}),
    })
    .default({}),
})

export type VaraConfig = z.infer<typeof ConfigSchema>

/** Every setting's default. Its provider is only what the schema needs: a new install starts with NO_PROVIDER. */
export const DEFAULT_CONFIG: VaraConfig = ConfigSchema.parse({
  provider: {
    id: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKeySecret: 'OPENAI_API_KEY',
    apiKeyEnv: 'OPENAI_API_KEY',
    model: 'gpt-4o',
  },
})

/**
 * Before a provider is chosen there is none. VARA used to put OpenAI with one old model there, which nobody had asked
 * for and nobody could use without a key.
 */
export const NO_PROVIDER: VaraConfig['provider'] = { id: 'openai', keyless: false, baseUrl: '', apiKeySecret: '', apiKeyEnv: '', model: '' }

/** With no provider chosen, a key in the variable a known provider uses is a choice: that provider, with its usual model. */
function fromEnvironment(config: VaraConfig, env: NodeJS.ProcessEnv): VaraConfig {
  if (config.provider.model || Object.keys(config.providers).length) return config
  const p = PRESETS.find((x) => x.apiKeyEnv && env[x.apiKeyEnv]?.trim() && x.suggestedModels[0])
  return p ? activate(addProviderFromPreset(config, p), p.name, p.suggestedModels[0]!) : config
}

/** The entry VARA itself made in older versions: OpenAI, no label, only the old default model, nothing set on it. */
function madeByVara(e: ProviderEntry | undefined): boolean {
  const [only, ...more] = Object.entries(e?.models ?? {})
  return !!e && !e.label && e.type === 'openai' && e.baseUrl.replace(/\/+$/, '') === DEFAULT_CONFIG.provider.baseUrl && !more.length && only?.[0] === DEFAULT_CONFIG.provider.model && !only[1].price && !only[1].thinking && only[1].contextSource !== 'manual'
}

/** Takes that entry out again where it has no key: then it never worked and was never used. `hasKey` answers for the vault. */
export async function withoutMadeUp(config: VaraConfig, hasKey: (e: ProviderEntry) => Promise<boolean>): Promise<VaraConfig> {
  const entry = config.providers['openai']
  if (!madeByVara(entry) || (await hasKey(entry!))) return config
  const { openai: _gone, ...providers } = config.providers
  if (activeProviderName(config) !== 'openai') return { ...config, providers }
  // It was in use only because nothing else was chosen: another provider that can answer takes its place.
  const bare = { ...config, provider: NO_PROVIDER, providers }
  for (const [name, e] of Object.entries(providers)) {
    const model = defaultModelFor(e)
    if (model && (await hasKey(e))) return activate(bare, name, model)
  }
  return bare
}

async function canAnswer(e: ProviderEntry): Promise<boolean> {
  if (e.keyless || (e.apiKeyEnv && process.env[e.apiKeyEnv])) return true
  if (!e.apiKeySecret) return false
  const { getSecretsForScope } = await import('../security/vault.js')
  // A vault that cannot be read says nothing about what is in it: leave everything as it is.
  return getSecretsForScope('global').then((s) => !!s[e.apiKeySecret], () => true)
}

export async function loadConfig(): Promise<VaraConfig> {
  if (!existsSync(configFile)) {
    const first = fromEnvironment({ ...DEFAULT_CONFIG, provider: NO_PROVIDER }, process.env)
    await saveConfig(first)
    return first
  }
  const raw = JSON.parse(await readFile(configFile, 'utf8')) as unknown
  const parsed = ConfigSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(`Invalid config at ${configFile}: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
  }
  return withPrices(fromEnvironment(await withoutMadeUp(ensureProviders(withoutOldDefaults(parsed.data)), canAnswer), process.env))
}

/**
 * Every setting is written to the file, defaults too, so a better default never reached anyone who had VARA already. A
 * value that is exactly an old default was not a choice: it moves to the new one. (0.9.1: the old numbers made the agent
 * forget what it had read and stop in the middle of long work.)
 */
export function withoutOldDefaults(c: VaraConfig): VaraConfig {
  const t = c.budgets.task
  const oldTask = t.maxTurns === 60 && t.maxDurationMs === 60 * 60_000 && t.maxModelCalls === 300
  const oldOutput = c.context.toolOutputChars === 6000
  if (!oldTask && !oldOutput) return c
  return {
    ...c,
    ...(oldTask ? { budgets: { ...c.budgets, task: { ...DEFAULT_CONFIG.budgets.task } } } : {}),
    ...(oldOutput ? { context: { ...c.context, toolOutputChars: DEFAULT_CONFIG.context.toolOutputChars } } : {}),
  }
}

/** Costs are worked out far from the settings: the prices known here are handed over whenever settings are read or written. */
function withPrices(c: VaraConfig): VaraConfig {
  // The provider in use comes last: its price holds when two sell a model under one name.
  const inUse = activeProviderName(c)
  const list = Object.entries(c.providers).sort(([a], [b]) => Number(a === inUse) - Number(b === inUse))
  const prices: Array<[string, ModelPricing]> = []
  for (const [, p] of list)
    for (const [id, m] of Object.entries(p.models))
      if (m.price) prices.push([id, { inputPer1M: m.price.input, outputPer1M: m.price.output, ...(m.price.cached !== undefined ? { cachedInputPer1M: m.price.cached } : {}) }])
  setOwnPrices(prices)
  return c
}

export async function saveConfig(config: VaraConfig): Promise<void> {
  withPrices(config)
  await mkdir(dirname(configFile), { recursive: true })
  await writeFile(configFile, JSON.stringify(config, null, 2), 'utf8')
}

export function budgetFor(kind: 'task' | 'goal', config: VaraConfig): Budget {
  return kind === 'task' ? config.budgets.task : config.budgets.goal
}

let writeQueue: Promise<void> = Promise.resolve()

/**
 * Fire-and-forget save for the UI: writes are serialized so rapid edits
 * (e.g. many model tests finishing at once) can never interleave on disk.
 * The last call always wins. Resolves when everything queued so far is written.
 */
export function persistConfig(config: VaraConfig): Promise<void> {
  const snapshot = JSON.parse(JSON.stringify(config)) as VaraConfig
  writeQueue = writeQueue.then(() => saveConfig(snapshot)).catch(() => {})
  return writeQueue
}
