import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PERMISSION_MODES as CORE } from '../src/core/types.js'
import { PERMISSION_MODES as WEB } from '../ui/src/types'
import { PermissionSelect, permissionOptions } from '../ui/src/components/ui'
import { translate } from '../ui/src/i18n'

const t = (k: string): string => translate('en', k as never)

describe('the permission picker in the web interface', () => {
  it('offers exactly the modes the host enforces, in the same order', () => {
    expect([...WEB]).toEqual([...CORE])
    expect(permissionOptions(t).map((o) => o.value)).toEqual([...CORE])
    // the closed button names the choice briefly; the full meaning is inside the menu
    const html = renderToStaticMarkup(<PermissionSelect value="ask" onChange={() => {}} />)
    expect(html).toContain('aria-haspopup="listbox"')
    expect(html).toContain('Ask always')
  })

  it('marks bypass so it reads as a warning, and explains what it allows', () => {
    const html = renderToStaticMarkup(<PermissionSelect value="bypass" onChange={() => {}} />)
    expect(html).toContain('perm-bypass')
    expect(html).toMatch(/title="Bypass approves every action, publishing included/)
  })

  it('before a session exists, offers the host default as an empty choice that sends nothing', () => {
    const html = renderToStaticMarkup(<PermissionSelect value="" onChange={() => {}} allowDefault />)
    expect(permissionOptions(t, true)[0]).toEqual({ value: '', label: 'Default permissions' })
    expect(permissionOptions(t, true).map((o) => o.value)).toEqual(['', ...CORE])
    expect(html).toContain('perm-default')
  })
})
