import { MAX_SWARM_PARALLEL, MAX_SWARM_TASKS } from '../core/swarm.js'
import { ownFolderOn } from '../core/own-folders.js'
import { browserOn } from './features.js'
import { providerProblem, toolProblem } from '../core/problem.js'
import { findModel } from '../llm/registry.js'
import type { GatewayControl } from '../gateway/controller.js'
import { existsSync, statSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import type { McpServerConfig } from '../mcp/client.js'
import { MCP_PRESETS, type McpHub } from '../mcp/hub.js'
import { serverFromInput } from '../mcp/input.js'
import { CONNECTORS, connectorServer, findConnector, type Connector } from '../mcp/connectors.js'
import { beginLogin, oauthLogout, oauthSecretName, oauthStatus, type LoginHandle } from '../mcp/oauth.js'
import type { VaraConfig, ProviderEntry } from '../config/config.js'
import {
  activate,
  activeProviderName,
  addCustomProvider,
  correctCustomProvider,
  addModel,
  addProviderFromPreset,
  contextOrigin,
  defaultModelFor,
  mergeDiscovered,
  removeModel,
  removeProvider,
  secretNameFor,
  setModelContext,
  setModelStatus,
  setModelThinking,
  thinkingFor,
  validProviderName,
} from '../config/providers.js'
import { PRESETS, findPreset } from '../llm/presets.js'
import type { CheckResult, Endpoint } from '../llm/discovery.js'
import { isChatModel, keyOwner, proveProvider, type Proof } from '../llm/prove.js'
import type { ProblemCode } from '../core/problem.js'
import type { FoundModel } from '../config/providers.js'
import { sessionDir } from '../config/paths.js'
import { isSessionId, memoryFile, readNotes, writeNotes, type MemoryScope } from '../core/memory.js'
import { approveProposal, listProposals, rejectProposal } from '../core/proposals.js'
import { discoverAllSkills, scaffoldSkill, validSkillName } from '../core/skills.js'
import { validModeName, type ModeDef } from '../core/modes.js'
import { THINK_ORDER, type ThinkLevel } from '../llm/capabilities.js'
import { registerSecret, scrubAll, scrubSystem } from '../security/redact.js'
import { OutsideAgents } from './outside-api.js'
import { agentProblem, asAgent, type AgentDef } from '../core/agents.js'
import { listChanges, markUndone, reverted, undoProblem } from '../core/self-changes.js'
import { applyCostPatch, costBoard } from './cost-api.js'
import { findOllama, healthView } from './health-api.js'
import type { SelfUpdate } from '../update/self-update.js'
import { chatGptSignIn, openRouterSignIn, ownSignIn, OWN_REDIRECT } from '../signin/flows.js'
import { SignIns, type Running, type SignInView } from '../signin/attempts.js'
import { keepSignIn, signOut, whoIsIn } from '../signin/tokens.js'
import { OpenCodeControl } from '../opencode/control.js'
import { applyPermissionsPatch, permissionsView } from './permissions-api.js'
import { sharedMeter } from '../core/usage-meter.js'
import { forgetProject, scanFindings, trustedProjects } from '../security/project-trust.js'
import { audit } from '../security/audit.js'
import { approvalRules, forgetApprovalRule } from '../core/approval-rules.js'
import { addJob, getJob, listJobs, nextAfter, over, readLog, removeJob, updateJob, type Job } from '../schedule/store.js'
import { parseSpec } from '../schedule/spec.js'
import { tooWide } from '../security/wide-folders.js'
import { resolve } from 'node:path'

/** `code` and `provider`: what kind of refusal it is and whose key it was, when that is known (llm/prove.ts). */
export type MResult<T> = { ok: true; value: T } | { ok: false; status: 400 | 404 | 409 | 502; error: string; code?: ProblemCode; provider?: string }
const bad = (error: string, status: 400 | 404 | 409 | 502 = 400): { ok: false; status: 400 | 404 | 409 | 502; error: string } => ({ ok: false, status, error })
const good = <T>(value: T): { ok: true; value: T } => ({ ok: true, value })

/** Everything the manager touches outside itself, injectable so tests never hit a network or a vault. */
export interface ManagerDeps {
  config(): VaraConfig
  /** Persist the new config and make it live (rebuild the provider, sync MCP). Throws a readable error to refuse it. */
  /** Saves and applies; returns what was really applied (a hosted lock may keep some of the old values). */
  apply(next: VaraConfig): Promise<VaraConfig | void>
  hub: McpHub
  cwd: string
  discover(ep: Endpoint): Promise<FoundModel[]>
  check(ep: Endpoint, model: string): Promise<CheckResult>
  endpoint(entry: ProviderEntry): Promise<Endpoint>
  saveKey(name: string, value: string): Promise<void>
  deleteKey(name: string): Promise<boolean>
  /** Names of the secrets already in the vault (never their values). */
  secretNames(): Promise<string[]>
  keyState(entry: ProviderEntry): Promise<'vault' | 'env' | 'none' | 'not needed'>
  mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]>
  /** For the list of outside agents and their downloads (tests put their own here). */
  fetchImpl?: typeof fetch
  /** Messaging gateways (Telegram). Absent where they are not offered. */
  gateway?: GatewayControl
  /**
   * Run one scheduled job now, with this host's current config and provider. Absent where the host
   * cannot run jobs (the screen then says so instead of pretending). The job's own mark/log are the
   * runner's (schedule/run.ts); the manager only starts it and refuses a second run of the same job.
   */
  scheduleRun?: (job: Job) => Promise<{ ok: boolean; note: string }>
  /** Sign-ins to providers, and OpenCode (tests put their own here). */
  signIn?: { chatgpt: typeof chatGptSignIn; openrouter: typeof openRouterSignIn; own: typeof ownSignIn }
  opencode?: OpenCodeControl
  /** Updating this program from its own page. Absent where nothing can restart it. */
  selfUpdate?: SelfUpdate
}

/** Short answers to a provider's questions (a region, a company's address). */
const words = (v: unknown): Record<string, string> => Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>).slice(0, 20).map(([k, x]) => [k.slice(0, 60), text(x, 300)]))

const MODEL_RE = /^[\w.:/@+\-[\] ]{1,200}$/
const MIN = 60_000

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const int = (v: unknown, min: number, max: number): number | undefined => {
  const n = num(v)
  return n !== undefined && Number.isInteger(n) && n >= min && n <= max ? n : undefined
}
const text = (v: unknown, max = 500): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** The vault name of a custom MCP server's key — always derived, never chosen by the caller. */
export const mcpKeySecret = (server: string): string => `MCP_${server.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_KEY`
/** Headers a key may not go in (they are the transport's own, or would change where the request goes). */
const RESERVED_HEADERS = new Set(['host', 'content-length', 'content-type', 'accept', 'connection', 'transfer-encoding', 'mcp-session-id', 'cookie', 'te', 'upgrade', 'proxy-authorization'])

/** A key the owner typed for a remote MCP server: where it goes, validated; the value only ever reaches the vault. */
function parseKeyAuth(body: unknown): { header: string; key: string } | string {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const key = typeof b['key'] === 'string' ? b['key'].trim() : ''
  if (!key) return 'Paste the key or token.'
  if (key.length > 4_000) return 'That key is too long (4000 characters at most).'
  if (/[\r\n\0]/.test(key)) return 'The key cannot contain line breaks.'
  const header = typeof b['header'] === 'string' && b['header'].trim() ? b['header'].trim() : 'Authorization'
  if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(header)) return 'Header name: letters, digits and - only (e.g. Authorization or X-API-Key).'
  if (RESERVED_HEADERS.has(header.toLowerCase())) return `The key cannot go in the ${header} header.`
  return { header, key }
}

/** How a configured server signs in, as the settings screen shows it (names only, never values). */
function authOf(name: string, cfg: McpServerConfig): { auth: 'none' | 'key' | 'oauth'; keyHeader?: string } {
  if (cfg.oauth) return { auth: 'oauth' }
  if (cfg.bearerSecret) return { auth: 'key', keyHeader: 'Authorization' }
  const ref = `\${${mcpKeySecret(name)}}`
  const h = Object.entries(cfg.headers ?? {}).find(([, v]) => v.includes(ref) || /\$\{[A-Za-z_][A-Za-z0-9_]*\}/.test(v))
  return h ? { auth: 'key', keyHeader: h[0] } : { auth: 'none' }
}

/**
 * Owner-only management of providers, models, settings, skills and MCP servers — what the
 * terminal has in /providers, /settings, /skills and /mcp. Every change goes through one
 * serialised queue (`update`) so two clicks can never overwrite each other, and secrets only
 * ever travel one way: into the vault. No key is ever returned.
 */
/** The end of a day typed as YYYY-MM-DD (this machine's day). Undefined: no end. Null: not a day to come. */
function endOf(raw: unknown): string | undefined | null {
  if (raw === undefined || raw === null || raw === '') return undefined
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? new Date(`${String(raw)}T23:59:59`) : null
  return d && !Number.isNaN(d.getTime()) && d.getTime() > Date.now() ? d.toISOString() : null
}

export class Manager {
  private queue: Promise<unknown> = Promise.resolve()
  /** OAuth sign-ins in progress (one per connector). Holds an address, never a token. */
  private logins = new Map<string, { handle: LoginHandle; state: 'pending' | 'done' | 'error'; error: string; authUrl: string; redirectUri: string }>()

  /** Coding agents of other makers (server/outside-api.ts). */
  private readonly outside: OutsideAgents

  constructor(private readonly d: ManagerDeps) {
    this.outside = new OutsideAgents(() => d.config(), (fn) => this.update(fn), d.fetchImpl ? { fetchImpl: d.fetchImpl } : {})
  }

  /** Apply `fn` to the latest config, one change at a time. */
  private update(fn: (c: VaraConfig) => VaraConfig): Promise<VaraConfig> {
    const run = async (): Promise<VaraConfig> => {
      const next = fn(this.d.config())
      return (await this.d.apply(next)) ?? next
    }
    const p = this.queue.then(run, run)
    this.queue = p.catch(() => {})
    return p
  }

  private async guard<T>(fn: () => Promise<T>): Promise<MResult<T>> {
    try {
      return good(await fn())
    } catch (err) {
      return bad(scrubAll((err as Error).message))
    }
  }

  /* ---------------- providers ---------------- */

  async providers(): Promise<unknown> {
    const cfg = this.d.config()
    const active = activeProviderName(cfg)
    const rows = await Promise.all(
      Object.entries(cfg.providers).map(async ([name, e]) => ({
        name,
        label: e.label ?? findPreset(name)?.label ?? name,
        type: e.type,
        baseUrl: e.baseUrl,
        keyless: e.keyless,
        key: await this.d.keyState(e).catch(() => 'none' as const),
        ...(await whoIsIn(e.apiKeySecret).then((w) => (w ? { signedIn: w } : {}))),
        active: name === active,
        models: Object.entries(e.models).map(([id, m]) => {
          const t = thinkingFor(cfg, id, name)
          const ctx = contextOrigin(cfg, name, id)
          return {
            id,
            status: m.status,
            // Said only when it is so: a model that answers with vectors, sound or pictures cannot do this work.
            ...(isChatModel(id) ? {} : { chat: false }),
            ...(m.statusDetail ? { statusDetail: scrubAll(m.statusDetail) } : {}),
            ...(m.status === 'fail' ? { problem: providerProblem(m.statusDetail ?? '') } : {}),
            ...(m.checkedAt ? { checkedAt: m.checkedAt } : {}),
            active: name === active && id === cfg.provider.model,
            contextTokens: ctx.windowTokens,
            contextOrigin: ctx.origin,
            ...(m.maxOutputTokens ? { maxOutputTokens: m.maxOutputTokens } : {}),
            ...priceOf(id),
            thinking: t.support ? { levels: t.support.levels, level: t.level ?? t.support.default, note: t.support.note } : null,
          }
        }),
      })),
    )
    return {
      active: { name: active, model: cfg.provider.model },
      providers: rows,
      presets: PRESETS.map((p) => ({ name: p.name, label: p.label, type: p.type, baseUrl: p.baseUrl, keyless: p.keyless === true, note: p.note, added: !!cfg.providers[p.name], ...(p.signIn ? { signIn: p.signIn } : {}) })),
    }
  }

