import { api } from '../api'
import { useContext } from 'react'
import { LangContext, useT } from '../i18n'
import type { ChangeItem, ChangeRow } from '../types'
import { useAct } from './toast'
import { Badge, Button } from './ui'

const BASE = '/api/manage/changes'

/** One changed key in the person's language: what kind of thing it is, and how it changed. */
function line(it: ChangeItem, scope: ChangeRow['scope'], t: ReturnType<typeof useT>): string {
  const [a, b, c] = it.path
  // Names are Latin: isolate them so "@Name" reads the right way round inside Arabic.
  const iso = (s: string): string => `\u2068${s}\u2069`
  const verb = t(`ch_${it.verb}` as never)
  if (scope === 'chat' && a === 'agents') return t('ch_chatAgent', { name: iso(`@${b ?? ''}`), verb })
  if (a === 'swarm' && b === 'roles' && c) return t('ch_agent', { name: iso(`@${c}`), verb })
  if (a === 'modes' && b) return t('ch_mode', { name: iso(b), verb })
  if (a === 'mcp' && b === 'servers' && c) return t('ch_mcp', { name: iso(c), verb })
  if (a === 'skills' && b === 'disabled') return t('ch_skills')
  const key = it.path.join('.')
  return it.before !== undefined && it.after !== undefined ? `${key}: ${it.before} → ${it.after}` : `${key} ${verb}`
}

/** Settings → Agent → what the agent changed about VARA itself, each with Undo while nothing changed it again. */
export function ChangesPanel({ rows, set }: { rows: ChangeRow[] | null; set: (r: ChangeRow[]) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const { lang } = useContext(LangContext)
  return (
    <div className="changes-panel">
      <h3 className="sec">{t('ch_title')}</h3>
      <p className="muted">{t('ch_help')}</p>
      {rows && !rows.length ? <p className="muted">{t('ch_empty')}</p> : null}
      {(rows ?? []).slice(0, 20).map((r) => (
        <div key={r.id} className="srow">
          <div className="srow-label">
            <span dir="auto">
              {r.items.map((it) => line(it, r.scope, t)).join('; ')}
              {r.more ? ` (+${r.more})` : ''}
            </span>
            <span className="muted small">
              <bdi>
                <time dateTime={r.at}>{new Date(r.at).toLocaleString(lang)}</time>
              </bdi>
              {r.undoneAt ? (
                <>
                  {' '}
                  <Badge>{t('ch_undone')}</Badge>
                </>
              ) : null}
              {!r.undoneAt && r.why ? <span dir="auto"> · {r.scope === 'chat' ? t('ch_inThatChat') : t('ch_changedSince')}</span> : null}
            </span>
          </div>
          <div className="srow-control">
            {r.canUndo ? (
              <Button kind="ghost" disabled={!!busy} onClick={() => void act(`undo:${r.id}`, () => api<ChangeRow[]>('POST', `${BASE}/${encodeURIComponent(r.id)}/undo`, {}), t('ch_done')).then((x) => x && set(x))}>
                {t('ch_undo')}
              </Button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  )
}
