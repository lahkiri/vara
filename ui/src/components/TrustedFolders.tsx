import { useContext } from 'react'
import { api } from '../api'
import { LangContext, useT } from '../i18n'
import type { TrustedFolder } from '../types'
import { Part } from './rows'
import { useAct } from './toast'

const BASE = '/api/manage/trusted-folders'

/** Folders whose own instructions, skills and memory the agent uses (security/project-trust.ts). Forget one and the next chat there asks again. */
export function TrustedFolders({ rows, set }: { rows: TrustedFolder[] | null; set: (r: TrustedFolder[]) => void; here?: string }) {
  const t = useT()
  const { busy, act } = useAct()
  const { lang } = useContext(LangContext)
  return (
    <Part title={t('tf_title')} about={rows && !rows.length ? t('tf_empty') : t('tf_help')}>
      {rows?.length ? (
        <table className="tb">
          <tbody>
            {rows.map((r) => (
              <tr key={r.path}>
                <td>
                  <bdi dir="ltr" className="m">{r.path}</bdi>
                  <div className="t3"><bdi dir="ltr">{r.files.join(', ')}</bdi></div>
                </td>
                <td className="t3">{r.current ? <time dateTime={r.at}>{new Date(r.at).toLocaleDateString(lang)}</time> : <span className="wait">{t('tf_changed')}</span>}</td>
                <td><button className="link" disabled={!!busy} onClick={() => void act(`forget:${r.path}`, () => api<{ folders: TrustedFolder[] }>('POST', `${BASE}/forget`, { path: r.path }), t('tf_forgotten')).then((x) => x && set(x.folders))}>{t('tf_forget')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Part>
  )
}
