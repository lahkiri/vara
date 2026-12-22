import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ToolRow } from '../ui/src/components/ToolsPage'
import type { McpServerRow } from '../ui/src/types'

const row = (over: Partial<McpServerRow>): McpServerRow => ({ name: 'docs', status: 'ready', tools: 3, error: '', enabled: true, kind: 'remote', target: 'https://docs.example/mcp', toolList: [{ name: 'search', description: 'Search the docs', readOnly: true }, { name: 'publish', description: 'Publish a page', readOnly: false }], auth: 'none', ...over })
const no = (): void => {}
const html = (s: McpServerRow): string => renderToStaticMarkup(<table><tbody><ToolRow s={s} busy={false} onToggle={no} onOpen={no} onReconnect={no} onRemove={no} onSignOut={no} signIn={no} /></tbody></table>)

describe('Settings → Tools: short rows, details on tap', () => {
  it('a row says what it can do and how it stands; its tools and actions wait behind a tap', () => {
    const h = html(row({}))
    expect(h).toContain('aria-expanded="false"')
    expect(h).toContain('3 tools, 1 change things')
    expect(h).toContain('Connected')
    for (const x of ['Search the docs', '>Edit<', '>Reconnect<', '>Remove<']) expect(h).not.toContain(x)
  })
  it('one that wants a key or a sign-in says so without a tap, one that failed offers to reconnect', () => {
    const key = html(row({ status: 'error', needsAuth: true, auth: 'key' }))
    expect(key).toContain('role="alert"')
    expect(key).toContain('Enter key')
    expect(html(row({ status: 'error', needsAuth: true, auth: 'oauth' }))).toContain('Sign-in needed')
    const down = html(row({ status: 'error', error: 'port 5432 refused' }))
    expect(down).toContain('port 5432 refused')
    expect(down).toContain('>Reconnect<')
  })
})
