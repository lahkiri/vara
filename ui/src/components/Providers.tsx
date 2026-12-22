import { useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import { formatTokens } from '../transcript'
import type { CostView, ModelRow, ProblemCode, PresetRow, ProviderRow, ProvidersState } from '../types'
import { Page, Part, Row, Rows, Seg, Toggle } from './rows'
import { useAct, useToast } from './toast'
import { Button, Dialog, Field, Icon, Menu, MenuItem, Switch } from './ui'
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
  const w = parse(win)
  const o = parse(out)
  const save = async (reset = false): Promise<void> => {
    const body = reset ? { contextWindow: null, maxOutputTokens: null } : { contextWindow: w ?? null, maxOutputTokens: o ?? null }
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
      <div className="dialog-foot">
        <Button kind="ghost" onClick={() => void save(true)} disabled={!!busy}>
          {t('p_resetAuto')}
        </Button>
        <Button kind="primary" onClick={() => void save()} disabled={!!busy || w === undefined || o === undefined}>
          {t('save')}
        </Button>
      </div>
    </Dialog>
  )
}

export function AddProviderDialog({ state, onClose, onAdded }: { state: ProvidersState; onClose: () => void; onAdded: (s: ProvidersState, name: string) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [tab, setTab] = useState<'preset' | 'custom'>('preset')
  const [pick, setPick] = useState<PresetRow | null>(null)
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState<'openai' | 'anthropic'>('openai')
  const [url, setUrl] = useState('')
  const [keyless, setKeyless] = useState(false)

  // A name that is there already: this corrects that provider, so a first try with a wrong key is not a dead end.
  const again = tab === 'custom' ? state.providers.find((p) => p.name === name.trim().toLowerCase()) : undefined

  const submit = async (): Promise<void> => {
    const body = tab === 'preset' && pick ? { preset: pick.name, apiKey: key } : { custom: { name: name.trim().toLowerCase(), type, baseUrl: url.trim(), keyless }, apiKey: key }
    const added = tab === 'preset' && pick ? pick.name : name.trim().toLowerCase()
    const r = await act('add', () => api<ProvidersState>('POST', BASE, body), t(again ? 'saved' : 'p_added'))
    if (!r) return
    onAdded(r, added)
    // Fetch the real model list right away: that is what the user wants next, and it proves the key.
    if (key || (tab === 'preset' ? pick?.keyless : keyless)) {
      const f = await act('fetch', () => api<ProvidersState>('POST', `${BASE}/${encodeURIComponent(added)}/refresh`, {}))
      if (f) onAdded(f, added)
    }
    onClose()
  }
  const needsKey = tab === 'preset' ? pick && !pick.keyless : !keyless
  const ready = tab === 'preset' ? !!pick : name.trim() && /^https?:\/\//i.test(url.trim())
  return (
    <Dialog title={t('p_add')} onClose={onClose} wide>
      <Seg value={tab} label={t('p_add')} options={[{ value: 'preset', label: t('p_presets') }, { value: 'custom', label: t('p_custom') }]} onChange={setTab} />
      {tab === 'preset' ? (
        <div className="g3">
          {state.presets.map((p) => (
            <button key={p.name} className={`pc${pick?.name === p.name ? ' on' : ''}`} disabled={p.added} onClick={() => setPick(p)} aria-pressed={pick?.name === p.name}>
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
          <Switch checked={keyless} onChange={setKeyless} label={t('p_keyless')} />
          {again ? <p className="t3" role="status">{t('p_again', { p: again.label })}</p> : null}
        </>
      )}
      {needsKey ? (
        <Field label={t('p_keyLabel')} hint={t('p_keyHint')}>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" placeholder={t('p_keyPlaceholder')} />
        </Field>
      ) : null}
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button kind="primary" onClick={() => void submit()} disabled={!ready || !!busy}>
          {busy ? t('working') : t(again ? 'save' : 'p_add')}
        </Button>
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
  const shown = p.models.filter((m) => m.id.toLowerCase().includes(filter.trim().toLowerCase()))
  const url = `${BASE}/${encodeURIComponent(p.name)}`
  const send = (label: string, method: string, path: string, body?: unknown, ok?: string): Promise<boolean> =>
    act(label, () => api<ProvidersState>(method, `${url}${path}`, body), ok).then((r) => (r ? (onState(r), true) : false))
  const use = (id?: string): void => void act('activate', () => api<ProvidersState>('POST', `${BASE}/activate`, { name: p.name, ...(id ? { model: id } : {}) }), t('p_nowDefault', { model: id ?? p.label })).then((r) => r && onState(r))
  return (
    <Part title={t('mo_modelsOf', { p: p.label })} about={p.models.length ? undefined : t('p_noModels')}>
      {p.models.length > 6 ? <label className="find model-find"><Icon name="search" size={14} /><input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} dir="ltr" placeholder={t('p_filter')} aria-label={t('p_filter')} /></label> : null}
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
                    {m.status === 'fail' ? <div className="bad small" title={m.statusDetail}>{t(errorWords(m))}</div> : null}
                  </td>
                  <td><button className="link num" onClick={() => setCtx(m)} title={t('p_editContext')}>{formatTokens(m.contextTokens)}</button></td>
                  <td>{m.thinking ? <Picker value={m.thinking.level} options={m.thinking.levels.map((l) => ({ value: l, label: t(`think_${l}` as 'think_off') }))} onChange={(v) => void send('think', 'POST', '/model', { action: 'thinking', id: m.id, level: v }, t('saved'))} label={t('p_thinking')} title={m.thinking.note} search={false} /> : <span className="t3">{t('mo_noThink')}</span>}</td>
                  <td className="num">{p.keyless ? <span className="t3">{t('mo_free')}</span> : m.price ? t('mo_inOut', { a: `$${m.price.input.toFixed(2)}`, b: `$${m.price.output.toFixed(2)}` }) : <span className="t3">{t('unknown')}</span>}</td>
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
          {shown.length ? null : <p className="t3 pad">{t('sb_noMatch', { q: filter })}</p>}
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
        {p.key === 'vault' ? <Button kind="ghost" onClick={() => void send('rmkey', 'DELETE', '/key', undefined, t('p_keyRemoved'))} disabled={!!busy}>{t('p_removeKey')}</Button> : null}
        {p.active ? null : confirm ? (
          <>
            <Button kind="danger" onClick={() => void act('rm', () => api<ProvidersState>('DELETE', url)).then((r) => r && (onState(r), onRemoved()))}>{t('mo_removeSure', { p: p.label })}</Button>
            <Button kind="ghost" onClick={() => setConfirm(false)}>{t('cancel')}</Button>
          </>
        ) : <Button kind="danger" onClick={() => setConfirm(true)}>{t('p_removeProvider')}</Button>}
      </div>
      {ctx ? <ContextDialog provider={p.name} model={ctx} onClose={() => setCtx(null)} onSaved={onState} /> : null}
    </Part>
  )
}

/** Paste a key for a provider that has none, or replace the one it has. The value goes one way: into the vault. */
export function KeyDialog({ p, onClose, onSaved }: { p: ProviderRow; onClose: () => void; onSaved: (s: ProvidersState) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [key, setKey] = useState('')
  return (
    <Dialog title={t('mo_keyFor', { p: p.label })} onClose={onClose}>
      <Field label={t('p_keyLabel')} hint={t('p_keyHint')}>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" placeholder={t('p_keyPlaceholder')} autoFocus />
      </Field>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button kind="primary" disabled={!key.trim() || !!busy} onClick={() => void act('key', () => api<ProvidersState>('PUT', `${BASE}/${encodeURIComponent(p.name)}/key`, { apiKey: key.trim() }), t('p_keySaved')).then((r) => r && (onSaved(r), onClose()))}>{t('p_saveKey')}</Button>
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
  const [keying, setKeying] = useState<ProviderRow | null>(null)
  const state = res.data
  if (!state) return <Page title={t('t_models')}><p className="t3">{res.error ?? t('loading')}</p></Page>
  const current = state.providers.find((p) => p.name === (sel ?? state.active.name)) ?? state.providers[0]
  const routing = cost.data?.routing
  const all: PickerOption[] = state.providers.filter((p) => p.key !== 'none').flatMap((p) => p.models.map((m) => ({ value: `${p.name}\n${m.id}`, label: m.id, group: p.label, ...(p.keyless ? { hint: t('mo_local') } : {}) })))
  const patch = (body: unknown): void => void act('save', () => api<CostView>('PATCH', '/api/manage/cost', { routing: body })).then((r) => r && cost.set(r))
  const tier = (k: 'strong' | 'standard' | 'cheap') => {
    const set = routing?.tiers[k]
    const value = set ? `${set.provider ?? state.active.name}\n${set.model}` : ''
    return (
      <Picker
        value={value}
        options={[{ value: '', label: t('mo_same', { m: state.active.model }) }, ...all]}
        onChange={(v) => {
          const [provider, model] = v.split('\n')
          patch({ tiers: { [k]: v ? { model, ...(provider !== state.active.name ? { provider } : {}) } : null } })
        }}
        display={set ? <><bdi dir="ltr" className="m">{set.model}</bdi>{state.providers.find((p) => p.name === (set.provider ?? state.active.name))?.keyless ? <span className="t3"> {t('mo_local')}</span> : null}</> : <span className="t3"><bdi dir="ltr" className="m">{state.active.model}</bdi></span>}
        label={t(`mo_${k}` as Key)}
        search={all.length > 6}
      />
    )
  }
  return (
    <Page title={t('t_models')} about={t('mo_about')} action={<Button kind="primary" onClick={() => setAdding(true)}>{t('p_add')}</Button>}>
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

      <Part title={t('mo_providers')}>
        <div className="table-wrap">
          <table className="tb choose">
            <thead><tr><th>{t('provider')}</th><th>{t('mo_key')}</th><th>{t('p_models')}</th><th>{t('mo_last')}</th><th /></tr></thead>
            <tbody>
              {state.providers.map((p) => (
                <tr key={p.name} className={p.name === current?.name ? 'on' : ''}>
                  <td><button className="cell-open" onClick={() => setSel(p.name)} aria-current={p.name === current?.name ? 'true' : undefined}><span><b>{p.label}</b>{p.active ? <span className="t3"> {t('p_default')}</span> : null}</span><bdi dir="ltr" className="m t3">{p.baseUrl.replace(/^https?:\/\//, '')}</bdi></button></td>
                  <td>{p.key === 'not needed' ? <span className="t3">{t('mo_notNeeded')}</span> : p.key === 'none' ? <span className="wait">{t('mo_noKey')}</span> : <button className="link" onClick={() => setKeying(p)} title={t('p_replaceKey')}>{t(p.key === 'env' ? 'mo_env' : 'mo_stored')}</button>}</td>
                  <td className="num">{p.models.length || <span className="t3">0</span>}</td>
                  <td><LastTest p={p} /></td>
                  <td>{p.key === 'none' ? <Button small onClick={() => setKeying(p)}>{t('mo_addKey')}</Button> : <button className="link" disabled={!!busy || !p.models.length} onClick={() => (setSel(p.name), void act('test', () => api<ProvidersState>('POST', `${BASE}/${encodeURIComponent(p.name)}/test`, {})).then((r) => r && res.set(r)))}>{t('mo_test')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Part>
      {current ? <ProviderPart key={current.name} p={current} onState={res.set} onRemoved={() => (setSel(null), res.reload())} /> : null}
      {adding ? <AddProviderDialog state={state} onClose={() => setAdding(false)} onAdded={(s, name) => (res.set(s), setSel(name))} /> : null}
      {keying ? <KeyDialog p={keying} onClose={() => setKeying(null)} onSaved={res.set} /> : null}
    </Page>
  )
}
