#!/usr/bin/env node
// Independent meter between VARA and the Anthropic API.
// - Holds the real key: VARA sends a dummy key and never sees the real one.
// - Reads the usage the API itself reports (message_start / message_delta) and prices it at list price.
// - Refuses a request when the run's cap or the global cap would be passed, before it costs anything.
// Run tag and per-run cap come from ./current-run.json (written by bench.mjs before each run).
import { createServer } from 'node:http'
import { request } from 'node:https'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const PORT = 18991
const DIR = '/root/vara-bench'
const LEDGER = `${DIR}/proxy-ledger.jsonl`
const KEY = readFileSync('/root/.vara-test-key', 'utf8').trim()
// The workspace limit is $1. Already spent on this key before the benchmark (2026-12-13 live check): about $0.004.
const PRIOR = 0.004
const GLOBAL_CAP = 0.95

const PRICE = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01, w5: 0.125, w1h: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.1, w5: 2.5, w1h: 4 },
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2, w5: 5, w1h: 8 },
}

const ledger = () => (existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const spentAll = () => PRIOR + ledger().reduce((a, r) => a + r.cost, 0)
const spentRun = (run) => ledger().filter((r) => r.run === run).reduce((a, r) => a + r.cost, 0)
let inflight = 0

function price(model, u) {
  const p = PRICE[model] ?? PRICE['claude-opus-5-5']
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0
  const w5 = u.cache_creation ? u.cache_creation.ephemeral_5m_input_tokens ?? 0 : u.cache_creation_input_tokens ?? 0
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out + (u.cache_read_input_tokens ?? 0) * p.read + w5 * p.w5 + w1h * p.w1h) / 1e6
}

createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const body = Buffer.concat(chunks)
    const cur = existsSync(`${DIR}/current-run.json`) ? JSON.parse(readFileSync(`${DIR}/current-run.json`, 'utf8')) : { run: 'unknown', cap: 0 }
    let model = ''
    let reserve = 0
    if (req.method === 'POST' && req.url.startsWith('/v1/messages')) {
      try {
        const j = JSON.parse(body.toString('utf8'))
        model = j.model
        const p = PRICE[model] ?? PRICE['claude-opus-5-5']
        // Rough worst case of this call: the prompt at the uncached input price, plus the answer limit.
        // Most of a later prompt is a cache read; keep the hold small so a run is not cut off long before its cap.
        reserve = Math.min(((body.length / 3) * p.read + Math.min(j.max_tokens ?? 4096, 4096) * p.out) / 1e6, 0.03)
      } catch {}
      const all = spentAll() + inflight
      const run = spentRun(cur.run)
      if (all + reserve > GLOBAL_CAP || run + reserve > cur.cap) {
        appendFileSync(`${DIR}/proxy-refusals.jsonl`, JSON.stringify({ at: new Date().toISOString(), run: cur.run, model, all, runSpent: run, reserve, cap: cur.cap }) + '\n')
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: `benchmark budget reached (run $${run.toFixed(4)} of $${cur.cap}, total $${all.toFixed(4)} of $${GLOBAL_CAP})` } }))
        return
      }
    }
    inflight += reserve
    const headers = { ...req.headers, host: 'api.anthropic.com', 'x-api-key': KEY }
    delete headers['authorization']
    headers['accept-encoding'] = 'identity' // read the usage in clear text
    delete headers['content-length']
    headers['content-length'] = String(body.length)
    const up = request({ host: 'api.anthropic.com', port: 443, path: req.url, method: req.method, headers }, (ur) => {
      res.writeHead(ur.statusCode ?? 502, ur.headers)
      let usage = {}
      let tail = ''
      let raw = []
      ur.on('data', (c) => {
        res.write(c)
        const s = tail + c.toString('utf8')
        const lines = s.split('\n')
        tail = lines.pop() ?? ''
        for (const l of lines) {
          if (!l.startsWith('data:')) continue
          try {
            const e = JSON.parse(l.slice(5))
            if (e.type === 'message_start' && e.message?.usage) usage = { ...e.message.usage }
            if (e.type === 'message_delta' && e.usage) usage = { ...usage, ...Object.fromEntries(Object.entries(e.usage).filter(([, v]) => v !== null && v !== undefined)) }
          } catch {}
        }
        if (!String(ur.headers['content-type'] ?? '').includes('event-stream')) raw.push(c)
      })
      ur.on('end', () => {
        inflight -= reserve
        if (raw.length) {
          try {
            const j = JSON.parse(Buffer.concat(raw).toString('utf8'))
            if (j.usage) usage = j.usage
            model ||= j.model ?? ''
          } catch {}
        }
        if (model && Object.keys(usage).length) {
          const cost = price(model, usage)
          appendFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), run: cur.run, model, status: ur.statusCode, usage, cost }) + '\n')
        }
        res.end()
      })
    })
    up.on('error', (err) => {
      inflight -= reserve
      res.writeHead(502, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: `proxy: ${err.message}` } }))
    })
    up.end(body)
  })
}).listen(PORT, '127.0.0.1', () => console.log(`meter proxy on 127.0.0.1:${PORT}; spent so far $${spentAll().toFixed(4)}`))