  /**
   * Ask the provider before anything is kept (`check: true`, what the forms send): a key that is refused, an address
   * with nothing behind it or a model that is not there is said now, not at the first message. Null: nothing to ask.
   */
  private async prove(ep: Endpoint, keyless: boolean, body: Record<string, unknown>, preset?: string, suggested?: string[]): Promise<Proof | null> {
    if (body['check'] !== true || (!ep.apiKey && !keyless)) return null
    // Not sent to the wrong company at all: the key says whose it is.
    const owner = keyOwner(ep.apiKey)
    if (preset && owner && owner !== preset) return { ok: false, code: 'wrong_provider', provider: owner, detail: `This key looks like one from ${findPreset(owner)?.label ?? owner}, not ${findPreset(preset)?.label ?? preset}.` }
    const model = text(body['model'], 200)
    return proveProvider(ep, { ...(model ? { model } : {}), ...(suggested ? { suggested } : {}) }, this.d)
  }

  private refused(p: Proof & { ok: false }): MResult<never> {
    return { ok: false, status: 400, error: scrubAll(p.detail), code: p.code, ...(p.provider ? { provider: p.provider } : {}) }
  }

  /** What the proof found goes in with the provider: its models, the one that answered, and that one in use when asked for. */
  private async keep(name: string, p: Proof & { ok: true }, body: Record<string, unknown>): Promise<void> {
    await this.update((c) => {
      let next = p.found ? mergeDiscovered(c, name, p.found) : c
      if (p.model) {
        next = addModel(next, name, p.model)
        if (p.check) next = setModelStatus(next, name, p.model, p.check.status, scrubAll(p.check.detail))
      }
      return (body['use'] === true || !c.provider.model) && p.model ? activate(next, name, p.model) : next
    })
  }

  private async added(name: string, p: Proof | null): Promise<unknown> {
    const now = (await this.providers()) as object
    return p?.ok ? { ...now, proven: { name, ...(p.model ? { model: p.model } : {}), ...(p.note ? { note: p.note } : {}), ...(p.baseUrl ? { baseUrl: p.baseUrl } : {}) } } : now
  }

  async addProvider(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const apiKey = text(body['apiKey'], 4_000)
    const wanted = findPreset(text(body['preset'], 40))
    const own = (body['custom'] ?? null) as Record<string, unknown> | null
    let proof: Proof | null = null
    // Nothing to ask about a name that is taken or an address that is not one: those are refused below, in their own words.
    if (wanted && !this.d.config().providers[wanted.name]) {
      proof = await this.prove({ type: wanted.type, baseUrl: wanted.baseUrl, apiKey, ...(wanted.flavor ? { flavor: wanted.flavor } : {}) }, wanted.keyless === true, body, wanted.name, wanted.suggestedModels)
    } else if (own && !body['preset'] && validProviderName(text(own['name'], 40).toLowerCase()) && /^https?:\/\//i.test(text(own['baseUrl'], 300))) {
      proof = await this.prove({ type: own['type'] === 'anthropic' ? 'anthropic' : 'openai', baseUrl: text(own['baseUrl'], 300).replace(/\/+$/, ''), apiKey: own['keyless'] === true ? '' : apiKey }, own['keyless'] === true, body)
      if (proof?.ok && proof.baseUrl) body = { ...body, custom: { ...own, baseUrl: proof.baseUrl } }
    }
    if (proof && !proof.ok) return this.refused(proof)
    let name = ''
    const res = await this.guard(async () => {
      // There already: this is a second try, with a better key or address.
      const again = text((body['custom'] as Record<string, unknown> | undefined)?.['name'], 40).toLowerCase()
      if (!text(body['preset'], 40) && this.d.config().providers[again]) return this.correctProvider(again, body['custom'] as Record<string, unknown>, apiKey)
      await this.update((c) => {
        const presetName = text(body['preset'], 40)
        if (presetName) {
          const preset = findPreset(presetName)
          if (!preset) throw new Error(`Unknown preset "${presetName}".`)
          if (c.providers[preset.name]) throw new Error(`"${preset.name}" is already added.`)
          name = preset.name
          return addProviderFromPreset(c, preset)
        }
        const custom = (body['custom'] ?? {}) as Record<string, unknown>
        name = text(custom['name'], 40).toLowerCase()
        const type = custom['type'] === 'anthropic' ? 'anthropic' : 'openai'
        return addCustomProvider(c, { name, type, baseUrl: text(custom['baseUrl'], 300), keyless: custom['keyless'] === true })
      })
      if (apiKey) await this.setKey(name, apiKey)
    })
    if (!res.ok) return res
    if (!name) name = text(own?.['name'], 40).toLowerCase()
    if (proof?.ok) {
      const kept = await this.guard(() => this.keep(name, proof as Proof & { ok: true }, body))
      if (!kept.ok) return kept
    } else if ((body['use'] === true || !this.d.config().provider.model) && (apiKey || own?.['keyless'] === true)) {
      // Kept without a check, as the person asked: still the one they want to use.
      const id = text(body['model'], 200) || defaultModelFor(this.d.config().providers[name]!)
      if (id) await this.guard(() => this.update((c) => activate(c, name, id)))
    }
    return good(await this.added(name, proof))
  }

  private async correctProvider(name: string, custom: Record<string, unknown>, apiKey: string): Promise<void> {
    const preset = findPreset(name)
    if (preset) throw new Error(`"${name}" is the name of ${preset.label}, which is added already. Choose another name.`)
    const input = { name, type: custom['type'] === 'anthropic' ? ('anthropic' as const) : ('openai' as const), baseUrl: text(custom['baseUrl'], 300), keyless: custom['keyless'] === true }
    const fix = (c: VaraConfig): VaraConfig => correctCustomProvider(c, input, !!apiKey)
    // Checked first, then the key, then the address: the old key never meets a new server.
    fix(this.d.config())
    if (apiKey && !input.keyless) await this.d.saveKey(secretNameFor(name), apiKey)
    await this.update(fix)
  }

  private async setKey(name: string, key: string): Promise<void> {
    const entry = this.d.config().providers[name]
    if (!entry) throw new Error(`Unknown provider "${name}".`)
    if (entry.keyless) throw new Error('This provider needs no key.')
    const secret = entry.apiKeySecret || secretNameFor(name)
    await this.d.saveKey(secret, key)
    // The active provider is rebuilt so the new key works immediately.
    if (name === activeProviderName(this.d.config())) await this.update((c) => c)
    // A provider added without a secret name gets one now.
    if (!entry.apiKeySecret) await this.update((c) => ({ ...c, providers: { ...c.providers, [name]: { ...c.providers[name]!, apiKeySecret: secret } } }))
  }

  async putKey(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const key = text(body['apiKey'], 4_000)
    if (!key) return bad('Paste the API key first.')
    const entry = this.d.config().providers[name]
    const known = findPreset(name)
    const proof = entry && !entry.keyless ? await this.prove({ type: entry.type, baseUrl: entry.baseUrl, apiKey: key, ...(entry.flavor ? { flavor: entry.flavor } : {}) }, false, body, known && known.baseUrl === entry.baseUrl ? name : undefined, known?.suggestedModels) : null
    if (proof && !proof.ok) return this.refused(proof)
    const r = await this.guard(async () => {
      await this.setKey(name, key)
      if (proof?.ok) await this.keep(name, proof, body)
    })
    return r.ok ? good(await this.added(name, proof)) : r
  }

  async deleteProviderKey(name: string): Promise<MResult<unknown>> {
    const entry = this.d.config().providers[name]
    if (!entry) return bad('No such provider.', 404)
    if (await whoIsIn(entry.apiKeySecret)) await signOut(entry.apiKeySecret)
    else if (entry.apiKeySecret) await this.d.deleteKey(entry.apiKeySecret).catch(() => false)
    return good(await this.providers())
  }

  async removeProvider(name: string): Promise<MResult<unknown>> {
    if (!this.d.config().providers[name]) return bad('No such provider.', 404)
    const r = await this.guard(() => this.update((c) => removeProvider(c, name)))
    return r.ok ? good(await this.providers()) : r
  }

  /* ---------------- signing in, and OpenCode ---------------- */

  private readonly signIns = new SignIns()
  private get openCode(): OpenCodeControl {
    return (this.oc ??= this.d.opencode ?? new OpenCodeControl())
  }
  private oc: OpenCodeControl | undefined

  /** A provider the person is signed in to now: in the list with the models it offers, and in use when nothing was. */
  private async bring(name: string, add: (c: VaraConfig) => VaraConfig, use: boolean): Promise<void> {
    await this.update((c) => (c.providers[name] ? c : add(c)))
    const found = await this.d.discover(await this.d.endpoint(this.d.config().providers[name]!)).catch((e: Error) => e)
    if (!(found instanceof Error)) await this.update((c) => mergeDiscovered(c, name, found))
    const now = this.d.config()
    const model = defaultModelFor(now.providers[name]!)
    // The provider that is in use is built again, with what it is signed in with now.
    if (name === activeProviderName(now)) await this.update((c) => c)
    else if (model && (use || !now.provider.model)) await this.update((c) => activate(c, name, model))
    if (found instanceof Error && !model) throw new Error(`you are signed in, but the list of models did not come: ${found.message}`)
  }

