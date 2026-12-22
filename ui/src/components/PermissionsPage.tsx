import { api } from '../api'
import { useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import { ruleLine } from '../rule-line'
import type { ApprovalRuleView, Me, PermissionKind, PermissionRule, PermissionsView, TrustedFolder } from '../types'
import { TrustedFolders } from './TrustedFolders'
import { Page, Part, Seg } from './rows'
import { useAct } from './toast'

const KINDS: PermissionKind[] = ['files', 'commands', 'risky', 'install', 'send', 'publish', 'private', 'self']
const EXAMPLE: Partial<Record<PermissionKind, string>> = { risky: 'git reset --hard, rm -r', publish: 'git push, npm publish' }

/** Settings → Permissions: what VARA may do without asking, kind by kind (src/security/kinds.ts). */
export function PermissionsPage({ me }: { me: Me }) {
  const t = useT()
  const { act, busy } = useAct()
  const view = useResource<PermissionsView>('/api/manage/permissions')
  const rules = useResource<{ rules: ApprovalRuleView[] }>('/api/manage/approval-rules')
  const trusted = useResource<{ folders: TrustedFolder[] }>('/api/manage/trusted-folders')
  const v = view.data
  const save = (body: unknown): void => void act('save', () => api<PermissionsView>('PATCH', '/api/manage/permissions', body)).then((r) => r && view.set(r))
  const folder = me.host.folder.split(/[\\/]/).filter(Boolean).pop() ?? ''
  if (!v) return <Page title={t('t_perm')}><p className="t3">{view.error ?? t('loading')}</p></Page>
  const away = v.preset === 'custom' ? KINDS.filter((k) => v.rules[k] !== v.presets.balanced[k]).length : 0
  const used = (k: PermissionKind): string => {
    const w = v.week[k]
    if (w.asked) return t('pm_asked', { n: w.asked, m: w.allowed })
    return w.done ? t('pm_done', { n: w.done }) : t('pm_unused')
  }
  return (
    <Page title={t('t_perm')} about={t('pm_about')}>
      <div className="pr" role="radiogroup" aria-label={t('pm_preset')}>
        {(['careful', 'balanced', 'handsoff'] as const).map((p) => (
          <button key={p} role="radio" aria-checked={v.preset === p} disabled={!!busy} className={`pc${v.preset === p ? ' on' : ''}`} onClick={() => save({ preset: p })}>
            <b>{t(`pm_${p}` as Key)}</b>
            <span className="t3">{t(`pm_${p}Help` as Key)}</span>
          </button>
        ))}
        <div role="radio" aria-checked={v.preset === 'custom'} aria-disabled="true" className={`pc${v.preset === 'custom' ? ' on' : ' is-off'}`}>
          <b>{t('pm_custom')}</b>
          <span className="t3">{v.preset === 'custom' ? t('pm_customHelp', { n: away }) : t('pm_customNone')}</span>
        </div>
      </div>
      <table className="pm">
        <tbody>
          {KINDS.map((k) => (
            <tr key={k}>
              <td>
                <b>{t(`pm_${k}` as Key)}</b>
                <div className="t3">{EXAMPLE[k] ? <bdi dir="ltr" className="m">{EXAMPLE[k]}</bdi> : t(`pm_${k}Help` as Key)}</div>
              </td>
              <td className="t3 num">{used(k)}</td>
              <td>
                <Seg<PermissionRule>
                  value={v.rules[k]}
                  label={t(`pm_${k}` as Key)}
                  disabled={!!busy}
                  options={[...(k === 'self' ? [] : [{ value: 'allow' as const, label: t('pm_allow') }]), { value: 'ask', label: t('pm_ask'), tone: 'wait' }, { value: 'never', label: t('pm_never'), tone: 'bad' }]}
                  onChange={(r) => save({ rules: { [k]: r } })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="t3 pm-foot">{t('pm_always')} {t('pm_modes')}</p>

      <Part title={t('pm_saved')} about={rules.data?.rules.length ? undefined : t('ap_rulesEmpty')}>
        {rules.data?.rules.length ? (
          <table className="tb c">
            <tbody>
              {rules.data.rules.map((r) => (
                <tr key={r.id}>
                  <td dir="auto">{ruleLine(r, t)}{r.folder ? <bdi dir="ltr" className="m t3"> {r.folder}</bdi> : null}</td>
                  <td><button className="link" disabled={!!busy} onClick={() => void act(`rule:${r.id}`, () => api<{ rules: ApprovalRuleView[] }>('DELETE', `/api/manage/approval-rules/${encodeURIComponent(r.id)}`), t('ap_forgotten')).then((x) => x && rules.set(x))}>{t('ap_forget')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Part>
      <TrustedFolders rows={trusted.data?.folders ?? null} set={(folders) => trusted.set({ folders })} here={folder} />
    </Page>
  )
}
