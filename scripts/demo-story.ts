/**
 * The demo behind the README pictures: a small shop with a real bug, and a scripted "model" that fixes it. The
 * interface, the engine, the commands, the tests, the diffs and the proof are all real; only what the model says is
 * written here. Nothing in a picture is drawn by hand.
 */
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'

const files: Record<string, string> = {
  'package.json': `${JSON.stringify({ name: 'northwind', version: '2.4.0', private: true, type: 'module', scripts: { test: 'node --test --test-reporter=spec', dev: 'node server.js' } }, null, 2)}\n`,
  'README.md': '# Northwind\n\nA small shop. `npm test` runs every test.\n',
  '.gitignore': 'node_modules\n',
  'src/checkout/types.ts': 'export interface Cart {\n  subtotal: number\n  region: string\n}\n\nexport interface Coupon {\n  code: string\n  percent: number\n  minimum: number\n}\n',
  'src/checkout/rates.ts': "const RATES: Record<string, number> = { north: 0.18, south: 0.1, islands: 0 }\n\nexport function taxRate(region: string): number {\n  return RATES[region] ?? RATES.north!\n}\n",
  'src/checkout/tax.ts': "import { taxRate } from './rates.ts'\n\nexport function addTax(amount: number, region: string) {\n  return amount * (1 + taxRate(region))\n}\n\n// Pass a price without tax.\nexport type Region = string\n",
  'src/checkout/coupons.ts': `import { addTax } from './tax.ts'
import type { Cart, Coupon } from './types.ts'

/** Coupons are stored in upper case. */
export function normalize(code: string) {
  return code.trim().toUpperCase()
}

export function isExpired(until: Date, now = new Date()) {
  return until.getTime() < now.getTime()
}

/** What the customer pays. */
export function totalWithCoupon(cart: Cart, coupon: Coupon) {
  const taxed = addTax(cart.subtotal, cart.region)
  const net = taxed * (1 - coupon.percent / 100)
  return addTax(net, cart.region)
}

export function couponApplies(cart: Cart, coupon: Coupon) {
  return cart.subtotal > coupon.minimum
}
`,
  'src/checkout/cart.ts': "import { addTax } from './tax.ts'\nimport type { Cart } from './types.ts'\n\nexport function total(cart: Cart) {\n  return Math.round(addTax(cart.subtotal, cart.region) * 100) / 100\n}\n\nexport function add(cart: Cart, price: number, count = 1): Cart {\n  return { ...cart, subtotal: cart.subtotal + price * count }\n}\n",
  'src/checkout/money.ts': "export function format(amount: number) {\n  return `$${amount.toFixed(2)}`\n}\n",
  'src/checkout/shipping.ts': 'export function shipping(subtotal: number) {\n  return subtotal >= 75 ? 0 : 5.9\n}\n',
  'src/checkout/tax.test.ts': "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { addTax } from './tax.ts'\n\nfor (const [amount, region, want] of [[100, 'north', 118], [50, 'north', 59], [10, 'north', 11.8], [0, 'north', 0], [100, 'south', 110], [50, 'south', 55], [20, 'south', 22], [100, 'islands', 100], [7, 'islands', 7], [200, 'north', 236], [200, 'south', 220], [1, 'islands', 1]] as const)\n  test(`tax on ${amount} in the ${region}`, () => assert.ok(Math.abs(addTax(amount, region) - want) < 1e-9))\n",
  'src/checkout/cart.test.ts': "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { add, total } from './cart.ts'\n\nconst empty = { subtotal: 0, region: 'north' }\nfor (const n of [1, 2, 3, 4, 5, 6, 7])\n  test(`adds ${n} of the same thing`, () => assert.equal(add(empty, 10, n).subtotal, 10 * n))\nfor (const [s, want] of [[100, 118], [50, 59], [25, 29.5], [10, 11.8], [80, 94.4], [60, 70.8], [0, 0]] as const)\n  test(`a cart of ${s} costs ${want}`, () => assert.equal(total({ subtotal: s, region: 'north' }), want))\n",
  'src/checkout/money.test.ts': "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { format } from './money.ts'\n\nfor (const [n, want] of [[1, '$1.00'], [1.5, '$1.50'], [0, '$0.00'], [99.99, '$99.99'], [100, '$100.00'], [5.25, '$5.25'], [12, '$12.00'], [0.1, '$0.10'], [250, '$250.00']] as const)\n  test(`writes ${want}`, () => assert.equal(format(n), want))\n",
  'src/checkout/shipping.test.ts': "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { shipping } from './shipping.ts'\n\nfor (const [s, want] of [[0, 5.9], [10, 5.9], [74.99, 5.9], [75, 0], [100, 0], [500, 0]] as const)\n  test(`shipping for ${s}`, () => assert.equal(shipping(s), want))\n",
  'src/auth/session.ts': "import { store } from './redis.ts'\n\nexport async function readSession(id: string) {\n  return store.get(id)\n}\n",
  'src/auth/redis.ts': 'export const store = new Map<string, unknown>()\n',
  'src/products/ProductPhoto.tsx': "import { photoUrl } from './photos'\n\nexport function ProductPhoto({ photo }: { photo: { id: string; alt: string } }) {\n  return <img src={photoUrl(photo.id)} alt={photo.alt} />\n}\n",
  'src/products/photos.ts': 'export const photoUrl = (id: string) => `/photos/${id}.jpg`\n',
  'src/products/reviews.ts': 'export async function reviewsOf(ids: string[], one: (id: string) => Promise<unknown>) {\n  const out = []\n  for (const id of ids) out.push(await one(id))\n  return out\n}\n',
  'server.js': `import { createServer } from 'node:http'
const row = (a, b) => \`<div class=r><span>\${a}</span><span>\${b}</span></div>\`
const field = (x) => \`<label>\${x}<input></label>\`
createServer((_, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(\`<!doctype html><title>Checkout</title><style>body{font:15px/22px system-ui;margin:32px;color:#16181a;max-width:760px}h1{font-size:24px}main{display:grid;grid-template-columns:1fr 220px;gap:40px}label{display:block;margin-bottom:14px}input{display:block;width:100%;height:38px;border:1px solid #c9cdd0;border-radius:6px;box-sizing:border-box}button{width:100%;height:42px;border:0;border-radius:6px;background:#1d4ed8;color:#fff;font:inherit;font-weight:500}.r{display:flex;justify-content:space-between;margin-bottom:8px}.t{border-top:1px solid #e3e5e7;padding-top:10px;font-weight:600}@media(max-width:560px){main{grid-template-columns:1fr}}</style><h1>Checkout</h1><main><form>\${field('Email')}\${field('Address')}\${field('Card number')}<button type=button>Pay $106.20</button></form><div>\${row('Walnut shelf', '$100.00')}\${row('Coupon SAVE10', '−$10.00')}\${row('Tax, 18%', '$16.20')}<div class="r t"><span>Total</span><span>$106.20</span></div></div></main>\`)
}).listen(process.env.PORT ?? 5173)
`,
}

