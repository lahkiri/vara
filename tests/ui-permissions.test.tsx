import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PERMISSION_MODES as CORE } from '../src/core/types.js'
import { PERMISSION_MODES as WEB } from '../ui/src/types'
import { PermissionSelect } from '../ui/src/components/ui'

describe('the permission picker in the web interface', () => {
  it('offers exactly the modes the host enforces, in the same order', () => {
    expect([...WEB]).toEqual([...CORE])
    const html = renderToStaticMarkup(<PermissionSelect value="ask" onChange={() => {}} />)
    const values = [...html.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1])
    expect(values).toEqual([...CORE])
  })

  it('marks bypass so it reads as a warning, and explains what it allows', () => {
    const html = renderToStaticMarkup(<PermissionSelect value="bypass" onChange={() => {}} />)
    expect(html).toContain('perm-bypass')
    expect(html).toMatch(/title="Bypass approves every action, publishing included/)
  })

  it('before a session exists, offers the host default as an empty choice that sends nothing', () => {
    const html = renderToStaticMarkup(<PermissionSelect value="" onChange={() => {}} allowDefault />)
    expect(html).toContain('<option value="" selected="">Default permissions</option>')
    expect(html).toContain('perm-default')
  })
})
