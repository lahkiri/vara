import { useEffect, useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT } from '../i18n'
import type { MemoryFile, MemoryState } from '../types'
import { useAct } from './toast'
import { Button, Field, Switch } from './ui'
import { Picker } from './Picker'

const BASE = '/api/manage/memory'

/** One file of notes as one editable textarea (one note per line); saved whole, validated by the host. */
function Notes({ scope, file, set, url = BASE, heading = 'h3' }: { scope: 'user' | 'project' | 'session'; file: MemoryFile; set: (s: MemoryState) => void; url?: string; heading?: 'h3' | null }) {
  const t = useT()
  const { busy, act } = useAct()
  const original = file.notes.join('\n')
  const [text, setText] = useState(original)
  useEffect(() => setText(original), [original])
  const dirty = text !== original
  const title = scope === 'user' ? t('mem_user') : scope === 'session' ? t('mem_session') : t('mem_project')
  const H = heading
  return (
    <section>
      {H ? <H className="sec">{title}</H> : null}
      <p className="muted mono" dir="ltr">{file.file}</p>
      <textarea className="code-edit" dir="auto" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={7} aria-label={title} placeholder={t('mem_placeholder')} />
      <div className="dialog-foot">
        <Button
          kind="primary"
          disabled={!dirty || !!busy}
          onClick={() =>
            void act('save', () => api<MemoryState>('PUT', url, { scope, notes: text.split('\n').map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean) }), t('saved')).then((r) => r && set(r))
          }
        >
          {t('save')}
        </Button>
      </div>
    </section>
  )
}

/**
 * The chat's side panel (Tools): this chat's own notes, which the agent reads at the start of every turn here and
 * nowhere else, and not while it is shared. Owner only (the host refuses anyone else). Says so plainly when memory is off.
 */
export function ChatMemory({ sessionId }: { sessionId: string }) {
  const url = `${BASE}/${encodeURIComponent(sessionId)}`
  const res = useResource<MemoryState>(url)
  return res.data ? <ChatMemoryView state={res.data} set={res.set} url={url} /> : null
}

export function ChatMemoryView({ state, set, url }: { state: MemoryState; set: (s: MemoryState) => void; url: string }) {
  const t = useT()
  if (!state.session) return null
  return (
    <section className="chat-memory">
      <h3>{t('mem_chatTitle')}</h3>
      <p className="muted">{state.enabled ? t('mem_chatHelp') : t('mem_chatOff')}</p>
      {state.enabled ? <Notes scope="session" file={state.session} set={set} url={url} heading={null} /> : null}
    </section>
  )
}

/** Settings → Memory: the notes that survive between sessions, exactly as they are on disk. */
export function MemoryPanel({ state, set }: { state: MemoryState | null; set: (s: MemoryState) => void }) {
  const t = useT()
  const { act } = useAct()
  if (!state) return <p className="muted pad">{t('loading')}</p>
  const patch = (body: Record<string, unknown>) => void act('save', () => api<MemoryState>('PUT', BASE, body)).then((r) => r && set(r))
  return (
    <div>
      <p className="lede">{t('mem_sub', { tokens: state.maxTokens })}</p>
      <ul className="rows">
        <li className="rowitem">
          <div className="rowitem-main">
            <strong>{t('mem_enable')}</strong>
            <span className="muted">{t('mem_enableHelp')}</span>
          </div>
          <Switch checked={state.enabled} onChange={(v) => patch({ enabled: v })} label={<span className="sr-only">{t('mem_enable')}</span>} />
        </li>
      </ul>
      <Field label={t('mem_writes')} hint={t('mem_writesHelp')}>
        <Picker value={state.agentWrites} options={[{ value: 'ask', label: t('mem_w_ask') }, { value: 'auto', label: t('mem_w_auto') }, { value: 'off', label: t('mem_w_off') }]} onChange={(v) => patch({ agentWrites: v })} label={t('mem_writes')} search={false} />
      </Field>
      <Field label={t('mem_budget')} hint={t('mem_budgetHelp')}>
        <input type="number" min={50} max={2000} step={50} defaultValue={state.maxTokens} key={state.maxTokens} onBlur={(e) => Number(e.target.value) !== state.maxTokens && patch({ maxTokens: Number(e.target.value) })} dir="ltr" />
      </Field>
      <Notes scope="project" file={state.project} set={set} />
      <Notes scope="user" file={state.user} set={set} />
    </div>
  )
}
