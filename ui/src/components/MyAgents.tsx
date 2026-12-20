import { Fragment, useState, type ReactNode } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { AgentChip, AgentColor, AgentRow } from '../types'
import { useAct } from './toast'
import { Badge, Button, Dialog, Field } from './ui'

const BASE = '/api/manage/agents'
export const AGENT_COLORS: AgentColor[] = ['blue', 'green', 'purple', 'orange', 'red', 'teal', 'pink', 'yellow', 'gray']
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,23}$/
const BUILTIN = new Set(['researcher', 'reviewer', 'implementer', 'tester'])

/** `@Name`, in the agent's colour. */
export function AgentTag({ name, color }: { name: string; color: AgentColor }) {
  return (
    <span className="agent-tag" data-c={color} dir="ltr">
      @{name}
    </span>
  )
}

/**
 * A message's text with each `@Name` of a known agent shown as its coloured tag. Matching ignores case, like the
 * engine's; the same pattern (an @ at a word start, the name not running on into more letters).
 */
export function withAgentTags(text: string, agents: AgentChip[] | undefined): ReactNode {
  if (!agents?.length || !text.includes('@')) return text
  const byLower = new Map(agents.map((a) => [a.name.toLowerCase(), a]))
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(/(^|[^\w@])@([A-Za-z][\w-]{0,23})(?![\w-])/g)) {
    const a = byLower.get(m[2]!.toLowerCase())
    if (!a) continue
    const at = m.index! + m[1]!.length
    out.push(text.slice(last, at), <AgentTag key={at} name={a.name} color={a.color} />)
    last = at + 1 + m[2]!.length
  }
  if (!out.length) return text
  out.push(text.slice(last))
  return out.map((p, i) => <Fragment key={i}>{p}</Fragment>)
}

function Swatches({ value, onChange }: { value: AgentColor; onChange: (c: AgentColor) => void }) {
  const t = useT()
  return (
    <div className="agent-swatches" role="radiogroup" aria-label={t('ma_color')}>
      {AGENT_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={c === value} aria-label={t(`ma_c_${c}` as never)} title={t(`ma_c_${c}` as never)} className={`agent-swatch${c === value ? ' on' : ''}`} data-c={c} onClick={() => onChange(c)}>
          <i />
        </button>
      ))}
    </div>
  )
}

function Editor({ agent, taken, onClose, onSaved }: { agent: AgentRow | null; taken: string[]; onClose: () => void; onSaved: (rows: AgentRow[]) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [name, setName] = useState(agent?.name ?? '')
  const [color, setColor] = useState<AgentColor>(agent?.color ?? 'blue')
  const [description, setDescription] = useState(agent?.description ?? '')
  const [instructions, setInstructions] = useState(agent?.instructions ?? '')
  const [work, setWork] = useState(agent?.kind === 'work')
  const clash = !agent && taken.some((n) => n.toLowerCase() === name.toLowerCase())
  const nameOk = NAME.test(name) && !BUILTIN.has(name.toLowerCase()) && !clash
  const valid = nameOk && instructions.trim().length > 0 && instructions.length <= 1000 && description.length <= 200
  return (
    <Dialog title={agent ? <AgentTag name={agent.name} color={color} /> : t('ma_new')} onClose={onClose} wide>
      <Field label={t('ma_name')} hint={clash ? t('ma_taken') : t('ma_nameHelp')}>
        <input value={name} onChange={(e) => setName(e.target.value)} disabled={!!agent} dir="ltr" maxLength={24} aria-label={t('ma_name')} aria-invalid={!!name && !nameOk} />
      </Field>
      <Field label={t('ma_color')}>
        <Swatches value={color} onChange={setColor} />
      </Field>
      <Field label={t('ma_desc')} hint={t('ma_descHelp')}>
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} dir="auto" aria-label={t('ma_desc')} />
      </Field>
      <Field label={t('ma_role')} hint={t('ma_roleHelp')}>
        <textarea rows={5} value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={1000} dir="auto" aria-label={t('ma_role')} />
      </Field>
      <label className="check-row">
        <input type="checkbox" checked={work} onChange={(e) => setWork(e.target.checked)} />
        <span>{t('ma_work')}</span>
      </label>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          kind="primary"
          disabled={!!busy || !valid}
          onClick={() =>
            void act('save', () => api<AgentRow[]>('PUT', `${BASE}/${encodeURIComponent(name)}`, { color, description, instructions, kind: work ? 'work' : 'explore' }), t('saved')).then((r) => r && (onSaved(r), onClose()))
          }
        >
          {t('save')}
        </Button>
      </div>
    </Dialog>
  )
}

/** Settings → Agent → your agents: the kept ones, called with @Name in any chat. */
export function MyAgentsPanel({ rows, set }: { rows: AgentRow[] | null; set: (r: AgentRow[]) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [editing, setEditing] = useState<AgentRow | 'new' | null>(null)
  return (
    <div className="my-agents">
      <h3 className="sec">{t('ma_title')}</h3>
      <p className="muted">{t('ma_help')}</p>
      {rows && !rows.length ? <p className="muted">{t('ma_empty')}</p> : null}
      {(rows ?? []).map((a) => (
        <div key={a.name} className="srow">
          <div className="srow-label">
            <span className="my-agent-head">
              <AgentTag name={a.name} color={a.color} />
              <Badge tone={a.kind === 'work' ? 'ok' : 'muted'}>{t(a.kind === 'work' ? 'ma_k_work' : 'ma_k_explore')}</Badge>
            </span>
            <span className="muted" dir="auto">
              {a.description || a.instructions.slice(0, 120)}
            </span>
          </div>
          <div className="srow-control">
            <Button kind="ghost" onClick={() => setEditing(a)}>
              {t('edit')}
            </Button>
            <Button kind="ghost" disabled={!!busy} onClick={() => void act('delete', () => api<AgentRow[]>('DELETE', `${BASE}/${encodeURIComponent(a.name)}`), t('saved')).then((r) => r && set(r))}>
              {t('remove')}
            </Button>
          </div>
        </div>
      ))}
      <Button kind="primary" onClick={() => setEditing('new')}>
        {t('ma_new')}
      </Button>
      {editing ? <Editor agent={editing === 'new' ? null : editing} taken={(rows ?? []).map((r) => r.name)} onClose={() => setEditing(null)} onSaved={set} /> : null}
    </div>
  )
}

/** The agents this chat can call, as tags (the side panel's Agents tab and `/agents`). */
export function AgentChips({ agents }: { agents: AgentChip[] | undefined }) {
  const t = useT()
  if (!agents?.length) return null
  return (
    <div className="agent-chips" aria-label={t('ma_title')}>
      <h4>{t('ma_title')}</h4>
      <ul>
        {agents.map((a) => (
          <li key={a.name}>
            <AgentTag name={a.name} color={a.color} />
            <span className="muted" dir="auto">
              {a.description}
              {a.scope === 'chat' ? ` (${t('ma_chatOnly')})` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
