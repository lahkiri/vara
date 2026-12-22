import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChangesPanel } from '../ui/src/components/Changes'
import type { ChangeRow } from '../ui/src/types'

const rows: ChangeRow[] = [
  { id: 'a1', at: '2026-12-20T10:00:00Z', sessionId: 's1', scope: 'config', title: '', items: [{ path: ['agent', 'defaultMode'], verb: 'changed', before: '"plan"', after: '"build"' }], more: 0, canUndo: true },
  { id: 'b2', at: '2026-12-20T09:00:00Z', sessionId: 's1', scope: 'config', title: '', items: [{ path: ['swarm', 'roles', 'Docs'], verb: 'added' }], more: 0, canUndo: false, why: 'x', undoneAt: undefined },
  { id: 'c3', at: '2026-12-20T08:00:00Z', sessionId: 's2', scope: 'chat', title: '', items: [{ path: ['agents', 'Temp'], verb: 'added' }], more: 0, canUndo: false, why: 'y' },
  { id: 'd4', at: '2026-12-20T07:00:00Z', sessionId: 's2', scope: 'config', title: '', items: [{ path: ['modes', 'review'], verb: 'removed' }], more: 0, canUndo: false, undoneAt: '2026-12-20T07:30:00Z' },
]

describe('Settings → changes the agent made', () => {
  it('words each change, offers Undo only where it works, and says why not elsewhere', () => {
    const html = renderToStaticMarkup(<ChangesPanel rows={rows} set={() => {}} />)
    expect(html).toContain('agent.defaultMode: &quot;plan&quot; → &quot;build&quot;')
    expect(html).toContain('Agent \u2068@Docs\u2069 added')
    expect(html).toContain('changed again since')
    expect(html).toContain('Agent \u2068@Temp\u2069 (one chat) added')
    expect(html).toContain('ask the agent there')
    expect(html).toContain('Mode &quot;\u2068review\u2069&quot; removed')
    expect(html).toContain('undone')
    expect(html.match(/>Undo</g)).toHaveLength(1)
  })

  it('says so when nothing was changed', () => {
    expect(renderToStaticMarkup(<ChangesPanel rows={[]} set={() => {}} />)).toContain('has not changed anything yet')
  })
})
