import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { ToolCall } from '../core/types.js'
import type { FoundModel } from '../config/providers.js'
import type { ModelMessage, Provider, ProviderEvent, ProviderRequest } from '../llm/provider.js'
import { SILENCE_MS, silence } from '../llm/patience.js'
import type { NormalizedUsage } from '../llm/usage.js'
import { Bridge, toolSpecs, type BridgeCall, type Desk } from './bridge.js'
import { AGENT, MCP, openCode, openCodeHome, type OpenCode, type OpenCodeEvent } from './server.js'

/**
 * The models of the person's OpenCode, used by VARA like those of any provider.
 *
 * OpenCode sends the requests: with the keys and sign-ins it holds, to whatever its models need. VARA's engine stays the
 * one that works: OpenCode has no tool of its own here, only VARA's over the bridge, and each call ends VARA's turn until
 * the engine comes back with the answer. One chat is one OpenCode session that only grows, so the provider's cache holds.
 * When VARA changes what was said before (it shortened a long chat, another model was in between), a new session starts
 * with the conversation so far as text.
 */
export const OPENCODE_URL = 'opencode://local'
export const isOpenCode = (baseUrl: string): boolean => baseUrl.startsWith('opencode:')

interface CatalogModel {
  id: string
  name?: string
  status?: string
  cost?: { input?: number; output?: number; cache?: { read?: number } }
  limit?: { context?: number; output?: number }
  capabilities?: { toolcall?: boolean; reasoning?: boolean; input?: { image?: boolean } }
  variants?: Record<string, unknown>
}
interface Catalog {
  /** The model OpenCode itself would take, for each provider. */
  default?: Record<string, string>
  providers: Array<{ id: string; name: string; source: string; models: Record<string, CatalogModel> }>
}

const split = (model: string): { providerID: string; modelID: string } => ({ providerID: model.slice(0, model.indexOf('/')), modelID: model.slice(model.indexOf('/') + 1) })

export async function openCodeCatalog(oc: OpenCode = openCode): Promise<Catalog> {
  const dir = join(openCodeHome(), 'work')
  return oc.use(() => oc.call<Catalog>('GET', '/config/providers', { dir, ms: 60_000 }))
}

/** Every model its connected providers offer that can call tools: without them there is no work to be done here. */
export async function openCodeModels(oc: OpenCode = openCode): Promise<FoundModel[]> {
  const { providers, default: usual = {} } = await openCodeCatalog(oc)
  // The first is what a new chat starts with: what the person connected before the free ones, and of each what OpenCode takes.
  const order = [...providers].sort((a, b) => Number(a.id === 'opencode') - Number(b.id === 'opencode'))
  return order.flatMap((p) =>
    Object.values(p.models)
      .sort((a, b) => Number(b.id === usual[p.id]) - Number(a.id === usual[p.id]))
      .filter((m) => m.capabilities?.toolcall !== false && m.status !== 'deprecated')
      .map((m) => ({
        id: `${p.id}/${m.id}`,
        ...(m.limit?.context ? { contextWindow: m.limit.context } : {}),
        ...(m.limit?.output ? { maxOutputTokens: m.limit.output } : {}),
        reasoning: m.capabilities?.reasoning === true,
        vision: m.capabilities?.input?.image === true,
        ...(typeof m.cost?.input === 'number' && typeof m.cost.output === 'number' ? { price: { input: m.cost.input, output: m.cost.output, ...(typeof m.cost.cache?.read === 'number' ? { cached: m.cost.cache.read } : {}) } } : {}),
      })),
  )
}

type Tokens = { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } }
const sum = (a: NormalizedUsage | undefined, t: Tokens): NormalizedUsage => {
  const input = t.input ?? 0
  const read = t.cache?.read ?? 0
  const write = t.cache?.write ?? 0
  return {
    inputTokens: (a?.inputTokens ?? 0) + input,
    outputTokens: (a?.outputTokens ?? 0) + (t.output ?? 0) + (t.reasoning ?? 0),
    cachedInputTokens: (a?.cachedInputTokens ?? 0) + read,
    cacheWriteTokens: (a?.cacheWriteTokens ?? 0) + write,
    reportedTotalInputTokens: (a?.reportedTotalInputTokens ?? 0) + input + read + write,
    source: 'provider',
    complete: true,
  }
}

/** What a message is, to see whether the conversation VARA sends is still the one OpenCode has. */
const mark = (m: ModelMessage): string => (m.role === 'assistant' ? `a:${(m.toolCalls ?? []).map((c) => c.id).join()}` : `${m.role}:${m.toolCallId ?? ''}:${m.content.length}:${m.content.slice(0, 200)}:${m.content.slice(-100)}`)

