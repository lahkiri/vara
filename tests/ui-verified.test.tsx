import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StateBadge } from '../ui/src/components/ui'
import { translate } from '../ui/src/i18n'

describe('"done" is not "done and checked" in the web interface', () => {
  it('a completion with no check command gets its own label and a warning tone', () => {
    const checked = renderToStaticMarkup(<StateBadge state="completed" />)
    const unchecked = renderToStaticMarkup(<StateBadge state="completed" unchecked />)
    expect(checked).toContain('>done<')
    expect(checked).toContain('tone-ok')
    expect(unchecked).toContain('done · not checked')
    expect(unchecked).toContain('tone-warn')
    expect(unchecked).toContain('no check command')
    expect(translate('ar', 'state_completed_unchecked')).toBe('مكتمل · بلا فحص')
  })
})
