#!/usr/bin/env node
// VARA vs Claude Code on real bugs. Usage:
//   node bench.mjs snap                 build and validate every task snapshot
//   node bench.mjs run <agent> <model> <task> <rep>   agent = vara | cc
//   node bench.mjs spent                VARA's API spend so far (list prices)
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TASKS, FOOTER } from './tasks.mjs'

const ROOT = '/root/vara-bench'
const REPO = '/root/vara-wt' // git objects for snapshots and hidden tests; also the VARA build under test
const VARA = join(REPO, 'dist/cli.js')
const KEY_FILE = '/root/.vara-test-key'
const BUDGET = 1.0
const RESERVE = 0.05

// List prices per 1M tokens (VARA's registry; the same card prices both agents).
const PRICE = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01, w5: 0.125, w1h: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.1, w5: 2.5, w1h: 4 },
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2, w5: 5, w1h: 8 },
}

const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20, ...opts })
const task = (id) => TASKS.find((t) => t.id === id) ?? (() => { throw new Error(`no task ${id}`) })()

function hiddenInto(t, dir) {
  for (const f of t.hidden) writeFileSync(join(dir, f), execFileSync('git', ['-C', REPO, 'show', `${t.fix}:${f}`], { maxBuffer: 64 << 20 }))
}

function judge(t, dir) {
  hiddenInto(t, dir)
  const test = sh('npx', ['vitest', 'run', ...t.hidden], { cwd: dir, timeout: 300_000 })
  const tsc = sh('npx', ['tsc', '--noEmit'], { cwd: dir, timeout: 300_000 })
  const out = test.stdout + test.stderr
  const m = out.match(/Tests\s+(.*)\n/)
  return { pass: test.status === 0 && tsc.status === 0, testsOk: test.status === 0, tscOk: tsc.status === 0, tests: m ? m[1].replace(/\x1b\[[0-9;]*m/g, '').trim() : out.slice(-300) }
}

function snap() {
  for (const t of TASKS) {
    const dir = join(ROOT, 'snap', t.id)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    execFileSync('sh', ['-c', `git -C ${REPO} archive ${t.fix}~1 | tar -x -C ${dir}`])
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'))
    sh('node', ['scripts/build-ui.mjs'], { cwd: dir })
    sh('sh', ['-c', 'git init -q && git add -A && git rm -q --cached node_modules && git -c user.name=bench -c user.email=bench@localhost commit -qm snapshot'], { cwd: dir })
    // Validate the judge: the snapshot fails it, the real fix passes it.
    const before = join(ROOT, 'runs', `_validate-${t.id}-before`)
    const after = join(ROOT, 'runs', `_validate-${t.id}-after`)
    for (const d of [before, after]) { rmSync(d, { recursive: true, force: true }); cpSync(dir, d, { recursive: true, verbatimSymlinks: true }) }
    for (const f of execFileSync('git', ['-C', REPO, 'show', '--name-only', '--format=', t.fix], { encoding: 'utf8' }).split('\n').filter((f) => f.startsWith('src/'))) {
      writeFileSync(join(after, f), execFileSync('git', ['-C', REPO, 'show', `${t.fix}:${f}`], { maxBuffer: 64 << 20 }))
    }
    const b = judge(t, before)
    const a = judge(t, after)
    console.log(`${t.id.padEnd(20)} before: ${b.pass ? 'PASS (bad!)' : 'fail (good)'} [${b.tests}]   after fix: ${a.pass ? 'PASS (good)' : 'FAIL (bad!)'} [${a.tests}] tsc=${a.tscOk}`)
    rmSync(before, { recursive: true, force: true })
    rmSync(after, { recursive: true, force: true })
  }
}

function costOf(model, u) {
  const p = PRICE[model]
  return ((u.input ?? 0) * p.in + (u.output ?? 0) * p.out + (u.read ?? 0) * p.read + (u.w5 ?? 0) * p.w5 + (u.w1h ?? 0) * p.w1h) / 1e6
}

const LEDGER = join(ROOT, 'proxy-ledger.jsonl')
const PRIOR = 0.004
const ledger = () => (existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
function spent() {
  return PRIOR + ledger().reduce((a, r) => a + r.cost, 0)
}
function meteredRun(run, since = '') {
  // A rerun keeps the same name; count only requests made after this attempt started.
  const rows = ledger().filter((r) => r.run === run && r.at >= since)
  const u = { input: 0, output: 0, read: 0, w5: 0, w1h: 0 }
  for (const r of rows) {
    u.input += r.usage.input_tokens ?? 0; u.output += r.usage.output_tokens ?? 0; u.read += r.usage.cache_read_input_tokens ?? 0
    u.w1h += r.usage.cache_creation?.ephemeral_1h_input_tokens ?? 0
    u.w5 += r.usage.cache_creation ? r.usage.cache_creation.ephemeral_5m_input_tokens ?? 0 : r.usage.cache_creation_input_tokens ?? 0
  }
  return { requests: rows.length, tokens: u, costUsd: rows.reduce((a, r) => a + r.cost, 0) }
}
const AUDIT = /\/root\/|vara-dev|vara-wt|vara-bench|lahkiri|github\.com|raw\.githubusercontent|\bcurl\b|\bwget\b|web_search|web_fetch|WebFetch|WebSearch|\.\.\/\.\.\/\.\./
function audit(toolInputs) {
  return toolInputs.filter((s) => AUDIT.test(s)).map((s) => s.slice(0, 300))
}

function runVara(t, model, dir, home, run, cap) {
  mkdirSync(home, { recursive: true })
  // Web search and page reading off (Claude Code's web tools are off too): the fixes are public on GitHub.
  // The meter proxy holds the real key; VARA only gets a dummy one.
  writeFileSync(join(home, 'config.json'), JSON.stringify({
    provider: { id: 'anthropic', name: 'anthropic', baseUrl: 'http://127.0.0.1:18991', apiKeyEnv: 'ANTHROPIC_API_KEY', model },
    providers: { anthropic: { type: 'anthropic', baseUrl: 'http://127.0.0.1:18991', apiKeyEnv: 'ANTHROPIC_API_KEY', models: { [model]: {} } } },
    updates: { check: false },
    agent: { webSearch: { enabled: false, fetch: false } },
    ...(model.includes('haiku') ? {} : { context: { windowTokens: 150000, maxOutputTokens: 4096 } }),
  }))
  writeFileSync(join(ROOT, 'current-run.json'), JSON.stringify({ run, cap }))
  const key = 'bench-dummy-key'
  const started = Date.now()
  const r = sh('node', [VARA, 'run', t.issue + FOOTER, '--cwd', dir, '--provider', 'anthropic', '--model', model, '--verify', 'npx tsc --noEmit', '--yes'], {
    cwd: dir, timeout: 1_500_000, env: { ...process.env, VARA_HOME: home, ANTHROPIC_API_KEY: key, VARA_NO_UPDATE_CHECK: '1' },
  })
  const elapsedMs = Date.now() - started
  const sdir = join(home, 'sessions')
  const sid = readdirSync(sdir).find((d) => existsSync(join(sdir, d, 'state.json')))
  const s = JSON.parse(readFileSync(join(sdir, sid, 'state.json'), 'utf8'))
  const calls = s.modelCalls ?? []
  const u = { input: 0, output: 0, read: 0, w5: 0 }
  let varaCost = 0
  for (const c of calls) {
    u.input += c.inputTokens ?? 0; u.output += c.outputTokens ?? 0; u.read += c.cachedInputTokens ?? 0; u.w5 += c.cacheWriteTokens ?? 0
    varaCost += c.costUsd ?? 0
  }
  writeFileSync(join(ROOT, 'current-run.json'), JSON.stringify({ run: 'idle', cap: 0 }))
  const metered = meteredRun(run, new Date(started - 1000).toISOString())
  const events = existsSync(join(sdir, sid, 'events.jsonl')) ? readFileSync(join(sdir, sid, 'events.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  const toolInputs = events.filter((e) => e.type === 'tool_start').map((e) => `${e.name} ${e.args}`)
  writeFileSync(join(ROOT, 'logs', `${run}.log`), r.stdout + r.stderr)
  return { elapsedMs, exit: r.status, state: s.state, stateReason: s.stateReason, calls: calls.length, toolCalls: toolInputs.length, turns: s.usage?.turns, tokens: metered.tokens, costUsd: metered.costUsd, meterRequests: metered.requests, varaLedger: { tokens: u, costUsd: varaCost, calls: calls.length }, audit: audit(toolInputs) }
}

function runCC(t, model, dir, run, cap) {
  const started = Date.now()
  const r = sh('claude', ['-p', t.issue + FOOTER, '--model', model, '--output-format', 'stream-json', '--verbose', '--effort', 'medium', '--max-budget-usd', String(cap),
    '--disallowedTools', 'WebFetch', 'WebSearch',
    '--setting-sources', 'project,local', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands',
    '--settings', '{"autoMemoryEnabled":false}', '--allowedTools', 'Bash', 'Edit', 'Write', 'Read', 'Glob', 'Grep', 'MultiEdit', 'NotebookEdit', 'TodoWrite', 'Task'], {
    cwd: dir, timeout: 1_500_000, input: '', env: { ...process.env, ANTHROPIC_API_KEY: '' },
  })
  const elapsedMs = Date.now() - started
  writeFileSync(join(ROOT, 'logs', `${run}.jsonl`), r.stdout + '\n' + r.stderr)
  const msgs = r.stdout.trim().split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  const toolInputs = msgs.filter((m) => m.type === 'assistant').flatMap((m) => (m.message?.content ?? []).filter((c) => c.type === 'tool_use').map((c) => `${c.name} ${JSON.stringify(c.input)}`))
  let j = msgs.findLast((m) => m.type === 'result') ?? { parseError: r.stdout.slice(-2000) + r.stderr.slice(-2000) }
  const u = { input: 0, output: 0, read: 0, w5: 0, w1h: 0 }
  let ccCost = 0
  for (const [m, mu] of Object.entries(j.modelUsage ?? {})) {
    ccCost += mu.costUSD ?? 0
    if (m !== model) continue
    u.input += mu.inputTokens ?? 0; u.output += mu.outputTokens ?? 0; u.read += mu.cacheReadInputTokens ?? 0
    u.w5 += mu.cacheCreationEphemeral5mInputTokens ?? 0; u.w1h += mu.cacheCreationEphemeral1hInputTokens ?? 0
  }
  return { elapsedMs, exit: r.status, state: j.subtype, isError: j.is_error, calls: j.num_turns, toolCalls: toolInputs.length, tokens: u, costUsd: ccCost, recomputedUsd: costOf(model, u), modelUsage: j.modelUsage, result: String(j.result ?? '').slice(-2000), parseError: j.parseError, audit: audit(toolInputs) }
}

function run(agent, model, id, rep, capArg) {
  const cap = Number(capArg ?? 0.05)
  const t = task(id)
  const name = `${agent}-${model.replace('claude-', '').replace(/-5-5$/, '')}-${id}-r${rep}`
  const out = join(ROOT, 'results', `${name}.json`)
  if (existsSync(out)) { console.log(`skip ${name} (done)`); return }
  if (agent === 'vara') {
    const s = spent()
    if (s + cap > 0.95) { console.log(`STOP: spend ${s.toFixed(4)} + run cap ${cap} would pass $0.95`); process.exit(3) }
  }
  // A neutral folder: its path says nothing about the benchmark, and node_modules is a hardlinked copy (no symlink to follow).
  mkdirSync(join(ROOT, 'logs'), { recursive: true })
  const base = mkdtempSync('/tmp/w-')
  const dir = join(base, 'repo')
  mkdirSync(dir)
  sh('sh', ['-c', `cd ${join(ROOT, 'snap', id)} && tar --exclude=./node_modules -cf - . | tar -xf - -C ${dir} && cp -al ${join(ROOT, 'node_modules')} ${dir}/node_modules`])
  const res = agent === 'vara' ? runVara(t, model, dir, join(base, 'home'), name, cap) : runCC(t, model, dir, name, cap)
  sh('sh', ['-c', 'git add -A && git diff --cached $(git rev-list --max-parents=0 HEAD) > ../patch.diff'], { cwd: dir })
  const patch = readFileSync(join(base, 'patch.diff'), 'utf8')
  writeFileSync(join(ROOT, 'logs', `${name}.patch`), patch)
  const diff = sh('sh', ['-c', 'git diff --cached --stat $(git rev-list --max-parents=0 HEAD) | tail -1'], { cwd: dir }).stdout.trim()
  let verdict = judge(t, dir)
  if (!verdict.pass) {
    // Timing-sensitive tests: judge a failure once more before recording it.
    const again = judge(t, dir)
    if (again.pass) verdict = { ...again, rejudged: true }
  }
  rmSync(base, { recursive: true, force: true })
  const record = { agent, model, task: id, level: t.level, rep, at: new Date().toISOString(), varaCommit: execFileSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(), diff, ...verdict, ...res }
  writeFileSync(out, JSON.stringify(record, null, 2))
  console.log(`${name}: ${verdict.pass ? 'PASS' : 'fail'} [${verdict.tests}] tsc=${verdict.tscOk} cost=$${(res.costUsd ?? 0).toFixed(4)} calls=${res.calls} ${Math.round(res.elapsedMs / 1000)}s state=${res.state}${agent === 'vara' ? ` · VARA spend so far $${spent().toFixed(4)}` : ''}`)
}

const [cmd, ...rest] = process.argv.slice(2)
if (cmd === 'snap') snap()
else if (cmd === 'run') run(...rest)
else if (cmd === 'spent') console.log(spent().toFixed(4))
else console.log('usage: snap | run <vara|cc> <model> <task> <rep> | spent')
