#!/usr/bin/env node
// One run of one agent on one real bug, then the judge.
//   node run.mjs <vara|opencode> <task> <rep> <repo with full history> <vara cli.js> <ledger.jsonl> <out folder>
// The meter must be running on 127.0.0.1:18991. The tasks, their issues and their hidden tests are those of
// ../2026-12-claude-code: the repository just before a real fix, without its history.
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { FOOTER, TASKS } from '../2026-12-claude-code/tasks.mjs'

// The model's public list price per million tokens (openrouter.ai, deepseek/deepseek-v4.1-flash-1214, 2026-12-22, standard hours).
export const PRICE = { in: 0.15, cached: 0.003, out: 0.6 }
const MODEL = 'deepseek-v4.1-flash'
const LIMIT = 60 * 60_000
const [agent, id, rep, REPO, VARA, LEDGER, OUT] = process.argv.slice(2)
const t = TASKS.find((x) => x.id === id)
const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 << 20, ...o })
const show = (f) => execFileSync('git', ['-C', REPO, 'show', `${t.fix}:${f}`], { maxBuffer: 64 << 20 })

function judge(dir) {
  for (const f of t.hidden) writeFileSync(join(dir, f), show(f))
  const test = sh('npx', ['vitest', 'run', ...t.hidden], { cwd: dir, timeout: 300_000 })
  const tsc = sh('npx', ['tsc', '--noEmit'], { cwd: dir, timeout: 300_000 })
  const out = test.stdout + test.stderr
  return { pass: test.status === 0 && tsc.status === 0, testsOk: test.status === 0, tscOk: tsc.status === 0, tests: (/Tests\s+(.*)\n/.exec(out)?.[1] ?? out.slice(-300)).replace(/\x1b\[[0-9;]*m/g, '').trim() }
}

const base = mkdtempSync(join(tmpdir(), 'w-'))
const dir = join(base, 'repo')
const home = join(base, 'home')
mkdirSync(dir); mkdirSync(home); mkdirSync(OUT, { recursive: true })
execFileSync('sh', ['-c', `git -C '${REPO}' archive ${t.fix}~1 | tar -x -C '${dir}'`])
sh('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir })
sh('node', ['scripts/build-ui.mjs'], { cwd: dir })
sh('sh', ['-c', 'git init -q && git add -A && git -c user.name=bench -c user.email=bench@localhost commit -qm snapshot'], { cwd: dir })

// The judge is right only when it refuses the bug and accepts the real fix.
const before = judge(dir)
const src = execFileSync('git', ['-C', REPO, 'show', '--name-only', '--format=', t.fix], { encoding: 'utf8' }).split('\n').filter((f) => f.startsWith('src/'))
for (const f of src) writeFileSync(join(dir, f), show(f))
const fixed = judge(dir)
sh('sh', ['-c', 'git reset -q --hard && git clean -fdq'], { cwd: dir })
if (before.pass || !fixed.pass) { console.error('the judge does not hold here', before, fixed); process.exit(1) }

const env = { ...process.env, HOME: home, VARA_HOME: join(home, '.vara'), VARA_NO_UPDATE_CHECK: '1', METER_KEY: 'not-a-key', OPENCODE_DISABLE_AUTOUPDATE: '1' }
// A clean home for both: GitHub's machines point these at another folder, and an agent would read its settings there.
for (const [k, d] of [['XDG_CONFIG_HOME', '.config'], ['XDG_DATA_HOME', '.local/share'], ['XDG_STATE_HOME', '.local/state'], ['XDG_CACHE_HOME', '.cache']]) env[k] = join(home, d)
delete env.DEMO_API_KEY; delete env.GH_TOKEN; delete env.GITHUB_TOKEN
const prompt = t.issue + FOOTER
const url = 'http://127.0.0.1:18991/v1'
const began = Date.now()
let r, said = {}
if (agent === 'vara') {
  mkdirSync(env.VARA_HOME, { recursive: true })
  const p = { baseUrl: url, apiKeyEnv: 'METER_KEY', apiKeySecret: '', keyless: false }
  writeFileSync(join(env.VARA_HOME, 'config.json'), JSON.stringify({
    provider: { id: 'openai', name: 'meter', ...p, model: MODEL }, providers: { meter: { type: 'openai', ...p, models: { [MODEL]: { status: 'ok' } } } },
    updates: { check: false }, agent: { webSearch: { enabled: false, fetch: false } },
  }))
  r = sh('node', [VARA, 'run', prompt, '--cwd', dir, '--verify', 'npx tsc --noEmit', '--yes'], { cwd: dir, timeout: LIMIT, env, input: '' })
  const sdir = join(env.VARA_HOME, 'sessions')
  const sid = existsSync(sdir) && readdirSync(sdir).find((d) => existsSync(join(sdir, d, 'state.json')))
  if (sid) {
    const s = JSON.parse(readFileSync(join(sdir, sid, 'state.json'), 'utf8'))
    said = { state: s.state, reason: s.stateReason ?? null }
    // The whole record of the run, so that anyone can read what it claimed and what it had.
    copyFileSync(join(sdir, sid, 'state.json'), join(OUT, `vara-${id}-r${rep}.session.json`))
  }
} else {
  const cfg = join(home, '.config', 'opencode'); mkdirSync(cfg, { recursive: true })
  writeFileSync(join(cfg, 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json', autoupdate: false, share: 'disabled', model: `meter/${MODEL}`, small_model: `meter/${MODEL}`,
    provider: { meter: { npm: '@ai-sdk/openai-compatible', name: 'meter', options: { baseURL: url, apiKey: 'not-a-key' }, models: { [MODEL]: { name: MODEL, tool_call: true, reasoning: true, limit: { context: 128_000, output: 32_768 } } } } },
    permission: { webfetch: 'deny', websearch: 'deny' },
  }))
  r = sh('opencode', ['run', '--auto', '--format', 'json', '-m', `meter/${MODEL}`, '--dir', dir, prompt], { cwd: dir, timeout: LIMIT, env, input: '' })
  // How it ended: with a word to the person, in silence, or cut at the length limit.
  const events = r.stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } })
  const end = events.filter((e) => e.type === 'step_finish').at(-1)?.part?.reason ?? null
  said = { state: r.status === 0 ? 'finished' : 'stopped', end, saidDone: r.status === 0 && end === 'stop' && events.some((e) => e.type === 'text' && e.part?.text?.trim()) }
}
const ms = Date.now() - began
// An agent that never reached the model did not fail the task: the setup is broken, and the run counts for nobody.
if (!existsSync(LEDGER) || !readFileSync(LEDGER, 'utf8').trim()) { console.error('no request reached the model:', (r.stdout + r.stderr).slice(-1500)); process.exit(1) }
const name = `${agent}-${id}-r${rep}`
sh('sh', ['-c', 'git add -A && git diff --cached $(git rev-list --max-parents=0 HEAD | tail -1) > ../patch.diff'], { cwd: dir })
writeFileSync(join(OUT, `${name}.patch`), readFileSync(join(base, 'patch.diff')))
writeFileSync(join(OUT, `${name}.log`), (r.stdout + '\n' + r.stderr).slice(-400_000))
let verdict = judge(dir)
if (!verdict.pass) { const again = judge(dir); if (again.pass) verdict = { ...again, rejudged: true } }
const calls = existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
const sum = (k) => calls.reduce((a, c) => a + (c[k] ?? 0), 0)
const tokens = { in: sum('in'), cached: sum('cached'), out: sum('out') }
const record = {
  agent, task: id, level: t.level, rep: Number(rep), at: new Date(began).toISOString(), ...verdict, exit: r.status, timedOut: r.error?.code === 'ETIMEDOUT', ...said,
  ms, waitingMs: sum('firstMs'), requests: calls.length, failedRequests: calls.filter((c) => c.status !== 200).length, withoutUsage: calls.filter((c) => c.status === 200 && !c.usage).length, tokens,
  costUsd: ((tokens.in - tokens.cached) * PRICE.in + tokens.cached * PRICE.cached + tokens.out * PRICE.out) / 1e6,
}
writeFileSync(join(OUT, `${name}.json`), JSON.stringify(record, null, 2) + '\n')
console.log(JSON.stringify(record))
rmSync(base, { recursive: true, force: true })