export function writeProject(dir: string): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const git = 'git -c user.email=demo@example.com -c user.name=demo'
  execSync(`git init -q -b main && git add -A && ${git} commit -q -m "Shop" && git switch -q -c fix/coupon-tax`, { cwd: dir })
}

type Call = [name: string, args: unknown]
/** One turn: what the model says, what it calls, and how long it takes to answer. */
interface Turn { say?: string; calls?: Call[]; wait?: number; error?: string }
interface Story { ask: string; turns: Turn[] }

const read = (path: string): Call => ['read_file', { path }]
const sh = (command: string): Call => ['shell', { command }]
const edit = (path: string, oldString: string, newString: string): Call => ['edit_file', { path, oldString, newString }]

const plan = (mustBeTrue: string[]): Call => ['todo', { items: [{ text: 'Write a test that shows the problem', status: 'in_progress' }, { text: 'Fix it', status: 'pending' }, { text: 'Run every test', status: 'pending' }], mustBeTrue }]

const COUPON_TEST = `import test from 'node:test'
import assert from 'node:assert/strict'
import { total } from './cart.ts'
import { couponApplies, totalWithCoupon } from './coupons.ts'

const cart = { subtotal: 100, region: 'north' }
const coupon = { code: 'SAVE10', percent: 10, minimum: 50 }

test('taxes a discounted cart once', () => {
  assert.equal(totalWithCoupon(cart, coupon), 106.2)
})

test('rounds to the cent, not below', () => {
  assert.equal(totalWithCoupon({ ...cart, subtotal: 19.99 }, coupon), 21.23)
})

test('accepts a cart at the exact minimum', () => {
  assert.ok(couponApplies({ ...cart, subtotal: 50 }, coupon))
})

test('leaves a cart without a coupon alone', () => {
  assert.equal(total(cart), 118)
})
`

