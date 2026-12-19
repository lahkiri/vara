import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const P = { haiku: { in: 0.1, out: 0.5, read: 0.01, w5: 0.125, w1h: 0.2 }, sonnet: { in: 2, out: 10, read: 0.1, w5: 2.5, w1h: 4 }, opus: { in: 4, out: 20, read: 0.2, w5: 5, w1h: 8 } }
const rows = readdirSync('results').filter((f) => f.endsWith('.json') && !f.startsWith('pilot')).map((f) => JSON.parse(readFileSync('results/' + f)))
const out = []
for (const r of rows) {
  const m = r.model.split('-')[1], t = r.tokens, p = P[m]
  const w = t.w5 + (t.w1h ?? 0)
  out.push({ agent: r.agent, model: m, task: r.task, level: r.level, pass: r.pass, tests: r.tests, state: r.state, calls: r.calls, toolCalls: r.toolCalls, sec: Math.round(r.elapsedMs / 1000), cost: +r.costUsd.toFixed(4),
    tokens: t, costIf5m: +((t.input * p.in + t.output * p.out + t.read * p.read + w * p.w5) / 1e6).toFixed(4), audit: r.audit?.clean ?? r.audit })
}
out.sort((a, b) => (a.model + a.task + a.agent).localeCompare(b.model + b.task + b.agent))
writeFileSync('summary.json', JSON.stringify(out, null, 2))
for (const m of ['haiku', 'sonnet', 'opus']) {
  const v = out.filter((x) => x.model === m && x.agent === 'vara'), c = out.filter((x) => x.model === m && x.agent === 'cc')
  const s = (a, k) => a.reduce((x, y) => x + y[k], 0)
  console.log(m, 'tasks', v.length, 'pass', s(v, 'pass') , '/', s(c, 'pass'), 'vara', s(v, 'cost').toFixed(4), 'cc', s(c, 'cost').toFixed(4), 'cc@5m', s(c, 'costIf5m').toFixed(4), 'calls', s(v, 'calls'), s(c, 'calls'), 'out', v.reduce((a, x) => a + x.tokens.output, 0), c.reduce((a, x) => a + x.tokens.output, 0), 'read', v.reduce((a, x) => a + x.tokens.read, 0), c.reduce((a, x) => a + x.tokens.read, 0), 'write', v.reduce((a, x) => a + x.tokens.w5 + (x.tokens.w1h ?? 0), 0), c.reduce((a, x) => a + x.tokens.w5 + (x.tokens.w1h ?? 0), 0))
}
for (const x of out) console.log(x.model.padEnd(7), x.task.padEnd(18), x.agent.padEnd(5), x.pass ? 'PASS' : 'fail', String(x.cost).padEnd(7), 'calls', x.calls, 'tools', x.toolCalls, x.sec + 's', x.state, 'out', x.tokens.output, 'read', x.tokens.read, 'w', x.tokens.w5 + (x.tokens.w1h ?? 0), 'audit', JSON.stringify(x.audit))
