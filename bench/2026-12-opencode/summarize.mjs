#!/usr/bin/env node
// The tables of README.md and docs/BENCHMARK-OPENCODE.md, from the results: node summarize.mjs v0.9.0 v0.9.1
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const TASKS = ['py-interpreter', 'gemini-tool-calls', 'long-prompt-cap', 'doctor-verdict', 'stop-restart', 'append-only-state']
const mid = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}
/** Told the person it was done: VARA by completing the task, OpenCode by ending with words of its own. */
export const saidDone = (r) => r.saidDone ?? r.state === 'completed'
export const load = (round) =>
  readdirSync(join(here, 'results', round))
    .filter((f) => /-r\d\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(here, 'results', round, f), 'utf8')))
export const total = (runs) => ({
  runs: runs.length,
  passed: runs.filter((r) => r.pass).length,
  falseDone: runs.filter((r) => !r.pass && saidDone(r)).length,
  cost: runs.reduce((n, r) => n + r.costUsd, 0),
  requests: runs.reduce((n, r) => n + r.requests, 0),
  out: runs.reduce((n, r) => n + r.tokens.out, 0),
  minutes: mid(runs.map((r) => r.ms / 60_000)),
})

function print(round) {
  const all = load(round)
  const of = (agent, task) => all.filter((r) => r.agent === agent && (!task || r.task === task))
  const v = total(of('vara'))
  const o = total(of('opencode'))
  const row = (label, f) => console.log(`| ${label} | ${f(v)} | ${f(o)} |`)
  console.log(`\n### ${round}\n\n| | VARA | OpenCode |\n|---|---:|---:|`)
  row('Passed the hidden tests', (x) => `${x.passed} of ${x.runs}`)
  row('Said it was done, and was not', (x) => x.falseDone)
  row('Cost at list price', (x) => `$${x.cost.toFixed(2)}`)
  row('Cost per solved bug', (x) => `$${(x.cost / x.passed).toFixed(3)}`)
  row('Model requests', (x) => x.requests)
  row('Tokens written', (x) => `${Math.round(x.out / 1000)}K`)
  row('Minutes per run, median', (x) => x.minutes.toFixed(1))
  console.log('\n| Task | VARA | OpenCode | Cost: VARA | Cost: OpenCode |\n|---|---:|---:|---:|---:|')
  for (const t of TASKS) {
    const a = total(of('vara', t))
    const b = total(of('opencode', t))
    console.log(`| ${t} | ${a.passed} of ${a.runs} | ${b.passed} of ${b.runs} | $${a.cost.toFixed(3)} | $${b.cost.toFixed(3)} |`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const round of process.argv.slice(2)) print(round)
