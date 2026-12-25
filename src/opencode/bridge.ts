import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * VARA's tools, as OpenCode's model sees them. OpenCode asks for the list and for calls over the Model Context Protocol,
 * on this machine only and at an address nobody can guess. Nothing is done here: a call waits until VARA's engine has
 * judged it, asked the person where its rules say so, done it, and given the answer.
 */
export interface ToolSpec {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}
export interface BridgeCall {
  id: string
  name: string
  args: Record<string, unknown>
  answer: (text: string, images?: Array<{ mime: string; data: string }>, failed?: boolean) => void
}

/** The tools as the engine hands them to a provider (OpenAI's shape), as MCP wants them. */
export const toolSpecs = (tools: Array<Record<string, unknown>>): ToolSpec[] =>
  tools.flatMap((t) => {
    const f = (t['function'] ?? t) as { name?: unknown; description?: unknown; parameters?: unknown }
    return typeof f.name === 'string' ? [{ name: f.name, description: String(f.description ?? ''), inputSchema: { type: 'object', ...((f.parameters ?? {}) as Record<string, unknown>) } }] : []
  })

const MAX_BODY = 32_000_000

/** One chat's place on the bridge. */
export class Desk {
  readonly key = randomBytes(24).toString('base64url')
  private tools: ToolSpec[] = []
  private said = ''
  private readonly streams = new Set<ServerResponse>()
  private listed: (() => void) | null = null
  private readonly open = new Set<ServerResponse>()
  constructor(private readonly onCall: (c: BridgeCall) => void) {}

  /** Another set of tools. Resolves when OpenCode has read it (or shows no sign of doing so). */
  async offer(tools: ToolSpec[]): Promise<void> {
    const now = JSON.stringify(tools)
    if (now === this.said) return
    const first = !this.said
    this.said = now
    this.tools = tools
    if (first || !this.streams.size) return
    const read = new Promise<void>((done) => {
      const t = setTimeout(done, 3_000)
      this.listed = () => (clearTimeout(t), done())
    })
    for (const s of this.streams) s.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })}\n\n`)
    await read
    this.listed = null
  }

  close(): void {
    for (const s of [...this.streams, ...this.open]) s.end()
    this.streams.clear()
    this.open.clear()
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'DELETE') return void res.writeHead(200).end()
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      res.write(': here\n\n')
      const beat = setInterval(() => res.write(': here\n\n'), 15_000)
      this.streams.add(res)
      res.on('close', () => (clearInterval(beat), this.streams.delete(res)))
      return
    }
    if (req.method !== 'POST') return void res.writeHead(405).end()
    const chunks: Buffer[] = []
    let size = 0
    for await (const c of req) {
      chunks.push(c as Buffer)
      if ((size += (c as Buffer).length) > MAX_BODY) return void res.writeHead(413).end()
    }
    let m: { id?: string | number; method?: string; params?: Record<string, unknown> }
    try {
      m = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof m
    } catch {
      return void res.writeHead(400).end()
    }
    if (m.id === undefined) return void res.writeHead(202).end()
    const say = (result: unknown): void => void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }))
    if (m.method === 'initialize') return say({ protocolVersion: m.params?.['protocolVersion'] ?? '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'vara', version: '1' } })
    if (m.method === 'tools/list') {
      say({ tools: this.tools })
      return this.listed?.()
    }
    if (m.method !== 'tools/call') return say({})
    // It may be hours until a person has answered: the line is kept open with a sign of life.
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    this.open.add(res)
    const beat = setInterval(() => res.write(': working\n\n'), 10_000)
    const over = (): void => (clearInterval(beat), void this.open.delete(res))
    res.on('close', over)
    this.onCall({
      id: `oc_${randomBytes(9).toString('hex')}`,
      name: String(m.params?.['name'] ?? ''),
      args: (m.params?.['arguments'] ?? {}) as Record<string, unknown>,
      answer: (text, images = [], failed) => {
        over()
        if (res.writableEnded || res.destroyed) return
        const content = [{ type: 'text', text }, ...images.map((i) => ({ type: 'image', data: i.data, mimeType: i.mime }))]
        res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content, ...(failed ? { isError: true } : {}) } })}\n\n`)
      },
    })
  }
}

/** The small server all chats share. It listens while at least one chat has a desk. */
export class Bridge {
  private server: Server | undefined
  private ready: Promise<number> | undefined
  private readonly desks = new Map<string, Desk>()

  async desk(onCall: (c: BridgeCall) => void): Promise<{ desk: Desk; url: string }> {
    const desk = new Desk(onCall)
    this.desks.set(desk.key, desk)
    const port = await (this.ready ??= this.listen())
    return { desk, url: `http://127.0.0.1:${port}/${desk.key}` }
  }

  remove(desk: Desk): void {
    desk.close()
    this.desks.delete(desk.key)
    if (this.desks.size) return
    this.server?.closeAllConnections()
    this.server?.close()
    this.server = undefined
    this.ready = undefined
  }

  private listen(): Promise<number> {
    const s = createServer((req, res) => {
      const desk = this.desks.get((req.url ?? '').slice(1).split('?')[0]!)
      // A page in a browser has no business here, whatever address it guessed.
      if (!desk || req.headers.origin) return void res.writeHead(404).end()
      desk.handle(req, res).catch(() => res.destroy())
    })
    s.requestTimeout = 0
    s.keepAliveTimeout = 60_000
    this.server = s
    return new Promise((done, fail) => {
      s.once('error', fail)
      s.listen(0, '127.0.0.1', () => (s.unref(), done((s.address() as AddressInfo).port)))
    })
  }
}
