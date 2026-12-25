import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { OpenCodeAccount, OpenCodeState, OpenCodeWay } from '../types'
import { ErrorNote } from './ErrorNote'
import { Picker } from './Picker'
import { Part } from './rows'
import { SignInDialog } from './SignIn'
import { useToast } from './toast'
import { Button, Dialog, Field, Icon } from './ui'

const URL = '/api/manage/opencode'

export function useOpenCode(): { state: OpenCodeState | null; error: unknown; run: (body: Record<string, unknown>) => Promise<boolean>; busy: boolean } {
  const [state, setState] = useState<OpenCodeState | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api<OpenCodeState>('GET', URL).then(setState, setError), [])
  useEffect(() => void load(), [load])
  const fetching = !!state?.fetching
  useEffect(() => {
    if (!fetching) return
    const timer = setInterval(() => void load(), 1_000)
    return () => clearInterval(timer)
  }, [fetching, load])
  const run = async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      setState(await api<OpenCodeState>('POST', URL, body))
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { state, error, run, busy }
}

/** Is OpenCode here? If not, get it. Then its models come into VARA with one press. */
export function OpenCodeStart({ onAdded, label }: { onAdded: () => void; label: string }) {
  const t = useT()
  const { state, error, run, busy } = useOpenCode()
  const f = state?.fetching
  const mb = (n: number): string => String(Math.round(n / 1e6))
  return (
    <div className="oc-start">
      <p className="t2">{t('oc_what')}</p>
      {!state ? null : f ? (
        <p className="t3" role="status">{f.total ? t('oc_fetching', { a: mb(f.done), b: mb(f.total) }) : t('oc_fetchStart')}</p>
      ) : state.found ? (
        <div className="bar"><Button kind="primary" disabled={busy} onClick={() => void run({ do: 'add', use: false }).then((ok) => ok && onAdded())}>{busy ? t('oc_reading') : label}</Button><span className="t3">{t('oc_found', { v: state.version ?? '' })}</span></div>
      ) : state.mb ? (
        <div className="bar"><Button kind="primary" disabled={busy} onClick={() => void run({ do: 'install' })}>{t('oc_install')}</Button><span className="t3">{t('oc_installHelp', { mb: state.mb })}</span></div>
      ) : <p className="wait">{t('oc_noPackage')}</p>}
      {state?.error ? <p className="bad" role="alert">{t('oc_notInstalled')} <bdi dir="ltr">{state.error}</bdi></p> : null}
      <ErrorNote error={error} />
    </div>
  )
}

