import { useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT } from '../i18n'
import type { ProvidersState } from '../types'
import { Wordmark } from './Logo'
import { AddProviderDialog, errorWords } from './Providers'
import { Button, Field, Icon } from './ui'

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
  const [error, setError] = useState<string | null>(null)
  const preset = (name: string): Pick | null => {
    const p = state.presets.find((x) => x.name === name)
    return p ? { name: p.name, label: p.label.replace(/ \(.*\)$/, ''), note: p.note } : null
  }

  /** Add the provider if it is new, store the key, read its list, choose a model, and ask it for one word: proof that it works. */
  const use = async (name: string, apiKey?: string): Promise<void> => {
    setBusy(true)
    setError(null)
    const url = `${BASE}/${encodeURIComponent(name)}`
    try {
      let s = state
      if (!s.providers.some((p) => p.name === name)) s = await api<ProvidersState>('POST', BASE, { preset: name, ...(apiKey ? { apiKey } : {}) })
      else if (apiKey) s = await api<ProvidersState>('PUT', `${url}/key`, { apiKey })
      s = await api<ProvidersState>('POST', `${url}/refresh`, {}).catch(() => s)
      s = await api<ProvidersState>('POST', `${BASE}/activate`, { name })
      s = await api<ProvidersState>('POST', `${url}/test`, { model: s.active.model })
      const m = s.providers.find((p) => p.name === name)?.models.find((x) => x.id === s.active.model)
      if (m?.status === 'fail') return setError(`${t(errorWords(m.statusDetail ?? ''))}. ${m.statusDetail ?? ''}`)
      set(s)
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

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
        {pick ? (
          <form onSubmit={(e) => (e.preventDefault(), key.trim() ? void use(pick.name, key.trim()) : undefined)}>
            <h1>{t('su_keyTitle', { p: pick.label })}</h1>
            <p className="t2">{t('su_keyBody', { p: pick.label })}</p>
            <Field label={t('p_keyLabel')} hint={<bdi dir="ltr">{pick.note}</bdi>}>
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" autoFocus placeholder={t('p_keyPlaceholder')} />
            </Field>
            {error ? <p className="bad" role="alert" dir="auto">{error}</p> : null}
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
            {preset('openrouter') ? row('OpenRouter', t('su_openrouter'), <Button onClick={() => setPick(preset('openrouter'))}>{t('mo_addKey')}</Button>) : null}
            {row(t('su_own'), t('su_ownHelp'), NAMED.map(preset).filter((p): p is Pick => !!p).map((p) => <Button key={p.name} small onClick={() => setPick(p)}>{p.label.replace('Google ', '')}</Button>))}
            {row(t('su_other'), t('su_otherHelp'), <Button onClick={() => setOther(true)}>{t('su_choose')}</Button>)}
            {error ? <p className="bad" role="alert" dir="auto">{error}</p> : null}
            <p className="t3 setup-foot"><Icon name="key" size={14} />{t('su_foot')}</p>
          </>
        )}
      </div>
      {other ? <AddProviderDialog state={state} onClose={() => setOther(false)} onAdded={(s, name) => (set(s), void use(name))} /> : null}
    </main>
  )
}
