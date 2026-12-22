import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StatusText } from '../ui/src/components/ui'
import { translate } from '../ui/src/i18n'
import { groupSessions, nameOf, needsYou, statusOf } from '../ui/src/status'
import type { SessionSummary } from '../ui/src/types'

const html = (s: Parameters<typeof statusOf>[0]): string => renderToStaticMarkup(<StatusText status={statusOf(s)} />)

describe('"done" is not "done and checked" in the web interface', () => {
  it('only a finished session whose every point was checked reads as proven, in green', () => {
    expect(html({ state: 'completed', proof: { proven: 3, total: 3 } })).toMatch(/st-ok.*Proven, 3 of 3/)
    expect(html({ state: 'completed', proof: { proven: 1, total: 3 } })).toMatch(/st-part.*Partly proven, 1 of 3/)
    const none = html({ state: 'completed', proof: { proven: 0, total: 3 } })
    expect(none).toContain('Done, not checked')
    expect(none).not.toContain('st-ok')
    expect(translate('ar', 'st_unchecked')).toBe('انتهى، ولم يُفحص')
  })
  it('a chat is answered, never "not checked"', () => {
    expect(html({ state: 'completed', intent: 'question' })).toContain('Answered')
    expect(html({ state: 'ready' })).toContain('Answered')
  })
  it('what waits says what it asks, in amber', () => {
    const h = html({ state: 'waiting_user', asks: { kind: 'approval', text: 'Install decimal.js' } })
    expect(h).toContain('st-wait')
    expect(h).toContain('Install \u2068decimal.js\u2069?')
  })
})

describe('the list of sessions', () => {
  const s = (over: Partial<SessionSummary>): SessionSummary => ({ id: 'x', objective: 'o', state: 'completed', updatedAt: '2026-12-22T10:00:00', ...over }) as SessionSummary
  it('puts what needs you first, then today, this week, older', () => {
    const now = new Date('2026-12-22T12:00:00')
    const g = groupSessions([s({ id: 'old', updatedAt: '2026-11-01T10:00:00' }), s({ id: 'today' }), s({ id: 'week', updatedAt: '2026-12-18T10:00:00' }), s({ id: 'wait', state: 'waiting_user', updatedAt: '2026-11-01T10:00:00' })], now)
    expect(g.map((x) => [x.key, x.list.map((y) => y.id)])).toEqual([['gr_need', ['wait']], ['gr_today', ['today']], ['gr_week', ['week']], ['gr_older', ['old']]])
    expect(needsYou({ state: 'paused' })).toBe(true)
    expect(needsYou({ state: 'running' })).toBe(false)
  })
  it('calls a session by the first sentence of what was asked', () => {
    expect(nameOf('Checkout charges tax twice when a coupon is applied. Fix it.')).toBe('Checkout charges tax twice when a coupon is applied')
    expect(nameOf('Why is the cart slow? Look at it')).toBe('Why is the cart slow?')
    expect(nameOf('\n  Fix v2.4.1 of the build\nmore')).toBe('Fix v2.4.1 of the build')
    expect(nameOf('لماذا السلة بطيئة؟ انظر')).toBe('لماذا السلة بطيئة؟')
  })
})