export const TAX: Story = {
  ask: 'Checkout charges tax twice when a coupon is applied. Fix it and add a test for it.',
  turns: [
    { calls: [read('src/checkout/tax.ts'), read('src/checkout/coupons.ts'), read('src/checkout/cart.ts'), read('src/checkout/rates.ts'), read('src/checkout/types.ts'), read('src/checkout/cart.test.ts')] },
    { calls: [plan(['Tax is charged once when a coupon is applied', 'A test covers this case', 'Carts without a coupon cost the same'])] },
    { calls: [sh('npm test')] },
    { say: 'All 41 pass, so nothing covers this case. The coupon path taxes a subtotal that already includes tax. I will write the test first, then tax once, after the discount.', calls: [['write_file', { path: 'src/checkout/coupons.test.ts', content: COUPON_TEST }]] },
    { calls: [sh('node --test src/checkout/coupons.test.ts')] },
    {
      calls: [
        edit('src/checkout/coupons.ts', "import { addTax } from './tax.ts'\n", "import { Decimal } from 'decimal.js'\nimport { taxOnce } from './tax.ts'\n"),
        edit('src/checkout/coupons.ts', '  const taxed = addTax(cart.subtotal, cart.region)\n  const net = taxed * (1 - coupon.percent / 100)\n  return addTax(net, cart.region)', '  const net = new Decimal(cart.subtotal).times(1 - coupon.percent / 100)\n  return taxOnce(net, cart.region)'),
        edit('src/checkout/coupons.ts', 'cart.subtotal > coupon.minimum', 'cart.subtotal >= coupon.minimum'),
        edit('src/checkout/tax.ts', "import { taxRate } from './rates.ts'\n", "import { Decimal } from 'decimal.js'\nimport { taxRate } from './rates.ts'\n"),
        edit('src/checkout/tax.ts', '// Pass a price without tax.\n', '/** Taxes a price without tax, one time, to the cent. */\nexport function taxOnce(net: Decimal, region: string) {\n  const total = net.times(1 + taxRate(region))\n  return total.toDecimalPlaces(2).toNumber()\n}\n\n'),
      ],
    },
    { say: 'Floating point turns 106.2 into 106.19999. This package keeps cents exact.', calls: [sh('npm install decimal.js')] },
    { calls: [sh('node --test src/checkout/coupons.test.ts')] },
    { calls: [sh('npm test')] },
    {
      calls: [[
        'complete',
        {
          summary: 'Tax is now added once, after the discount. The bug came from the coupon path taxing a total that already had tax in it.\n\nI also found that a cart exactly at the coupon minimum was refused, and fixed it: the old check used “more than” instead of “at least”.',
          verificationPlan: 'npm test runs the new coupon tests and the 41 older ones.',
          verifiedRequirements: ['1', '2', '3'],
          changedFiles: ['src/checkout/coupons.ts', 'src/checkout/tax.ts', 'src/checkout/coupons.test.ts', 'package.json'],
          proof: [
            { requirement: '1', files: ['src/checkout/coupons.ts:16-17'], check: 'node --test src/checkout/coupons.test.ts' },
            { requirement: '2', files: ['src/checkout/coupons.test.ts'], check: 'npm test' },
            { requirement: '3', files: [], check: 'npm test' },
          ],
          notChecked: ['Regions with two tax rates. No test data exists for them in this project.'],
          outsideRequest: [{ what: 'The coupon minimum fix. You can undo it alone.', files: ['src/checkout/coupons.ts:21'] }],
          example: { title: 'The same $100 cart with a 10% coupon', before: '$125.32', after: '$106.20' },
        },
      ]],
    },
  ],
}

export const MOVE: Story = {
  ask: 'Move login sessions from Redis to Postgres. Do not log anyone out.',
  turns: [
    { calls: [read('src/auth/session.ts'), read('src/auth/redis.ts')] },
    { calls: [['grep', { pattern: 'redis', path: 'src' }]] },
    { say: 'Only the login code uses Redis, so the move stays small. One thing needs your decision before I start.', calls: [['ask_user', { question: 'Two session tables already exist. Which schema should stay?', options: ['v2, used by the mobile app today', 'v3, newer, has the device name'] }]] },
  ],
}

export const SPEED: Story = {
  ask: 'The product page takes 4 seconds to load. Make it fast.',
  turns: [
    { calls: [read('src/products/ProductPhoto.tsx'), read('src/products/reviews.ts')] },
    {
      say: 'Three separate things are slow, so three agents work on them at the same time. I check and join the results.',
      calls: [[
        'delegate',
        {
          tasks: [
            { id: 'photos', title: 'Smaller sizes, load when seen', role: 'Photos', prompt: 'Read src/products/ProductPhoto.tsx and say how photos can load faster.' },
            { id: 'database', title: 'One query instead of 24', role: 'Database', prompt: 'Read src/products/reviews.ts and say how to load reviews in one query.' },
            { id: 'scripts', title: 'Remove unused code from the page', role: 'Scripts', prompt: 'Look for code the product page loads but never uses.' },
          ],
        },
      ]],
    },
    { wait: 3_600_000 },
  ],
}

