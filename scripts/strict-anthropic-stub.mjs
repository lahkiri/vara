// A local stand-in for the Messages API that enforces the request rules of
// claude-haiku-5-5 (as documented for the model) and checks that every
// replayed thinking block comes back byte-identical. It does not think: it
// replies from a fixed plan. It measures request validity, not model quality.
// It also records, for every replayed block, whether everything sent before it
// (system, tools, earlier messages; cache_control ignored) is identical to what
// was sent when the block was issued. The real API drops a block that fails
// this check when block_binding is drop_block; here it is counted as would_drop.
//
//   PORT=18990 LOG=./requests.jsonl node scripts/strict-anthropic-stub.mjs
//
// Point an `anthropic` provider entry at http://127.0.0.1:18990 (any key) and
// run VARA against it; every request and its rule violations land in LOG (and, with DUMP=file, every full body).
// See docs/EVAL.md → "Claude 5.5 request check".
import { createServer } from 'node:http'
import { appendFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const PORT = Number(process.env.PORT || 18990)
const LOG = process.env.LOG || './requests.jsonl'
const BETA = 'thinking-binding-controls-2026-08-01'
const issued = new Map() // signature -> thinking text
const prefixAt = new Map() // signature -> hash of everything sent before the block

function strip(x) {
  if (Array.isArray(x)) return x.map(strip)
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'cache_control').map(([k, v]) => [k, strip(v)]))
  return x
}
// A plain string and a single text block say the same thing.
function canon(messages) {
  return messages.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content }))
}
function prefixHash(body, messages) {
  return createHash('sha256').update(JSON.stringify(strip({ system: body.system, tools: body.tools, messages: canon(messages) }))).digest('hex')
}
function wouldDrop(body) {
  const out = []
  ;(body.messages || []).forEach((m, i) => {
    if (!Array.isArray(m.content)) return
    for (const b of m.content) if (b.type === 'thinking' && prefixAt.has(b.signature) && prefixAt.get(b.signature) !== prefixHash(body, body.messages.slice(0, i))) out.push(i)
  })
  return out
}
let n = 0
writeFileSync(LOG, '')

function violations(body, headers) {
  const v = []
  if (body.model !== 'claude-haiku-5-5') v.push(`model is ${body.model}`)
  const t = body.thinking
  if (t) {
    if (t.type === 'enabled' || 'budget_tokens' in t) v.push('manual thinking budget (400 on Haiku 5.5)')
    if (t.type === 'between_tools') v.push('between_tools is Sonnet 5.5 only')
    if (t.block_binding && !(headers['anthropic-beta'] || '').split(',').includes(BETA)) v.push('block_binding without the beta header')
    if (t.block_binding && t.type !== 'adaptive') v.push('block_binding needs adaptive')
    if (t.type === 'disabled' && ['xhigh', 'max'].includes(body.output_config?.effort)) v.push('disabled at xhigh/max')
  }
  for (const k of ['temperature', 'top_p', 'top_k']) if (k in body) v.push(`sampling parameter ${k}`)
  if (body.output_config?.effort && !['low', 'medium', 'high', 'xhigh', 'max'].includes(body.output_config.effort)) v.push('bad effort')
  const msgs = body.messages || []
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') v.push('last message is not a user turn (prefill 400)')
  if (msgs[0]?.role !== 'user') v.push('first message is not user')
  for (let i = 1; i < msgs.length; i++) if (msgs[i].role === msgs[i - 1].role) v.push(`two ${msgs[i].role} turns in a row at ${i}`)
  // tool_result must answer a tool_use of the previous assistant turn
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i]
    if (!Array.isArray(m.content)) continue
    for (const b of m.content) {
      if (b.type === 'tool_result') {
        const prev = msgs[i - 1]
        const ok = prev && Array.isArray(prev.content) && prev.content.some((x) => x.type === 'tool_use' && x.id === b.tool_use_id)
        if (!ok) v.push(`orphan tool_result ${b.tool_use_id}`)
      }
      if (b.type === 'thinking') {
        if (m.role !== 'assistant') v.push('thinking block outside an assistant turn')
        if (!issued.has(b.signature)) v.push('replayed thinking block with an unknown signature')
        else if (issued.get(b.signature) !== b.thinking) v.push('replayed thinking block was modified')
        if (m.content[0] !== b && m.content.slice(0, m.content.indexOf(b)).some((x) => x.type !== 'thinking')) v.push('thinking block not first in its turn')
      }
    }
  }
  return v
}

function plan(body) {
  const tools = (body.tools || []).map((t) => t.name)
  const toolTurns = (body.messages || []).filter((m) => m.role === 'assistant' && Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_use')).length
  const text = `summary ${n}`
  const sig = createHash('sha256').update(`sig${n}`).digest('base64')
  const thought = body.thinking?.display === 'summarized' ? `considering step ${toolTurns + 1}` : ''
  issued.set(sig, thought)
  prefixAt.set(sig, prefixHash(body, body.messages || []))
  if (tools.includes('list_dir') && toolTurns === 0) return { sig, thought, tool: { name: 'list_dir', input: { path: '.' } } }
  if (tools.includes('read_file') && toolTurns === 1) return { sig, thought, tool: { name: 'read_file', input: { path: 'sum.js' } } }
  return { sig, thought, text }
}

createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => (raw += c))
  req.on('end', () => {
    n += 1
    const body = JSON.parse(raw || '{}')
    const v = violations(body, req.headers)
    if (process.env.DUMP) appendFileSync(process.env.DUMP, JSON.stringify({ n, body }) + '\n')
    appendFileSync(LOG, JSON.stringify({ n, path: req.url, beta: req.headers['anthropic-beta'] || null, thinking: body.thinking || null, effort: body.output_config?.effort || null, max_tokens: body.max_tokens, messages: body.messages?.length, replayed: (body.messages || []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'thinking').length, violations: v, would_drop: v.length ? null : wouldDrop(body).length }) + '\n')
    if (v.length) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: v.join('; ') } }))
    }
    const p = plan(body)
    const ev = []
    ev.push({ type: 'message_start', message: { usage: { input_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
    ev.push({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } })
    if (p.thought) ev.push({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: p.thought } })
    ev.push({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: p.sig } })
    ev.push({ type: 'content_block_stop', index: 0 })
    if (p.tool) {
      ev.push({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: `toolu_${n}`, name: p.tool.name, input: {} } })
      ev.push({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(p.tool.input) } })
      ev.push({ type: 'content_block_stop', index: 1 })
      ev.push({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 20 } })
    } else {
      ev.push({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } })
      ev.push({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: p.text } })
      ev.push({ type: 'content_block_stop', index: 1 })
      ev.push({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 10 } })
    }
    ev.push({ type: 'message_stop' })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
  })
}).listen(PORT, '127.0.0.1', () => console.log(`strict mock on ${PORT}`))
