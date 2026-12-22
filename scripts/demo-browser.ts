/** A real headless Chrome over the DevTools Protocol (src/browser), for the scripts that take the README pictures. */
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
  const png = async (): Promise<Buffer> => Buffer.from(((await call('Page.captureScreenshot', { format: 'png' })) as { data: string }).data, 'base64')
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
    save: async (file: string) => (writeFileSync(file, await png()), console.log('saved', file)),
    close: async () => void (await chrome.close?.()),
  }
}
