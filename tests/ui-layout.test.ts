import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The last stylesheet in the cascade decides; a tab strip that scrolls sideways was cut to "G", "MC", "U…" on a phone.
const css = readFileSync(join(__dirname, '..', 'ui', 'src', 'studio.css'), 'utf8')
const phone = css.slice(css.lastIndexOf('/* ---------- tabs never hide off-screen ---------- */'))

describe('web layout on a narrow screen', () => {
  it('the details panel tabs wrap instead of running off the edge', () => {
    expect(phone).toMatch(/\.panel-tabs \{[^}]*flex-wrap: wrap;[^}]*overflow: visible;/)
  })

  it('settings sections wrap as chips on a phone', () => {
    const media = phone.slice(phone.indexOf('@media (max-width: 760px)'))
    expect(media).toMatch(/\.settings-tabs \{[^}]*flex-wrap: wrap;[^}]*overflow: visible;/)
    expect(media).toMatch(/\.page-head h1 \{ font-size: 22px; \}/)
  })
})