/** A run the provider cuts off: only started when asked for (demo-host.ts --out-of-credit). */
export const CREDIT: Story = {
  ask: 'Add delivery times to the product page.',
  turns: [
    { calls: [read('src/checkout/shipping.ts')] },
    { calls: [['write_file', { path: 'src/products/delivery.ts', content: "export const deliveryDays = (region: string) => (region === 'islands' ? 6 : 2)\n" }]] },
    { error: '402 Insufficient credits. Add more at the provider.' },
  ],
}

const done = (summary: string, points: number, check: string, proven = points): Call => ['complete', { summary, verificationPlan: check, verifiedRequirements: Array.from({ length: points }, (_, i) => String(i + 1)), proof: Array.from({ length: points }, (_, i) => ({ requirement: String(i + 1), files: [], check: i < proven ? check : 'npm run lint' })) }]
const small = (ask: string, path: string, content: string, points: number, proven = points): Story => ({
  ask,
  turns: [{ calls: [plan(Array.from({ length: points }, (_, i) => `${ask}: part ${i + 1}`)), ['write_file', { path, content }]] }, { calls: [...(proven < points ? [sh('npm run lint')] : []), sh('npm test')] }, { calls: [done(ask, points, 'npm test', proven)] }],
})

/** Finished work, oldest first, with how long ago it was last touched. */
export const PAST: Array<{ story: Story; hoursAgo: number }> = [
  { story: small('Rename the billing module', 'docs/billing.md', '# Billing\n\nWas `src/payments`.\n', 3), hoursAgo: 118 },
  { story: { ask: 'Why is the cart slow on Safari?', turns: [{ calls: [read('src/checkout/cart.ts')] }, { say: 'Safari repaints the whole cart on every key press, because the total is recomputed inside the input handler. Moving that work out of the handler would fix it. I changed nothing.' }] }, hoursAgo: 96 },
  { story: small('Make failed webhooks retry', 'src/webhooks/retry.ts', 'export const retryAfter = (attempt: number) => Math.min(3600, 30 * 2 ** attempt)\n', 2), hoursAgo: 71 },
  { story: small('Upgrade the project to Node 22', '.nvmrc', '22\n', 5, 3), hoursAgo: 50 },
  { story: small('Add a dark mode for emails', 'src/emails/dark.css', '@media (prefers-color-scheme: dark) {\n  body { background: #111; color: #eee }\n}\n', 4), hoursAgo: 3 },
]
export const STORIES: Story[] = [TAX, MOVE, SPEED, CREDIT, ...PAST.map((p) => p.story)]

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((ok, no) => {
    const id = setTimeout(ok, ms)
    signal?.addEventListener('abort', () => (clearTimeout(id), no(new Error('stopped'))), { once: true })
  })

/** Answers as the story says. `pace` slows it down for recordings. */
export class Storyteller implements Provider {
  id = 'openai' as const
  constructor(private pace = 0) {}
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const signal = (req as { signal?: AbortSignal }).signal
    const all = req.messages.map((m) => m.content).join('\n')
    const said = req.messages.filter((m) => m.role === 'assistant').length
    let turn: Turn
    if (/team plan \(you are/i.test(all)) {
      const who = /"?(photos|database|scripts)"?/i.exec(/you are[^\n]*/i.exec(all)?.[0] ?? '')?.[1]?.toLowerCase()
      const found: Record<string, string> = { photos: 'Photos were 2400 px wide and shown at 600. Three sizes are enough.', database: 'Reviews are loaded one by one. One query can load all 24.' }
      turn = said ? (who === 'scripts' ? { wait: 3_600_000 } : { say: found[who ?? 'photos'] ?? found['photos']!, wait: who === 'photos' ? 9_000 : 14_000 }) : { calls: [['list_dir', { path: 'src/products' }]], wait: 1_500 }
    } else {
      const story = STORIES.find((s) => all.includes(s.ask))
      turn = story?.turns[said] ?? { say: 'Tell me what to change next.' }
    }
    if (turn.wait || this.pace) await sleep(turn.wait ?? this.pace, signal)
    if (turn.error) {
      yield { type: 'error', message: turn.error }
      return
    }
    if (turn.say) yield { type: 'text', delta: turn.say }
    const result: AssistantTurn = { content: turn.say ?? '', toolCalls: (turn.calls ?? []).map(([name, args], i) => ({ id: `c${Date.now()}_${Math.floor(Math.random() * 1e6)}_${i}`, name, arguments: JSON.stringify(args) }))}
    yield { type: 'done', result, usage: { inputTokens: 9_000 + said * 2_400, outputTokens: 260 + said * 40, cachedInputTokens: said ? 7_000 : 0, cacheWriteTokens: 0, reportedTotalInputTokens: null, source: 'openai', complete: true } as never }
  }
}
