import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { McpPanel } from '../ui/src/components/Mcp'
import type { McpServerRow, McpState } from '../ui/src/types'

const row = (over: Partial<McpServerRow>): McpServerRow => ({ name: 'docs', status: 'ready', tools: 3, error: '', enabled: true, kind: 'remote', target: 'https://docs.example/mcp', toolList: [{ name: 'search', description: 'Search the docs', readOnly: true }], auth: 'none', ...over })

describe('Settings → MCP: short rows, details on tap', () => {
  it('a row shows its state and tools count; where it runs, its tools and its actions wait behind a tap', () => {
    const state: McpState = { servers: [row({}), row({ name: 'notes', status: 'error', needsAuth: true, auth: 'key' })], presets: [] }
    const html = renderToStaticMarkup(<McpPanel state={state} set={() => {}} reload={() => {}} />)
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('3 tools')
    // Behind the tap: the address, the tool list and the buttons.
    expect(html).not.toContain('https://docs.example/mcp')
    expect(html).not.toContain('Search the docs')
    expect(html).not.toContain('>Edit<')
    expect(html).not.toContain('>Reconnect<')
    // A server that asks for a key says so without a tap.
    expect(html).toContain('role="alert"')
    expect(html).toContain('Enter key')
  })
})