  async signIn(body: Record<string, unknown>): Promise<MResult<SignInView>> {
    const f = this.d.signIn ?? { chatgpt: chatGptSignIn, openrouter: openRouterSignIn, own: ownSignIn }
    const what = text(body['what'], 20)
    const use = body['use'] === true
    const begin = async (): Promise<SignInView> => {
      if (what === 'chatgpt') {
        const a = await f.chatgpt()
        return this.signIns.begin({ url: a.url, paste: 'address', done: a.done, take: a.paste, cancel: a.cancel }, async () => {
          await keepSignIn(secretNameFor('chatgpt'), await a.done)
          await this.bring('chatgpt', (c) => addProviderFromPreset(c, findPreset('chatgpt')!), use)
        })
      }
      if (what === 'openrouter') {
        const a = await f.openrouter()
        return this.signIns.begin({ url: a.url, paste: 'address', done: a.done, take: a.paste, cancel: a.cancel }, async () => {
          await this.update((c) => (c.providers['openrouter'] ? c : addProviderFromPreset(c, findPreset('openrouter')!)))
          await this.setKey('openrouter', await a.done)
          await this.bring('openrouter', (c) => c, use)
        })
      }
      if (what === 'own') {
        const own = (body['own'] ?? {}) as Record<string, unknown>
        const name = text(own['name'], 40).toLowerCase()
        const input = { name, type: own['type'] === 'anthropic' ? ('anthropic' as const) : ('openai' as const), baseUrl: text(own['baseUrl'], 300) }
        // Everything that can be wrong with it is said before the browser opens.
        if (findPreset(name)) throw new Error(`"${name}" is the name of ${findPreset(name)!.label}. Choose another name.`)
        const there = this.d.config().providers[name]
        if (!there) addCustomProvider(this.d.config(), input)
        const a = await f.own({ authorizeUrl: text(own['authorizeUrl'], 500), tokenUrl: text(own['tokenUrl'], 500), clientId: text(own['clientId'], 300), clientSecret: text(own['clientSecret'], 500), scope: text(own['scope'], 500) })
        return this.signIns.begin({ url: a.url, paste: 'address', done: a.done, take: a.paste, cancel: a.cancel }, async () => {
          await this.update((c) => (c.providers[name] ? c : addCustomProvider(c, input)))
          await keepSignIn(this.d.config().providers[name]!.apiKeySecret || secretNameFor(name), await a.done)
          await this.bring(name, (c) => c, use)
        })
      }
      if (what === 'opencode') {
        const run: Running = await this.openCode.signIn(text(body['provider'], 80), Number(body['method']) || 0, words(body['inputs']))
        return this.signIns.begin(run, () => this.bringOpenCode(use))
      }
      throw new Error('what must be chatgpt, openrouter, opencode or own')
    }
    try {
      return good(await begin())
    } catch (e) {
      return bad(scrubAll((e as Error).message))
    }
  }

  private bringOpenCode(use: boolean): Promise<void> {
    return this.bring('opencode', (c) => addProviderFromPreset(c, findPreset('opencode')!), use)
  }

  /** What is asked of OpenCode from its page in the settings. */
  async openCodeDo(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const what = text(body['do'], 20)
    const provider = text(body['provider'], 80)
    const r = await this.guard(async () => {
      if (what === 'install') this.openCode.install()
      else if (what === 'add') await this.bringOpenCode(body['use'] === true)
      else if (what === 'key') {
        const key = text(body['key'], 4_000)
        if (!provider || !key) throw new Error('Paste the API key first.')
        registerSecret(key, 'OPENCODE_KEY')
        await this.openCode.key(provider, key, words(body['inputs']))
        await this.bringOpenCode(false)
      } else if (what === 'forget') {
        await this.openCode.forget(provider)
        await this.bringOpenCode(false)
      } else throw new Error('do must be install, add, key or forget')
    })
    return r.ok ? good(await this.openCode.state()) : r
  }

  /** Fetch the provider's own model list and merge it in. */
  async refresh(name: string): Promise<MResult<unknown>> {
    const entry = this.d.config().providers[name]
    if (!entry) return bad('No such provider.', 404)
    let found: FoundModel[]
    try {
      found = await this.d.discover(await this.d.endpoint(entry))
    } catch (err) {
      return bad(scrubAll((err as Error).message), 502)
    }
    const r = await this.guard(() => this.update((c) => mergeDiscovered(c, name, found)))
    return r.ok ? good({ found: found.length, ...((await this.providers()) as object) }) : r
  }

  /** Prove one model (or all of them, a few at a time) with a real tiny request. */
  async test(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const entry = this.d.config().providers[name]
    if (!entry) return bad('No such provider.', 404)
    const one = text(body['model'], 200)
    const ids = one ? [one] : Object.keys(entry.models).slice(0, 40)
    if (!ids.length) return bad('This provider has no models yet. Fetch the list first.')
    let ep: Endpoint
    try {
      ep = await this.d.endpoint(entry)
    } catch (err) {
      return bad(scrubAll((err as Error).message))
    }
    const results = await this.d.mapLimit(ids, 4, async (id) => ({ id, r: await this.d.check(ep, id) }))
    const r = await this.guard(() =>
      this.update((c) => {
        let next = c
        for (const { id, r } of results) if (next.providers[name]?.models[id]) next = setModelStatus(next, name, id, r.status, scrubAll(r.detail))
        return next
      }),
    )
    return r.ok ? good(await this.providers()) : r
  }