/** A conversation that began elsewhere, for a model that was not there. */
export function told(messages: ModelMessage[]): string {
  const last = messages.at(-1)
  const fresh = last?.role === 'user' ? last : undefined
  const before = fresh ? messages.slice(0, -1) : messages
  if (!before.length) return fresh?.content ?? ''
  const lines = before.map((m) => {
    if (m.role === 'user') return `[user]\n${m.content}`
    if (m.role === 'tool') return `[result of ${m.toolCallId ?? 'a call'}]\n${m.content}`
    return ['[you]', m.content, ...(m.toolCalls ?? []).map((c) => `[you called ${c.name}, ${c.id}]\n${c.arguments}`)].filter(Boolean).join('\n')
  })
  return `This conversation is already under way. So far:\n\n${lines.join('\n\n')}\n\n[end of what happened so far]\n\n${fresh ? fresh.content : 'Go on from here: the results above are new to you. Do not repeat what is done.'}`
}

/** A small line of things that arrive, read by one reader at a time. */
class Mail<T> {
  private readonly items: T[] = []
  private wake: (() => void) | null = null
  push(x: T): void {
    this.items.push(x)
    this.wake?.()
  }
  clear(): void {
    this.items.length = 0
  }
  /** The next item, or null after `ms` or when `signal` ends it. */
  async next(ms: number, signal?: AbortSignal): Promise<T | null> {
    if (!this.items.length && !signal?.aborted) {
      await new Promise<void>((done) => {
        const end = (): void => (clearTimeout(t), signal?.removeEventListener('abort', end), (this.wake = null), done())
        const t = setTimeout(end, ms)
        this.wake = end
        signal?.addEventListener('abort', end, { once: true })
      })
    }
    return this.items.shift() ?? null
  }
}

type Note = { event: OpenCodeEvent } | { call: BridgeCall } | { gone: true }

interface Chat {
  dir: string
  desk: Desk
  session: string
  model: string
  system: string
  life: number
  seen: string[]
  /** Given to the engine, waiting for its answer. */
  waiting: Map<string, BridgeCall>
  /** Arrived after the engine's turn was over: they are the next one's. */
  extra: BridgeCall[]
  mail: Mail<Note>
  /** Assistant messages of this session, and what kind each part is. */
  mine: Set<string>
  parts: Map<string, { type: string; shown: number }>
  usage: NormalizedUsage | undefined
  /** It has begun with what was asked last: an "idle" before that is about the time before. */
  live: boolean
  over: AbortController
  used: number
}

const MAX_CHATS = 8
/** After the last call of a step has arrived: a model that calls several sends them together. */
const QUIET_MS = 250
const MAX_RETRIES = 4

