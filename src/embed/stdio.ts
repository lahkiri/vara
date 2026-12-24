import type { Readable } from 'node:stream'

/**
 * JSON-RPC 2.0 over a pair of streams, one message a line: what the Agent Client Protocol and the Model Context
 * Protocol both speak over stdio. Written by hand like the client side (src/mcp/client.ts).
 */
export type RpcId = string | number
type Json = Record<string, unknown>

/** An answer that is an error, with its code. */
export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message)
  }
}
export const PARSE_ERROR = -32700
export const INVALID_REQUEST = -32600
export const METHOD_NOT_FOUND = -32601
export const INVALID_PARAMS = -32602
export const INTERNAL_ERROR = -32603

/** A request that is not answered at all (MCP: a request the client cancelled). */
export const NO_ANSWER = Symbol('no answer')

export interface Handlers {
  request(method: string, params: Json, id: RpcId): Promise<unknown>
  notification(method: string, params: Json): void
}

/** Longer than any picture or file a client sends in one message; a line that never ends must not fill the memory. */
const MAX_LINE = 64 * 1024 * 1024

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

export class JsonLines {
  /** Settles when the other side closed its end. */
  readonly closed: Promise<void>
  private readonly open = new Set<RpcId>()
  private readonly asked = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  private nextId = 1
  private buffer = ''
  private skipping = false

  constructor(
    input: Readable,
    private readonly write: (line: string) => void,
    private readonly handlers: Handlers,
    private readonly log: (line: string) => void = () => {},
  ) {
    input.setEncoding('utf8')
    this.closed = new Promise((resolve) => {
      const end = (): void => {
        for (const p of this.asked.values()) p.reject(new Error('the connection was closed'))
        this.asked.clear()
        resolve()
      }
      input.on('data', (chunk: string) => this.take(chunk))
      input.on('end', end)
      input.on('close', end)
      input.on('error', end)
    })
  }

  private take(chunk: string): void {
    this.buffer += chunk
    for (let nl = this.buffer.indexOf('\n'); nl >= 0; nl = this.buffer.indexOf('\n')) {
      const line = this.buffer.slice(0, nl).trim()
      this.buffer = this.buffer.slice(nl + 1)
      if (this.skipping) this.skipping = false
      else if (line) this.line(line)
    }
    if (this.buffer.length > MAX_LINE) {
      if (!this.skipping) this.fail(null, new RpcError(PARSE_ERROR, 'Parse error: the message is too long'))
      this.skipping = true
      this.buffer = ''
    }
  }

  private line(text: string): void {
    let m: unknown
    try {
      m = JSON.parse(text)
    } catch {
      return this.fail(null, new RpcError(PARSE_ERROR, 'Parse error'))
    }
    if (!isObject(m)) return this.fail(null, new RpcError(INVALID_REQUEST, 'Invalid request: one JSON object a line'))
    const id = typeof m['id'] === 'string' || typeof m['id'] === 'number' ? m['id'] : undefined
    if (typeof m['method'] !== 'string') {
      const p = typeof id === 'number' ? this.asked.get(id) : undefined
      if (p && ('result' in m || 'error' in m)) {
        this.asked.delete(id as number)
        const e = m['error']
        if (isObject(e)) p.reject(new RpcError(Number(e['code']) || INTERNAL_ERROR, String(e['message'] ?? 'error'), e['data']))
        else p.resolve(m['result'])
        return
      }
      // An answer nobody waits for (it was taken back) is no error; anything else is not a message.
      return 'result' in m || 'error' in m ? undefined : this.fail(id ?? null, new RpcError(INVALID_REQUEST, 'Invalid request: no method'))
    }
    if (m['jsonrpc'] !== '2.0') return this.fail(id ?? null, new RpcError(INVALID_REQUEST, 'Invalid request: jsonrpc must be "2.0"'))
    const params = m['params'] === undefined || m['params'] === null ? {} : m['params']
    if (!('id' in m)) {
      if (isObject(params))
        try {
          this.handlers.notification(m['method'], params)
        } catch (err) {
          this.log(`${m['method']}: ${(err as Error).message}`)
        }
      return
    }
    if (id === undefined) return this.fail(null, new RpcError(INVALID_REQUEST, 'Invalid request: the id must be a text or a number'))
    if (this.open.has(id)) return this.fail(id, new RpcError(INVALID_REQUEST, 'Invalid request: that id is still in use'))
    if (!isObject(params)) return this.fail(id, new RpcError(INVALID_PARAMS, 'Invalid params: an object is needed'))
    this.open.add(id)
    void this.handlers
      .request(m['method'], params, id)
      .then(
        (result) => {
          this.open.delete(id)
          if (result !== NO_ANSWER) this.send({ id, result: result ?? {} })
        },
        (err: unknown) => {
          this.open.delete(id)
          this.fail(id, err)
        },
      )
      .catch((err: unknown) => this.log(String(err)))
  }

  private fail(id: RpcId | null, err: unknown): void {
    if (err instanceof RpcError) return this.send({ id, error: { code: err.code, message: err.message, ...(err.data !== undefined ? { data: err.data } : {}) } })
    // What went wrong inside is for the log; the other side learns that it did.
    this.log(`internal error: ${(err as Error)?.stack ?? String(err)}`)
    this.send({ id, error: { code: INTERNAL_ERROR, message: 'Internal error' } })
  }

  private send(m: Json): void {
    this.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
  }

  notify(method: string, params: Json): void {
    this.send({ method, params })
  }

  /** Ask the other side. `drop` stops waiting for the answer. */
  ask(method: string, params: Json): { id: number; answer: Promise<unknown>; drop: () => void } {
    const id = this.nextId++
    const answer = new Promise<unknown>((resolve, reject) => this.asked.set(id, { resolve, reject }))
    this.send({ id, method, params })
    return { id, answer, drop: () => void this.asked.delete(id) }
  }
}

/**
 * Standard output belongs to the protocol from here on. Whatever else in VARA prints (a warning, a library) goes to
 * standard error, where a client keeps its log. Returns the only way left to write to the real one.
 */
export function takeStdout(): (line: string) => void {
  const real = process.stdout.write.bind(process.stdout)
  process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write
  for (const m of ['log', 'info', 'debug', 'warn'] as const) console[m] = console.error
  // The client went away: the end of its input stops us, a broken pipe must not.
  process.stdout.on('error', () => {})
  process.stderr.on('error', () => {})
  return (line) => void real(line)
}
