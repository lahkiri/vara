#!/usr/bin/env node
// The meter between an agent and the model. It holds the key (the agents never see it), forwards each request, and
// writes down the usage the model's own answer reports, with the time to the first byte. No message text is kept.
//   METER_URL=https://…/v1 METER_MODEL=… DEMO_API_KEY=… node meter.mjs <ledger.jsonl> [port]
import { createServer } from 'node:http'
import { request } from 'node:https'
import { appendFileSync } from 'node:fs'

export const SHOWN = 'deepseek-v4.1-flash'
const REAL = process.env.METER_MODEL ?? 'deepseek/deepseek-v4.1-flash-1214'
const UP = new URL(process.env.METER_URL ?? 'https://openrouter.ai/api/v1')
const [ledger, port = '18991'] = process.argv.slice(2)
const KEY = process.env.DEMO_API_KEY?.trim()
if (!KEY || !ledger) { console.error('usage: DEMO_API_KEY=… meter.mjs <ledger.jsonl> [port]'); process.exit(2) }

createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    if (req.url === '/health') return res.end('ok')
    let body = Buffer.concat(chunks)
    let tools = 0
    if (body.length) {
      const j = JSON.parse(body.toString('utf8'))
      j.model = REAL
      if (j.stream) j.stream_options = { ...j.stream_options, include_usage: true }
      tools = j.tools?.length ?? 0
      body = Buffer.from(JSON.stringify(j))
    }
    const began = Date.now()
    let first = 0
    const path = UP.pathname.replace(/\/$/, '') + req.url.replace(/^\/v1/, '')
    const up = request({ host: UP.host, path, method: req.method, headers: { host: UP.host, authorization: `Bearer ${KEY}`, 'content-type': 'application/json', accept: req.headers.accept ?? '*/*', 'content-length': body.length } }, (ur) => {
      res.writeHead(ur.statusCode ?? 502, { 'content-type': ur.headers['content-type'] ?? 'application/json' })
      let text = ''
      ur.on('data', (c) => { first ||= Date.now() - began; res.write(c); text += c.toString('utf8') })
      ur.on('end', () => {
        let usage = null
        for (const l of text.split('\n')) {
          const s = l.startsWith('data:') ? l.slice(5) : l
          try { const j = JSON.parse(s); if (j.usage) usage = j.usage } catch { /* a piece of a larger body */ }
        }
        if (!usage) try { usage = JSON.parse(text).usage ?? null } catch { /* no usage in it */ }
        if (req.method === 'POST') appendFileSync(ledger, JSON.stringify({ at: new Date(began).toISOString(), status: ur.statusCode, firstMs: first, ms: Date.now() - began, tools, in: usage?.prompt_tokens ?? 0, cached: usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? 0, out: usage?.completion_tokens ?? 0, usage: !!usage }) + '\n')
        res.end()
      })
    })
    up.on('error', (e) => { appendFileSync(ledger, JSON.stringify({ at: new Date(began).toISOString(), status: 0, error: e.code }) + '\n'); if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: `meter: ${e.code}` } })) })
    up.end(body)
  })
}).listen(Number(port), '127.0.0.1', () => console.log(`meter on 127.0.0.1:${port}`))
