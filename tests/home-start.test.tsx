import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { Home } from '../ui/src/components/Home'
import { ToastHost } from '../ui/src/components/toast'
import type { Me, SessionSummary } from '../ui/src/types'

/**
 * The first moment of the start page. It used to greet as if there were no sessions, and the box jumped up the page a
 * second later when the list arrived.
 */
const me = { role: 'owner', host: { version: '1', folder: '/work/shop', provider: 'p', model: 'coder-1' }, features: {} } as unknown as Me
const one = [{ id: 'a', objective: 'Fix the login', state: 'completed', updatedAt: new Date().toISOString(), costUsd: null }] as unknown as SessionSummary[]
const draw = (loaded: boolean, sessions: SessionSummary[]): string =>
  renderToStaticMarkup(<ToastHost><Home me={me} models={null} sessions={sessions} loaded={loaded} commands={[]} go={() => undefined} onOpen={() => undefined} onToggleSidebar={() => undefined} /></ToastHost>)
const remember = (v: string | null): void => void ((globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => (k === 'vara.home.sessions' ? v : null), setItem: () => undefined })

describe('the start page before the list of sessions is here', () => {
  const had = (globalThis as { localStorage?: unknown }).localStorage
  afterEach(() => void ((globalThis as { localStorage?: unknown }).localStorage = had))

  it('never offers first tasks before it knows there were none', () => {
    for (const v of [null, '0', '1']) {
      remember(v)
      expect(draw(false, []), String(v)).not.toContain('Good first tasks')
    }
  })
  it('draws the box where it will stay when there were sessions last time, and waits when it cannot know', () => {
    remember('1')
    expect(draw(false, [])).toContain('<textarea')
    remember(null)
    expect(draw(false, [])).toContain('aria-busy="true"')
    expect(draw(false, [])).not.toContain('<textarea')
  })
  it('keeps its title and its box in place: with sessions, without, and before the list is here', () => {
    remember('1')
    const head = (html: string): string => html.slice(html.indexOf('<h1'), html.indexOf('<textarea'))
    expect(head(draw(false, []))).toContain('What should change in shop')
    expect(head(draw(true, one))).toBe(head(draw(false, [])))
    expect(head(draw(true, []))).toBe(head(draw(false, [])))
    expect(draw(true, one)).not.toContain('sr-only')
  })
  it('shows the folder and the model from the first moment, so the row under the box keeps its height', () => {
    remember('1')
    expect(draw(false, [])).toMatch(/shop[\s\S]*coder-1/)
    expect(draw(true, one)).toMatch(/shop[\s\S]*coder-1/)
  })
})
