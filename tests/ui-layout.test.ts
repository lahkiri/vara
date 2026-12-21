import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The last stylesheet in the cascade decides; a tab strip that scrolls sideways was cut to "G", "MC", "U…" on a phone.
const css = readFileSync(join(__dirname, '..', 'ui', 'src', 'studio.css'), 'utf8')
const phone = css.slice(css.lastIndexOf('/* ---------- tabs never hide off-screen ---------- */'))

describe('web layout on a narrow screen', () => {
  it('the details panel tabs wrap instead of running off the edge', () => {
    expect(phone).toMatch(/\.panel-tablist \{[^}]*flex-wrap: wrap;[^}]*overflow: visible;/)
  })

  it('settings sections wrap as chips on a phone', () => {
    const media = phone.slice(phone.indexOf('@media (max-width: 760px)'))
    expect(media).toMatch(/\.settings-tabs \{[^}]*flex-wrap: wrap;[^}]*overflow: visible;/)
    expect(media).toMatch(/\.page-head h1 \{ font-size: 22px; \}/)
  })
})

describe('web status bar cost', () => {
  it('shows the price, else the tokens used, else "$ —" — never "unknown"', async () => {
    const { costOrTokens } = await import('../ui/src/transcript')
    const word = (n: string): string => `${n} tokens`
    expect(costOrTokens(0.1234, false, 9000, word)).toMatch(/^\$0\.12/)
    expect(costOrTokens(null, false, 12_340, word)).toBe('12k tokens')
    expect(costOrTokens(null, false, null, word)).toBe('$ —')
  })

  it('open-chat tabs on a phone keep a readable width and the strip scrolls', () => {
    expect(css).toMatch(/\.wb\[data-mode="narrow"\] \.tab \{ flex: 0 0 auto; min-inline-size: 120px;/)
  })
})
