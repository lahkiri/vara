import { useEffect, useState } from 'react'
import { api, ApiError } from '../api'
import { useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import { formatTokens } from '../transcript'
import type { CostView, ModelRow, ProblemCode, PresetRow, ProviderRow, ProvidersState } from '../types'
import { Page, Part, Row, Rows, Seg, Toggle } from './rows'
import { describe, ErrorNote } from './ErrorNote'
import { useAct, useToast } from './toast'
import { Button, Dialog, Field, Icon, Menu, MenuItem, Switch, CopyButton } from './ui'
import { OpenCodeAccounts, OpenCodeStart } from './OpenCode'
import { CHATGPT_USAGE, SignInDialog } from './SignIn'
import { Picker, type PickerOption } from './Picker'

const BASE = '/api/manage/providers'

function ContextDialog({ provider, model, onClose, onSaved }: { provider: string; model: ModelRow; onClose: () => void; onSaved: (s: ProvidersState) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [win, setWin] = useState(String(model.contextTokens))
  const [out, setOut] = useState(model.maxOutputTokens ? String(model.maxOutputTokens) : '')
  const parse = (v: string): number | null | undefined => {
    const x = v.trim().toLowerCase().replace(/[,_\s]/g, '')
    if (!x) return null
    const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(x)
    if (!m) return undefined
    return Math.round(Number(m[1]) * (m[2] === 'm' ? 1_000_000 : m[2] === 'k' ? 1_000 : 1))
  }
  const [cost, setCost] = useState(model.price ? [String(model.price.input), String(model.price.output)] : ['', ''])
  const usd = cost.map((c) => Number(c.trim().replace(',', '.').replace(/^\$/, '')))
  const typed = cost.some((c) => c.trim())
  const badPrice = typed && (cost.some((c) => !c.trim()) || usd.some((n) => !Number.isFinite(n) || n < 0))
  const newPrice = model.price?.input !== usd[0] || model.price?.output !== usd[1]
  const w = parse(win)
  const o = parse(out)
  const save = async (reset = false): Promise<void> => {
    const body = reset ? { contextWindow: null, maxOutputTokens: null, price: null } : { contextWindow: w ?? null, maxOutputTokens: o ?? null, ...(!typed ? (model.price ? { price: null } : {}) : newPrice ? { price: { input: usd[0], output: usd[1] } } : {}) }
    const r = await act('ctx', () => api<ProvidersState>('POST', `${BASE}/${encodeURIComponent(provider)}/model`, { action: 'context', id: model.id, ...body }), t('saved'))
    if (r) (onSaved(r), onClose())
  }
  return (
    <Dialog title={<span className="mono" dir="ltr">{model.id}</span>} onClose={onClose}>
      <p className="t2">{t('p_contextHelp')}</p>
      <Field label={t('p_window')} hint={t('p_windowHint')}>
        <input value={win} onChange={(e) => setWin(e.target.value)} inputMode="numeric" dir="ltr" placeholder="128k" />
      </Field>
      <Field label={t('p_output')} hint={t('p_outputHint')}>
        <input value={out} onChange={(e) => setOut(e.target.value)} inputMode="numeric" dir="ltr" placeholder={t('p_auto')} />
      </Field>
      <div className="two">
        <Field label={t('p_priceIn')} hint={t('p_priceHint')}>
          <input value={cost[0]} onChange={(e) => setCost([e.target.value, cost[1]!])} inputMode="decimal" dir="ltr" placeholder="0.27" />
        </Field>
        <Field label={t('p_priceOut')}>
          <input value={cost[1]} onChange={(e) => setCost([cost[0]!, e.target.value])} inputMode="decimal" dir="ltr" placeholder="1.10" />
        </Field>
      </div>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={() => void save(true)} disabled={!!busy}>
          {t('p_resetAuto')}
        </Button>
        <Button kind="primary" onClick={() => void save()} disabled={!!busy || w === undefined || o === undefined || badPrice}>
          {t('save')}
        </Button>
      </div>
    </Dialog>
  )
}

/** What signing in with ChatGPT means here, in the words OpenAI asks programs to use. */
export function ChatGptAbout() {
  const t = useT()
  return <p className="t2">{t('si_chatgptAbout')} <a className="link" href={CHATGPT_USAGE} target="_blank" rel="noreferrer noopener">{t('si_usage')}</a></p>
}

export function AddProviderDialog({ state, initialKey, onClose, onAdded }: { state: ProvidersState; /** Typed already, for a service that turned out not to be its own: the form opens on a custom address. */ initialKey?: string; onClose: () => void; onAdded: (s: ProvidersState, name: string) => void }) {
  const t = useT()
  const [asking, setAsking] = useState(false)
  const [tab, setTab] = useState<'preset' | 'custom'>(initialKey ? 'custom' : 'preset')
  const [pick, setPick] = useState<PresetRow | null>(null)
  const [key, setKey] = useState(initialKey ?? '')
  const [name, setName] = useState('')
  const [type, setType] = useState<'openai' | 'anthropic'>('openai')
  const [url, setUrl] = useState('')
  const [keyless, setKeyless] = useState(false)
  /** The provider signs people in with OAuth instead of giving out keys. */
  const [oauth, setOauth] = useState(false)
  const [own, setOwn] = useState({ authorizeUrl: '', tokenUrl: '', clientId: '', clientSecret: '', scope: '' })
  const [signing, setSigning] = useState<Record<string, unknown> | null>(null)

  const [model, setModel] = useState('')
  const [error, setError] = useState<unknown>(null)
  const toast = useToast()

  // A name that is there already: this corrects that provider, so a first try with a wrong key is not a dead end.
  const again = tab === 'custom' ? state.providers.find((p) => p.name === name.trim().toLowerCase()) : undefined
  const about = tab === 'preset' ? pick?.label : name.trim() || undefined
  const code = error instanceof ApiError ? error.code : null
  const owner = error instanceof ApiError ? state.presets.find((p) => p.name === error.provider && !p.added) : undefined

  /** The host asks the provider first and keeps nothing that does not work (`check`); what works is used at once (`use`). */
  const submit = async (check = true, to: PresetRow | null = pick): Promise<void> => {
    setError(null)
    const preset = tab === 'preset' ? to : null
    const body = { ...(preset ? { preset: preset.name } : { custom: { name: name.trim().toLowerCase(), type, baseUrl: url.trim(), keyless } }), apiKey: key.trim(), ...(model.trim() ? { model: model.trim() } : {}), check, use: true }
    const added = preset ? preset.name : name.trim().toLowerCase()
    setAsking(true)
    try {
      const r = await api<ProvidersState>('POST', BASE, body)
      onAdded(r, added)
      const label = r.providers.find((p) => p.name === added)?.label ?? added
      const note = r.proven?.note
      if (note) toast(describe({ code: note }, t, label).title, 'err')
      else toast(r.proven?.model ? t('p_proven', { p: label, m: r.proven.model }) : t(again ? 'saved' : 'p_added'), 'ok')
      onClose()
    } catch (e) {
      setError(e)
    } finally {
      setAsking(false)
    }
  }
  /** The same key as a service of its own: only the address is left to fill in. */
  const asOwn = (): void => (setTab('custom'), setError(null))
  const needsKey = tab === 'preset' ? pick && !pick.keyless && pick.signIn !== 'chatgpt' : !keyless && !oauth
  const web = (u: string): boolean => /^https:\/\//i.test(u.trim())
  /** A sign-in ends with the provider in the list: what the page shows is read again. */
  const signedInTo = (added: string): void => void api<ProvidersState>('GET', BASE).then((r) => (onAdded(r, added), toast(t('p_added'), 'ok'), onClose()), setError)
  const ready = tab === 'preset' ? !!pick : name.trim() && /^https?:\/\//i.test(url.trim()) && (!oauth || (web(own.authorizeUrl) && web(own.tokenUrl) && own.clientId.trim()))
  if (signing) {
    const what = String(signing['what'])
    const added = what === 'own' ? name.trim().toLowerCase() : what
    return <SignInDialog title={what === 'chatgpt' ? t('si_chatgpt') : t('oc_signInTo', { p: about ?? added })} about={what === 'chatgpt' ? <ChatGptAbout /> : <p>{t(what === 'openrouter' ? 'si_openrouterAbout' : 'si_ownAbout')}</p>} action={what === 'chatgpt' ? t('si_chatgptGo') : t('si_begin')} body={signing} onDone={() => signedInTo(added)} onClose={() => setSigning(null)} />
  }
  return (
    <Dialog title={t('p_add')} onClose={onClose} wide>
      <Seg value={tab} label={t('p_add')} options={[{ value: 'preset', label: t('p_presets') }, { value: 'custom', label: t('p_custom') }]} onChange={(v) => (setTab(v), setError(null))} />
      {tab === 'preset' ? (
        <div className="g3">
          {state.presets.map((p) => (
            <button key={p.name} className={`pc${pick?.name === p.name ? ' on' : ''}`} disabled={p.added} onClick={() => (setPick(p), setError(null))} aria-pressed={pick?.name === p.name}>
              <b>{p.label}</b>
              <span className="t3">{p.added ? t('p_addedAlready') : p.note}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="two">
            <Field label={t('p_name')} hint="my-llm">
              <input value={name} onChange={(e) => setName(e.target.value)} dir="ltr" maxLength={32} />
            </Field>
            <Field label={t('p_protocol')}>
              <Picker value={type} options={[{ value: 'openai', label: 'OpenAI-compatible' }, { value: 'anthropic', label: 'Anthropic' }]} onChange={(v) => setType(v as typeof type)} label={t('p_protocol')} search={false} />
            </Field>
          </div>
          <Field label={t('p_baseUrl')}>
            <input value={url} onChange={(e) => setUrl(e.target.value)} dir="ltr" placeholder="https://api.example.com/v1" />
          </Field>
          <Switch checked={keyless} onChange={(v) => (setKeyless(v), v && setOauth(false))} label={t('p_keyless')} />
          <Switch checked={oauth} onChange={(v) => (setOauth(v), v && setKeyless(false))} label={t('si_ownOn')} />
          {oauth ? (
            <>
              <p className="t3">{t('si_ownHelp')} <code dir="ltr">http://127.0.0.1:17455/callback</code> <CopyButton text="http://127.0.0.1:17455/callback" /></p>
              <Field label={t('si_authorize')}><input value={own.authorizeUrl} onChange={(e) => setOwn({ ...own, authorizeUrl: e.target.value })} dir="ltr" placeholder="https://example.com/oauth/authorize" /></Field>
              <Field label={t('si_token')}><input value={own.tokenUrl} onChange={(e) => setOwn({ ...own, tokenUrl: e.target.value })} dir="ltr" placeholder="https://example.com/oauth/token" /></Field>
              <div className="two">
                <Field label={t('si_client')}><input value={own.clientId} onChange={(e) => setOwn({ ...own, clientId: e.target.value })} dir="ltr" autoComplete="off" /></Field>
                <Field label={t('si_secret')}><input type="password" value={own.clientSecret} onChange={(e) => setOwn({ ...own, clientSecret: e.target.value })} dir="ltr" autoComplete="off" /></Field>
              </div>
              <Field label={t('si_scope')}><input value={own.scope} onChange={(e) => setOwn({ ...own, scope: e.target.value })} dir="ltr" placeholder="models offline_access" /></Field>
            </>
          ) : null}
          {again ? <p className="t3" role="status">{t('p_again', { p: again.label })}</p> : null}
        </>
      )}
      {tab === 'preset' && pick?.name === 'opencode' ? <OpenCodeStart label={t('oc_use')} onAdded={() => signedInTo('opencode')} /> : null}
      {tab === 'preset' && pick?.signIn === 'chatgpt' ? <ChatGptAbout /> : null}
      {needsKey ? (
        <Field label={t('p_keyLabel')} hint={t('p_keyHint')}>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" placeholder={t('p_keyPlaceholder')} />
        </Field>
      ) : null}
      {tab === 'custom' ? (
        <Field label={t('p_modelOpt')} hint={t('p_modelHint')}>
          <input value={model} onChange={(e) => setModel(e.target.value)} dir="ltr" spellCheck={false} maxLength={200} />
        </Field>
      ) : null}
      {code === 'key_refused' && tab === 'preset' ? (
        <div className="err" role="alert">
          <Icon name="alert" size={16} />
          <div className="err-body">
            <strong>{t('p_refusedKey', { p: about ?? t('provider') })}</strong>
            <p>{t('p_refusedKeyHelp')}</p>
            <div className="bar"><Button onClick={asOwn}>{t('p_asOwn')}</Button></div>
          </div>
        </div>
      ) : (
        <ErrorNote error={error} {...(about ? { provider: about } : {})}>
          {code === 'wrong_provider' && owner ? <Button onClick={() => (setPick(owner), void submit(true, owner))}>{t('p_moveTo', { p: owner.label })}</Button> : null}
          {code && !['key_refused', 'wrong_provider', 'invalid'].includes(code) ? <Button onClick={() => void submit(false)}>{t('p_anyway')}</Button> : null}
        </ErrorNote>
      )}
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        {tab === 'preset' && pick?.name === 'opencode' ? null : tab === 'preset' && pick?.signIn === 'chatgpt' ? (
          <Button kind="primary" onClick={() => setSigning({ what: 'chatgpt', use: false })}>{t('si_chatgptGo')}</Button>
        ) : tab === 'custom' && oauth ? (
          <Button kind="primary" disabled={!ready} onClick={() => setSigning({ what: 'own', own: { name: name.trim().toLowerCase(), type, baseUrl: url.trim(), ...own } })}>{t('si_begin')}</Button>
        ) : (
          <>
            {tab === 'preset' && pick?.signIn === 'openrouter' ? <Button onClick={() => setSigning({ what: 'openrouter' })}>{t('si_instead')}</Button> : null}
            <Button kind="primary" onClick={() => void submit(!(needsKey && !key.trim()))} disabled={!ready || asking}>
              {asking ? t('p_checking') : t(needsKey && !key.trim() ? 'p_add' : 'p_check')}
            </Button>
          </>
        )}
      </div>
    </Dialog>
  )
}

/** Why a model does not work, in three words for a table; the exact text stays in the title. */
const SHORT: Partial<Record<ProblemCode, Key>> = { no_credit: 'mo_noCredit', key_refused: 'mo_badKey', model_gone: 'mo_gone', provider_busy: 'mo_busy' }
const errorWords = (m: ModelRow): Key => (m.problem && SHORT[m.problem]) || 'mo_error'

/** How the last test of a provider went: its best model speaks for it. */
function LastTest({ p }: { p: ProviderRow }) {
  const t = useT()
  const good = p.models.find((m) => m.status === 'ok')
  const bad = p.models.find((m) => m.status === 'fail')
  if (good) return <span className="state st-ok"><i className="dot" />{t('mo_works')}</span>
  if (bad) return <span className="bad" title={bad.statusDetail}>{t(errorWords(bad))}</span>
  return <span className="t3">{t('mo_untested')}</span>
}

function ProviderPart({ p, onState, onRemoved }: { p: ProviderRow; onState: (s: ProvidersState) => void; onRemoved: () => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const toast = useToast()
  const [newModel, setNewModel] = useState('')
  const [ctx, setCtx] = useState<ModelRow | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [filter, setFilter] = useState('')
  // Browsers put a saved address into this box, which hid every model. They leave a box alone that takes no typing yet.
  const [typing, setTyping] = useState(false)
  const shown = p.models.filter((m) => m.id.toLowerCase().includes(filter.trim().toLowerCase()))
  const url = `${BASE}/${encodeURIComponent(p.name)}`
  const send = (label: string, method: string, path: string, body?: unknown, ok?: string): Promise<boolean> =>
    act(label, () => api<ProvidersState>(method, `${url}${path}`, body), ok).then((r) => (r ? (onState(r), true) : false))
  const use = (id?: string): void => void act('activate', () => api<ProvidersState>('POST', `${BASE}/activate`, { name: p.name, ...(id ? { model: id } : {}) }), t('p_nowDefault', { model: id ?? p.label })).then((r) => r && onState(r))
  return (
    <>
    {p.name === 'opencode' ? <OpenCodeAccounts onChanged={() => void api<ProvidersState>('GET', BASE).then(onState, () => undefined)} /> : null}
    <Part title={t('mo_modelsOf', { p: p.label })} about={p.models.length ? undefined : t('p_noModels')}>
      {p.models.length > 6 ? <label className="find model-find"><Icon name="search" size={14} /><input type="search" name="model-filter" autoComplete="off" readOnly={!typing} onPointerDown={() => setTyping(true)} onFocus={() => setTyping(true)} value={filter} onChange={(e) => setFilter(e.target.value)} dir="ltr" placeholder={t('p_filter')} aria-label={t('p_filter')} /></label> : null}
      {p.models.length ? (
        <div className="table-wrap">
          <table className="tb c">
            <thead><tr><th>{t('model')}</th><th>{t('mo_reads')}</th><th>{t('p_thinking')}</th><th>{t('mo_price')}</th><th /></tr></thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id}>
                  <td>
                    <span className="cell-name">
                      <i className={`dot st-${m.status === 'ok' ? 'ok' : m.status === 'fail' ? 'bad' : 'idle'}`} title={m.status === 'ok' ? t('p_works') : m.status === 'fail' ? m.statusDetail : t('p_untested')} />
                      <bdi dir="ltr" className="m">{m.id}</bdi>
                    </span>
                    {m.chat === false ? <div className="t3 small">{t('mo_notChat')}</div> : null}
                    {m.status === 'fail' ? <div className="bad small" title={m.statusDetail}>{t(errorWords(m))}</div> : null}
                  </td>
                  <td><button className="link num" onClick={() => setCtx(m)} title={t('p_editContext')}>{formatTokens(m.contextTokens)}</button></td>
                  <td>{m.thinking ? <Picker value={m.thinking.level} options={m.thinking.levels.map((l) => ({ value: l, label: t(`think_${l}` as 'think_off') }))} onChange={(v) => void send('think', 'POST', '/model', { action: 'thinking', id: m.id, level: v }, t('saved'))} label={t('p_thinking')} title={m.thinking.note} search={false} /> : <span className="t3">{t('mo_noThink')}</span>}</td>
                  <td className="num">{(p.keyless && p.name !== 'opencode') || (m.price && !m.price.input && !m.price.output) ? <span className="t3">{t('mo_free')}</span> : <button className="link num" onClick={() => setCtx(m)} title={t('p_priceSet')}>{m.price ? t('mo_inOut', { a: `$${m.price.input.toFixed(2)}`, b: `$${m.price.output.toFixed(2)}` }) : t('p_priceSet')}</button>}</td>
                  <td>
                    {m.active ? <span className="t3">{t('mo_inUse')}</span> : (
                      <Menu label={`${t('more')}: ${m.id}`}>
                        {(close) => (
                          <>
                            <MenuItem icon="check" disabled={!!busy} onClick={() => (close(), use(m.id))}>{t('p_makeDefault')}</MenuItem>
                            <MenuItem disabled={!!busy} onClick={() => (close(), void send('test', 'POST', '/test', { model: m.id }))}>{t('p_test')}</MenuItem>
                            <MenuItem icon="trash" danger disabled={!!busy} onClick={() => (close(), void send('rmmodel', 'POST', '/model', { action: 'remove', id: m.id }))}>{t('remove')}</MenuItem>
                          </>
                        )}
                      </Menu>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length ? null : <p className="t3 pad">{t('p_noMatch', { q: filter })} <button className="link" onClick={() => setFilter('')}>{t('p_showAll')}</button></p>}
        </div>
      ) : null}
      <div className="bar">
        <Button onClick={() => void act('fetch', () => api<ProvidersState>('POST', `${url}/refresh`, {})).then((r) => r && (onState(r), toast(t('p_fetched', { n: r.found ?? 0 }))))} disabled={!!busy}>{busy === 'fetch' ? t('working') : t('p_fetch')}</Button>
        <Button onClick={() => void send('test', 'POST', '/test', {})} disabled={!!busy || !p.models.length}>{busy === 'test' ? t('p_testing') : t('p_testAll')}</Button>
        <form className="inline-add" onSubmit={(e) => {
          e.preventDefault()
          const id = newModel.trim()
          if (id) void send('addmodel', 'POST', '/model', { action: 'add', id }).then((ok) => ok && setNewModel(''))
        }}>
          <input className="m" value={newModel} onChange={(e) => setNewModel(e.target.value)} dir="ltr" placeholder={t('p_addModel')} aria-label={t('p_addModel')} />
          {newModel.trim() ? <Button type="submit" disabled={!!busy}>{t('add')}</Button> : null}
        </form>
        <span className="sp" />
        {p.name === 'chatgpt' && p.signedIn ? <a className="btn btn-ghost" href={CHATGPT_USAGE} target="_blank" rel="noreferrer noopener">{t('si_usage')}</a> : null}
        {p.key === 'vault' ? <Button kind="ghost" onClick={() => void send('rmkey', 'DELETE', '/key', undefined, t(p.signedIn ? 'si_out' : 'p_keyRemoved'))} disabled={!!busy}>{t(p.signedIn ? 'si_signOut' : 'p_removeKey')}</Button> : null}
        {p.active ? null : confirm ? (
          <>
            <Button kind="danger" onClick={() => void act('rm', () => api<ProvidersState>('DELETE', url)).then((r) => r && (onState(r), onRemoved()))}>{t('mo_removeSure', { p: p.label })}</Button>
            <Button kind="ghost" onClick={() => setConfirm(false)}>{t('cancel')}</Button>
          </>
        ) : <Button kind="danger" onClick={() => setConfirm(true)}>{t('p_removeProvider')}</Button>}
      </div>
      {ctx ? <ContextDialog provider={p.name} model={ctx} onClose={() => setCtx(null)} onSaved={onState} /> : null}
    </Part>
    </>
  )
}

/** Paste a key for a provider that has none, or replace the one it has. The value goes one way: into the vault. */
export function KeyDialog({ p, onClose, onSaved }: { p: ProviderRow; onClose: () => void; onSaved: (s: ProvidersState) => void }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState('')
  const [error, setError] = useState<unknown>(null)
  const toast = useToast()
  const save = async (check: boolean): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onSaved(await api<ProvidersState>('PUT', `${BASE}/${encodeURIComponent(p.name)}/key`, { apiKey: key.trim(), check }))
      toast(t('p_keySaved'), 'ok')
      onClose()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const code = error instanceof ApiError ? error.code : null
  return (
    <Dialog title={t('mo_keyFor', { p: p.label })} onClose={onClose}>
      <Field label={t('p_keyLabel')} hint={t('p_keyHint')}>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" placeholder={t('p_keyPlaceholder')} autoFocus />
      </Field>
      <ErrorNote error={error} provider={p.label}>
        {code && !['key_refused', 'wrong_provider'].includes(code) ? <Button onClick={() => void save(false)}>{t('p_anyway')}</Button> : null}
      </ErrorNote>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button kind="primary" disabled={!key.trim() || busy} onClick={() => void save(true)}>{busy ? t('p_checking') : t('p_saveKey')}</Button>
      </div>
    </Dialog>
  )
}

/** Settings → Models: which model does what, who provides them, and each provider's list. */
export function ModelsPage() {
  const t = useT()
  const { busy, act } = useAct()
  const res = useResource<ProvidersState>('/api/manage/providers')
  const cost = useResource<CostView>('/api/manage/cost')
  const [sel, setSel] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const toast = useToast()
  const [keying, setKeying] = useState<ProviderRow | null>(null)
  const [chatgpt, setChatgpt] = useState(false)
  const inUse = res.data ? `${res.data.active.name}\n${res.data.active.model}\n${res.data.providers.map((p) => `${p.name}:${p.key}:${p.models.length}`).join()}` : null
  // The other pages keep the list of models they were given: say that it changed, so a new chat starts with this one.
  useEffect(() => {
    if (inUse) window.dispatchEvent(new Event('vara:models-changed'))
  }, [inUse])
  const state = res.data
  if (!state) return <Page title={t('t_models')}><p className="t3">{res.error ?? t('loading')}</p></Page>
  const current = state.providers.find((p) => p.name === (sel ?? state.active.name)) ?? state.providers[0]
  const routing = cost.data?.routing
  const all: PickerOption[] = state.providers.filter((p) => p.key !== 'none').flatMap((p) => p.models.filter((m) => m.chat !== false).map((m) => ({ value: `${p.name}\n${m.id}`, label: m.id, group: p.label, ...(p.keyless ? { hint: t('mo_local') } : {}) })))
  /** The one new chats start with. The others stay in every chat's list of models. */
  const makeDefault = (p: ProviderRow): void => void act('activate', () => api<ProvidersState>('POST', `${BASE}/activate`, { name: p.name })).then((r) => r && (res.set(r), toast(t('p_madeDefault', { p: p.label, model: r.active.model }))))
  const patch = (body: unknown): void => void act('save', () => api<CostView>('PATCH', '/api/manage/cost', { routing: body })).then((r) => r && cost.set(r))
  const tier = (k: 'strong' | 'standard' | 'cheap') => {
    const set = routing?.tiers[k]
    const value = set ? `${set.provider ?? state.active.name}\n${set.model}` : ''
    return (
      <Picker
        value={value}
        options={[{ value: '', label: t('mo_same', { m: state.active.model || t('p_noneYet') }) }, ...all]}
        onChange={(v) => {
          const [provider, model] = v.split('\n')
          patch({ tiers: { [k]: v ? { model, provider } : null } })
        }}
        display={set ? <><bdi dir="ltr" className="m">{set.model}</bdi>{state.providers.find((p) => p.name === (set.provider ?? state.active.name))?.keyless ? <span className="t3"> {t('mo_local')}</span> : null}</> : <span className="t3"><bdi dir="ltr" className="m">{state.active.model}</bdi></span>}
        label={t(`mo_${k}` as Key)}
        search={all.length > 6}
      />
    )
  }
  return (
    <Page title={t('t_models')} about={t('mo_about')} action={<Button kind="primary" onClick={() => setAdding(true)}>{t('p_add')}</Button>}>
      {/* Nothing to divide up before there is a model. */}
      {state.active.model ? (
      <Part title={t('mo_which')} about={routing?.enabled === false ? t('mo_routeOff') : t(`mo_floor_${routing?.floor ?? 'standard'}` as Key)}>
        <Rows>
          <Toggle label={t('mo_route')} help={t('mo_routeHelp')} on={routing?.enabled ?? false} onChange={(v) => patch({ enabled: v })} disabled={!routing} />
          {routing?.enabled ? (
            <>
              <Row label={t('mo_strong')} help={t('mo_strongHelp')}>{tier('strong')}</Row>
              <Row label={t('mo_standard')} help={t('mo_standardHelp')}>{tier('standard')}</Row>
              <Row label={t('mo_cheap')} help={t('mo_cheapHelp')}>{tier('cheap')}</Row>
              <Row label={t('mo_floor')} help={t('mo_floorHelp')}><Seg value={routing.floor} label={t('mo_floor')} options={(['cheap', 'standard', 'strong'] as const).map((v) => ({ value: v, label: t(`mo_${v}` as Key) }))} onChange={(v) => patch({ floor: v })} /></Row>
              <Toggle label={t('mo_escalate')} help={t('mo_escalateHelp')} on={routing.escalateOnFailure} onChange={(v) => patch({ escalateOnFailure: v })} />
            </>
          ) : null}
        </Rows>
      </Part>
      ) : null}

      <Part title={t('mo_providers')}>
        <div className="table-wrap">
          <table className="tb choose">
            <thead><tr><th>{t('provider')}</th><th>{t('mo_key')}</th><th>{t('p_models')}</th><th>{t('mo_last')}</th><th /></tr></thead>
            <tbody>
              {state.providers.length ? null : <tr><td colSpan={5} className="t3">{t('p_noneAdded')}</td></tr>}
              {state.providers.map((p) => (
                <tr key={p.name} className={p.name === current?.name ? 'on' : ''}>
                  <td><button className="cell-open" onClick={() => setSel(p.name)} aria-current={p.name === current?.name ? 'true' : undefined}><span><b>{p.label}</b>{p.active ? <span className="t3"> {t('p_default')}</span> : null}</span><bdi dir="ltr" className="m t3">{/^https?:/.test(p.baseUrl) ? p.baseUrl.replace(/^https?:\/\//, '') : p.signedIn?.who ?? ''}</bdi></button></td>
                  <td>{p.key === 'not needed' ? <span className="t3">{t('mo_notNeeded')}</span> : p.signedIn ? <span title={p.signedIn.who}>{t('si_signedIn')}</span> : p.key === 'none' ? <span className="wait">{t(p.name === 'chatgpt' ? 'si_notIn' : 'mo_noKey')}</span> : <button className="link" onClick={() => setKeying(p)} title={t('p_replaceKey')}>{t(p.key === 'env' ? 'mo_env' : 'mo_stored')}</button>}</td>
                  <td className="num">{p.models.length || <span className="t3">0</span>}</td>
                  <td><LastTest p={p} /></td>
                  <td>{p.key === 'none' ? <Button small onClick={() => (p.name === 'chatgpt' ? setChatgpt(true) : setKeying(p))}>{t(p.name === 'chatgpt' ? 'si_signIn' : 'mo_addKey')}</Button> : <span className="cell-acts">{p.active || !p.models.length ? null : <Button small disabled={!!busy} onClick={() => makeDefault(p)}>{t('p_makeDefault')}</Button>}<button className="link" disabled={!!busy || !p.models.length} onClick={() => (setSel(p.name), void act('test', () => api<ProvidersState>('POST', `${BASE}/${encodeURIComponent(p.name)}/test`, {})).then((r) => r && res.set(r)))}>{t('mo_test')}</button></span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Part>
      {current ? <ProviderPart key={current.name} p={current} onState={res.set} onRemoved={() => (setSel(null), res.reload())} /> : null}
      {adding ? <AddProviderDialog state={state} onClose={() => setAdding(false)} onAdded={(s, name) => (res.set(s), setSel(name))} /> : null}
      {chatgpt ? <SignInDialog title={t('si_chatgpt')} about={<ChatGptAbout />} action={t('si_chatgptGo')} body={{ what: 'chatgpt' }} onDone={() => (setChatgpt(false), res.reload())} onClose={() => setChatgpt(false)} /> : null}
      {keying ? <KeyDialog p={keying} onClose={() => setKeying(null)} onSaved={res.set} /> : null}
    </Page>
  )
}
