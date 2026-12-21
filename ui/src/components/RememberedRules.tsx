import { api } from '../api'
import { useT } from '../i18n'
import type { ApprovalRuleView } from '../types'
import { ruleLine } from './ProofReceipt'
import { useAct } from './toast'
import { Button } from './ui'

const BASE = '/api/manage/approval-rules'

/** Settings → Agent → approval choices kept beyond one chat (core/approval-rules.ts). Forget one and the next such action asks again. */
export function RememberedRulesPanel({ rows, set }: { rows: ApprovalRuleView[] | null; set: (r: ApprovalRuleView[]) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  return (
    <div className="changes-panel">
      <h3 className="sec">{t('ap_rules')}</h3>
      <p className="muted">{t('ap_rulesHelp')}</p>
      {rows && !rows.length ? <p className="muted">{t('ap_rulesEmpty')}</p> : null}
      {(rows ?? []).map((r) => (
        <div key={r.id} className="srow">
          <div className="srow-label">
            <span dir="auto">{ruleLine(r, t)}</span>
            {r.folder ? <bdi className="mono small muted">{r.folder}</bdi> : null}
          </div>
          <div className="srow-control">
            <Button kind="ghost" disabled={!!busy} onClick={() => void act(`rule:${r.id}`, () => api<{ rules: ApprovalRuleView[] }>('DELETE', `${BASE}/${encodeURIComponent(r.id)}`), t('ap_forgotten')).then((x) => x && set(x.rules))}>
              {t('ap_forget')}
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
