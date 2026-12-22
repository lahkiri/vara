import { ErrorNote } from './ErrorNote'
import type { ProblemCode } from '../types'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import { useAct } from './toast'
import { Button, Dialog, Field } from './ui'

export interface ConnectorRow {
  id: string
  name: string
  category: string
  description: string
  checked: string
  secrets: Array<{ name: string; label: string; help: string; stored: boolean }>
  added: boolean
  enabled: boolean
  status: 'disabled' | 'connecting' | 'ready' | 'error' | null
  tools: number
  error: string
  /** Present for services that sign in with a browser. Never holds a token. */
  oauth?: { client: 'dynamic' | 'registered'; signedIn: boolean; canRefresh: boolean; expiresAt?: number; login: { state: 'pending' | 'done' | 'error'; error: string } | null }
}

export const CONNECTORS = '/api/manage/connectors'

/** Connect a service, or (`change`) replace the key of one already connected: only the fields typed are changed. */
export function ConnectDialog({ c, onClose, onDone, change }: { c: ConnectorRow; onClose: () => void; onDone: (rows: ConnectorRow[]) => void; change?: boolean }) {
  const t = useT()
  const { busy, act } = useAct()
  const [values, setValues] = useState<Record<string, string>>({})
  const missing = change ? (Object.values(values).some((v) => v.trim()) ? [] : c.secrets) : c.secrets.filter((s) => !s.stored && !values[s.name]?.trim())
  const save = (): Promise<ConnectorRow[] | undefined> =>
    change
      ? act('key', () => api<ConnectorRow[]>('PUT', `${CONNECTORS}/${encodeURIComponent(c.id)}/secrets`, { secrets: values }), t('mk_saved'))
      : act('add', () => api<ConnectorRow[]>('POST', CONNECTORS, { id: c.id, secrets: values }), t('m_added'))
  return (
    <Dialog title={change ? t('cn_change_title', { n: c.name }) : t('cn_connect_title', { n: c.name })} onClose={onClose}>
      <p className="t2">{c.description}</p>
      {c.secrets.length === 0 ? <p>{t('cn_nosecret')}</p> : null}
      {c.secrets.map((s) => (
        <Field key={s.name} label={s.label} hint={s.stored ? t('cn_stored') : s.help}>
          <input type="password" autoComplete="off" spellCheck={false} dir="ltr" value={values[s.name] ?? ''} placeholder={s.stored ? t('p_replaceKey') : t('p_keyPlaceholder')} onChange={(e) => setValues({ ...values, [s.name]: e.target.value })} />
        </Field>
      ))}
      <p className="t3 small">{c.checked}</p>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button kind="primary" disabled={missing.length > 0 || !!busy} onClick={() => void save().then((r) => r && (onDone(r), onClose()))}>
          {change ? t('save') : t('m_connect')}
        </Button>
      </div>
    </Dialog>
  )
}

/**
 * Browser sign-in (OAuth): open the service's page, wait for the answer, or paste the address when the browser is on
 * another machine. `base` is the login route (a connector's or a custom MCP server's); no token ever reaches the page.
 */
export function SignInDialog({ title, lede, note, footnote, base, onClose, onFinish }: { title: string; lede?: string; note?: string; footnote?: string; base: string; onClose: () => void; onFinish: () => Promise<void> }) {
  const t = useT()
  const [authUrl, setAuthUrl] = useState('')
  const [redirect, setRedirect] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [starting, setStarting] = useState(false)
  const [pasted, setPasted] = useState('')
  const alive = useRef(true)
  const finished = useRef(false)
  const finish = (): void => {
    if (finished.current) return
    finished.current = true
    void onFinish().finally(onClose)
  }
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (!finished.current) void api('DELETE', base).catch(() => {})
    }
  }, [base])
  useEffect(() => {
    if (!authUrl) return
    const timer = window.setInterval(() => {
      void api<{ state: string; error: string; code?: ProblemCode }>('GET', base)
        .then((s) => {
          if (!alive.current) return
          if (s.state === 'done') finish()
          else if (s.state === 'error') setError({ code: s.code ?? 'tool_down', detail: s.error })
        })
        .catch(() => {})
    }, 1500)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUrl])
  const start = async (): Promise<void> => {
    setError(null)
    setStarting(true)
    // Opened synchronously so the browser's pop-up blocker lets it through; pointed at the service once we have the address.
    const w = window.open('', '_blank')
    try {
      const r = await api<{ authUrl: string; redirectUri: string }>('POST', base, {})
      setAuthUrl(r.authUrl)
      setRedirect(r.redirectUri)
      if (w) w.location.href = r.authUrl
    } catch (e) {
      w?.close()
      setError(e)
    } finally {
      setStarting(false)
    }
  }
  const submit = async (): Promise<void> => {
    setError(null)
    try {
      await api('POST', `${base}/code`, { pasted })
      finish()
    } catch (e) {
      setError(e)
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      {lede ? <p className="t2">{lede}</p> : null}
      {note ? <p className="t3 small">{note}</p> : null}
      {!authUrl ? (
        <Button kind="primary" disabled={starting} onClick={() => void start()}>
          {t('cn_signin_open')}
        </Button>
      ) : (
        <>
          <p>{t('cn_signin_wait')}</p>
          <p className="small" dir="ltr">
            <a href={authUrl} target="_blank" rel="noopener noreferrer">
              {t('cn_signin_link')}
            </a>
          </p>
          <Field label={t('cn_signin_paste')} hint={t('cn_signin_paste_hint', { u: redirect })}>
            <input type="text" autoComplete="off" spellCheck={false} dir="ltr" value={pasted} placeholder={redirect} onChange={(e) => setPasted(e.target.value)} />
          </Field>
          <Button disabled={!pasted.trim()} onClick={() => void submit()}>
            {t('cn_signin_submit')}
          </Button>
        </>
      )}
      <ErrorNote error={error} />
      {footnote ? <p className="t3 small">{footnote}</p> : null}
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
      </div>
    </Dialog>
  )
}
