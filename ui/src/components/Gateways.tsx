import { useContext, useEffect, useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { LangContext, useT } from '../i18n'
import { Page } from './rows'
import { useAct } from './toast'
import { Button, CopyButton, Field, Switch } from './ui'

interface L {
  en: string
  ar: string
}

export interface GatewayRow {
  id: string
  name: string
  intro: L
  steps: L[]
  fields: Array<{ name: string; label: L; help: L; stored: boolean }>
  enabled: boolean
  running: boolean
  paired: boolean
  pairing?: { code: string; expiresAt: number }
  bot?: string
}
export interface GatewayState {
  providers: GatewayRow[]
}

const BASE = '/api/manage/gateways'

/** One messaging app: a line when it is set up or untouched, and one step at a time in between. */
function Messenger({ g, now, onState }: { g: GatewayRow; now: number; onState: (s: GatewayState) => void }) {
  const t = useT()
  const { lang } = useContext(LangContext)
  const { busy, act } = useAct()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [remove, setRemove] = useState(false)
  const token = g.fields.every((f) => f.stored)
  const done = token && g.paired
  const step = !token ? 1 : !g.paired ? 2 : 3
  const left = g.pairing ? Math.max(0, Math.round((g.pairing.expiresAt - now) / 1000)) : 0
  const started = open || (token && !g.paired)
  const ready = g.fields.every((f) => f.stored || values[f.name]?.trim()) && Object.values(values).some((v) => v.trim())
  const reload = (): Promise<void> => api<GatewayState>('GET', BASE).then(onState)
  const post = (path: string, ok?: string): void => void act(path, () => api('POST', `${BASE}/${g.id}/${path}`, {}), ok).then(reload)
  const tokenForm = (
    <form className="app-step" onSubmit={(e) => {
      e.preventDefault()
      if (ready) void act('secrets', () => api<GatewayState>('POST', `${BASE}/${g.id}/secrets`, { secrets: values }), t('gw_saved')).then((s) => s && (setValues({}), onState(s)))
    }}>
      <ol className="t2" dir="auto">{g.steps.map((s) => <li key={s.en}>{s[lang]}</li>)}</ol>
      {g.fields.map((f) => (
        <Field key={f.name} label={f.label[lang]} hint={f.stored ? t('cn_stored') : f.help[lang]}>
          <input type="password" autoComplete="off" spellCheck={false} dir="ltr" value={values[f.name] ?? ''} placeholder={f.stored ? t('p_replaceKey') : ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
        </Field>
      ))}
      <div className="bar"><Button type="submit" kind="primary" disabled={!ready || !!busy}>{t('gw_saveToken')}</Button><Button kind="ghost" onClick={() => setOpen(false)}>{t('cancel')}</Button></div>
    </form>
  )
  return (
    <section className="card app-card" aria-label={g.name}>
      <header className="hd">
        <div>
          <b>{g.name}</b>
          <p className="t3">{done ? <>{g.bot ? <bdi dir="ltr">{g.bot}</bdi> : null}{g.bot ? t('comma') : null}{t('gw_isPaired')}</> : started ? t(`gw_at${step}` as 'gw_at1') : t('gw_notSet')}</p>
        </div>
        {done ? (
          <>
            <span className={`state st-${g.running ? 'ok' : 'idle'}`}><i className="dot" />{t(g.running ? 'gw_running' : 'gw_stopped')}</span>
            <Switch checked={g.enabled} disabled={!!busy} label={<span className="sr-only">{t('gw_enable', { n: g.name })}</span>} onChange={(v) => void act('enable', () => api<GatewayState>('POST', `${BASE}/${g.id}/enable`, { enabled: v })).then((s) => s && onState(s))} />
          </>
        ) : started ? (step === 2 && left > 0 ? <span className="t3 num">{t('gw_expires', { n: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })}</span> : null) : <Button onClick={() => setOpen(true)}>{t('gw_setUp')}</Button>}
      </header>
      {started && step === 1 ? tokenForm : null}
      {started && step === 2 ? (
        <div className="app-code">
          {left > 0 ? (
            <>
              <code dir="ltr">pair {g.pairing!.code}</code>
              <CopyButton text={`pair ${g.pairing!.code}`} />
              <span className="sp" />
              <span className="state st-run t3"><i className="dot" />{t('gw_waiting')}</span>
            </>
          ) : <Button kind="primary" disabled={!!busy} onClick={() => post('pair')}>{t('gw_makeCode')}</Button>}
        </div>
      ) : null}
      {done && open ? tokenForm : null}
      {token ? (
        <div className="app-more">
          {remove ? (
            <>
              <span className="t2">{t('gw_removeAsk', { n: g.name })}</span>
              <Button small kind="danger" disabled={!!busy} onClick={() => void act('forget', () => api<GatewayState>('DELETE', `${BASE}/${g.id}`), t('gw_removed')).then((s) => (setRemove(false), s && onState(s)))}>{t('gw_removeYes')}</Button>
              <Button small kind="ghost" onClick={() => setRemove(false)}>{t('cancel')}</Button>
            </>
          ) : (
            <>
              {g.paired ? <button className="link" disabled={!!busy} onClick={() => post('unpair', t('gw_unpaired'))}>{t('gw_unpair')}</button> : null}
              {open ? null : <button className="link" onClick={() => setOpen(true)}>{t('gw_newToken')}</button>}
              <button className="link" onClick={() => setRemove(true)}>{t('gw_remove')}</button>
            </>
          )}
        </div>
      ) : null}
    </section>
  )
}

/** Settings → Messaging apps: every platform VARA can be reached from; the person sets up the ones they use. */
export function MessagingPage() {
  const t = useT()
  const res = useResource<GatewayState>(BASE)
  const [now, setNow] = useState(() => Date.now())
  const pairing = res.data?.providers.some((g) => g.pairing && g.pairing.expiresAt > now) ?? false
  useEffect(() => {
    if (!pairing) return
    const clock = setInterval(() => setNow(Date.now()), 1000)
    // The other end answers from the messaging app: look for it while a code is waiting.
    const poll = setInterval(res.reload, 3000)
    return () => (clearInterval(clock), clearInterval(poll))
  }, [pairing, res.reload])
  return (
    <Page title={t('t_messaging')} about={t('gw_about')}>
      <div className="cards">
        {res.data ? res.data.providers.map((g) => <Messenger key={g.id} g={g} now={now} onState={(s) => (setNow(Date.now()), res.set(s))} />) : <p className="t3">{res.error ?? t('loading')}</p>}
      </div>
      <p className="t3 note-line">{t('gw_note')}</p>
    </Page>
  )
}
