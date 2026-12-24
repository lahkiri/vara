import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { usePolling } from '../hooks'
import { useT } from '../i18n'
import { relativeTime } from '../transcript'
import type { GithubAccess, GithubRepo, GithubStatus } from '../types'
import { ErrorNote } from './ErrorNote'
import { Seg } from './rows'
import { Button, Icon } from './ui'

const FAILED = { denied: 'gh_denied', expired: 'gh_expired', refused: 'gh_refused' } as const

/**
 * Connecting GitHub, on the card itself: sign in, pick a repository, say how far VARA may go in it. One step is on
 * screen at a time, and nothing is explained that the step does not need.
 */
export function GithubSteps({ want, write, here, onDone, done }: { want?: string; write?: boolean; /** The folder is a git project: nothing can be copied into it. */ here?: boolean; onDone: (repo: string, copy: boolean) => void; done: string }) {
  const t = useT()
  const [st, setSt] = useState<GithubStatus | null>(null)
  const [access, setAccess] = useState<GithubAccess>(write ? 'write' : 'read')
  const [key, setKey] = useState('')
  const [byKey, setByKey] = useState(false)
  const [repos, setRepos] = useState<GithubRepo[] | null>(null)
  const [pick, setPick] = useState(want ?? '')
  const [copy, setCopy] = useState(false)
  const [find, setFind] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const act = async (job: () => Promise<GithubStatus>): Promise<GithubStatus | null> => {
    setBusy(true)
    setError(null)
    try {
      const s = await job()
      setSt(s)
      return s
    } catch (e) {
      setError(e)
      return null
    } finally {
      setBusy(false)
    }
  }
  const look = (): void => void api<GithubStatus>('GET', '/api/github').then(setSt).catch(setError)
  useEffect(look, [])
  usePolling(look, 2500, st?.state === 'waiting' || st?.state === 'choose')
  const connected = st?.state === 'connected'
  useEffect(() => {
    if (connected) api<{ repos: GithubRepo[] }>('GET', '/api/github/repos').then((r) => setRepos(r.repos)).catch(setError)
  }, [connected])
  const shown = useMemo(() => (repos ?? []).filter((r) => r.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 40), [repos, find])
  if (!st) return error ? <ErrorNote error={error} /> : <p className="t3" role="status">{t('loading')}</p>

  const far = (
    <Seg value={access} label={t('gh_far')} options={[{ value: 'read', label: t('gh_read') }, { value: 'write', label: t('gh_write') }]} onChange={setAccess} />
  )
  if (st.state === 'waiting')
    return (
      <div className="steps">
        <p>{t('gh_code')}</p>
        <p className="gh-code m" dir="ltr">{st.code}</p>
        <div className="gate-bar">
          <a className="btn btn-primary" href={st.url} target="_blank" rel="noreferrer" onClick={() => void navigator.clipboard?.writeText(st.code ?? '').then(() => setCopied(true)).catch(() => {})}>{t('gh_open')}</a>
          <Button kind="ghost" onClick={() => void act(() => api('POST', '/api/github/cancel'))}>{t('cancel')}</Button>
        </div>
        <p className="t3 small" role="status">{t(copied ? 'gh_copied' : 'gh_waiting')}</p>
      </div>
    )
  if (st.state === 'choose')
    return (
      <div className="steps">
        <p>{t('gh_choose', { l: st.login ?? '' })}</p>
        <div className="gate-bar"><a className="btn btn-primary" href={st.installUrl} target="_blank" rel="noreferrer">{t('gh_chooseOpen')}</a></div>
        <p className="t3 small" role="status">{t('gh_waiting')}</p>
      </div>
    )
  if (st.state === 'off')
    return (
      <div className="steps">
        {st.failed ? <p className="wait" role="alert">{t(FAILED[st.failed])}</p> : null}
        {st.signIn && !byKey ? (
          <>
            <div className="gate-bar">
              <Button kind="primary" disabled={busy} onClick={() => void act(() => api('POST', '/api/github/start'))}>{t('gh_signIn')}</Button>
              <button className="link t2" onClick={() => setByKey(true)}>{t('gh_byKey')}</button>
            </div>
          </>
        ) : (
          <>
            <div className="gh-far"><span className="t3">{t('gh_far')}</span>{far}</div>
            <ol className="gh-steps">
              <li><a className="btn" href={st.keyUrl[access]} target="_blank" rel="noreferrer">{t('gh_makeKey')}</a> <span className="t3 small">{t('gh_makeKeyHelp')}</span></li>
              <li>
                <form onSubmit={(e) => { e.preventDefault(); void act(() => api('POST', '/api/github/key', { key })).then((s) => s && setKey('')) }}>
                  <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={t('gh_paste')} aria-label={t('gh_paste')} autoComplete="off" spellCheck={false} dir="ltr" />
                  <Button type="submit" kind="primary" disabled={busy || key.trim().length < 20}>{t('gh_connect')}</Button>
                </form>
              </li>
            </ol>
            <ErrorNote error={error} />
          </>
        )}
      </div>
    )
  const finish = async (): Promise<void> => {
    if (await act(() => api('POST', '/api/github/open', { repo: pick, access }))) onDone(pick, copy)
  }
  return (
    <div className="steps">
      <p className="t2">{t('gh_as', { l: st.login ?? '' })}</p>
      {want ? <p><bdi className="m">{want}</bdi></p> : (
        <>
          {(repos?.length ?? 0) > 6 ? <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('gh_find')} aria-label={t('gh_find')} dir="auto" /> : null}
          {repos ? (
            shown.length ? (
              <div className="gh-repos" role="radiogroup" aria-label={t('gh_pick')}>
                {shown.map((r) => (
                  <button key={r.name} type="button" role="radio" aria-checked={pick === r.name} className={pick === r.name ? 'on' : ''} onClick={() => (setPick(r.name), r.readOnly && setAccess('read'))}>
                    <Icon name={r.private ? 'lock' : 'globe'} size={14} /><bdi className="m clip">{r.name}</bdi><span className="t3 num">{r.pushedAt ? relativeTime(r.pushedAt) : ''}</span>
                  </button>
                ))}
              </div>
            ) : <p className="t3">{t('gh_none')}</p>
          ) : <p className="t3" role="status">{t('loading')}</p>}
        </>
      )}
      <div className="gh-far"><span className="t3">{t('gh_far')}</span>{far}</div>
      {here ? null : <label className="gate-check"><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} /> {t('gh_copy')}</label>}
      <ErrorNote error={error} />
      <div className="gate-bar"><Button kind="primary" disabled={busy || !pick} onClick={() => void finish()}>{done}</Button></div>
    </div>
  )
}
