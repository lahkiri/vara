import { describe, expect, it } from 'vitest'
import { REASONS_AR, approvalTitle, askedTitle } from '../ui/src/approval-words'
import { translate } from '../ui/src/i18n'
import { SENDS_REASONS } from '../src/security/untrusted'
import { RISKY_REASONS } from '../src/tools/permissions'

const t = (lang: 'en' | 'ar') => (k: string, v?: Record<string, string | number>): string => translate(lang, k as never, v).replace(/[\u2068\u2069]/g, '')
const plain = (s: string): string => s.replace(/[\u2068\u2069]/g, '')

describe('what an approval asks, in the person’s language', () => {
  it('every reason the host can give has an Arabic sentence', () => {
    for (const r of [...RISKY_REASONS, ...SENDS_REASONS]) expect(REASONS_AR[r], r).toBeTruthy()
  })
  it('asks as a question', () => {
    const base = { action: 'x' }
    expect(approvalTitle({ ...base, title: 'Install decimal.js', kind: 'install', packages: ['decimal.js'] }, t('en') as never, 'en')).toBe('Install \u2068decimal.js\u2069?'.replace(/[\u2068\u2069]/g, ''))
    expect(approvalTitle({ ...base, title: 'Run a command that deletes saved work', kind: 'risky' }, t('ar') as never, 'ar')).toBe('أشغّل أمرًا يحذف عملًا محفوظًا؟')
    expect(approvalTitle({ ...base, title: 'Run a command that sends data to a web address — this chat read a web page (x.io)', kind: 'send' }, t('en') as never, 'en')).toContain('has read something from outside')
    // Something new from the host is shown as it came, never dropped.
    expect(approvalTitle({ ...base, title: 'Let the agent browse x.io?' }, t('ar') as never, 'ar')).toBe('Let the agent browse x.io?')
  })
  it('a list that only has the title says the same', () => {
    expect(plain(askedTitle('Install 3 packages', t('en') as never, 'en'))).toBe('Install 3 packages?')
    expect(plain(askedTitle('Change src/a.ts', t('en') as never, 'en'))).toBe('Change a.ts?')
  })
})
