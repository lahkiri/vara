import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { SignInView } from '../types'
import { ErrorNote } from './ErrorNote'
import { Button, CopyButton, Dialog, Field } from './ui'

const URL = '/api/manage/sign-in'
export const CHATGPT_USAGE = 'https://chatgpt.com/settings/usage'

/**
 * A sign-in at a provider: what it means, one press that begins it, the page to open, and then waiting until the browser
 * is back. The page is opened by a link the person presses: a window a program opens by itself is often blocked.
 */
export function SignInDialog({ title, about, action, body, onDone, onClose }: { title: string; about: ReactNode; action: string; body: Record<string, unknown>; onDone: () => void; onClose: () => void }) {
  const t = useT()
  const [at, setAt] = useState<SignInView | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState(false)
  const [text, setText] = useState('')
  const now = useRef<SignInView | null>(null)
  now.current = at
  const done = useRef(onDone)
  done.current = onDone

  const begin = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    setOpened(false)
    try {
      setAt(await api<SignInView>('POST', URL, body))
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const id = at?.state === 'waiting' ? at.id : null
  useEffect(() => {
    if (!id) return
    const timer = setInterval(() => void api<SignInView>('GET', `${URL}/${id}`).then(setAt, () => undefined), 1_500)
    return () => clearInterval(timer)
  }, [id])
  useEffect(() => {
    if (at?.state === 'done') done.current()
  }, [at?.state])
  // Closed in the middle: the door on this computer is not left open.
  useEffect(() => () => void (now.current?.state === 'waiting' ? api('DELETE', `${URL}/${now.current.id}`).catch(() => undefined) : undefined), [])
  const paste = async (): Promise<void> => {
    if (!at) return
    setBusy(true)
    setError(null)
    try {
      setAt(await api<SignInView>('POST', `${URL}/${at.id}`, { paste: text.trim() }))
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const waiting = at?.state === 'waiting'
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="t2">{about}</div>
      {waiting ? (
        <>
          {at.note ? <p dir="auto"><b>{at.note}</b></p> : null}
          <div className="bar">
            <a className={`btn ${opened ? 'btn-default' : 'btn-primary'}`} href={at.url} target="_blank" rel="noreferrer noopener" onClick={() => setOpened(true)}>{t('si_open')}</a>
            <CopyButton text={at.url} label={t('si_copy')} />
          </div>
          <p className="t3" role="status">{t(opened ? 'si_waiting' : 'si_then')}</p>
          {at.paste ? (
            <details open={at.paste === 'code'}>
              <summary className="t2">{t(at.paste === 'code' ? 'si_codeTitle' : 'si_elsewhere')}</summary>
              <Field label={t(at.paste === 'code' ? 'si_code' : 'si_address')} {...(at.paste === 'address' ? { hint: t('si_addressHint') } : {})}>
                <input value={text} onChange={(e) => setText(e.target.value)} dir="ltr" autoComplete="off" spellCheck={false} placeholder={at.paste === 'address' ? 'http://127.0.0.1:…' : ''} />
              </Field>
              <Button onClick={() => void paste()} disabled={!text.trim() || busy}>{t('si_finish')}</Button>
            </details>
          ) : null}
        </>
      ) : null}
      {at?.state === 'failed' ? <p className="bad" role="alert">{t('si_failed')} <bdi>{at.error}</bdi></p> : null}
      <ErrorNote error={error} />
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        {waiting ? null : <Button kind="primary" onClick={() => void begin()} disabled={busy}>{busy ? t('working') : at?.state === 'failed' ? t('ab_again') : action}</Button>}
      </div>
    </Dialog>
  )
}
