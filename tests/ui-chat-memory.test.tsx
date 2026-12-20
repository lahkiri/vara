import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatMemoryView } from '../ui/src/components/Memory'
import type { MemoryState } from '../ui/src/types'

const state = (over: Partial<MemoryState>): MemoryState => ({
  enabled: true,
  agentWrites: 'ask',
  maxTokens: 400,
  user: { file: '/h/.vara/memory/MEMORY.md', notes: [] },
  project: { file: '/w/.vara/memory.md', notes: [] },
  session: { file: '/h/.vara/sessions/abcd1234/memory.md', notes: ['the logo is teal'] },
  ...over,
})

describe("the chat panel: this chat's memory", () => {
  it("shows this chat's notes in an editor, and says they stay in this chat", () => {
    const html = renderToStaticMarkup(<ChatMemoryView state={state({})} set={() => {}} url="/api/manage/memory/abcd1234" />)
    expect(html).toContain('Memory for this chat')
    expect(html).toContain('and nowhere else')
    expect(html).toContain('- the logo is teal'.slice(2))
    expect(html).toContain('/h/.vara/sessions/abcd1234/memory.md')
    expect(html).toContain('aria-label="This chat only"')
  })

  it('with memory off: says how to turn it on, no editor', () => {
    const html = renderToStaticMarkup(<ChatMemoryView state={state({ enabled: false })} set={() => {}} url="/x" />)
    expect(html).toContain('Memory is off')
    expect(html).not.toContain('<textarea')
  })
})
