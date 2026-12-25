import { ErrorNote } from './ErrorNote'
import { useState } from 'react'
import { api, ApiError } from '../api'
import { useResource } from '../hooks'
import { useT } from '../i18n'
import type { ProvidersState } from '../types'
import { Wordmark } from './Logo'
import { Picker } from './Picker'
import { OpenCodeStart } from './OpenCode'
import { AddProviderDialog, ChatGptAbout } from './Providers'
import { SignInDialog } from './SignIn'
import { Button, Dialog, Field, Icon } from './ui'

const BASE = '/api/manage/providers'
const NAMED = ['anthropic', 'openai', 'gemini', 'deepseek']
type Pick = { name: string; label: string; note: string }

/**
 * The first run: nothing can work before VARA has a model to think with, so that is the only question. Ollama is
 * offered as ready only when it answered on this computer.
 */
export function Setup({ state, set, onDone }: { state: ProvidersState; set: (s: ProvidersState) => void; onDone: () => void }) {
  const t = useT()
  const ollama = useResource<{ found: boolean; models: number }>('/api/manage/ollama')
  const [pick, setPick] = useState<Pick | null>(null)
  const [other, setOther] = useState(false)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [sign, setSign] = useState(false)
  const [oc, setOc] = useState(false)
  /** Its key works, and it has too many models to choose one for the person. */
  const [choose, setChoose] = useState<string | null>(null)
  const preset = (name: string): Pick | null => {
    const p = state.presets.find((x) => x.name === name)
    return p ? { name: p.name, label: p.label.replace(/ \(.*\)$/, ''), note: p.note } : null
  }

  /** Add the provider if it is new, store the key, read its list, choose a model, and ask it for one word: proof that it works. */
  const use = async (name: string, apiKey?: string, model?: string): Promise<void> => {
    setBusy(true)
    setError(null)
    const url = `${BASE}/${encodeURIComponent(name)}`
    try {
      let s = state
      // With a key the host proves it before it keeps anything (llm/prove.ts) and uses the model that answered.
      if (apiKey) {
        const body = { apiKey, check: true, use: true }
        s = s.providers.some((p) => p.name === name) ? await api<ProvidersState>('PUT', `${url}/key`, body) : await api<ProvidersState>('POST', BASE, { preset: name, ...body })
        if (s.proven?.note) return setError({ code: s.proven.note })
        set(s)
        return s.proven && !s.proven.model ? setChoose(name) : onDone()
      }
      if (!s.providers.some((p) => p.name === name)) s = await api<ProvidersState>('POST', BASE, { preset: name })
      s = await api<ProvidersState>('POST', `${url}/refresh`, {}).catch(() => s)
      s = await api<ProvidersState>('POST', `${BASE}/activate`, { name, ...(model ? { model } : {}) })
      s = await api<ProvidersState>('POST', `${url}/test`, { model: s.active.model })
      const m = s.providers.find((p) => p.name === name)?.models.find((x) => x.id === s.active.model)
      if (m?.status === 'fail') return setError({ code: m.problem ?? 'unknown', detail: m.statusDetail ?? '' })
      set(s)
      onDone()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const chosen = choose ? state.providers.find((p) => p.name === choose) : undefined
  const foreign = error instanceof ApiError && error.code === 'key_refused'
  const row = (title: React.ReactNode, help: string, action: React.ReactNode) => (
    <div className="setup-row">
      <div><b>{title}</b><div className="t3">{help}</div></div>
      <div className="cell-acts">{action}</div>
    </div>
  )
  return (
    <main className="setup">
      <div className="setup-in">
        <Wordmark height={14} />
        {chosen ? (
          <>
            <h1>{t('su_chooseTitle')}</h1>
            <p className="t2">{t('su_chooseBody', { p: chosen.label })}</p>
            <Field label={t('model')}>
              <Picker value="" options={chosen.models.filter((m) => m.chat !== false).map((m) => ({ value: m.id, label: m.id }))} onChange={(m) => void use(chosen.name, undefined, m)} label={t('model')} display={<span>{busy ? t('su_checking') : t('su_chooseOne')}</span>} />
            </Field>
            <ErrorNote error={error} provider={chosen.label} />
          </>
        ) : pick ? (
          <form onSubmit={(e) => (e.preventDefault(), key.trim() ? void use(pick.name, key.trim()) : undefined)}>
            <h1>{t('su_keyTitle', { p: pick.label })}</h1>
            <p className="t2">{t('su_keyBody', { p: pick.label })}</p>
            <Field label={t('p_keyLabel')} hint={<bdi dir="ltr">{pick.note}</bdi>}>
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" autoFocus placeholder={t('p_keyPlaceholder')} />
            </Field>
            {foreign ? (
              <div className="err" role="alert">
                <Icon name="alert" size={16} />
                <div className="err-body">
                  <strong>{t('p_refusedKey', { p: pick.label })}</strong>
                  <p>{t('p_refusedKeyHelp')}</p>
                  <div className="bar"><Button onClick={() => setOther(true)}>{t('p_asOwn')}</Button></div>
                </div>
              </div>
            ) : (
              <ErrorNote error={error} provider={pick.label}>
                {error instanceof ApiError && error.code === 'wrong_provider' ? <Button onClick={() => setOther(true)}>{t('p_asOwn')}</Button> : null}
              </ErrorNote>
            )}
            <div className="bar">
              <Button type="submit" kind="primary" disabled={!key.trim() || busy}>{busy ? t('su_checking') : t('su_use')}</Button>
              <Button kind="ghost" onClick={() => (setPick(null), setKey(''), setError(null))}>{t('back')}</Button>
            </div>
          </form>
        ) : (
          <>
            <h1>{t('su_title')}</h1>
            <p className="t2 setup-lede">{t('su_body')}</p>
            {ollama.data?.found
              ? row(<>Ollama <span className="ok">{t('su_found')}</span></>, t('su_ollama', { n: ollama.data.models }), <Button kind="primary" disabled={busy || !ollama.data.models} onClick={() => void use('ollama')}>{busy ? t('su_checking') : t('su_useThis')}</Button>)
              : null}
            {preset('chatgpt') ? row(t('si_plan'), t('si_planHelp'), <Button onClick={() => setSign(true)}>{t('si_chatgptGo')}</Button>) : null}
            {preset('opencode') ? row('OpenCode', t('oc_setup'), <Button onClick={() => setOc(true)}>{t('su_choose')}</Button>) : null}
            {preset('openrouter') ? row('OpenRouter', t('su_openrouter'), <Button onClick={() => setPick(preset('openrouter'))}>{t('mo_addKey')}</Button>) : null}
            {row(t('su_own'), t('su_ownHelp'), NAMED.map(preset).filter((p): p is Pick => !!p).map((p) => <Button key={p.name} small onClick={() => setPick(p)}>{p.label.replace('Google ', '')}</Button>))}
            {row(t('su_other'), t('su_otherHelp'), <Button onClick={() => setOther(true)}>{t('su_choose')}</Button>)}
            <ErrorNote error={error} />
            <p className="t3 setup-foot"><Icon name="key" size={14} />{t('su_foot')}</p>
          </>
        )}
      </div>
      {sign ? <SignInDialog title={t('si_chatgpt')} about={<ChatGptAbout />} action={t('si_chatgptGo')} body={{ what: 'chatgpt', use: true }} onDone={onDone} onClose={() => setSign(false)} /> : null}
      {oc ? <Dialog title="OpenCode" onClose={() => setOc(false)}><OpenCodeStart label={t('oc_use')} onAdded={onDone} /></Dialog> : null}
      {other ? <AddProviderDialog state={state} onClose={() => setOther(false)} initialKey={key} onAdded={(s, name) => (set(s), s.proven && !s.proven.model ? setChoose(name) : s.proven && !s.proven.note ? onDone() : void use(name))} /> : null}
    </main>
  )
}