  /** add / remove / context / thinking for one model. */
  async model(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const entry = this.d.config().providers[name]
    if (!entry) return bad('No such provider.', 404)
    const action = text(body['action'], 20)
    const id = text(body['id'], 200)
    if (!id || !MODEL_RE.test(id)) return bad('Model id looks wrong.')
    const r = await this.guard(() =>
      this.update((c) => {
        if (action === 'add') return addModel(c, name, id)
        if (action === 'remove') return removeModel(c, name, id)
        if (!c.providers[name]?.models[id]) throw new Error('No such model.')
        if (action === 'context') {
          const patch: Parameters<typeof setModelContext>[3] = {}
          if ('price' in body) {
            const p = body['price'] as { input?: unknown; output?: unknown } | null
            const usd = (v: unknown): number => {
              if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100_000) throw new Error('Price: dollars per million tokens, in and out (e.g. 0.27 and 1.1).')
              return v
            }
            patch.price = p === null ? null : { input: usd(p?.input), output: usd(p?.output) }
          }
          if ('contextWindow' in body) patch.contextWindow = body['contextWindow'] === null ? null : (int(body['contextWindow'], 512, 20_000_000) ?? (() => { throw new Error('Context window: a whole number of tokens (e.g. 128000).') })())
          if ('maxOutputTokens' in body) patch.maxOutputTokens = body['maxOutputTokens'] === null ? null : (int(body['maxOutputTokens'], 16, 2_000_000) ?? (() => { throw new Error('Max output: a whole number of tokens.') })())
          return setModelContext(c, name, id, patch)
        }
        if (action === 'thinking') {
          const level = body['level'] as ThinkLevel
          const support = thinkingFor(c, id, name).support
          if (!support) throw new Error(`${id} has no thinking control on this endpoint.`)
          if (!THINK_ORDER.includes(level) || !support.levels.includes(level)) throw new Error(`${id} supports: ${support.levels.join(', ')}`)
          return setModelThinking(c, name, id, level)
        }
        throw new Error('Unknown action.')
      }),
    )
    return r.ok ? good(await this.providers()) : r
  }

  /** Make a provider + model the one new sessions use. */
  async activate(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const name = text(body['name'], 40)
    const entry = this.d.config().providers[name]
    if (!entry) return bad('No such provider.', 404)
    const model = text(body['model'], 200) || defaultModelFor(entry)
    if (!model) return bad('Pick a model, or fetch the list first.')
    const r = await this.guard(() => this.update((c) => activate(c, name, model)))
    return r.ok ? good(await this.providers()) : r
  }

  /* ---------------- settings ---------------- */

  settings(): unknown {
    const c = this.d.config()
    const b = (k: 'task' | 'goal') => ({ maxTurns: c.budgets[k].maxTurns, maxMinutes: Math.round(c.budgets[k].maxDurationMs / MIN), maxModelCalls: c.budgets[k].maxModelCalls })
    return {
      agent: { autoIntent: c.agent.autoIntent, defaultMode: c.agent.defaultMode, shellApproval: c.agent.shellApproval, privacy: c.agent.privacy, approvalTimeoutMin: c.agent.approvalTimeoutMin, otherChats: c.agent.otherChats, otherFiles: c.agent.otherFiles, ownFolder: ownFolderOn(c), cheapModel: c.agent.cheapModel, browser: browserOn(c.agent), desktop: c.agent.desktop, webSearch: { enabled: c.agent.webSearch.enabled, fetch: c.agent.webSearch.fetch, providers: c.agent.webSearch.providers } },
      defaultVerifyCommand: c.defaultVerifyCommand,
      allowPublish: c.allowPublish,
      swarm: { maxTasks: c.swarm.maxTasks, maxParallel: c.swarm.maxParallel, maxModelCalls: c.swarm.maxModelCalls, maxCostUsd: c.swarm.maxCostUsd, most: { tasks: MAX_SWARM_TASKS, parallel: MAX_SWARM_PARALLEL } },
      updates: { check: c.updates.check, channel: c.updates.channel, intervalMinutes: c.updates.intervalMinutes },
      budgets: { task: b('task'), goal: b('goal') },
      context: { windowTokens: c.context.windowTokens ?? null, maxOutputTokens: c.context.maxOutputTokens },
    }
  }

  async patchSettings(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const r = await this.guard(() =>
      this.update((c) => {
        let n = c
        const agent = body['agent'] as Record<string, unknown> | undefined
        if (agent) {
          n = { ...n, agent: { ...n.agent } }
          if (typeof agent['autoIntent'] === 'boolean') n.agent.autoIntent = agent['autoIntent']
          if (typeof agent['otherFiles'] === 'boolean') n.agent.otherFiles = agent['otherFiles']
          if (typeof agent['ownFolder'] === 'boolean') n.agent.ownFolder = agent['ownFolder']
          if (typeof agent['browser'] === 'boolean') Object.assign(n.agent, { browser: agent['browser'], browserSet: true })
          if (typeof agent['desktop'] === 'boolean') n.agent.desktop = agent['desktop']
          const ws = agent['webSearch'] as Record<string, unknown> | undefined
          if (ws) {
            n.agent.webSearch = { ...n.agent.webSearch }
            if (typeof ws['enabled'] === 'boolean') n.agent.webSearch.enabled = ws['enabled']
            if (typeof ws['fetch'] === 'boolean') n.agent.webSearch.fetch = ws['fetch']
          }
          if (agent['defaultMode'] === 'plan' || agent['defaultMode'] === 'build') n.agent.defaultMode = agent['defaultMode']
          if (agent['shellApproval'] === 'risky' || agent['shellApproval'] === 'all' || agent['shellApproval'] === 'off') n.agent.shellApproval = agent['shellApproval']
          if (agent['privacy'] === 'ask' || agent['privacy'] === 'block' || agent['privacy'] === 'open') n.agent.privacy = agent['privacy']
          if (typeof agent['approvalTimeoutMin'] === 'number' && Number.isInteger(agent['approvalTimeoutMin']) && agent['approvalTimeoutMin'] >= 0 && agent['approvalTimeoutMin'] <= 1440) n.agent.approvalTimeoutMin = agent['approvalTimeoutMin']
          if (agent['otherChats'] === 'off' || agent['otherChats'] === 'workspace' || agent['otherChats'] === 'all') n.agent.otherChats = agent['otherChats']
          if (typeof agent['cheapModel'] === 'string') n.agent.cheapModel = text(agent['cheapModel'], 200)
        }
        if (typeof body['defaultVerifyCommand'] === 'string') n = { ...n, defaultVerifyCommand: text(body['defaultVerifyCommand'], 500) }
        if (typeof body['allowPublish'] === 'boolean') n = { ...n, allowPublish: body['allowPublish'] }
        const swarm = body['swarm'] as Record<string, unknown> | undefined
        if (swarm) {
          const next = { ...n.swarm }
          if ('maxTasks' in swarm) next.maxTasks = int(swarm['maxTasks'], 1, MAX_SWARM_TASKS) ?? (() => { throw new Error(`Agents per run: a whole number from 1 to ${MAX_SWARM_TASKS}.`) })()
          if ('maxParallel' in swarm) next.maxParallel = int(swarm['maxParallel'], 1, MAX_SWARM_PARALLEL) ?? (() => { throw new Error(`At the same time: a whole number from 1 to ${MAX_SWARM_PARALLEL}.`) })()
          if ('maxModelCalls' in swarm) next.maxModelCalls = int(swarm['maxModelCalls'], 1, 1_000_000) ?? (() => { throw new Error('Model calls: a whole number >= 1.') })()
          if ('maxCostUsd' in swarm) {
            const v = swarm['maxCostUsd']
            if (v === null) next.maxCostUsd = null
            else if (typeof v === 'number' && Number.isFinite(v) && v > 0) next.maxCostUsd = v
            else throw new Error('Cost cap: a positive amount in USD, or empty for none.')
          }
          n = { ...n, swarm: next }
        }
        const updates = body['updates'] as Record<string, unknown> | undefined
        if (updates && typeof updates['check'] === 'boolean') n = { ...n, updates: { ...n.updates, check: updates['check'] } }
        if (updates && (updates['channel'] === 'stable' || updates['channel'] === 'beta')) n = { ...n, updates: { ...n.updates, channel: updates['channel'] } }
        if (updates && typeof updates['intervalMinutes'] === 'number' && Number.isInteger(updates['intervalMinutes']) && updates['intervalMinutes'] >= 5 && updates['intervalMinutes'] <= 1440)
          n = { ...n, updates: { ...n.updates, intervalMinutes: updates['intervalMinutes'] } }
        const budgets = body['budgets'] as Record<string, Record<string, unknown>> | undefined
        if (budgets) {
          const next = { task: { ...n.budgets.task }, goal: { ...n.budgets.goal } }
          for (const k of ['task', 'goal'] as const) {
            const src = budgets[k]
            if (!src) continue
            if ('maxTurns' in src) next[k].maxTurns = int(src['maxTurns'], 0, 100_000) ?? (() => { throw new Error('Max turns: a whole number, 0 for no limit.') })()
            if ('maxMinutes' in src) next[k].maxDurationMs = (int(src['maxMinutes'], 0, 100_000) ?? (() => { throw new Error('Max minutes: a whole number, 0 for no limit.') })()) * MIN
            if ('maxModelCalls' in src) next[k].maxModelCalls = int(src['maxModelCalls'], 0, 1_000_000) ?? (() => { throw new Error('Max model calls: a whole number, 0 for no limit.') })()
          }
          n = { ...n, budgets: next }
        }
        const ctx = body['context'] as Record<string, unknown> | undefined
        if (ctx) {
          const next = { ...n.context }
          if ('windowTokens' in ctx) {
            if (ctx['windowTokens'] === null) delete next.windowTokens
            else next.windowTokens = int(ctx['windowTokens'], 512, 20_000_000) ?? (() => { throw new Error('Context window: a whole number of tokens, or empty for automatic.') })()
          }
          if ('maxOutputTokens' in ctx) next.maxOutputTokens = int(ctx['maxOutputTokens'], 16, 2_000_000) ?? (() => { throw new Error('Reserved output: a whole number of tokens.') })()
          n = { ...n, context: next }
        }
        return n
      }),
    )
    return r.ok ? good(this.settings()) : r
  }

  /* ---------------- skills ---------------- */

  async skills(): Promise<unknown> {
    const all = await discoverAllSkills(this.d.cwd, this.d.config().skills.disabled)
    return all.map((s) => ({ name: s.name, description: s.description, source: s.source, enabled: s.enabled, body: s.body, editable: s.source !== 'builtin', warnings: s.source === 'builtin' ? [] : scanFindings(`${s.description}\n${s.body}`) }))
  }

  async createSkill(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const name = text(body['name'], 40).toLowerCase()
    if (!validSkillName(name)) return bad('Skill name: lowercase letters, digits, "-" or "_" (max 40).')
    const scope = body['scope'] === 'project' ? 'project' : 'user'
    const r = await this.guard(() => scaffoldSkill(name, scope, this.d.cwd))
    return r.ok ? good(await this.skills()) : r
  }

  async patchSkill(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const all = await discoverAllSkills(this.d.cwd, this.d.config().skills.disabled)
    const skill = all.find((s) => s.name === name)
    if (!skill) return bad('No such skill.', 404)
    if (typeof body['content'] === 'string') {
      if (skill.source === 'builtin' || !skill.path || !existsSync(skill.path)) return bad('Built-in skills cannot be edited. Create your own with the same name to override it.')
      const content = String(body['content']).slice(0, 100_000)
      if (!content.trim()) return bad('A skill cannot be empty.')
      await writeFile(skill.path, content, 'utf8')
    }
    if (typeof body['enabled'] === 'boolean') {
      const r = await this.guard(() =>
        this.update((c) => {
          const off = new Set(c.skills.disabled)
          if (body['enabled']) off.delete(name)
          else off.add(name)
          return { ...c, skills: { ...c.skills, disabled: [...off] } }
        }),
      )
      if (!r.ok) return r
    }
    return good(await this.skills())
  }

  /** The raw file of an editable skill (front matter included), for the editor. */
  async skillSource(name: string): Promise<MResult<{ content: string }>> {
    const all = await discoverAllSkills(this.d.cwd, [])
    const skill = all.find((s) => s.name === name)
    if (!skill) return bad('No such skill.', 404)
    if (skill.path && existsSync(skill.path)) return good({ content: await readFile(skill.path, 'utf8') })
    return good({ content: `---\nname: ${skill.name}\ndescription: ${skill.description}\n---\n${skill.body}\n` })
  }

  /* ---------------- MCP ---------------- */

  mcp(): unknown {
    const servers = this.d.config().mcp.servers as Record<string, McpServerConfig>
    return {
      servers: this.d.hub.view(servers).map((v) => ({
        name: v.name,
        status: v.status,
        tools: v.tools,
        error: scrubAll(v.error),
        needsAuth: v.needsAuth,
        ...authOf(v.name, v.config),
        enabled: v.config.enabled !== false,
        kind: v.config.url ? 'remote' : 'local',
        target: v.config.url ?? [v.config.command, ...(v.config.args ?? [])].join(' '),
        toolList: v.status === 'ready' ? this.d.hub.toolsOf(v.name) : [],
        ...(findConnector(v.name) ? { connector: true } : {}),
      })),
      presets: MCP_PRESETS.map((p) => ({ name: p.name, label: p.label, note: p.note, added: !!servers[p.name] })),
    }
  }

  async addMcp(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const presetName = text(body['preset'], 40)
    let name = text(body['name'], 31)
    let server: McpServerConfig | string
    if (presetName) {
      const preset = MCP_PRESETS.find((p) => p.name === presetName)
      if (!preset) return bad('Unknown preset.')
      name = preset.name
      server = { ...preset.config, enabled: true }
    } else {
      server = serverFromInput(text(body['input'], 2_000))
    }
    if (typeof server === 'string') return bad(server)
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,30}$/.test(name)) return bad('Name: letters, digits, "-" or "_" (max 31).')
    if (this.d.config().mcp.servers[name]) return bad(`"${name}" already exists.`)
    const auth = (body['auth'] && typeof body['auth'] === 'object' ? body['auth'] : { type: 'none' }) as Record<string, unknown>
    let secret: string | null = null
    if (auth['type'] === 'key') {
      if (!server.url) return bad('A key is only for a server reached by URL; a local command gets its keys as environment variables.')
      const k = parseKeyAuth(auth)
      if (typeof k === 'string') return bad(k)
      const taken = this.secretTaken(mcpKeySecret(name), name)
      if (taken) return bad(taken, 409)
      secret = mcpKeySecret(name)
      server = withKey(server, k.header, secret)
      await this.d.saveKey(secret, k.key)
    } else if (auth['type'] === 'oauth') {
      if (!server.url) return bad('A browser sign-in is only for a server reached by URL.')
      const clash = this.oauthClash(name)
      if (clash) return bad(clash, 409)
      server = { ...server, oauth: true }
    } else if (auth['type'] !== undefined && auth['type'] !== 'none') {
      return bad('Unknown sign-in type.')
    }
    const entry = server
    const r = await this.guard(() =>
      this.update((c) => {
        if (c.mcp.servers[name]) throw new Error(`"${name}" already exists.`)
        return { ...c, mcp: { ...c.mcp, servers: { ...c.mcp.servers, [name]: { args: [], env: {}, secretEnv: [], headers: {}, ...entry, enabled: true } as never } } }
      }),
    )
    if (!r.ok && secret) await this.d.deleteKey(secret).catch(() => false)
    return r.ok ? good(this.mcp()) : r
  }

  /** Another server, provider or connector already uses this vault name: never overwrite its key. */
  private secretTaken(secret: string, server: string): string | null {
    const cfg = this.d.config()
    for (const [n, e] of Object.entries(cfg.providers)) if (e.apiKeySecret === secret) return `The vault name ${secret} belongs to provider "${n}". Choose another server name.`
    for (const [n, e] of Object.entries(cfg.mcp.servers)) {
      if (n === server) continue
      if (e.bearerSecret === secret || e.secretEnv.includes(secret) || Object.values(e.headers).some((v) => v.includes(`\${${secret}}`))) return `The vault name ${secret} belongs to MCP server "${n}". Choose another server name.`
    }
    for (const c of CONNECTORS) if (c.secrets.some((x) => x.name === secret)) return `The vault name ${secret} belongs to the ${c.name} connector. Choose another server name.`
    return null
  }

  /** Enter or replace the key of a remote server (the "Enter key" answer to a 401). The value goes only to the vault. */
  async putMcpKey(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const cur = this.d.config().mcp.servers[name] as McpServerConfig | undefined
    if (!cur) return bad('No such server.', 404)
    if (!cur.url) return bad('A key is only for a server reached by URL.')
    if (findConnector(name)) return bad('This server comes from a connector: set its key under Connectors.')
    const k = parseKeyAuth(body)
    if (typeof k === 'string') return bad(k)
    const secret = mcpKeySecret(name)
    const taken = this.secretTaken(secret, name)
    if (taken) return bad(taken, 409)
    await this.d.saveKey(secret, k.key)
    const next = withKey({ ...cur, oauth: undefined }, k.header, secret)
    const same = JSON.stringify(next) === JSON.stringify(cur)
    const r = await this.guard(() => this.update((c) => ({ ...c, mcp: { ...c.mcp, servers: { ...c.mcp.servers, [name]: next as never } } })))
    if (!r.ok) return r
    if (cur.oauth) await oauthLogout(name).catch(() => {})
    // Same config (only the vault value changed): the hub would not restart it on its own.
    if (same) await this.d.hub.reconnect(name).catch(() => {})
    return good(this.mcp())
  }

  async patchMcp(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    if (!this.d.config().mcp.servers[name]) return bad('No such server.', 404)
    if (body['reconnect'] === true) {
      await this.d.hub.reconnect(name).catch(() => {})
      return good(this.mcp())
    }
    if (typeof body['input'] === 'string') return this.editMcp(name, body['input'])
    if (typeof body['enabled'] !== 'boolean') return bad('Nothing to change.')
    const r = await this.guard(() => this.update((c) => ({ ...c, mcp: { ...c.mcp, servers: { ...c.mcp.servers, [name]: { ...c.mcp.servers[name]!, enabled: body['enabled'] === true } } } })))
    return r.ok ? good(this.mcp()) : r
  }

  /**
   * Change what a server runs (its command) or where it is (its URL); the name stays, since its key and sign-in are
   * stored under it. A URL that moves to another host loses the key and the sign-in instead of sending them there:
   * the owner enters a key or signs in again. A command cannot become a URL or the other way round (remove and add).
   */
  async editMcp(name: string, input: string): Promise<MResult<unknown>> {
    const cur = this.d.config().mcp.servers[name] as McpServerConfig | undefined
    if (!cur) return bad('No such server.', 404)
    if (findConnector(name)) return bad('This server comes from a connector: change it under Connectors.')
    const next = serverFromInput(text(input, 2_000))
    if (typeof next === 'string') return bad(next)
    if (!!next.url !== !!cur.url) return bad('A command cannot become a URL or the other way round: remove the server and add it again.')
    let entry: McpServerConfig
    let dropKey = false
    let signOut = false
    if (next.url) {
      const moved = originOf(next.url) !== originOf(cur.url!)
      // A sign-in is for one address: any change asks for it again. A key stays only on the same host.
      signOut = !!cur.oauth && next.url !== cur.url
      if (moved) {
        const { bearerSecret: _b, headers: _h, ...rest } = cur
        entry = { ...rest, headers: {}, url: next.url }
        dropKey = true
      } else entry = { ...cur, url: next.url }
    } else {
      entry = { ...cur, command: next.command, args: next.args ?? [] }
    }
    if (JSON.stringify(entry) === JSON.stringify(cur)) return good(this.mcp())
    const r = await this.guard(() => this.update((c) => ({ ...c, mcp: { ...c.mcp, servers: { ...c.mcp.servers, [name]: entry as never } } })))
    if (!r.ok) return r
    if (signOut) await oauthLogout(name).catch(() => {})
    // Its own key goes with the old host (only the derived name, and only when nothing else uses it).
    const secret = mcpKeySecret(name)
    if (dropKey && (cur.bearerSecret === secret || Object.values(cur.headers ?? {}).some((v) => v.includes(`\${${secret}}`))) && !this.secretTaken(secret, name)) await this.d.deleteKey(secret).catch(() => false)
    return good(this.mcp())
  }

  async removeMcp(name: string): Promise<MResult<unknown>> {
    const was = this.d.config().mcp.servers[name] as McpServerConfig | undefined
    if (!was) return bad('No such server.', 404)
    const r = await this.guard(() =>
      this.update((c) => {
        const { [name]: _gone, ...rest } = c.mcp.servers
        return { ...c, mcp: { ...c.mcp, servers: rest } }
      }),
    )
    if (r.ok && (findConnector(name)?.oauth || was.oauth)) await oauthLogout(name).catch(() => {})
    // Its own key goes with it (only the derived name, and only when nothing else uses it).
    const secret = mcpKeySecret(name)
    if (r.ok && !findConnector(name) && (was.bearerSecret === secret || Object.values(was.headers ?? {}).some((v) => v.includes(`\${${secret}}`))) && !this.secretTaken(secret, name)) await this.d.deleteKey(secret).catch(() => false)
    return r.ok ? good(this.mcp()) : r
  }

  /* ---------------- modes ---------------- */

  modes(): unknown {
    return Object.entries(this.d.config().modes).map(([name, m]) => ({ name, ...m }))
  }

  /** Create or replace one custom mode. A mode can only narrow its base (plan / build). */
  async putMode(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    if (!validModeName(name)) return bad('Mode name: lowercase letters, digits, "-" or "_" (max 30), not plan/build.')
    const list = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.map((x) => text(x, max)).filter(Boolean).slice(0, 100) : [])
    const def: ModeDef = {
      description: text(body['description'], 300),
      base: body['base'] === 'plan' ? 'plan' : 'build',
      allowTools: list(body['allowTools'], 80),
      denyTools: list(body['denyTools'], 80),
      allowCommands: list(body['allowCommands'], 200),
      denyCommands: list(body['denyCommands'], 200),
    }
    const r = await this.guard(() => this.update((c) => ({ ...c, modes: { ...c.modes, [name]: def } })))
    return r.ok ? good(this.modes()) : r
  }

  async deleteMode(name: string): Promise<MResult<unknown>> {
    if (!this.d.config().modes[name]) return bad('No such mode.', 404)
    const r = await this.guard(() =>
      this.update((c) => {
        const { [name]: _gone, ...rest } = c.modes
        return { ...c, modes: rest }
      }),
    )
    return r.ok ? good(this.modes()) : r
  }

  /* ---------------- your agents (kept ones; a chat's own live in that chat) ---------------- */

  agents(): unknown {
    return Object.entries(this.d.config().swarm.roles).map(([name, r]) => ({ name, ...asAgent(r) }))
  }

  /** Create or replace a kept agent. The same checks as the agent's own agent_manage tool. */
  async putAgent(name: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const def: AgentDef = {
      kind: body['kind'] === 'work' ? 'work' : 'explore',
      instructions: typeof body['instructions'] === 'string' ? body['instructions'].trim() : '',
      color: (typeof body['color'] === 'string' ? body['color'] : 'purple') as AgentDef['color'],
      description: typeof body['description'] === 'string' ? body['description'].trim() : '',
    }
    const problem = agentProblem(name, def, scrubSystem) ?? (Object.keys(this.d.config().outside.agents).some((n) => n.toLowerCase() === name.toLowerCase()) ? `An outside agent is named ${name}. Choose another name.` : null)
    if (problem) return bad(problem)
    const r = await this.guard(() =>
      this.update((c) => {
        const same = Object.keys(c.swarm.roles).find((n) => n.toLowerCase() === name.toLowerCase())
        const { [same ?? name]: _old, ...rest } = c.swarm.roles
        return { ...c, swarm: { ...c.swarm, roles: { ...rest, [name]: def } } }
      }),
    )
    return r.ok ? good(this.agents()) : r
  }

  async deleteAgent(name: string): Promise<MResult<unknown>> {
    const n = Object.keys(this.d.config().swarm.roles).find((x) => x.toLowerCase() === name.toLowerCase())
    if (!n) return bad('No such agent.', 404)
    const r = await this.guard(() =>
      this.update((c) => {
        const { [n]: _gone, ...rest } = c.swarm.roles
        return { ...c, swarm: { ...c.swarm, roles: rest } }
      }),
    )
    return r.ok ? good(this.agents()) : r
  }

  /* ---------------- changes the agent made to itself ---------------- */

  /** Newest first, each saying whether it can be undone from here and, if not, why. */
  changes(): unknown {
    const cfg = this.d.config()
    return listChanges()
      .slice()
      .reverse()
      .map((c) => {
        const why = c.undoneAt ? null : c.scope === 'chat' ? 'It changed one chat\'s own agents: ask the agent in that chat to undo it.' : undoProblem(c, cfg)
        // What changed, for the screen to word in the person's language: the key, and short values for plain settings.
        const items = c.ops.slice(0, 5).map((o) => {
          const v = (x: unknown): string | undefined => (x === undefined || (typeof x === 'object' && x !== null) ? undefined : scrubSystem(String(JSON.stringify(x))).slice(0, 80))
          return { path: o.path, verb: !o.wasSet ? 'added' : !o.isSet ? 'removed' : 'changed', ...(v(o.before) !== undefined ? { before: v(o.before) } : {}), ...(v(o.after) !== undefined ? { after: v(o.after) } : {}) }
        })
        return { id: c.id, at: c.at, sessionId: c.sessionId, scope: c.scope, title: scrubSystem(c.title), items, more: Math.max(0, c.ops.length - 5), ...(c.undoneAt ? { undoneAt: c.undoneAt } : {}), canUndo: !c.undoneAt && !why, ...(why ? { why } : {}) }
      })
  }

  async undoChange(id: string): Promise<MResult<unknown>> {
    const entry = listChanges().find((c) => c.id === id)
    if (!entry) return bad('No such change.', 404)
    if (entry.scope === 'chat') return bad('It changed one chat\'s own agents: ask the agent in that chat to undo it.', 409)
    let refused: string | null = null
    const r = await this.guard(() =>
      this.update((c) => {
        refused = undoProblem(entry, c)
        return refused ? c : reverted(entry, c)
      }),
    )
    if (!r.ok) return r
    if (refused) return bad(refused, 409)
    markUndone(entry.id)
    return good(this.changes())
  }

  /* ---------------- connectors ---------------- */

  async connectors(): Promise<unknown> {
    const have = new Set(await this.d.secretNames().catch(() => [] as string[]))
    const servers = this.d.config().mcp.servers as Record<string, McpServerConfig>
    const views = new Map(this.d.hub.view(servers).map((v) => [v.name, v]))
    const signed = new Map<string, Awaited<ReturnType<typeof oauthStatus>>>()
    for (const c of CONNECTORS) if (c.oauth) signed.set(c.id, await oauthStatus(c.id))
    return CONNECTORS.map((c) => {
      const v = views.get(c.id)
      const login = this.logins.get(c.id)
      const st = signed.get(c.id)
      return {
        ...(c.oauth
          ? {
              oauth: {
                client: c.oauth.client,
                signedIn: !!st?.signedIn,
                canRefresh: !!st?.canRefresh,
                ...(st?.expiresAt ? { expiresAt: st.expiresAt } : {}),
                login: login ? { state: login.state, error: login.error, ...(login.error ? { code: toolProblem(login.error) } : {}) } : null,
              },
            }
          : {}),
        id: c.id,
        name: c.name,
        category: c.category,
        description: c.description,
        checked: c.checked,
        secrets: c.secrets.map((s) => ({ ...s, stored: have.has(s.name) })),
        added: !!servers[c.id],
        enabled: !!v && v.config.enabled !== false,
        status: v?.status ?? null,
        tools: v?.tools ?? 0,
        error: v ? scrubAll(v.error) : '',
      }
    })
  }

  /** Add a connector: store the secrets it needs (values go only into the vault), then add its MCP server. */
  /** A key typed on an approval card. Only a name of the catalogue: a card can never replace another key of the vault. */
  async keepSecret(name: string, value: string): Promise<MResult<true>> {
    if (!CONNECTORS.some((c) => c.secrets.some((s) => s.name === name))) return bad('No connector asks for that key.', 404)
    if (!value || value.length > 2_000 || /[\r\n]/.test(value)) return bad('A key is one line.')
    return this.guard(async () => (await this.d.saveKey(name, value), true as const))
  }

  async addConnector(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const c = findConnector(text(body['id'], 40))
    if (!c) return bad('Unknown connector.', 404)
    if (this.d.config().mcp.servers[c.id]) return bad(`"${c.name}" is already connected.`, 409)
    if (c.oauth) return bad(`"${c.name}" signs in with your browser — use Sign in.`)
    const given = (body['secrets'] ?? {}) as Record<string, unknown>
    const have = new Set(await this.d.secretNames().catch(() => [] as string[]))
    for (const s of c.secrets) {
      const v = typeof given[s.name] === 'string' ? String(given[s.name]).trim() : ''
      if (v) await this.d.saveKey(s.name, v)
      else if (!have.has(s.name)) return bad(`${s.label} is needed. ${s.help}`)
    }
    const r = await this.guard(() => this.update((cfg) => ({ ...cfg, mcp: { ...cfg.mcp, servers: { ...cfg.mcp.servers, [c.id]: connectorServer(c) as never } } })))
    return r.ok ? good(await this.connectors()) : r
  }

  /** Replace the key(s) of a connected connector (only the ones given; values go to the vault and never come back). */
  async connectorSecrets(id: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const c = findConnector(id)
    if (!c) return bad('Unknown connector.', 404)
    if (!this.d.config().mcp.servers[c.id]) return bad(`"${c.name}" is not connected.`, 404)
    if (c.oauth || !c.secrets.length) return bad(`"${c.name}" has no key to change.`)
    const given = (body['secrets'] ?? {}) as Record<string, unknown>
    const values = c.secrets.map((s) => [s.name, typeof given[s.name] === 'string' ? text(String(given[s.name]), 2_000).trim() : ''] as const).filter(([, v]) => v)
    if (!values.length) return bad('Type the new key.')
    if (values.some(([, v]) => /[\r\n]/.test(v))) return bad('A key is one line.')
    for (const [n, v] of values) await this.d.saveKey(n, v)
    // Same config, new vault value: the hub would not restart it on its own.
    await this.d.hub.reconnect(c.id).catch(() => {})
    return good(await this.connectors())
  }

  /* ---------------- messaging gateways ---------------- */

  private gw(): GatewayControl | null {
    return this.d.gateway ?? null
  }

  async gateways(): Promise<unknown> {
    return (await this.gw()?.status()) ?? { providers: [] }
  }

  private setEnabled(id: string, on: boolean): Promise<unknown> {
    return this.update((cfg) => ({ ...cfg, gateway: { ...cfg.gateway, [id]: { enabled: on } } }))
  }

  /** Paste a platform's tokens (they go to the vault, never back), and switch that platform on. */
  async gatewaySecrets(id: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const gw = this.gw()
    if (!gw) return bad('Messaging gateways are not available here.', 404)
    const given: Record<string, string> = {}
    for (const [k, v] of Object.entries((body['secrets'] ?? {}) as Record<string, unknown>)) if (typeof v === 'string') given[k] = text(v, 300)
    return this.guard(async () => {
      await gw.setSecrets(id, given)
      await this.setEnabled(id, true)
      await gw.reconcile()
      return gw.status()
    })
  }

  async gatewayEnable(id: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const gw = this.gw()
    if (!gw) return bad('Messaging gateways are not available here.', 404)
    return this.guard(async () => {
      await this.setEnabled(id, body['enabled'] === true)
      await gw.reconcile()
      return gw.status()
    })
  }

  async gatewayPair(id: string): Promise<MResult<unknown>> {
    const gw = this.gw()
    if (!gw) return bad('Messaging gateways are not available here.', 404)
    return this.guard(async () => ({ ...(await gw.pair(id)), status: await gw.status() }))
  }

  /** Remove a platform's setup: switched off, its tokens deleted from the vault, its paired chat forgotten. */
  async gatewayForget(id: string): Promise<MResult<unknown>> {
    const gw = this.gw()
    if (!gw) return bad('Messaging gateways are not available here.', 404)
    return this.guard(async () => {
      await this.setEnabled(id, false)
      await gw.forget(id)
      await gw.reconcile()
      return gw.status()
    })
  }

  async gatewayUnpair(id: string): Promise<MResult<unknown>> {
    const gw = this.gw()
    if (!gw) return bad('Messaging gateways are not available here.', 404)
    return this.guard(async () => (await gw.unpair(id), gw.status()))
  }

  /* ---------------- OAuth sign-in ---------------- */

  /**
   * What a browser sign-in is for: a connector that uses OAuth, or a configured remote server the owner added by URL.
   * Tokens live in the vault under a name derived from the id, so two ids that map to the same name are refused.
   */
  private oauthTarget(id: string): { t: OAuthTarget } | { err: MResult<never> } {
    const c = findConnector(id)
    if (c) {
      if (!c.oauth) return { err: bad(`"${c.name}" does not use a browser sign-in.`) }
      return { t: { id: c.id, url: c.config.url!, ...(c.oauth.scope ? { scope: c.oauth.scope } : {}), connector: c } }
    }
    const servers = this.d.config().mcp.servers as Record<string, McpServerConfig>
    const cur = servers[id]
    if (!cur) return { err: bad('Unknown connector or server.', 404) }
    if (!cur.url) return { err: bad('A browser sign-in is only for a server reached by URL.') }
    const clash = this.oauthClash(id)
    if (clash) return { err: bad(clash, 409) }
    return { t: { id, url: cur.url } }
  }

  /** Sign-in tokens are stored under a name derived from the id: refuse an id whose name another server or connector maps to. */
  private oauthClash(id: string): string | null {
    const vault = oauthSecretName(id)
    const other = [...Object.keys(this.d.config().mcp.servers), ...CONNECTORS.map((x) => x.id)].find((n) => n !== id && oauthSecretName(n) === vault)
    return other ? `"${id}" and "${other}" would share one sign-in in the vault (${vault}). Use another server name.` : null
  }

  /** Start a sign-in. The reply holds the address to open in a browser — no token ever. Poll `loginStatus`. */
  async startLogin(id: string, body: Record<string, unknown> = {}): Promise<MResult<unknown>> {
    const r = this.oauthTarget(id)
    if ('err' in r) return r.err
    const { t } = r
    this.logins.get(t.id)?.handle.cancel()
    const port = int(body['port'], 1024, 65535)
    let handle: LoginHandle
    try {
      handle = await beginLogin({ id: t.id, resourceUrl: t.url, ...(t.scope ? { scope: t.scope } : {}), ...(port ? { port } : {}), clientName: 'VARA' })
    } catch (err) {
      return bad(scrubAll((err as Error).message), 502)
    }
    const entry = { handle, state: 'pending' as 'pending' | 'done' | 'error', error: '', authUrl: handle.authUrl, redirectUri: handle.redirectUri }
    this.logins.set(t.id, entry)
    handle.done.then(
      async () => {
        try {
          await this.afterLogin(t)
          if (this.logins.get(t.id) === entry) entry.state = 'done'
        } catch (err) {
          entry.state = 'error'
          entry.error = scrubAll((err as Error).message)
        }
      },
      (err: Error) => {
        if (this.logins.get(t.id) === entry) {
          entry.state = 'error'
          entry.error = scrubAll(err.message)
        }
      },
    )
    return good({ authUrl: entry.authUrl, redirectUri: entry.redirectUri })
  }

  /**
   * Signed in: a connector gets its server entry (with `oauth`); a custom server switches to `oauth` and drops the key
   * it used before (its own derived vault name only). Either way it reconnects with the new token.
   */
  private async afterLogin(t: OAuthTarget): Promise<void> {
    const cur = this.d.config().mcp.servers[t.id] as McpServerConfig | undefined
    if (t.connector && !cur) {
      const c = t.connector
      const r = await this.guard(() => this.update((cfg) => ({ ...cfg, mcp: { ...cfg.mcp, servers: { ...cfg.mcp.servers, [c.id]: connectorServer(c) as never } } })))
      if (!r.ok) throw new Error(r.error)
      return
    }
    if (!cur) throw new Error('The server was removed while signing in.')
    if (t.connector || cur.oauth) {
      await this.d.hub.reconnect(t.id).catch(() => {})
      return
    }
    const secret = mcpKeySecret(t.id)
    const usedKey = cur.bearerSecret === secret || Object.values(cur.headers ?? {}).some((v) => v.includes(`\${${secret}}`))
    const headers = Object.fromEntries(Object.entries(cur.headers ?? {}).filter(([, v]) => !v.includes(`\${${secret}}`)))
    const { bearerSecret: _drop, ...rest } = cur
    const next: McpServerConfig = { ...rest, ...(cur.bearerSecret && cur.bearerSecret !== secret ? { bearerSecret: cur.bearerSecret } : {}), headers, oauth: true }
    const r = await this.guard(() => this.update((cfg) => ({ ...cfg, mcp: { ...cfg.mcp, servers: { ...cfg.mcp.servers, [t.id]: next as never } } })))
    if (!r.ok) throw new Error(r.error)
    if (usedKey && !this.secretTaken(secret, t.id)) await this.d.deleteKey(secret).catch(() => false)
  }

  loginStatus(id: string): MResult<unknown> {
    const r = this.oauthTarget(id)
    if ('err' in r) return r.err
    const l = this.logins.get(r.t.id)
    return good(l ? { state: l.state, error: l.error, redirectUri: l.redirectUri } : { state: 'none', error: '' })
  }

  /** Headless fallback: the owner pastes the address their browser ended up on. */
  async loginCode(id: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const r = this.oauthTarget(id)
    if ('err' in r) return r.err
    const l = this.logins.get(r.t.id)
    if (!l || l.state !== 'pending') return bad('No sign-in is waiting. Press Connect again.', 409)
    const pasted = text(body['pasted'], 4_000)
    if (!pasted) return bad('Paste the address from your browser after approving.')
    try {
      await l.handle.submitPasted(pasted)
    } catch (err) {
      return bad(scrubAll((err as Error).message))
    }
    return good(this.loginStatus(id))
  }

  cancelLogin(id: string): MResult<unknown> {
    const r = this.oauthTarget(id)
    if ('err' in r) return r.err
    this.logins.get(r.t.id)?.handle.cancel()
    this.logins.delete(r.t.id)
    return good({ state: 'none', error: '' })
  }

  /** Sign out: revoke at the service when it supports that, delete the stored tokens, drop the connection. */
  async logout(id: string): Promise<MResult<unknown>> {
    const r = this.oauthTarget(id)
    if ('err' in r) return r.err
    const { t } = r
    if (!t.connector && !(this.d.config().mcp.servers[t.id] as McpServerConfig).oauth) return bad('This server does not use a browser sign-in.')
    this.logins.get(t.id)?.handle.cancel()
    this.logins.delete(t.id)
    const out = await oauthLogout(t.id)
    if (this.d.config().mcp.servers[t.id]) await this.d.hub.reconnect(t.id).catch(() => {})
    return good({ revoked: out.revoked, wasSignedIn: out.was, ...(t.connector ? { connectors: await this.connectors() } : this.mcp() as object) })
  }

  /* ---------------- memory and skill proposals ---------------- */

  /** With `sessionId`: that chat's own notes too (`session`), for the chat's side panel. */
  memory(sessionId?: string): unknown {
    const m = this.d.config().memory
    const view = (s: MemoryScope) => ({ file: memoryFile(s, this.d.cwd, sessionId), notes: readNotes(s, this.d.cwd, sessionId) })
    return { enabled: m.enabled, agentWrites: m.agentWrites, maxTokens: m.maxTokens, user: view('user'), project: view('project'), ...(sessionId ? { session: view('session') } : {}) }
  }

  /** A saved chat's id, or why it cannot have notes. */
  private chatFor(id: string): MResult<string> {
    if (!isSessionId(id)) return bad('That is not a chat id.')
    if (!existsSync(sessionDir(id))) return { ok: false, status: 404, error: 'There is no such chat.' }
    return good(id)
  }

  /** Replace one file's notes (the editor in Settings → Memory, or a chat's panel) and/or change the memory switches. */
  async putMemory(body: Record<string, unknown>, sessionId?: string): Promise<MResult<unknown>> {
    const scope = body['scope'] === 'user' ? 'user' : body['scope'] === 'project' ? 'project' : body['scope'] === 'session' && sessionId ? 'session' : null
    if (body['scope'] === 'session' && !sessionId) return bad("A chat's notes are changed through /memory/<chat id>.")
    if (scope && Array.isArray(body['notes'])) {
      try {
        writeNotes(scope, this.d.cwd, (body['notes'] as unknown[]).map((n) => String(n)), sessionId)
      } catch (err) {
        return bad(scrubAll((err as Error).message))
      }
    }
    const patch: Partial<VaraConfig['memory']> = {}
    if (typeof body['enabled'] === 'boolean') patch.enabled = body['enabled']
    if (body['agentWrites'] === 'ask' || body['agentWrites'] === 'auto' || body['agentWrites'] === 'off') patch.agentWrites = body['agentWrites']
    const tokens = int(body['maxTokens'], 50, 2000)
    if (tokens !== undefined) patch.maxTokens = tokens
    if (Object.keys(patch).length) {
      const r = await this.guard(() => this.update((c) => ({ ...c, memory: { ...c.memory, ...patch } })))
      if (!r.ok) return r
    }
    return good(this.memory(sessionId))
  }

  async proposals(): Promise<unknown> {
    return (await listProposals()).map((p) => ({ id: p.id, name: p.name, scope: p.scope, description: p.description, reason: p.reason, body: p.body, replaces: p.replaces, cwd: p.cwd, createdAt: p.createdAt, warnings: scanFindings(`${p.description}\n${p.body}`) }))
  }

  async decideProposal(id: string, approve: boolean): Promise<MResult<unknown>> {
    if (approve) {
      const r = await this.guard(() => approveProposal(id))
      if (!r.ok) return r
    } else if (!(await rejectProposal(id))) return bad('No such proposal.', 404)
    return good(await this.proposals())
  }


  /* ---------------- scheduling (recurring headless runs) ---------------- */

  /** Jobs this process started from the screen and has not seen finish: a second Run now is refused. */
  private scheduleRunning = new Set<string>()

  private jobView(j: Job): unknown {
    const cfg = this.d.config().schedule
    const fresh = !!j.runningSince && Date.now() - new Date(j.runningSince).getTime() < (cfg.maxRunMinutes + 5) * 60_000
    return { ...j, ...(over(j, new Date()) ? { over: true } : {}), running: fresh || this.scheduleRunning.has(j.id) }
  }

  /** The whole Scheduling screen: the switches and limits, and every job with its next and last run. */
  schedule(): unknown {
    const cfg = this.d.config().schedule
    return {
      enabled: cfg.enabled,
      maxJobs: cfg.maxJobs,
      maxRunMinutes: cfg.maxRunMinutes,
      minIntervalMinutes: cfg.minIntervalMinutes,
      canRun: !!this.d.scheduleRun,
      jobs: listJobs().map((j) => this.jobView(j)),
      next: upcoming(listJobs().filter((j) => !j.paused), new Date()),
    }
  }

  /** Turn scheduling on/off and change its limits. The answer is what really applied (a hosted lock may keep the old). */
  async patchSchedule(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const patch: Partial<VaraConfig['schedule']> = {}
    if (typeof body['enabled'] === 'boolean') patch.enabled = body['enabled']
    const limits: Array<['maxJobs' | 'maxRunMinutes' | 'minIntervalMinutes', number, number, string]> = [
      ['maxJobs', 1, 50, 'Most jobs: a whole number from 1 to 50.'],
      ['maxRunMinutes', 1, 240, 'Longest run: a whole number of minutes from 1 to 240.'],
      ['minIntervalMinutes', 1, 1440, 'Shortest interval: a whole number of minutes from 1 to 1440.'],
    ]
    for (const [k, lo, hi, msg] of limits) {
      if (!(k in body)) continue
      const v = int(body[k], lo, hi)
      if (v === undefined) return bad(msg)
      patch[k] = v
    }
    if (!Object.keys(patch).length) return bad('Nothing to change.')
    const r = await this.guard(() => this.update((c) => ({ ...c, schedule: { ...c.schedule, ...patch } })))
    return r.ok ? good(this.schedule()) : r
  }

  /** A job folder from the screen: empty = this host's folder; a home/root/system folder is refused, not silently moved. */
  private jobFolder(raw: unknown): string | { error: string } {
    const typed = text(raw, 1000)
    const folder = typed ? resolve(typed) : this.d.cwd
    if (!existsSync(folder) || !statSync(folder).isDirectory()) return { error: `Folder not found: ${folder}` }
    if (tooWide(folder)) return { error: 'That is a home, root or system folder: VARA never works there. Choose a project folder.' }
    return folder
  }

  async addScheduleJob(body: Record<string, unknown>): Promise<MResult<unknown>> {
    const cfg = this.d.config().schedule
    if (!cfg.enabled) return bad('Scheduling is off. Turn it on first, then add the job.')
    const folder = this.jobFolder(body['cwd'])
    if (typeof folder !== 'string') return bad(folder.error)
    const mode = body['mode'] === 'build' ? 'build' : body['mode'] === undefined || body['mode'] === 'plan' ? 'plan' : null
    if (!mode) return bad('Mode: plan (read-only) or build.')
    const until = endOf(body['until'])
    if (until === null) return bad('Ends on: a day that is still to come, or empty.')
    const r = await this.guard(async () => {
      const job = addJob(
        {
          spec: text(body['spec'], 100),
          prompt: typeof body['prompt'] === 'string' ? body['prompt'] : '',
          cwd: folder,
          ...(text(body['name'], 40) ? { name: text(body['name'], 40) } : {}),
          mode,
        },
        cfg,
      )
      if (until) updateJob(job.id, { until })
      audit({ who: 'owner', what: 'rule', text: `Scheduled work "${job.name}" made: ${job.spec}, ${job.mode === 'build' ? 'may change files' : 'reads only'}${until ? `, until ${until.slice(0, 10)}` : ''}`, result: 'done' })
      return job
    })
    return r.ok ? good(this.schedule()) : r
  }

  /** Edit one job (name, spec, prompt, folder, mode, paused). A changed spec or a resume sets the next run from now. */
  async patchScheduleJob(id: string, body: Record<string, unknown>): Promise<MResult<unknown>> {
    const job = getJob(id)
    if (!job || job.id !== id) return bad('No such job.', 404)
    const cfg = this.d.config().schedule
    const running = (this.jobView(job) as { running: boolean }).running
    const patch: Partial<Job> = {}
    try {
      if ('name' in body) {
        const name = text(body['name'], 40)
        if (!name) return bad('Give the job a name.')
        if (listJobs().some((j) => j.id !== id && j.name === name)) return bad(`A job named "${name}" exists.`)
        patch.name = name
      }
      if ('spec' in body) {
        const spec = parseSpec(text(body['spec'], 100), cfg.minIntervalMinutes)
        patch.spec = spec.text
      }
      if ('prompt' in body) {
        const prompt = typeof body['prompt'] === 'string' ? body['prompt'].trim() : ''
        if (!prompt) return bad('A job needs a prompt.')
        if (prompt.length > 4000) return bad('The prompt is limited to 4000 characters.')
        if (scrubSystem(prompt) !== prompt) return bad('The prompt contains something that looks like a secret. Store it with `vara secret set` instead and describe where to find it.')
        patch.prompt = prompt
      }
      if ('cwd' in body) {
        const folder = this.jobFolder(body['cwd'])
        if (typeof folder !== 'string') return bad(folder.error)
        patch.cwd = folder
      }
      if ('until' in body) {
        const until = endOf(body['until'])
        if (until === null) return bad('Ends on: a day that is still to come, or empty.')
        patch.until = until as string
      }
      if ('mode' in body) {
        if (body['mode'] !== 'plan' && body['mode'] !== 'build') return bad('Mode: plan (read-only) or build.')
        patch.mode = body['mode']
      }
      if ('allow' in body || 'disallow' in body) {
        const allow = typeof body['allow'] === 'string' ? body['allow'] : null
        const drop = typeof body['disallow'] === 'string' ? body['disallow'] : null
        // Only a command this work was really refused can be allowed: nobody types a blank cheque here.
        if (allow !== null && !job.refused?.some((r) => r.command === allow)) return bad('That command is not one this work was refused.')
        if (allow !== null && scrubAll(allow) !== allow) return bad('That command holds something that looks like a secret. Change the work instead.')
        patch.allowed = [...new Set([...(job.allowed ?? []).filter((c) => c !== drop), ...(allow !== null ? [allow] : [])])].slice(0, 20)
        if (allow !== null) patch.refused = (job.refused ?? []).filter((r) => r.command !== allow)
      }
      if ('paused' in body) {
        if (typeof body['paused'] !== 'boolean') return bad('Paused: on or off.')
        patch.paused = body['paused']
      }
    } catch (err) {
      return bad(scrubAll((err as Error).message))
    }
    if (!Object.keys(patch).length) return bad('Nothing to change.')
    // Pausing a running job is fine (it stops the next run, not this one); changing what it runs is not.
    const onlyPause = Object.keys(patch).every((k) => k === 'paused')
    if (running && !onlyPause) return bad('This job is running now. Wait for it to finish, then change it.', 409)
    const next: Job = { ...job, ...patch }
    if ((patch.spec !== undefined && patch.spec !== job.spec) || (patch.paused === false && job.paused)) {
      patch.nextAt = nextAfter(next, new Date()).toISOString()
    }
    updateJob(id, patch)
    return good(this.schedule())
  }

  async removeScheduleJob(id: string): Promise<MResult<unknown>> {
    const job = getJob(id)
    if (!job || job.id !== id) return bad('No such job.', 404)
    if ((this.jobView(job) as { running: boolean }).running) return bad('This job is running now. Wait for it to finish, then remove it.', 409)
    removeJob(id)
    return good(this.schedule())
  }

  /**
   * Start one job now, in the background: a run can take minutes, so the screen is answered at once and
   * shows the job as running until its log and last result land. Nobody approves a scheduled run, so
   * whatever needs a yes is refused, exactly as on its schedule.
   */
  async runScheduleJob(id: string): Promise<MResult<unknown>> {
    const job = getJob(id)
    if (!job || job.id !== id) return bad('No such job.', 404)
    if (!this.d.config().schedule.enabled) return bad('Scheduling is off. Turn it on first, then run the job.')
    if (!this.d.scheduleRun) return bad('This VARA cannot run jobs from here. Run it with `vara schedule run ' + job.name + '` in a terminal on that machine.', 409)
    if ((this.jobView(job) as { running: boolean }).running) return bad('This job is already running.', 409)
    this.scheduleRunning.add(id)
    const started = new Date().toISOString()
    updateJob(id, { runningSince: started, lastStartedAt: started })
    const fresh = getJob(id) ?? job
    void this.d
      .scheduleRun(fresh)
      .catch((err: Error) => {
        // The runner records its own failures; this is only for a runner that never got going.
        const cur = getJob(id)
        if (cur?.runningSince === started) updateJob(id, { runningSince: undefined as unknown as string, lastFinishedAt: new Date().toISOString(), lastStatus: 'failed', lastNote: scrubAll(err.message).slice(0, 300) })
      })
      .finally(() => {
        this.scheduleRunning.delete(id)
        // The runner clears its own mark; if it never did (it died before recording), do not leave the job "running" for good.
        if (getJob(id)?.runningSince === started) updateJob(id, { runningSince: undefined as unknown as string })
      })
    return good(this.schedule())
  }

  scheduleLog(id: string): MResult<unknown> {
    const job = getJob(id)
    if (!job || job.id !== id) return bad('No such job.', 404)
    return good({ id: job.id, name: job.name, log: scrubAll(readLog(job.id)) })
  }

  /* ---------------- routing ---------------- */

  /** `parts` = path segments after /api/manage. */
  async route(method: string, parts: string[], body: Record<string, unknown>): Promise<MResult<unknown>> {
    const [a, b, c, d] = parts
    const dec = (s: string | undefined): string => {
      try {
        return decodeURIComponent(s ?? '')
      } catch {
        return ''
      }
    }
    if (a === 'providers') {
      if (!b && method === 'GET') return good(await this.providers())
      if (!b && method === 'POST') return this.addProvider(body)
      if (b === 'activate' && method === 'POST') return this.activate(body)
      const name = dec(b)
      if (b && !c && method === 'DELETE') return this.removeProvider(name)
      if (b && c === 'key' && method === 'PUT') return this.putKey(name, body)
      if (b && c === 'key' && method === 'DELETE') return this.deleteProviderKey(name)
      if (b && c === 'refresh' && method === 'POST') return this.refresh(name)
      if (b && c === 'test' && method === 'POST') return this.test(name, body)
      if (b && c === 'model' && method === 'POST') return this.model(name, body)
    }
    if (a === 'sign-in') {
      if (!b && method === 'GET') return good({ redirect: OWN_REDIRECT })
      if (!b && method === 'POST') return this.signIn(body)
      const id = dec(b)
      if (b && !c && method === 'DELETE') return this.signIns.cancel(id), good({ ok: true })
      if (b && !c && (method === 'GET' || method === 'POST')) {
        const r = await this.guard(async () => (method === 'GET' ? this.signIns.get(id) : this.signIns.paste(id, text(body['paste'], 4_000))))
        return r.ok && !r.value ? bad('this sign-in is over; start it again', 404) : r
      }
    }
    if (a === 'opencode') {
      if (!b && method === 'GET') return good(await this.openCode.state())
      if (!b && method === 'POST') return this.openCodeDo(body)
      if (b === 'accounts' && method === 'GET') return this.guard(() => this.openCode.accounts())
    }
    if (a === 'settings') {
      if (method === 'GET') return good(this.settings())
      if (method === 'PATCH') return this.patchSettings(body)
    }
    if (a === 'permissions' && !b) {
      if (method === 'GET') return good(await permissionsView(this.d.config()))
      if (method === 'PATCH') {
        const r = await this.guard(() => this.update((c) => applyPermissionsPatch(c, body)))
        if (r.ok) audit({ who: 'owner', what: 'rule', text: `Permissions: ${JSON.stringify(body['preset'] ?? body['rules'])}`, result: 'done' })
        return r.ok ? good(await permissionsView(this.d.config())) : r
      }
    }
    if (a === 'self-update' && !b) {
      const u = this.d.selfUpdate
      if (!u) return bad('not found', 404)
      if (method === 'GET') return good(await u.state())
      if (method === 'POST') {
        const what = body['do']
        if (what !== 'install' && what !== 'back' && what !== 'restart' && what !== 'look') return bad('do must be look, install, back or restart')
        const no = what === 'look' ? await u.look() : what === 'install' ? await u.start() : what === 'back' ? await u.back() : u.restart(body['sure'] === true)
        return no ? bad(no, 409) : good(await u.state())
      }
    }
    if (a === 'health' && !b && method === 'GET') return good(await healthView(await this.d.secretNames()))
    if (a === 'ollama' && !b && method === 'GET') return good(await findOllama())
    if (a === 'cost') {
      if (!b && method === 'GET') return good(costBoard(this.d.config(), sharedMeter()))
      if (!b && method === 'PATCH') {
        const r = await this.guard(() => this.update((c) => applyCostPatch(c, body)))
        return r.ok ? good(costBoard(this.d.config(), sharedMeter())) : r
      }
    }
    if (a === 'skills') {
      if (!b && method === 'GET') return good(await this.skills())
      if (!b && method === 'POST') return this.createSkill(body)
      if (b && c === 'source' && method === 'GET') return this.skillSource(dec(b))
      if (b && !c && method === 'PATCH') return this.patchSkill(dec(b), body)
    }
    if (a === 'memory') {
      if (!b && method === 'GET') return good(this.memory())
      if (!b && method === 'PUT') return this.putMemory(body)
      if (b && !c) {
        const chat = this.chatFor(dec(b))
        if (!chat.ok) return chat
        if (method === 'GET') return good(this.memory(chat.value))
        if (method === 'PUT') return this.putMemory(body, chat.value)
      }
    }
    if (a === 'skill-proposals') {
      if (!b && method === 'GET') return good(await this.proposals())
      if (b && c === 'approve' && method === 'POST') return this.decideProposal(dec(b), true)
      if (b && !c && method === 'DELETE') return this.decideProposal(dec(b), false)
    }
    if (a === 'modes') {
      if (!b && method === 'GET') return good(this.modes())
      if (b && !c && method === 'PUT') return this.putMode(dec(b), body)
      if (b && !c && method === 'DELETE') return this.deleteMode(dec(b))
    }
    if (a === 'outside') return this.outside.route(method, parts.slice(1).map(dec), body)
    if (a === 'agents') {
      if (!b && method === 'GET') return good(this.agents())
      if (b && !c && method === 'PUT') return this.putAgent(dec(b), body)
      if (b && !c && method === 'DELETE') return this.deleteAgent(dec(b))
    }
    // Folders whose own instructions, skills and memory the owner trusted (security/project-trust.ts).
    if (a === 'trusted-folders') {
      if (!b && method === 'GET') return good({ folders: trustedProjects() })
      if (b === 'forget' && !c && method === 'POST') {
        const path = typeof body['path'] === 'string' ? body['path'] : ''
        return forgetProject(path) ? good({ folders: trustedProjects() }) : { ok: false, status: 404, error: 'that folder is not in the list' }
      }
    }
    // Remembered approval choices that outlive one chat (core/approval-rules.ts): a "forever" must be findable again.
    if (a === 'approval-rules') {
      const rules = (): unknown => ({ rules: approvalRules().map((r) => ({ ...r, pattern: scrubAll(r.pattern) })) })
      if (!b && method === 'GET') return good(rules())
      if (b && !c && method === 'DELETE') return forgetApprovalRule(dec(b)) ? good(rules()) : { ok: false, status: 404, error: 'that choice is not in the list' }
    }
    if (a === 'changes') {
      if (!b && method === 'GET') return good(this.changes())
      if (b && c === 'undo' && !d && method === 'POST') return this.undoChange(dec(b))
    }
    if (a === 'gateways') {
      if (!b && method === 'GET') return good(await this.gateways())
      if (b && c === 'secrets' && method === 'POST') return this.gatewaySecrets(dec(b), body)
      if (b && c === 'enable' && method === 'POST') return this.gatewayEnable(dec(b), body)
      if (b && c === 'pair' && method === 'POST') return this.gatewayPair(dec(b))
      if (b && !c && method === 'DELETE') return this.gatewayForget(dec(b))
      if (b && c === 'unpair' && method === 'POST') return this.gatewayUnpair(dec(b))
    }
    if (a === 'connectors') {
      if (!b && method === 'GET') return good(await this.connectors())
      if (b && c === 'secrets' && !d && method === 'PUT') return this.connectorSecrets(dec(b), body)
      if (!b && method === 'POST') return this.addConnector(body)
      if (b && c === 'login' && !d) {
        if (method === 'POST') return this.startLogin(dec(b), body)
        if (method === 'GET') return this.loginStatus(dec(b))
        if (method === 'DELETE') return this.cancelLogin(dec(b))
      }
      if (b && c === 'login' && d === 'code' && method === 'POST') return this.loginCode(dec(b), body)
      if (b && c === 'logout' && method === 'POST') return this.logout(dec(b))
    }
    if (a === 'mcp') {
      if (!b && method === 'GET') return good(this.mcp())
      if (!b && method === 'POST') return this.addMcp(body)
      if (b && !c && method === 'PATCH') return this.patchMcp(dec(b), body)
      if (b && !c && method === 'DELETE') return this.removeMcp(dec(b))
      if (b && c === 'key' && method === 'PUT') return this.putMcpKey(dec(b), body)
      // Browser sign-in for a server added by URL (the same flow as a connector's).
      if (b && c === 'login' && !d) {
        if (method === 'POST') return this.startLogin(dec(b), body)
        if (method === 'GET') return this.loginStatus(dec(b))
        if (method === 'DELETE') return this.cancelLogin(dec(b))
      }
      if (b && c === 'login' && d === 'code' && method === 'POST') return this.loginCode(dec(b), body)
      if (b && c === 'logout' && method === 'POST') return this.logout(dec(b))
    }

    if (a === 'schedule') {
      if (!b && method === 'GET') return good(this.schedule())
      if (!b && method === 'PATCH') return this.patchSchedule(body)
      if (b === 'jobs' && !c && method === 'POST') return this.addScheduleJob(body)
      if (b === 'jobs' && c && !d && method === 'PATCH') return this.patchScheduleJob(dec(c), body)
      if (b === 'jobs' && c && !d && method === 'DELETE') return this.removeScheduleJob(dec(c))
      if (b === 'jobs' && c && d === 'run' && method === 'POST') return this.runScheduleJob(dec(c))
      if (b === 'jobs' && c && d === 'log' && method === 'GET') return this.scheduleLog(dec(c))
    }
    return bad('not found', 404)
  }
}