/** The providers inside the person's OpenCode: what is connected, and connecting one more. */
export function OpenCodeAccounts({ onChanged }: { onChanged: () => void }) {
  const t = useT()
  const toast = useToast()
  const { state, error, run, busy } = useOpenCode()
  const [all, setAll] = useState<OpenCodeAccount[] | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => (setFailed(null), api<OpenCodeAccount[]>('GET', `${URL}/accounts`).then(setAll, setFailed)), [])
  const found = state?.found
  useEffect(() => {
    if (found) void load()
  }, [found, load])
  const changed = (): void => (void load(), onChanged())
  if (state && !state.found) return <Part title={t('oc_title')}><OpenCodeStart onAdded={changed} label={t('oc_use')} /></Part>
  const on = (all ?? []).filter((a) => a.connected)
  return (
    <Part title={t('oc_title')} about={t('oc_about')}>
      {failed ? <ErrorNote error={failed}><Button onClick={() => void load()}>{t('ab_again')}</Button></ErrorNote> : !all ? <p className="t3" role="status">{t('oc_reading')}</p> : (
        <div className="table-wrap">
          <table className="tb c">
            <tbody>
              {on.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.name}</b>{a.id === 'opencode' ? <div className="t3 small">{t('oc_free')}</div> : null}</td>
                  <td className="t3 num">{t('oc_models', { n: a.models })}</td>
                  <td>{a.id === 'opencode' ? null : <button className="link" disabled={busy} onClick={() => void run({ do: 'forget', provider: a.id }).then((ok) => ok && (toast(t('oc_gone', { p: a.name })), changed()))}>{t('oc_disconnect')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrorNote error={error} />
      <div className="bar">
        <Button onClick={() => setAdding(true)} disabled={!all}><Icon name="plus" size={14} /> {t('oc_connect')}</Button>
        {state?.version ? <span className="t3">OpenCode {state.version}</span> : null}
        {state?.own ? <button className="link" disabled={busy || !!state.fetching} onClick={() => void run({ do: 'install' })}>{state.fetching ? t('oc_fetchStart') : t('oc_newer')}</button> : null}
      </div>
      {adding && all ? <Connect all={all} onClose={() => setAdding(false)} onDone={(name) => (setAdding(false), toast(t('oc_connected', { p: name })), changed())} /> : null}
    </Part>
  )
}

const shownAsk = (a: OpenCodeWay['asks'][number], has: Record<string, string>): boolean => !a.when || (a.when.op === 'eq' ? has[a.when.key] === a.when.value : has[a.when.key] !== a.when.value)

function Connect({ all, onClose, onDone }: { all: OpenCodeAccount[]; onClose: () => void; onDone: (name: string) => void }) {
  const t = useT()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState(false)
  const [pick, setPick] = useState<OpenCodeAccount | null>(null)
  const [way, setWay] = useState<OpenCodeWay | null>(null)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [key, setKey] = useState('')
  const [signing, setSigning] = useState(false)
  const { run, busy, error } = useOpenCode()
  const signs = (a: OpenCodeAccount): boolean => a.ways.some((w) => w.type === 'oauth')
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    // Those that take a sign-in first: they are the ones a person comes here for.
    return all.filter((a) => !a.connected && (!only || signs(a)) && (!s || `${a.name} ${a.id}`.toLowerCase().includes(s))).sort((a, b) => Number(signs(b)) - Number(signs(a)) || a.name.localeCompare(b.name))
  }, [all, q, only])
  const choose = (a: OpenCodeAccount): void => (setPick(a), setWay(a.ways[0] ?? null), setInputs({}), setKey(''))
  const asks = (way?.asks ?? []).filter((a) => shownAsk(a, inputs))
  const ready = way && asks.every((a) => (inputs[a.key] ?? a.options?.[0]?.value ?? '').trim() || !a.options) && (way.type === 'oauth' || key.trim())
  const answers = (): Record<string, string> => Object.fromEntries(asks.map((a) => [a.key, (inputs[a.key] ?? a.options?.[0]?.value ?? '').trim()]).filter(([, v]) => v))
  if (pick && way && signing) {
    return <SignInDialog title={t('oc_signInTo', { p: pick.name })} about={<p>{t('oc_signInAbout', { way: way.label })}</p>} action={t('si_begin')} body={{ what: 'opencode', provider: pick.id, method: way.index, inputs: answers() }} onDone={() => onDone(pick.name)} onClose={() => setSigning(false)} />
  }
  return (
    <Dialog title={pick ? t('oc_connectTo', { p: pick.name }) : t('oc_connect')} onClose={onClose}>
      {!pick ? (
        <>
          <label className="find"><Icon name="search" size={14} /><input type="search" name="opencode-provider" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('oc_find')} aria-label={t('oc_find')} autoFocus /></label>
          <label className="check-row"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> <span>{t('oc_onlySign')}</span></label>
          <ul className="oc-list">
            {shown.slice(0, 80).map((a) => (
              <li key={a.id}><button onClick={() => choose(a)}><b>{a.name}</b><span className="t3">{signs(a) ? t('oc_canSign') : t('oc_byKey')}</span></button></li>
            ))}
          </ul>
          {shown.length > 80 ? <p className="t3">{t('oc_more', { n: shown.length - 80 })}</p> : !shown.length ? <p className="t3">{t('pk_none')}</p> : null}
        </>
      ) : (
        <>
          {pick.ways.length > 1 ? <Field label={t('oc_way')}><Picker value={String(way?.index)} options={pick.ways.map((w) => ({ value: String(w.index), label: w.label }))} onChange={(v) => (setWay(pick.ways.find((w) => String(w.index) === v) ?? null), setInputs({}))} label={t('oc_way')} search={false} /></Field> : null}
          {asks.map((a) => (
            <Field key={a.key} label={a.message}>
              {a.options ? <Picker value={inputs[a.key] ?? a.options[0]!.value} options={a.options.map((o) => ({ value: o.value, label: o.label, ...(o.hint ? { hint: o.hint } : {}) }))} onChange={(v) => setInputs({ ...inputs, [a.key]: v })} label={a.message} search={false} /> : <input value={inputs[a.key] ?? ''} onChange={(e) => setInputs({ ...inputs, [a.key]: e.target.value })} dir="ltr" placeholder={a.placeholder ?? ''} autoComplete="off" />}
            </Field>
          ))}
          {way?.type === 'api' ? <Field label={t('p_keyLabel')} hint={t('oc_keyHint')}><input type="password" value={key} onChange={(e) => setKey(e.target.value)} dir="ltr" autoComplete="off" spellCheck={false} placeholder={t('p_keyPlaceholder')} /></Field> : null}
          <ErrorNote error={error} />
        </>
      )}
      <div className="dialog-foot">
        <Button kind="ghost" onClick={pick ? () => setPick(null) : onClose}>{t(pick ? 'back' : 'cancel')}</Button>
        {pick && way ? (
          <Button kind="primary" disabled={!ready || busy} onClick={() => (way.type === 'oauth' ? setSigning(true) : void run({ do: 'key', provider: pick.id, key: key.trim(), inputs: answers() }).then((ok) => ok && onDone(pick.name)))}>{busy ? t('p_checking') : t(way.type === 'oauth' ? 'si_begin' : 'oc_connectNow')}</Button>
        ) : null}
      </div>
    </Dialog>
  )
}