export function openCodeProvider(oc: OpenCode = openCode, o: { silenceMs?: number; bridge?: Bridge } = {}): Provider {
  const chats = o.bridge || oc !== openCode ? new Map<string, Chat>() : SHARED
  const bridge = o.bridge ?? BRIDGE
  const patience = o.silenceMs ?? SILENCE_MS

  const drop = (key: string): void => {
    const c = chats.get(key)
    if (!c) return
    chats.delete(key)
    oc.keep.delete(c)
    for (const w of [...c.waiting.values(), ...c.extra]) w.answer('This was stopped.', [], true)
    c.over.abort()
    bridge.remove(c.desk)
    void (async () => {
      if (c.life === oc.life) {
        await oc.tell('POST', `/session/${c.session}/abort`, c.dir)
        await oc.tell('DELETE', `/session/${c.session}`, c.dir)
        await oc.tell('POST', '/instance/dispose', c.dir)
      }
      rmSync(c.dir, { recursive: true, force: true })
    })().catch(() => undefined)
  }

  const open = async (key: string, req: ProviderRequest): Promise<Chat> => {
    while (chats.size >= MAX_CHATS) {
      const oldest = [...chats].filter(([, c]) => !c.waiting.size).sort(([, a], [, b]) => a.used - b.used)[0]
      if (!oldest) break
      drop(oldest[0])
    }
    const dir = join(openCodeHome(), 'chats', `${key.replace(/[^\w-]/g, '')}-${Date.now().toString(36)}`)
    mkdirSync(dir, { recursive: true })
    const mail = new Mail<Note>()
    const { desk, url } = await bridge.desk((call) => mail.push({ call }))
    const over = new AbortController()
    try {
      await desk.offer(toolSpecs(req.tools))
      await oc.events(dir, (event) => mail.push({ event }), () => mail.push({ gone: true }), over.signal)
      // Hours: a call waits for a person where the rules say so.
      const joined = await oc.call<Record<string, { status?: string; error?: string }>>('POST', '/mcp', { dir, body: { name: MCP, config: { type: 'remote', url, enabled: true, oauth: false, timeout: 86_400_000 } }, ms: 60_000 })
      if (joined?.[MCP]?.status !== 'connected') throw new Error(`OpenCode could not reach VARA's tools (${joined?.[MCP]?.error ?? joined?.[MCP]?.status ?? 'no answer'})`)
      const { id } = await oc.call<{ id: string }>('POST', '/session', { dir, body: { title: 'VARA' } })
      const chat: Chat = { dir, desk, session: id, model: req.model, system: req.system, life: oc.life, seen: [], waiting: new Map(), extra: [], mail, mine: new Set(), parts: new Map(), usage: undefined, live: false, over, used: Date.now() }
      chats.set(key, chat)
      return chat
    } catch (e) {
      over.abort()
      bridge.remove(desk)
      rmSync(dir, { recursive: true, force: true })
      throw e
    }
  }

  const say = async (c: Chat, req: ProviderRequest, text: string, images: Array<{ mime: string; data: string }>): Promise<void> => {
    const names = `The tools you have carry the prefix "${MCP}_": what is called read_file below is ${MCP}_read_file.`
    await oc.call('POST', `/session/${c.session}/prompt_async`, {
      dir: c.dir,
      body: {
        agent: AGENT,
        model: split(req.model),
        system: req.tools.length ? `${names}\n\n${req.system}` : req.system,
        ...(await variant(req)),
        parts: [{ type: 'text', text: text || '(no text)' }, ...images.map((i) => ({ type: 'file', mime: i.mime, url: `data:${i.mime};base64,${i.data}` }))],
      },
    })
    c.system = req.system
  }

  let known: { life: number; variants: Map<string, string[]> } | undefined
  /** How hard it thinks, in the words this model has for it; nothing where it has none. */
  const variant = async (req: ProviderRequest): Promise<{ variant?: string }> => {
    if (!req.thinking) return {}
    if (known?.life !== oc.life) {
      const { providers } = await openCodeCatalog(oc).catch(() => ({ providers: [] }) as Catalog)
      known = { life: oc.life, variants: new Map(providers.flatMap((p) => Object.values(p.models).map((m) => [`${p.id}/${m.id}`, Object.keys(m.variants ?? {})] as const))) }
    }
    const want = req.thinking === 'off' ? 'none' : req.thinking
    return known.variants.get(req.model)?.includes(want) ? { variant: want } : {}
  }

  async function* chat(req: ProviderRequest): AsyncGenerator<ProviderEvent> {
    const once = !req.cacheKey
    const key = req.cacheKey ?? `once-${Math.random().toString(36).slice(2)}`
    let c = chats.get(key)
    const marks = req.messages.map(mark)
    const known = c !== undefined && c.life === oc.life && c.model === req.model && c.seen.length <= marks.length && c.seen.every((s, i) => s === marks[i])
    const fresh = known ? req.messages.slice(c!.seen.length) : []
    if (c && (!known || !fresh.length)) {
      drop(key)
      c = undefined
    }
    try {
      if (!c) {
        c = await open(key, req)
        const last = req.messages.at(-1)
        await say(c, req, told(req.messages), last?.role === 'user' ? (last.images ?? []) : [])
      } else {
        await c.desk.offer(toolSpecs(req.tools))
        const words = fresh.filter((m) => m.role === 'user')
        const images = words.flatMap((m) => m.images ?? [])
        const text = words.map((m) => m.content).join('\n\n')
        if (c.waiting.size) {
          const results = new Map(fresh.filter((m) => m.role === 'tool').map((m) => [m.toolCallId, m.content]))
          const calls = [...c.waiting.values()]
          c.waiting.clear()
          oc.keep.delete(c)
          // Words said meanwhile, or new instructions, are put in the conversation before the answers let it go on: as the
          // person's own message. Inside a tool's result a model would rightly take them for somebody else's.
          if (text || images.length || c.system !== req.system) await say(c, req, text || 'Go on.', images)
          for (const w of calls) w.answer(results.get(w.id) ?? 'No result.')
        } else {
          c.live = false
          await say(c, req, text, images)
        }
      }
      c.seen = marks
      c.used = Date.now()
      const chat = c
      yield* listen(chat, req)
      if (once) drop(key)
    } catch (e) {
      drop(key)
      yield { type: 'error', message: (e as Error).message }
    }
  }

  /** Follow OpenCode until this turn of the model is over: it called tools, or it is done. */
  async function* listen(c: Chat, req: ProviderRequest): AsyncGenerator<ProviderEvent> {
    let content = ''
    const calls: BridgeCall[] = c.extra.splice(0)
    /** Calls the model is still writing: no answer is due before they are whole. */
    const writing = new Set<string>()
    let heard = Date.now()
    const end = (): ProviderEvent => {
      const toolCalls: ToolCall[] = calls.map((k) => ({ id: k.id, name: k.name, arguments: JSON.stringify(k.args) }))
      for (const k of calls) c.waiting.set(k.id, k)
      if (calls.length) oc.keep.add(c)
      c.seen = [...c.seen, mark({ role: 'assistant', content, toolCalls })]
      const usage = c.usage
      c.usage = undefined
      return { type: 'done', result: { content, toolCalls }, ...(usage ? { usage } : {}), late: true }
    }
    for (;;) {
      if (req.signal?.aborted) throw new Error('stopped')
      const ready = calls.length > 0 && !writing.size
      const n = await c.mail.next(ready ? QUIET_MS : Math.max(1, patience - (Date.now() - heard)), req.signal)
      if (!n) {
        if (req.signal?.aborted) throw new Error('stopped')
        if (ready) return void (yield end())
        if (Date.now() - heard >= patience) throw new Error(silence(patience))
        continue
      }
      if ('gone' in n) throw new Error('connection closed: OpenCode ended')
      if ('call' in n) {
        heard = Date.now()
        calls.push(n.call)
        continue
      }
      const p = n.event.properties as Record<string, unknown> & { sessionID?: string }
      if (p.sessionID !== c.session && (p['info'] as { sessionID?: string } | undefined)?.sessionID !== c.session && (p['part'] as { sessionID?: string } | undefined)?.sessionID !== c.session) continue
      heard = Date.now()
      switch (n.event.type) {
        case 'message.updated': {
          const info = p['info'] as { id: string; role: string }
          if (info.role === 'assistant' && !c.mine.has(info.id)) (c.mine.add(info.id), (c.live = true))
          break
        }
        case 'message.part.updated': {
          const part = p['part'] as { id: string; messageID: string; type: string; text?: string; tokens?: Tokens; state?: { status?: string } }
          if (!c.mine.has(part.messageID)) break
          if (part.type === 'step-finish' && part.tokens) c.usage = sum(c.usage, part.tokens)
          if (part.type === 'tool') {
            if (part.state?.status === 'pending') writing.add(part.id)
            else writing.delete(part.id)
          }
          if (part.type !== 'text' && part.type !== 'reasoning') break
          const at = c.parts.get(part.id) ?? { type: part.type, shown: 0 }
          c.parts.set(part.id, at)
          // Usually it came in pieces already; what did not is in the whole.
          const rest = (part.text ?? '').slice(at.shown)
          if (!rest) break
          at.shown += rest.length
          if (part.type === 'text') (content += rest), yield { type: 'text', delta: rest }
          else yield { type: 'thinking', text: rest }
          break
        }
        case 'message.part.delta': {
          const at = c.parts.get(String(p['partID']))
          const delta = String(p['delta'] ?? '')
          if (!at || p['field'] !== 'text' || !delta) break
          at.shown += delta.length
          if (at.type === 'text') (content += delta), yield { type: 'text', delta }
          else yield { type: 'thinking', text: delta }
          break
        }
        case 'session.status': {
          const s = p['status'] as { type: string; attempt?: number; message?: string; next?: number; action?: { reason?: string; message?: string } }
          if (s.type === 'retry') {
            const why = [s.message, s.action?.message].filter(Boolean).join('. ') || 'the provider did not answer'
            // It would try for ever; a limit that is used up does not come back by asking.
            if (s.action?.reason || (s.attempt ?? 1) > MAX_RETRIES) throw new Error(why)
            yield { type: 'retry', reason: why, attempt: s.attempt ?? 1, of: MAX_RETRIES, inMs: Math.max(0, (s.next ?? Date.now()) - Date.now()) }
          }
          if (s.type === 'idle' && c.live) return void (yield end())
          break
        }
        case 'session.idle':
          if (c.live) return void (yield end())
          break
        case 'session.error': {
          const e = p['error'] as { name?: string; data?: { message?: string; statusCode?: number } } | undefined
          throw new Error([e?.data?.statusCode, e?.data?.message ?? e?.name ?? 'OpenCode reported an error'].filter(Boolean).join(' '))
        }
      }
    }
  }

  return { id: 'openai', chat: (req) => hold(oc, chat(req)) }
}

/** OpenCode is in use as long as this runs, and while a chat waits for its next step. */
async function* hold(oc: OpenCode, run: AsyncGenerator<ProviderEvent>): AsyncGenerator<ProviderEvent> {
  let free!: () => void
  const held = oc.use(() => new Promise<void>((r) => (free = r)))
  try {
    yield* run
  } finally {
    free()
    await held
  }
}

const SHARED = new Map<string, Chat>()
const BRIDGE = new Bridge()