/** Dollars per million tokens in and out, only for a model whose published price VARA carries. */
function priceOf(id: string): { price?: { input: number; output: number } } {
  const p = findModel(id)?.pricing
  return p ? { price: { input: p.inputPer1M, output: p.outputPer1M } } : {}
}

/** What starts in the next 24 hours, soonest first. */
function upcoming(jobs: Job[], now: Date): Array<{ id: string; name: string; at: string }> {
  const end = now.getTime() + 86_400_000
  const out: Array<{ id: string; name: string; at: string }> = []
  for (const j of jobs) {
    let at = new Date(j.nextAt)
    for (let i = 0; i < 24 && at.getTime() <= end; i++) {
      out.push({ id: j.id, name: j.name, at: at.toISOString() })
      at = nextAfter(j, at)
    }
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : 1)).slice(0, 8)
}

/** scheme://host:port of a URL ("" when it does not parse): a key or sign-in belongs to one origin. */
function originOf(url: string): string {
  try {
    return new URL(url).origin.toLowerCase()
  } catch {
    return ''
  }
}

/** The server config with its key referenced by vault name: Authorization → bearer; any other header → `${NAME}`. */
function withKey(server: McpServerConfig, header: string, secret: string): McpServerConfig {
  const headers = Object.fromEntries(Object.entries(server.headers ?? {}).filter(([h, v]) => h.toLowerCase() !== header.toLowerCase() && !v.includes(`\${${secret}}`)))
  const { bearerSecret: _old, oauth: _oauth, ...rest } = server
  return header.toLowerCase() === 'authorization' ? { ...rest, headers, bearerSecret: secret } : { ...rest, headers: { ...headers, [header]: `\${${secret}}` } }
}

export { validProviderName }

/** What a browser sign-in is for: a connector, or a remote server the owner added. */
interface OAuthTarget {
  id: string
  url: string
  scope?: string
  connector?: Connector
}
