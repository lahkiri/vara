import { hostMeta, rememberDevice } from './Simple'
import { ErrorNote } from './ErrorNote'
import { useEffect, useState } from 'react'
import { ApiError, api, auth } from '../api'
import { useT } from '../i18n'
import { Button, Field, Icon } from './ui'
import { LogoMark } from './Logo'

/** The secret in what a person pasted: the whole link, the part after #, or the code alone. Exported for tests. */
export function secretIn(pasted: string): string | null {
  const s = pasted.trim()
  const m = /[#&?]token=([\w-]{20,})/.exec(s) ?? /^(?:token=)?([\w-]{32,})$/.exec(s)
  return m ? m[1]! : null
}

/**
 * Shown when this browser has no access: paste the link here, and go on to where the address pointed. The person may
 * hold a session link someone sent, or be on a phone with the link in another app: a terminal command alone is no help.
 */
export function SignIn({ onIn, aim }: { onIn: () => void; /** The address points at a session. */ aim: boolean }) {
  const t = useT()
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const submit = async (): Promise<void> => {
    const token = secretIn(link)
    if (!token) return setError({ code: 'invalid', detail: t('signin_bad') })
    setBusy(true)
    setError(null)
    auth.set(token, 'session')
    try {
      await api('GET', '/api/me')
      await rememberDevice(token)
      onIn()
    } catch (e) {
      auth.clear()
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="center-screen">
      <form className="door" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <LogoMark size={48} />
        <h1>{t('signin_title')}</h1>
        <p className="t2">{t('signin_body')}{aim ? ` ${t('signin_then')}` : ''}</p>
        <Field label={t('signin_paste')}>
          <input value={link} onChange={(e) => setLink(e.target.value)} type="password" dir="ltr" autoFocus autoComplete="current-password" spellCheck={false} placeholder="http://…/#token=…" />
        </Field>
        <ErrorNote error={error} />
        <Button type="submit" kind="primary" disabled={busy || !link.trim()}>{t('signin_go')}</Button>
        <p className="t3 small">{t('signin_lost')}</p>
        <pre className="cmd" dir="ltr">{hostMeta().renew ?? 'vara ui'}</pre>
      </form>
    </div>
  )
}

const own = (e: unknown): boolean => !!e && (e as { own?: boolean }).own === true

/** /join/<token>: pick a name and enter. */
export function Join({ invite, onJoined }: { invite: string; onJoined: () => void }) {
  const t = useT()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // Asked before the name: an invite that cannot work says why at once, instead of after the person typed.
  const [check, setCheck] = useState<'asking' | 'good' | 'bad'>('asking')
  const refused = (e: unknown): void => {
    const code = e instanceof ApiError ? e.code : 'unknown'
    // 127.0.0.1 is whatever device the link is opened on: a guest who runs VARA too lands on their own.
    const own = code === 'invite_unknown' && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname)
    setError(own ? { own } : e)
    if (code.startsWith('invite_') || code === 'off_here') setCheck('bad')
  }
  useEffect(() => {
    api('POST', '/api/join/check', { invite }, { anonymous: true })
      .catch((e: unknown) => void (e instanceof ApiError && e.code !== 'offline' && refused(e)))
      .finally(() => setCheck((c) => (c === 'bad' ? c : 'good')))
  }, [invite])
  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ accessToken: string }>('POST', '/api/join', { invite, name: name.trim() || 'guest' }, { anonymous: true })
      auth.set(r.accessToken, 'local')
      history.replaceState(null, '', '/')
      onJoined()
    } catch (e) {
      refused(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="center-screen">
      <form
        className="door"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <LogoMark size={48} />
        <h1>{t(check === 'bad' ? 'join_failed' : 'join_title')}</h1>
        {check === 'asking' ? <p className="t2" role="status">{t('join_checking')}</p> : null}
        {check === 'good' ? (
          <>
            <p className="t2">{t('join_body')}</p>
            <Field label={t('join_name')}>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus dir="auto" autoComplete="nickname" />
            </Field>
          </>
        ) : null}
        {own(error) ? (
          <div className="err" role="alert">
            <Icon name="alert" size={16} />
            <div className="err-body"><strong>{t('join_own_device')}</strong><p>{t('join_own_device_h')}</p></div>
          </div>
        ) : <ErrorNote error={error} />}
        {check === 'good' ? (
          <Button type="submit" kind="primary" disabled={busy}>
            {t('join_button')}
          </Button>
        ) : null}
      </form>
    </div>
  )
}
