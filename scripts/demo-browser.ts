/** A real headless Chrome over the DevTools Protocol (src/browser), for the scripts that take the README pictures. */
import './demo-home.js'
import { writeFileSync } from 'node:fs'
import { connectCdp } from '../src/browser/cdp.js'
import { findBrowser, launchBrowser } from '../src/browser/chrome.js'

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function openBrowser() {
  const exe = findBrowser()
  if (!exe) throw new Error('no Chrome, Edge or Chromium found')
  const chrome = await launchBrowser({ executable: exe, headless: true })
  const cdp = await connectCdp(chrome.wsUrl)
  const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string }
  const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
  const call = (method: string, params: Record<string, unknown> = {}) => cdp.send(method, params, sessionId)
  await call('Page.enable')
  const evaluate = async (expression: string): Promise<unknown> => ((await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })) as { result?: { value?: unknown } }).result?.value
  const png = async (more: Record<string, unknown> = {}): Promise<Buffer> => Buffer.from(((await call('Page.captureScreenshot', { format: 'png', ...more })) as { data: string }).data, 'base64')
  return {
    evaluate,
    png,
    viewport: (width: number, height: number, scale = 2) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 600 }),
    /** A full load, even when only the part after # changed. */
    async go(url: string, settle = 1600) {
      await call('Page.navigate', { url: 'about:blank' })
      await call('Page.navigate', { url })
      await sleep(settle)
    },
    type: (text: string) => evaluate(`(() => { const t = document.querySelector('textarea'); t.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ${JSON.stringify(text)}); t.dispatchEvent(new Event('input', { bubbles: true })) })()`),
    enter: () => evaluate(`document.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`),
    click: (text: string) => evaluate(`(() => { const b = [...document.querySelectorAll('button, a, [role=button], [role=tab]')].find((x) => x.offsetParent && x.textContent.trim().startsWith(${JSON.stringify(text)})); b?.click(); return !!b })()`),
    /** One element alone on a transparent ground, for layering in a video. `solid` gives it the colour of the surface it sits on. */
    async cut(selector: string, file: string, solid = false): Promise<boolean> {
      const box = (await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const s = document.createElement('style'); s.id = 'cut'; s.textContent = '*{visibility:hidden!important}.cut,.cut *{visibility:visible!important}html,body{background:transparent!important}'; document.head.append(s); ${solid ? "let s0 = e; while (s0 && /, 0\\)$|transparent/.test(getComputedStyle(s0).backgroundColor)) s0 = s0.parentElement; const c = s0 && getComputedStyle(s0).backgroundColor; e.dataset.was = e.getAttribute('style') ?? ''; if (c) e.style.cssText += ';border-radius:12px;background:' + c;" : ''} e.classList.add('cut'); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)) as { x: number; y: number; width: number; height: number } | null
      if (!box) return false
      await call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
      await sleep(250)
      writeFileSync(file, await png({ clip: { ...box, scale: 1 } }))
      await call('Emulation.setDefaultBackgroundColorOverride', {})
      await evaluate(`document.getElementById('cut').remove(); (() => { const e = document.querySelector('.cut'); e.classList.remove('cut'); if (e.dataset.was !== undefined) e.setAttribute('style', e.dataset.was) })()`)
      return (console.log('saved', file), true)
    },
    /** `clear`: what the page leaves empty stays empty, for a picture that is shown on light and dark pages. */
    save: async (file: string, clear = false) => {
      if (clear) await call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
      writeFileSync(file, await png())
      if (clear) await call('Emulation.setDefaultBackgroundColorOverride', {})
      console.log('saved', file)
    },
    close: async () => void (await chrome.close?.()),
  }
}
