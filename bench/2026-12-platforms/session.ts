/**
 * One real session on the machine it runs on: the released VARA, a real model through the meter, the shop project of the
 * README pictures (tax is charged twice with a coupon), a check the agent never saw, and a picture of the session in the
 * browser.   npx tsx session.ts <vara command> <out folder>
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { arch, platform, release, tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeProject } from '../../scripts/demo-story.js'

const [vara, out] = process.argv.slice(2) as [string, string]
const MODEL = 'deepseek-v4.1-flash'
const base = mkdtempSync(join(tmpdir(), 'shop-'))
const dir = join(base, 'northwind')
const home = join(base, 'home')
mkdirSync(dir, { recursive: true })
mkdirSync(home, { recursive: true })
mkdirSync(out, { recursive: true })
writeProject(dir)
const p = { baseUrl: 'http://127.0.0.1:18991/v1', apiKeyEnv: '', apiKeySecret: '', keyless: true }
writeFileSync(join(home, 'config.json'), JSON.stringify({ provider: { id: 'openai', name: 'deepseek', ...p, model: MODEL }, providers: { deepseek: { type: 'openai', ...p, models: { [MODEL]: { status: 'ok' } } } }, updates: { check: false } }))
const token = 'platform-check-'.padEnd(43, 'x')
const env = { ...process.env, VARA_HOME: home, VARA_OWNER_TOKEN: token }
const shell = platform() === 'win32'
const run = (args: string[], timeout: number) => spawnSync(vara, args, { cwd: dir, env, encoding: 'utf8', timeout, shell, input: '' })

const version = run(['--version'], 60_000).stdout.trim()
const doctor = run(['doctor'], 180_000).stdout
const began = Date.now()
const srv = spawn(vara, ['serve', '--local', '--port', '7790', '--cwd', dir], { cwd: dir, env, shell, stdio: 'ignore' })
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`http://127.0.0.1:7790${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  return (await r.json()) as Record<string, any>
}
for (let i = 0; i < 120; i++) {
  if (await fetch('http://127.0.0.1:7790/api/health').then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 500))
}
const { id } = await call('POST', '/api/sessions', { message: 'Checkout charges tax twice when a coupon is applied. Fix it and add a test for it. Run the tests.' })
let s: Record<string, any> = {}
for (let i = 0; i < 400; i++) {
  await new Promise((r) => setTimeout(r, 5_000))
  s = await call('GET', `/api/sessions/${id}`)
  for (const a of s['approvals'] ?? s['pendingApprovals'] ?? []) await call('POST', `/api/sessions/${id}/approvals/${a.id}`, { approved: true })
  if (!['running', 'verifying', 'waiting_approval'].includes(s['state']) && !(s['approvals'] ?? s['pendingApprovals'] ?? []).length) break
}
// The check it never saw: a $100 cart in the north, 10% off, taxed once at 18%.
writeFileSync(join(dir, 'hidden.mjs'), "const { totalWithCoupon: t } = await import('./src/checkout/coupons.ts')\nconst got = Number(t({ subtotal: 100, region: 'north' }, { code: 'SAVE10', percent: 10, minimum: 50 }))\nconsole.log(got); process.exit(Math.abs(got - 106.2) < 0.006 ? 0 : 1)\n")
const hidden = spawnSync('node', ['--experimental-strip-types', 'hidden.mjs'], { cwd: dir, encoding: 'utf8' })
const tests = spawnSync('npm', ['test'], { cwd: dir, encoding: 'utf8', shell })
const record = { os: `${platform()} ${release()} ${arch()}`, version, doctorOk: /The install works/.test(doctor), state: s['state'], proof: s['proof'] ? { proven: s['proof'].proven, total: s['proof'].total } : null, hidden: hidden.status === 0, hiddenSaid: (hidden.stdout + hidden.stderr).trim().slice(0, 200), testsPass: tests.status === 0, ms: Date.now() - began }
console.log(JSON.stringify(record, null, 2))
writeFileSync(join(out, 'result.json'), JSON.stringify(record, null, 2) + '\n')
writeFileSync(join(out, 'doctor.txt'), doctor)
writeFileSync(join(out, 'session.json'), JSON.stringify(s, null, 1).split(token).join('***'))
// Installed by the workflow only; VARA itself does not use it.
const pw = (await import('playwright-core' as string)) as any
const b = await pw.chromium.launch({ channel: 'chrome' })
const page = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' })).newPage()
await page.goto(`http://127.0.0.1:7790/#token=${token}`)
await page.waitForTimeout(2_500)
await page.evaluate((h: string) => { location.hash = h }, `#/s/${id}`)
await page.waitForTimeout(5_000)
await page.screenshot({ path: join(out, 'browser.png') })
await b.close()
srv.kill()
process.exit(0)
