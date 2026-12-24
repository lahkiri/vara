import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { approvalTitle, askedTitle, factText } from '../ui/src/approval-words'
import { AgentRow, Entry } from '../ui/src/components/OutsidePage'
import { translate, type Lang } from '../ui/src/i18n'
import type { OutsideListed, OutsideRow } from '../ui/src/types'

const row = (over: Partial<OutsideRow>): OutsideRow => ({ name: 'codex', title: 'Codex', command: 'npx -y codex-acp@1.0.0', how: 'npx', isolation: 'copy', by: 'Maker', license: 'MIT', url: '', version: '1.0.0', ...over })
const html = (a: OutsideRow, open = false, containers = true): string => renderToStaticMarkup(<table><tbody><AgentRow a={a} containers={containers} busy={false} act={async () => undefined} set={() => {}} start={open} /></tbody></table>)
const checked = (state: 'ready' | 'sign_in' | 'error', over: object = {}): Partial<OutsideRow> => ({ checked: { state, methods: [], at: new Date().toISOString(), ...over } })

describe('Settings → Outside agents: a row says how it stands, and what to do about it', () => {
  it('the exact command and the ways to sign in wait behind a tap', () => {
    const a = row(checked('sign_in', { message: 'Authentication required', methods: [{ id: 'web', name: 'On the web', description: '', type: 'agent' }, { id: 't', name: 'In a terminal', description: '', type: 'terminal' }] }))
    expect(html(a)).toContain('Needs a sign-in')
    expect(html(a)).not.toContain('npx -y')
    const h = html(a, true)
    expect(h).toContain('npx -y codex-acp@1.0.0')
    expect(h).toContain('vara outside login codex')
    // The one that needs a terminal has no button here; the other has.
    expect(h.match(/>Sign in</g)).toHaveLength(2)
  })
  it('a program that is missing, a start that failed, one that was never tried', () => {
    expect(html(row({ missing: '/opt/x/uvx' }))).toContain('uvx')
    expect(html(row(checked('error', { message: 'its program ended (code 3)' })), true)).toContain('its program ended (code 3)')
    expect(html(row({}))).toContain('Not tried yet')
    expect(html(row({ busy: 'checking' }))).toContain('Starting it once')
  })
  it('without Docker the container cannot be chosen, and it says why', () => {
    expect(html(row({}), true, false)).toContain('Docker does not answer on this computer')
  })
})

describe('the public list', () => {
  const e: OutsideListed = { id: 'x', name: 'X', version: '1.0', description: 'does things', by: 'Maker', license: 'MIT', licenseUrl: 'https://x.example/L', url: '', how: ['npx', 'binary'], added: false }
  const li = (over: Partial<OutsideListed>): string => renderToStaticMarkup(<table><tbody><Entry e={{ ...e, ...over }} onAdd={() => {}} /></tbody></table>)
  it('names the maker, the licence and the way it starts; one that has no build here cannot be added', () => {
    const h = li({})
    for (const s of ['Maker', 'https://x.example/L', 'npx or download', '>Add<']) expect(h).toContain(s)
    expect(li({ how: [] })).toContain('not for this computer')
    expect(li({ how: [] })).not.toContain('>Add<')
    expect(li({ by: '', license: '', licenseUrl: '' })).toContain('maker not named')
  })
})

describe('its cards in the person\'s language', () => {
  const t = (lang: Lang) => ((k: string, v?: Record<string, string | number>): string => translate(lang, k as never, v)) as never
  const say = (title: string, kind: string, lang: Lang): string => approvalTitle({ title, kind, action: 'x' } as never, t(lang), lang).replace(/[⁨⁩]/g, '')
  it('asks as questions, also from the title alone', () => {
    expect(say('Give work to codex', 'commands', 'en')).toBe('Give this work to codex?')
    expect(say('Give work to codex', 'commands', 'ar')).toBe('أأسلّم هذه المهمة إلى codex؟')
    expect(say('Bring back 3 files from codex', 'files', 'en')).toBe('Bring back 3 changed files from codex?')
    expect(say('Bring back 1 file from codex', 'files', 'ar')).toBe('أأعيد ملفًا واحدًا متغيّرًا من codex؟')
    expect(say('codex asks: Run a command that deletes saved work', 'risky', 'ar')).toBe('codex يسأل: أشغّل أمرًا يحذف عملًا محفوظًا؟')
    expect(say('codex asks: Push or publish', 'publish', 'en')).toBe('codex asks: Push or publish?')
    expect(say("Give work to codex — asked after this chat read an outside agent's words (codex)", 'commands', 'en')).toContain('Give this work to codex?')
    expect(askedTitle('Give work to codex', t('en'), 'en').replace(/[⁨⁩]/g, '')).toBe('Give this work to codex?')
  })
  it('every line of the first card has an Arabic sentence', () => {
    for (const key of ['outsideCopy', 'outsideBox', 'outsideNet', 'outsideLeaves', 'outsideUndo']) expect(factText({ label: 'touches', text: 'x', key }, t('ar'))).toMatch(/[؀-ۿ]/)
  })
})
