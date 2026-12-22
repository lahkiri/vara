/**
 * The README pictures of the browser interface, taken from the real one: the real host and the real engine on the demo
 * shop (demo-host.ts). Only the model is scripted (demo-story.ts), so nothing here needs a key or a network.
 *
 *   npm run build && npx tsx scripts/capture-screens.ts         → docs/img/web-*.png
 *   npm run build && npx tsx scripts/capture-screens.ts --gif   → docs/img/demo.gif (needs ffmpeg)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBrowser, sleep } from './demo-browser.js'
import { startDemoHost } from './demo-host.js'

const img = (name: string): string => join('docs', 'img', name)
const gif = process.argv.includes('--gif')
const demo = await startDemoHost({ port: 7793, seedOnly: gif })
const [base, token] = demo.url.split('#token=') as [string, string]
const b = await openBrowser()
const look = (theme: string, lang: string) => b.evaluate(`localStorage.setItem('vara.theme', '${theme}'); localStorage.setItem('vara.lang', '${lang}')`)

try {
  await b.viewport(1440, 900)
  await b.go(demo.url)
  await look('vara', 'en')
  if (gif) {
    const { TAX } = await import('./demo-story.js')
    demo.teller.pace = 1100
    const dir = mkdtempSync(join(tmpdir(), 'vara-frames-'))
    await b.viewport(1280, 800, 1)
    await b.go(`${base}#/`)
    let n = 0
    const grab = async (times = 1, every = 150): Promise<void> => {
      for (let i = 0; i < times; i++) {
        const t = Date.now()
        writeFileSync(join(dir, `f${String(n++).padStart(4, '0')}.png`), await b.png())
        await sleep(Math.max(0, every - (Date.now() - t)))
      }
    }
    await grab(6)
    for (let i = 6; i < TAX.ask.length + 6; i += 6) (await b.type(TAX.ask.slice(0, i)), await grab(1, 80))
    await b.enter()
    const until = async (text: string, max = 400): Promise<void> => {
      for (let i = 0; i < max; i++) {
        await grab()
        if (await b.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`)) return
      }
      throw new Error(`"${text}" never came`)
    }
    await until('Always in this project')
    await grab(14)
    await b.click('Allow')
    await grab(12)
    await b.click('Proof')
    await until('All 3 points are proven')
    await grab(6)
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '7', '-i', join(dir, 'f%04d.png'), '-vf', 'scale=1000:-1:flags=lanczos,tpad=stop_mode=clone:stop_duration=4,split[a][b];[a]palettegen=max_colors=224:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle', '-loop', '0', img('demo.gif')], { stdio: 'inherit' })
    rmSync(dir, { recursive: true, force: true })
    console.log('saved', img('demo.gif'), 'from', n, 'frames')
  } else {
    const at = async (route: string, name: string, ready?: () => Promise<unknown>): Promise<void> => {
      await b.go(`${base}#${route}`)
      await ready?.()
      await sleep(600)
      await b.save(img(name))
    }
    await at(`/s/${demo.ids.tax}`, 'web-approval.png')
    await at('/', 'web-home.png')
    await at('/settings/perm', 'web-permissions.png')
    await demo.finish()
    await at(`/s/${demo.ids.tax}`, 'web-proof.png', () => b.click('Proof'))
    await look('light', 'en')
    await at(`/s/${demo.ids.tax}`, 'web-light.png', () => b.click('Proof'))
    await look('vara', 'ar')
    await at(`/s/${demo.ids.tax}`, 'web-ar.png', () => b.click('الإثبات'))
  }
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  await b.close()
  await demo.stop()
  process.exit()
}
