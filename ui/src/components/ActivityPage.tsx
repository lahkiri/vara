import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { useT, type Key } from '../i18n'
import type { AuditLine } from '../types'
import { ErrorNote } from './ErrorNote'
import { Page, Seg } from './rows'
import { Button } from './ui'

const KINDS = ['', 'publish', 'send', 'files', 'risky', 'private', 'connect'] as const
const who = (w: string, t: (k: Key, v?: Record<string, string>) => string): string =>
  w === 'owner' ? t('ac_you') : w === 'agent' ? 'VARA' : w === 'rule' ? t('ac_byRule') : w === 'bypass' ? t('ac_bypass') : w === 'timeout' || w === 'nobody here' ? t('ac_nobody') : w.replace(/^(guest|device):/, '')

/** Settings → Activity: what was done in the owner's name, newest first, and whether the record is still as it was written. */
export function ActivityPage({ onOpenSession }: { onOpenSession: (id: string) => void }) {
  const t = useT()
  const [kind, setKind] = useState<(typeof KINDS)[number]>('')
  const [text, setText] = useState('')
  const [lines, setLines] = useState<AuditLine[] | null>(null)
  const [whole, setWhole] = useState<{ ok: boolean; at?: number; lines: number } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const get = useCallback((before?: number) => api<{ lines: AuditLine[] }>('GET', `/api/audit?${new URLSearchParams({ limit: '100', ...(kind ? { kind } : {}), ...(text.trim() ? { text: text.trim() } : {}), ...(before ? { before: String(before) } : {}) })}`), [kind, text])
  useEffect(() => {
    const id = setTimeout(() => get().then((r) => setLines(r.lines)).catch(setError), 200)
    return () => clearTimeout(id)
  }, [get])
  useEffect(() => void api<{ ok: boolean; at?: number; lines: number }>('GET', '/api/audit/check').then(setWhole).catch(() => {}), [])
  return (
    <Page title={t('t_activity')} about={t('ac_about')}>
      <ErrorNote error={error} />
      {whole ? <p className={whole.ok ? 't3' : 'bad'} role={whole.ok ? undefined : 'alert'}>{whole.ok ? t('ac_whole', { n: whole.lines }) : t('ac_broken', { n: whole.at ?? 0 })}</p> : null}
      <div className="ac-find"><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('ac_find')} aria-label={t('ac_find')} dir="auto" /><Seg value={kind} label={t('ac_kind')} options={KINDS.map((k) => ({ value: k, label: t(k ? (`ac_k_${k}` as Key) : 'ac_all') }))} onChange={setKind} /></div>
      {lines?.length ? (
        <ol className="lt ac">
          {lines.map((l) => (
            <li key={l.seq}>
              <span className={`t3 num`}>{new Date(l.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
              <span><b>{who(l.who, t)}</b> <span className={l.what === 'declined' || l.result === 'failed' ? 'bad' : l.result === 'unsure' ? 'wait' : 't2'}>{t(l.result === 'failed' ? 'ac_failed' : l.result === 'unsure' ? 'ac_unsure' : (`ac_${l.what}` as Key))}</span>{l.to ? <> <bdi className="t3">{l.to}</bdi></> : null}<div className="m small clip2" dir="auto">{l.text}</div></span>
              {l.session ? <button className="link" onClick={() => onOpenSession(l.session!)}>{t('ac_chat')}</button> : <span />}
            </li>
          ))}
        </ol>
      ) : lines ? <p className="t3">{t('ac_none')}</p> : null}
      {lines && lines.length >= 100 ? <Button kind="ghost" onClick={() => void get(lines.at(-1)!.seq).then((r) => setLines([...lines, ...r.lines])).catch(setError)}>{t('ac_older')}</Button> : null}
    </Page>
  )
}
