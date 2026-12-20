import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Provider, ProviderEvent } from '../src/llm/provider.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { McpHub } from '../src/mcp/hub.js'
import { AccessStore } from '../src/server/access.js'
import { VaraHost } from '../src/server/host.js'
import { newOwnerToken, startServer } from '../src/server/http.js'
import { connectCdp, webSocketAvailable, type Transport } from '../src/browser/cdp.js'
import { findBrowser, launchBrowser } from '../src/browser/chrome.js'

class Quiet implements Provider {
  id = 'openai' as const
  // eslint-disable-next-line require-yield
  async *chat(): AsyncIterable<ProviderEvent> {
    yield { type: 'done', result: { content: 'ok', toolCalls: [] } }
  }
}

/** Evaluate in the page, like BrowserSession does, without the origin policy that would block localhost assets. */
async function evaluate<T>(cdp: Transport, sessionId: string, expression: string): Promise<T> {
  const r = (await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)) as {
    result?: { value?: T }
    exceptionDetails?: { text?: string; exception?: { description?: string } }
  }
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'script error')
  return r.result?.value as T
}

const executable = webSocketAvailable() ? findBrowser() : null
const required = process.env['VARA_FONT_TEST'] === 'require'
const run = executable ? it : required ? it : it.skip

describe('bundled fonts reach the screen', () => {
  run('Bricolage Grotesque and IBM Plex Sans Arabic decode in a real browser under the server CSP', async () => {
    if (!executable) throw new Error('VARA_FONT_TEST=require but no Chrome, Edge, Chromium or Brave was found (set VARA_BROWSER)')
    const dir = await mkdtemp(join(tmpdir(), 'vara-fonts-'))
    const work = await mkdtemp(join(tmpdir(), 'vara-fontsw-'))
    const token = newOwnerToken()
    const host = new VaraHost({ config: () => DEFAULT_CONFIG, provider: () => new Quiet(), hub: new McpHub(), access: new AccessStore(join(dir, 'host')), cwd: work })
    const server = await startServer({ host, ownerToken: token, port: 0 })
    const launched = await launchBrowser({ executable, profileRoot: join(dir, 'browser') })
    let cdp: Transport | null = null
    try {
      // The real page and its real stylesheet, fetched from the running server.
      const page = await fetch(`http://127.0.0.1:${server.port}/`)
      expect(page.headers.get('content-security-policy')).toContain("font-src 'self' data:")
      const html = await page.text()
      expect(html).toContain('/assets/app.css')
      const css = await (await fetch(`http://127.0.0.1:${server.port}/assets/app.css`)).text()
      expect(/font-family:\s*["']?Bricolage Grotesque/.test(css), 'the bundle has no Bricolage Grotesque face').toBe(true)
      expect(/font-family:\s*["']?IBM Plex Sans Arabic/.test(css), 'the bundle has no IBM Plex Sans Arabic face').toBe(true)
      expect(/src:\s*url\(data:font\/woff2;base64,/.test(css), 'the font faces are not data: URIs').toBe(true)

      cdp = await connectCdp(launched.wsUrl)
      const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string }
      const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
      await cdp.send('Page.enable', {}, sessionId)
      await cdp.send('Runtime.enable', {}, sessionId)
      await cdp.send('Log.enable', {}, sessionId)
      const violations: string[] = []
      cdp.on('Log.entryAdded', (p) => {
        const e = p['entry'] as { text?: string; source?: string } | undefined
        if (e?.source === 'security' || /content security policy/i.test(e?.text ?? '')) violations.push(e?.text ?? '')
      })
      // This test measures the stylesheet and the fonts, not the React startup: let the page and its CSS load,
      // and refuse the script so a slow or bare browser cannot delay the font check.
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*app.js*' }] }, sessionId)
      cdp.on('Fetch.requestPaused', (p) => {
        const requestId = String(p['requestId'])
        void cdp!.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId).catch(() => {})
      })
      const loaded = new Promise<void>((resolve) => {
        const off = cdp!.on('Page.loadEventFired', () => {
          off()
          resolve()
        })
        setTimeout(resolve, 15_000)
      })
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${server.port}/#token=${token}` }, sessionId)
      await loaded

      // Force both families with text they cover, then read their real status and whether the browser can use them.
      const result = await evaluate<{
        bricolage: string[]
        arabic: string[]
        checks: { bricolage: boolean; arabic: boolean }
        bodyFont: string
        sheetRules: number
      }>(
        cdp,
        sessionId,
        `(async () => {
          await document.fonts.ready;
          const bric = await document.fonts.load('400 16px "Bricolage Grotesque"', 'VARA proof');
          const arabic = await document.fonts.load('400 16px "IBM Plex Sans Arabic"', 'إثبات عربي');
          return {
            bricolage: bric.map((f) => f.status),
            arabic: arabic.map((f) => f.status),
            checks: {
              bricolage: document.fonts.check('400 16px "Bricolage Grotesque"', 'VARA'),
              arabic: document.fonts.check('400 16px "IBM Plex Sans Arabic"', 'إثبات'),
            },
            bodyFont: getComputedStyle(document.body).fontFamily,
            sheetRules: [...document.styleSheets].reduce((n, s) => n + (s.cssRules?.length ?? 0), 0),
          };
        })()`,
      )
      expect(result.sheetRules).toBeGreaterThan(0)
      expect(result.bricolage).toContain('loaded')
      expect(result.arabic).toContain('loaded')
      expect(result.checks).toEqual({ bricolage: true, arabic: true })
      // The interface's stack names the bundled faces (the body uses Plex Sans with Plex Sans Arabic for Arabic text).
      expect(result.bodyFont).toContain('IBM Plex Sans')
      expect(result.bodyFont).toContain('IBM Plex Sans Arabic')
      expect(violations).toEqual([])
    } finally {
      cdp?.close()
      await launched.close()
      await host.closeAll()
      await server.close()
      await rm(dir, { recursive: true, force: true })
      await rm(work, { recursive: true, force: true })
    }
  })
})
