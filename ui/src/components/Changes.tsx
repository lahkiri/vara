import { api } from '../api'
import { useContext } from 'react'
import { LangContext, useT } from '../i18n'
import type { ChangeItem, ChangeRow } from '../types'
import { useAct } from './toast'
import { Part } from './rows'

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

/** Settings → How it works → what the agent changed about VARA itself, each with Undo while nothing changed it again. */
export function ChangesPanel({ rows, set }: { rows: ChangeRow[] | null; set: (r: ChangeRow[]) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const { lang } = useContext(LangContext)
  return (
    <Part title={t('ch_title')} about={rows && !rows.length ? t('ch_empty') : t('ch_help')}>
      {rows?.length ? (
        <table className="tb">
          <tbody>
            {rows.slice(0, 20).map((r) => (
              <tr key={r.id}>
                <td>
                  <span dir="auto">{r.items.map((it) => line(it, r.scope, t)).join('; ')}{r.more ? ` (+${r.more})` : ''}</span>
                  <div className="t3">
                    <bdi><time dateTime={r.at}>{new Date(r.at).toLocaleString(lang)}</time></bdi>
                    {!r.undoneAt && r.why ? <>{t('comma')}<span dir="auto">{r.scope === 'chat' ? t('ch_inThatChat') : t('ch_changedSince')}</span></> : null}
                  </div>
                </td>
                <td>{r.undoneAt ? <span className="t3">{t('ch_undone')}</span> : r.canUndo ? <button className="link" disabled={!!busy} onClick={() => void act(`undo:${r.id}`, () => api<ChangeRow[]>('POST', `${BASE}/${encodeURIComponent(r.id)}/undo`, {}), t('ch_done')).then((x) => x && set(x))}>{t('ch_undo')}</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Part>
  )
}
