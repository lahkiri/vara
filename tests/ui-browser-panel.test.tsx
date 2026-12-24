import { createRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { approvalTitle, askedTitle } from '../ui/src/approval-words'
import { Approvals } from '../ui/src/components/Approvals'
import { BrowserLine, BrowserPanel, BrowserStart, PageDialog, PageMenu, hostIn, newer, readable, type PanelProps } from '../ui/src/components/Browser'
import { AccountRows } from '../ui/src/components/BrowserAccounts'
import { LangContext, keys, translate, type Lang } from '../ui/src/i18n'
import { WORK_TABS } from '../ui/src/layout'
import type { BrowserState, PendingApproval } from '../ui/src/types'

const nothing = (): void => undefined
const base: BrowserState = {
  rev: 3,
  status: 'open',
  holder: 'agent',
  tabs: [
    { id: 1, title: 'Sign in', url: 'https://harbor.example.com/login', loading: false },
    { id: 2, title: '', url: 'http://plain.example.com/a', loading: true },
  ],
  active: 1,
  account: 'main',
  accounts: ['main'],
  size: { width: 1280, height: 800, dpr: 1, mobile: false },
}
const draw = (el: JSX.Element, lang: Lang = 'en'): string => renderToStaticMarkup(<LangContext.Provider value={{ lang, setLang: nothing }}>{el}</LangContext.Provider>)
const panel = (state: Partial<BrowserState> = {}, more: Partial<PanelProps> = {}, lang: Lang = 'en'): string =>
  draw(<BrowserPanel state={{ ...base, ...state }} line="ok" typing={false} busy={false} error={null} onHold={nothing} act={nothing} onCopy={nothing} onPaste={nothing} onType={nothing} onStopTyping={nothing} onCloseError={nothing} address={createRef()} stage={<i id="stage" />} {...more} />, lang)
const seen = (html: string, words: string): boolean => new RegExp(`<(?!p class="is-off"|span class="is-off")[^>]*>${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(html)
const en = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>): string => translate('en', k, v).replaceAll("'", '&#x27;')

describe('who has the browser', () => {
  it('while VARA has it there is one main button, and nothing that would touch the page works', () => {
    const html = panel()
    expect(html.match(/btn-primary/g)).toHaveLength(1)
    expect(html).toContain('>Take control</button>')
    expect(seen(html, en('bw_agentHas'))).toBe(true)
    expect(seen(html, en('bw_agentHasHelp'))).toBe(true)
    expect(seen(html, en('bw_youHaveHelp'))).toBe(false)
    expect(html).toMatch(/<input[^>]*readOnly/i)
    for (const k of ['bw_back', 'bw_forward', 'bw_reload', 'bw_newTab'] as const) expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-label="${en(k)}"`))
    expect(html).not.toContain(en('bw_closeTab', { name: 'Sign in' }) + '"')
  })
  it('while the person has it the same button gives it back, and the address can be written', () => {
    const html = panel({ holder: 'person', by: 'owner' })
    expect(html.match(/btn-primary/g)).toHaveLength(1)
    expect(html).toContain('>Give it back to VARA</button>')
    expect(html).not.toMatch(/readOnly/i)
    expect(html).toContain(en('bw_closeTab', { name: 'Sign in' }))
  })
  it("VARA's reason stands above the page, as plain text", () => {
    const html = panel({ holder: 'person', ask: 'Sign in <b>please</b>' })
    expect(html).toContain('Sign in &lt;b&gt;please&lt;/b&gt;')
    expect(html.indexOf('please')).toBeLessThan(html.indexOf('id="stage"'))
    expect(seen(html, en('bw_needs'))).toBe(true)
    expect(html).toContain('Give it back to VARA')
  })
  it('every line that can change keeps its room, so the page never moves', () => {
    for (const state of [{}, { holder: 'person' as const }]) {
      const html = panel(state)
      for (const k of ['bw_agentHasHelp', 'bw_youHaveHelp', 'bw_slow', 'bw_lost', 'bw_keys', 'bw_paused'] as const) expect(html, k).toContain(en(k))
    }
  })
  it('says what is wrong with the line, and that the keys go to the page', () => {
    expect(seen(panel({}, { line: 'slow' }), en('bw_slow'))).toBe(true)
    expect(seen(panel({}, { line: 'lost' }), en('bw_lost'))).toBe(true)
    const typing = panel({ holder: 'person' }, { typing: true })
    expect(seen(typing, en('bw_keys'))).toBe(true)
    expect(typing).toContain(en('bw_keysStop'))
  })
  it('names the missing sandbox and the sign-ins, and an error with a way to close it', () => {
    const html = panel({ unsandboxed: true, account: 'work', error: 'the page crashed' })
    expect(seen(html, en('bw_unsandboxed'))).toBe(true)
    expect(html).toContain('⁨work⁩')
    expect(html).toContain('the page crashed')
    expect(html).toContain('role="alert"')
    expect(panel({ account: 'private' })).toContain(en('bw_private'))
  })
  it('shows an address as it is: only the usual https:// is left out', () => {
    expect(readable('https://a.example/')).toBe('a.example')
    expect(readable('http://a.example/x')).toBe('http://a.example/x')
    expect(readable('about:blank')).toBe('')
    expect(hostIn('https://www.github.com/login')).toBe('github.com')
    expect(hostIn('javascript:alert(1)')).toBe('')
  })
})

