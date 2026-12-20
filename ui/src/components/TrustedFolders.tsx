import { useContext } from 'react'
import { api } from '../api'
import { LangContext, useT } from '../i18n'
import type { TrustedFolder } from '../types'
import { useAct } from './toast'
import { Badge, Button } from './ui'

const BASE = '/api/manage/trusted-folders'

/**
 * Settings → Agent → folders whose own instructions, skills and memory the agent uses (security/project-trust.ts).
 * Forget one and the next chat there asks again.
 */
export function TrustedFoldersPanel({ rows, set }: { rows: TrustedFolder[] | null; set: (r: TrustedFolder[]) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const { lang } = useContext(LangContext)
  return (
    <div className="changes-panel">
      <h3 className="sec">{t('tf_title')}</h3>
      <p className="muted">{t('tf_help')}</p>
      {rows && !rows.length ? <p className="muted">{t('tf_empty')}</p> : null}
      {(rows ?? []).map((r) => (
        <div key={r.path} className="srow">
          <div className="srow-label">
            <bdi className="mono small">{r.path}</bdi>
            <span className="muted small">
              <bdi>{r.files.join(', ')}</bdi> ·{' '}
              <bdi>
                <time dateTime={r.at}>{new Date(r.at).toLocaleString(lang)}</time>
              </bdi>
              {!r.current ? (
                <>
                  {' '}
                  <Badge tone="warn">{t('tf_changed')}</Badge>
                </>
              ) : null}
            </span>
          </div>
          <div className="srow-control">
            <Button kind="ghost" disabled={!!busy} onClick={() => void act(`forget:${r.path}`, () => api<{ folders: TrustedFolder[] }>('POST', `${BASE}/forget`, { path: r.path }), t('tf_forgotten')).then((x) => x && set(x.folders))}>
              {t('tf_forget')}
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
