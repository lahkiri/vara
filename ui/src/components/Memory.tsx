import { useEffect, useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT } from '../i18n'
import type { MemoryFile, MemoryState } from '../types'
import { Box, Page, Part, Row, Rows, Seg, Toggle } from './rows'
import { useAct } from './toast'
import { Button } from './ui'

const BASE = '/api/manage/memory'
type Scope = 'user' | 'project' | 'session'
const clean = (l: string): string => l.replace(/^\s*[-*]\s+/, '').trim()

/** A session's own notes as one box, a note per line; saved whole, checked by the host. */
function NotesBox({ scope, file, set, url }: { scope: Scope; file: MemoryFile; set: (s: MemoryState) => void; url: string }) {
  const t = useT()
  const { busy, act } = useAct()
  const original = file.notes.join('\n')
  const [text, setText] = useState(original)
  useEffect(() => setText(original), [original])
  return (
    <>
      <textarea dir="auto" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={4} aria-label={t('mem_session')} placeholder={t('mem_placeholder')} />
      <p className="t3 small note-line"><bdi dir="ltr" className="m">{file.file}</bdi></p>
      {text !== original ? <div className="bar"><Button kind="primary" disabled={!!busy} onClick={() => void act('save', () => api<MemoryState>('PUT', url, { scope, notes: text.split('\n').map(clean).filter(Boolean) }), t('saved')).then((r) => r && set(r))}>{t('save')}</Button></div> : null}
    </>
  )
}

/** One file of notes, note by note: each can be changed or removed where it stands. */
export function NoteList({ scope, file, onSave, adding, onAdded }: { scope: Scope; file: MemoryFile; onSave: (notes: string[]) => Promise<boolean>; adding: boolean; onAdded: () => void }) {
  const t = useT()
  const [at, setAt] = useState<number | null>(null)
  const [text, setText] = useState('')
  const row = adding ? file.notes.length : at
  useEffect(() => {
    if (adding) (setAt(null), setText(''))
  }, [adding])
  const close = (): void => (adding ? onAdded() : setAt(null))
  const save = async (): Promise<void> => {
    const v = clean(text)
    const next = [...file.notes]
    if (v) next[row!] = v
    else if (!adding) next.splice(row!, 1)
    if (await onSave(next)) close()
  }
  const editor = (
    <form className="note-edit" onSubmit={(e) => (e.preventDefault(), void save())}>
      <input autoFocus dir="auto" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && close()} aria-label={t(scope === 'user' ? 'mem_user' : 'mem_project')} />
      <Button type="submit" kind="primary" disabled={!clean(text)}>{t('save')}</Button>
      <Button kind="ghost" onClick={close}>{t('cancel')}</Button>
    </form>
  )
  return (
    <ul className="notes">
      {file.notes.map((n, i) => (
        <li key={`${i}${n}`}>
          {row === i ? editor : (
            <>
              <span dir="auto">{n}</span>
              <span className="sp" />
              <button className="link" onClick={() => (onAdded(), setText(n), setAt(i))}>{t('edit')}</button>
              <button className="link" onClick={() => void onSave(file.notes.filter((_, k) => k !== i))}>{t('remove')}</button>
            </>
          )}
        </li>
      ))}
      {adding ? <li>{editor}</li> : null}
    </ul>
  )
}

/**
 * The session's Tools tab: this chat's own notes, which the agent reads at the start of every turn here and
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
    <section className="part">
      <h2>{t('mem_chatTitle')}</h2>
      <p className="t3">{state.enabled ? t('mem_chatHelp') : t('mem_chatOff')}</p>
      {state.enabled ? <NotesBox scope="session" file={state.session} set={set} url={url} /> : null}
    </section>
  )
}

/** Settings → Memory: the notes that survive between sessions, exactly as they are on disk. */
export function MemoryPage({ folder }: { folder: string }) {
  const res = useResource<MemoryState>(BASE)
  return <MemoryPageView state={res.data} error={res.error} set={res.set} folder={folder} />
}

export function MemoryPageView({ state, error, set, folder }: { state: MemoryState | null; error?: string | null; set: (s: MemoryState) => void; folder: string }) {
  const t = useT()
  const { act } = useAct()
  const [adding, setAdding] = useState<'user' | 'project' | null>(null)
  if (!state) return <Page title={t('t_memory')}><p className="t3">{error ?? t('loading')}</p></Page>
  const put = async (body: Record<string, unknown>): Promise<boolean> => {
    const r = await act('save', () => api<MemoryState>('PUT', BASE, body))
    if (r) set(r)
    return !!r
  }
  const list = (scope: 'user' | 'project') => (
    <>
      <NoteList scope={scope} file={state[scope]} onSave={(notes) => put({ scope, notes })} adding={adding === scope} onAdded={() => setAdding(null)} />
      <p className="t3 small note-line">{state[scope].notes.length || adding === scope ? null : <>{t('mem_empty')} </>}<bdi dir="ltr" className="m">{state[scope].file}</bdi></p>
      {adding === scope ? null : <button className="link" onClick={() => setAdding(scope)}>{t('mem_add')}</button>}
    </>
  )
  return (
    <Page title={t('t_memory')} about={t('mem_about')}>
      <Rows>
        <Toggle label={t('mem_enable')} help={t('mem_enableHelp')} on={state.enabled} onChange={(v) => void put({ enabled: v })} />
        <Row label={t('mem_writes')} help={t('mem_writesHelp')}>
          <Seg value={state.agentWrites} label={t('mem_writes')} options={[{ value: 'ask', label: t('mem_w_ask') }, { value: 'auto', label: t('mem_w_auto') }, { value: 'off', label: t('mem_w_off') }]} onChange={(v) => void put({ agentWrites: v })} />
        </Row>
        <Row label={t('mem_budget')} help={t('mem_budgetHelp')}><Box number width={140} value={String(state.maxTokens)} unit={t('a_tokens')} label={t('mem_budget')} onCommit={(v) => put({ maxTokens: Number(v.replace(/[,_\s]/g, '')) })} /></Row>
      </Rows>
      <Part title={t('mem_user')}>{list('user')}</Part>
      <Part title={t('mem_projectNamed', { name: folder.split(/[\\/]/).filter(Boolean).pop() ?? '' })}>{list('project')}</Part>
    </Page>
  )
}