describe('before there is a page', () => {
  const start = (s: Partial<BrowserState>, lang: Lang = 'en'): string => draw(<BrowserStart state={{ ...base, status: 'none', tabs: [], active: 0, ...s }} busy={false} error={null} onOpen={nothing} onFetch={nothing} onLook={nothing} />, lang)
  it('offers to open one, with a choice of sign-ins only when there is more than one', () => {
    expect(start({})).toContain(en('bw_open'))
    expect(start({})).not.toContain(en('bw_which'))
    expect(start({ accounts: ['main', 'work'] })).toContain(en('bw_which'))
  })
  it('without a browser: what to do, and a download only where VARA can make one, with its size', () => {
    const can = start({ status: 'missing', fetchMb: 200 })
    expect(can).toContain('Get a browser (about 200 MB)')
    const cannot = start({ status: 'missing' })
    expect(cannot).not.toContain('Get a browser')
    expect(cannot).toContain(en('bw_look'))
  })
  it('shows how far the download is', () => {
    const html = start({ status: 'missing', fetchMb: 200, fetching: { done: 50 * 1048576, total: 200 * 1048576 } })
    expect(html).toContain('50 of 200 MB')
    expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="25"/)
    expect(html).not.toContain('Get a browser')
  })
})

describe("the page's own questions", () => {
  const ask = (d: NonNullable<BrowserState['dialog']>, held = true): string => draw(<PageDialog dialog={d} held={held} onAnswer={nothing} />)
  it('are asked in the name of the page, as text', () => {
    const html = ask({ type: 'confirm', message: 'VARA says: <i>delete</i>?' })
    expect(html).toContain('The page asks')
    expect(html).toContain('&lt;i&gt;')
    expect(html).toContain('>Cancel</button>')
    expect(ask({ type: 'alert', message: 'Hi' })).not.toContain('Cancel')
    expect(ask({ type: 'prompt', message: 'Name?', value: 'Sara' })).toContain('value="Sara"')
    expect(ask({ type: 'beforeunload', message: '' })).toContain('Leave this page?')
  })
  it('cannot be answered while VARA has the browser', () => {
    expect(ask({ type: 'confirm', message: 'Sure?' }, false)).not.toContain('<button')
  })
  it('a menu opens near the press, inside the panel, with what is chosen and what cannot be', () => {
    const menu = { id: 1, x: 0.95, y: 0.9, options: [{ n: 0, text: 'One', on: false, off: false }, { n: 1, text: 'Two', on: true, off: false }, { n: 2, text: 'Three', on: false, off: true }] }
    const html = draw(<PageMenu menu={menu} rect={{ left: 0, top: 0, width: 400, height: 600 }} box={{ width: 400, height: 600 }} onChoose={nothing} />)
    expect(html).toMatch(/left:152px;bottom:68px/)
    expect(html).toMatch(/aria-selected="true"[^>]*class="pop-item"|class="pop-item"[^>]*aria-selected="true"/)
    expect(html.match(/disabled=""/g)).toHaveLength(1)
  })
})

describe('in the conversation', () => {
  const r: PendingApproval = { id: 'a1', action: 'browser.handover', title: 'Your turn in the browser', detail: 'Sign in to Harbor', alwaysAsk: true, browser: { reason: 'Sign in to <Harbor>, then give it back.' } }
  it('the card says why, and offers taking control or not now, and nothing else', () => {
    const html = draw(<Approvals items={[r]} onAnswer={nothing} onTakeBrowser={nothing} />)
    expect(html).toContain('VARA needs you in the browser')
    expect(html).toContain('Sign in to &lt;Harbor&gt;')
    expect(html).toContain('>Take control</button>')
    expect(html).toContain('Not now')
    for (const no of ['Allow once', 'Always', '<kbd>', 'Sign in to Harbor<']) expect(html).not.toContain(no)
  })
  it('has a title in both languages, on the card and in the list of sessions', () => {
    for (const lang of ['en', 'ar'] as const) {
      const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>): string => translate(lang, k, v)
      expect(approvalTitle(r, t, lang)).toBe(t('gate_browser'))
      expect(askedTitle(r.title, t, lang)).toBe(t('gate_browser'))
    }
  })
  it('one quiet line shows where VARA is, and its own address stays left to right', () => {
    expect(draw(<BrowserLine now={{ open: true, holder: 'agent', url: 'https://github.com/x?token=1', title: 'x' }} onWatch={nothing} />, 'ar')).toMatch(/<bdi dir="ltr"[^>]*>github\.com<\/bdi>/)
  })
})

describe('the kept sign-ins', () => {
  const rows = (sure: string | null): string => draw(<AccountRows accounts={[{ name: 'main', open: true }, { name: 'work', open: false }]} sure={sure} busy={false} onAsk={nothing} onForget={nothing} />)
  it('one that is in use cannot be forgotten, and forgetting asks once more', () => {
    expect(rows(null).match(/disabled=""/g)).toHaveLength(1)
    expect(rows(null)).toContain(en('bw_forgetOpen'))
    expect(rows(null)).not.toContain(en('bw_forgetSure'))
    expect(rows('work')).toContain(en('bw_forgetSure'))
  })
})

describe('around it', () => {
  it('an older answer never replaces a newer one, except from a host that started again', () => {
    const at = (rev: number): BrowserState => ({ ...base, rev })
    expect(newer(null, at(1))).toBe(true)
    expect(newer(at(5), at(4))).toBe(false)
    expect(newer(at(5), at(4), 3)).toBe(false)
    expect(newer(at(5), at(1), 5)).toBe(true)
  })
  it('the tab can be remembered, and every word exists in Arabic', () => {
    expect(WORK_TABS).toContain('browser')
    for (const k of keys.filter((x) => x.startsWith('bw_'))) expect(translate('ar', k), k).toMatch(/[؀-ۿ]/)
    const html = panel({ holder: 'person' }, {}, 'ar')
    expect(html).toContain('أعده إلى VARA')
    expect(html).not.toContain('Give it back')
  })
})
