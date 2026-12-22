import { ErrorNote } from './ErrorNote'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useT, type Key } from '../i18n'
import { Seg } from './rows'
import { Button, Icon } from './ui'

/** The page's width as a phone or a tablet has it; a computer takes all the room there is. */
const WIDTHS = { computer: 0, tablet: 820, phone: 390 } as const

interface PreviewInfo {
  state: 'starting' | 'running' | 'stopped' | 'failed'
  url?: string
  command: string
  error?: string
}
interface PreviewState {
  preview: PreviewInfo | null
  logs: string
}

/**
 * The running app, inside the session. The page is served by VARA's own loopback proxy on a separate
 * port (a separate origin), and framed with a sandbox: scripts, forms and popups work, but it cannot
 * navigate this page away, and it never sees VARA's token. Owner only; guests never get a preview.
 */

/** The running page answers only on the computer that runs VARA: a browser elsewhere would show an empty frame. */
export const onThisMachine = (host: string): boolean => /^(localhost|127(\.\d+){3}|\[?::1\]?)$/.test(host)

export function Preview({ sessionId }: { sessionId: string }) {
  const t = useT()
  const [state, setState] = useState<PreviewState>({ preview: null, logs: '' })
  const [command, setCommand] = useState('npm run dev')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [anyway, setAnyway] = useState(false)
  const [showLogs, setShowLogs] = useState(false)
  const [nonce, setNonce] = useState(0)
  const [size, setSize] = useState<keyof typeof WIDTHS>('computer')
  const alive = useRef(true)

  const load = (): void => {
    api<PreviewState>('GET', `/api/sessions/${encodeURIComponent(sessionId)}/preview`)
      .then((s) => alive.current && setState(s))
      .catch(() => undefined)
  }
  useEffect(() => {
    alive.current = true
    load()
    const id = setInterval(load, 2500)
    return () => {
      alive.current = false
      clearInterval(id)
    }
  }, [sessionId])

  const start = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setState(await api<PreviewState>('POST', `/api/sessions/${encodeURIComponent(sessionId)}/preview`, { command }))
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const stop = async (): Promise<void> => {
    setBusy(true)
    try {
      await api('DELETE', `/api/sessions/${encodeURIComponent(sessionId)}/preview`)
      setState({ preview: null, logs: '' })
    } finally {
      setBusy(false)
    }
  }

  const p = state.preview
  const running = p?.state === 'running' && p.url
  const page = WIDTHS[size]
  const here = anyway || onThisMachine(window.location.hostname)
  return (
    <section className="preview">
      {running ? (
        <>
          <div className="brw">
            <div className="brw-bar">
              <button className="icon-btn" onClick={() => setNonce((n) => n + 1)} aria-label={t('pv_reload')} title={t('pv_reload')}><Icon name="reload" /></button>
              <span className="find"><bdi dir="ltr" className="m clip">{p.url!.replace(/^https?:\/\//, '')}</bdi></span>
              {here ? <Seg value={size} options={(['computer', 'tablet', 'phone'] as const).map((x) => ({ value: x, label: t(`pv_${x}` as Key) }))} onChange={setSize} label={t('pv_size')} /> : null}
            </div>
            <div className="brw-page">
              {here ? <iframe
                key={nonce}
                src={p.url}
                title={t('pv_title')}
                style={page ? { width: page } : undefined}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
                referrerPolicy="no-referrer"
              /> : (
                <div className="preview-start">
                  <h1>{t('pv_elsewhere')}</h1>
                  <p className="t2">{t('pv_elsewhereHelp')}</p>
                  <Button onClick={() => setAnyway(true)}>{t('pv_anyway')}</Button>
                </div>
              )}
            </div>
          </div>
          <div className="preview-foot">
            <span className="state st-run"><i className="dot" /><bdi dir="ltr" className="m clip t2">{p.command}</bdi></span>
            <span className="sp" />
            <button className="link" onClick={() => setShowLogs((v) => !v)}>{showLogs ? t('pv_hideLogs') : t('pv_logs')}</button>
            {here ? <a className="btn btn-ghost" href={p.url} target="_blank" rel="noreferrer noopener">{t('pv_open')}</a> : null}
            <Button disabled={busy} onClick={() => void stop()}>{t('pv_stop')}</Button>
          </div>
        </>
      ) : (
        <div className="preview-start">
          <h1>{t('pv_title')}</h1>
          <p className="t2">{p?.state === 'starting' ? t('pv_starting') : t('pv_hint')}</p>
          <input className="m" value={command} onChange={(e) => setCommand(e.target.value)} dir="ltr" aria-label={t('pv_command')} spellCheck={false} onKeyDown={(e) => e.key === 'Enter' && !busy && void start()} />
          <Button kind="primary" disabled={busy || !command.trim() || p?.state === 'starting'} onClick={() => void start()}>
            {busy || p?.state === 'starting' ? t('pv_starting') : t('pv_start')}
          </Button>
          {p?.state === 'failed' || p?.state === 'stopped' ? <p className="bad">{p.error ?? t('pv_stopped')}</p> : null}
          {p ? <button className="link" onClick={() => setShowLogs((v) => !v)}>{showLogs ? t('pv_hideLogs') : t('pv_logs')}</button> : null}
        </div>
      )}
      <ErrorNote error={error} />
      {p && showLogs ? <pre className="preview-logs" dir="ltr">{state.logs || '…'}</pre> : null}
    </section>
  )
}
