/**
 * The product at 4K for a video: whole screens, one run step by step, and single parts on a transparent ground.
 * Everything is the real interface on the demo shop (demo-host.ts); only the model's words are scripted.
 *
 *   npx tsx scripts/capture-video-kit.ts <folder>
 */
import { openBrowser, sleep } from './demo-browser.js'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { startDemoHost } from './demo-host.js'

const out = process.argv[2]
if (!out) throw new Error('where to? npx tsx scripts/capture-video-kit.ts <folder>')
for (const d of ['web', 'layers', 'sequence']) mkdirSync(join(out, d), { recursive: true })
const { TAX } = await import('./demo-story.js')
const demo = await startDemoHost({ port: 7793, seedOnly: true })
const base = demo.url.split('#token=')[0]!
const b = await openBrowser()
const look = (theme: string, lang: string) => b.evaluate(`localStorage.setItem('vara.theme', '${theme}'); localStorage.setItem('vara.lang', '${lang}')`)
const has = (text: string) => b.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`)
const at = async (route: string, name: string, ready?: () => Promise<unknown>): Promise<void> => {
  await b.go(`${base}#${route}`)
  if (ready) (await ready(), await sleep(600))
  await b.save(join(out, 'web', name))
}
const cut = async (selector: string, name: string, solid = false): Promise<void> => {
  if (!(await b.cut(selector, join(out, 'layers', name), solid))) console.error('not found:', selector)
}
try {
  await b.viewport(1280, 720, 3)
  await b.go(demo.url)
  await look('vara', 'en')
  await b.evaluate(`localStorage.setItem('vara.theme', 'vara')`)

  // One run, a still each time the page changes.
  await b.go(`${base}#/`)
  let n = 0
  const frame = (name: string) => b.save(join(out, 'sequence', `${String(++n).padStart(2, '0')}-${name}.png`))
  await frame('home')
  for (const share of [0.3, 0.65, 1]) {
    await b.type(TAX.ask.slice(0, Math.round(TAX.ask.length * share)))
    await sleep(200)
    await frame(share < 1 ? 'typing' : 'typed')
  }
  await cut('.cmp', 'composer-typed.png')
  demo.teller.pace = 2600
  await b.enter()
  let last = ''
  for (const end = Date.now() + 150_000; Date.now() < end; await sleep(350)) {
    const steps = String(await b.evaluate(`[...document.querySelectorAll('.step, .say, .gate')].map((x) => x.className + x.textContent.slice(0, 40)).length`))
    if (steps !== last && steps !== '0') ((last = steps), await sleep(500), await frame('working'))
    if (await has('Always in this project')) break
  }
  await sleep(900)
  await frame('asks')
  const id = String(await b.evaluate(`location.hash.split('/').pop()`))
  await cut('.gate', 'card-approval.png')
  await cut('.work', 'pane-changes.png', true)
  await b.click('Allow')
  await sleep(1200)
  await frame('allowed')
  await b.click('Proof')
  for (let i = 0; i < 3 && !(await has('All 3 points are proven')); ) {
    const now = String(await b.evaluate(`document.querySelectorAll('.proof .ck, .proof .ok').length`))
    if (now !== last) ((last = now), i++, await frame('proving'))
    await sleep(500)
  }
  for (const end = Date.now() + 90_000; Date.now() < end && !(await has('All 3 points are proven')); ) await sleep(400)
  await sleep(1200)
  await frame('proven')
  demo.teller.pace = 0

  await at('/', '01-home.png')
  await at(`/s/${id}`, '02-session-proof.png', () => b.click('Proof'))
  await cut('.ba', 'before-after.png', true)
  await cut('.side', 'sidebar.png', true)
  await at(`/s/${id}`, '03-session-changes.png', () => b.click('Changes'))
  await at('/settings/perm', '04-permissions.png')
  await at('/settings/models', '05-models.png')
  await at(`/s/${demo.ids.move}`, '06-question.png')
  await b.go(`${base}#/`)
  await b.click('Search')
  await sleep(500)
  await b.save(join(out, 'web', '07-search.png'))
  await cut('.palette', 'search.png')
  // Tall enough that the whole proof fits without scrolling.
  await b.viewport(1280, 1300, 3)
  await b.go(`${base}#/s/${id}`)
  await b.click('Proof')
  await sleep(700)
  await cut('.proof', 'card-proof.png', true)
  await b.viewport(1280, 720, 3)
  await look('light', 'en')
  await at(`/s/${id}`, '08-light.png', () => b.click('Proof'))
  await look('vara', 'ar')
  await at(`/s/${id}`, '09-arabic.png', () => b.click('الإثبات'))
  await look('vara', 'en')
  await b.viewport(400, 866, 3)
  await at(`/s/${id}`, '10-phone-width.png')
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  await b.close()
  await demo.stop()
  process.exit()
}
