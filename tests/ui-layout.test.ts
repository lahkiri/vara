import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = ['app.css', 'settings.css'].map((f) => readFileSync(join(__dirname, '..', 'ui', 'src', f), 'utf8')).join('\n')

describe('web layout on a narrow screen', () => {
  it('a phone gets targets a thumb can hit and text that does not make the browser zoom', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 640px)'))
    expect(phone).toMatch(/--fs-l: 16px/)
    expect(phone).toMatch(/--row: 44px; --ctl: 40px/)
  })
  it('the pages of Settings become a menu, wide tables scroll inside their own box', () => {
    const narrow = css.slice(css.indexOf('@container settings (max-width: 760px)'))
    expect(narrow).toMatch(/\.sn, [^{]*\{ display: none; \} \.set-pick-wrap \{ display: inline-flex; \}/)
    expect(css).toMatch(/\.table-wrap \{ overflow-x: auto; \}/)
  })
  it('nothing moves for people who asked for no motion', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ animation: none !important; transition: none !important/)
  })
})

describe('cost, wherever it is shown', () => {
  it('shows the price, else the tokens used, else "$ —", never "unknown"', async () => {
    const { costOrTokens } = await import('../ui/src/transcript')
    const word = (n: string): string => `${n} tokens`
    expect(costOrTokens(0.1234, false, 9000, word)).toMatch(/^\$0\.12/)
    expect(costOrTokens(null, false, 12_340, word)).toBe('12k tokens')
    expect(costOrTokens(null, false, null, word)).toBe('$ —')
  })
})
