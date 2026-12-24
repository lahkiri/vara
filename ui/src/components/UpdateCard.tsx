import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useT, type Key } from '../i18n'
import type { Me } from '../types'
import { Button, CopyButton } from './ui'

export interface UpdateState {
  current: string
  newer?: { latest: string; url: string }
  phase: 'idle' | 'downloading' | 'checking' | 'installing' | 'installed' | 'failed' | 'restarting'
  installed?: string
  error?: string
  cannot?: 'source' | 'managed' | 'app' | 'readonly'
  previous?: string
  busy: { chats: number; publicLink: boolean }
  opens: 'same' | 'window'
}

const URL = '/api/manage/self-update'
const WORKING = ['downloading', 'checking', 'installing']
/** A new version answers within seconds; after this long the person is told how to start it by hand. */
const PATIENCE_MS = 90_000

/** The version this host answers with now (null while nobody answers). */
async function answering(): Promise<string | null> {
  try {
    const r = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(3_000) })
    return r.ok ? ((await r.json()) as { version?: string }).version ?? null : null
  } catch {
    return null
  }
}

/**
 * The version that runs here, and the way to the next one: one press downloads it, checks it, installs it and starts it.
 * It starts again by itself only when nothing is at work; else the person reads what stops and decides.
 */
export function UpdateCard({ me, about, channel, reload = () => location.reload() }: { me: Me; about: string; channel?: string; reload?: () => void }) {
  const t = useT()
  const [s, setS] = useState<UpdateState | null>(null)
  // What the page was opened with, until this host says what it knows now.
  const up = s ? s.newer && { ...s.newer, current: s.current } : me.host.update
  const [looking, setLooking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [late, setLate] = useState(false)
  // Pressed on this page: then the restart belongs to it. An update someone else started only shows itself here.
  const mine = useRef(false)
  const load = useCallback(() => api<UpdateState>('GET', URL).then(setS, () => undefined), [])
  const send = useCallback(async (body: { do: 'look' | 'install' | 'back' | 'restart'; sure?: boolean }): Promise<void> => {
    setError(null)
    try {
      setS(await api<UpdateState>('POST', URL, body))
    } catch (e) {
      setError((e as Error).message)
      void load()
    }
  }, [load])
  useEffect(() => void load(), [load])
  const look = useCallback(() => (setLooking(true), send({ do: 'look' }).finally(() => setLooking(false))), [send])
  // Another channel was chosen: what it has is looked up at once, not at the next round.
  const was = useRef(channel)
  useEffect(() => {
    if (was.current && channel && was.current !== channel) void look()
    was.current = channel
  }, [channel, look])

  const phase = s?.phase
  useEffect(() => {
    if (!phase || !WORKING.includes(phase)) return
    const timer = setInterval(() => void load(), 1_000)
    return () => clearInterval(timer)
  }, [phase, load])

  const quiet = !!s && !s.busy.chats && !s.busy.publicLink
  useEffect(() => {
    if (phase === 'installed' && mine.current && quiet) {
      mine.current = false
      void send({ do: 'restart' })
    }
  }, [phase, quiet, send])

  const target = s?.installed
  useEffect(() => {
    if (phase !== 'restarting' || !target) return
    const since = Date.now()
    const timer = setInterval(() => {
      void answering().then((v) => {
        if (v === target) (clearInterval(timer), reload())
        else if (Date.now() - since > PATIENCE_MS) setLate(true)
      })
    }, 1_000)
    return () => clearInterval(timer)
  }, [phase, target, reload])

  const working = !!phase && (WORKING.includes(phase) || phase === 'restarting')
  const title = target ? t('ab_installed', { v: target }) : up ? t('ab_ready', { v: up.latest }) : t('ab_version', { v: me.host.version })
  const stops = s ? [s.busy.chats ? t('ab_stopsChats', { n: s.busy.chats }) : '', s.busy.publicLink ? t('ab_stopsLink') : ''].filter(Boolean).join(' ') : ''
  const line = working ? t(`ab_p_${phase}` as Key, { v: target ?? up?.latest ?? '' }) : target ? t('ab_restartWhy') : up ? t('ab_have', { v: up.current }) : about
  return (
    <>
      <div className="card hd ab-version" aria-live="polite" aria-busy={working}>
        <div>
          <b>{title}</b>
          <p className="t3">{line}</p>
        </div>
        {up ? <a className="btn" href={up.url} target="_blank" rel="noreferrer noopener">{t('ab_changes')}</a> : null}
        {!s || s.cannot ? null : target ? (
          phase === 'restarting' ? null : <Button kind="primary" onClick={() => void send({ do: 'restart', sure: true })}>{t('ab_restart')}</Button>
        ) : !up ? (
          <Button disabled={looking} onClick={() => void look()}>{t(looking ? 'ab_looking' : 'ab_look')}</Button>
        ) : (
          <Button kind="primary" disabled={working} onClick={() => ((mine.current = true), void send({ do: 'install' }))}>{working ? t('working') : t(phase === 'failed' ? 'ab_again' : 'ab_now')}</Button>
        )}
      </div>
      {error || (phase === 'failed' && s?.error) ? <p className="bad note-line" role="alert">{phase === 'failed' && !error ? `${t('ab_failed')} ` : ''}<bdi dir="ltr">{error ?? s?.error}</bdi></p> : null}
      {target && phase === 'installed' && stops ? <p className="wait note-line">{stops}</p> : null}
      {late ? <p className="wait note-line" role="alert">{t('ab_late')} <code>vara ui</code></p> : phase === 'restarting' && s?.opens === 'window' ? <p className="t3 note-line">{t('ab_window')}</p> : null}
      {up && s?.cannot ? <p className="t3 note-line">{t(`ab_c_${s.cannot}` as Key)}{s.cannot === 'readonly' ? <span className="cell-acts"> <code>sudo vara update</code><CopyButton text="sudo vara update" /></span> : null}</p> : up && !working && !target ? <p className="t3 note-line">{t('ab_how')}</p> : null}
      {s?.previous && !s.cannot && !working && s.previous !== target ? <p className="t3 note-line">{t('ab_prev', { v: s.previous })} <button className="link" onClick={() => void send({ do: 'back' })}>{t('ab_back', { v: s.previous })}</button></p> : null}
    </>
  )
}
