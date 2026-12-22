import { useState } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { ProposalRow } from '../types'
import { ScanWarnings } from './ScanWarnings'
import { useAct } from './toast'
import { Ask } from './rows'
import { Button, Dialog } from './ui'

const BASE = '/api/manage/skill-proposals'

/** Skills the agent proposed. Nothing here is installed: approving writes the skill, rejecting deletes the proposal. */
export function ProposalsPanel({ rows, set, onInstalled }: { rows: ProposalRow[] | null; set: (r: ProposalRow[]) => void; onInstalled: () => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [open, setOpen] = useState<ProposalRow | null>(null)
  if (!rows || !rows.length) return null
  const decide = (p: ProposalRow, approve: boolean) =>
    void act(
      approve ? 'approve' : 'reject',
      () => (approve ? api<ProposalRow[]>('POST', `${BASE}/${p.id}/approve`, {}) : api<ProposalRow[]>('DELETE', `${BASE}/${p.id}`)),
      approve ? t('pr_installed') : undefined,
    ).then((r) => {
      if (!r) return
      set(r)
      if (approve) onInstalled()
      setOpen(null)
    })
  return (
    <section>
      {rows.map((p) => (
        <Ask
          key={p.id}
          title={<>{t(p.replaces === 'none' ? 'sk_wrote' : 'sk_rewrote')} <bdi dir="ltr">{p.name}</bdi></>}
          actions={<><Button kind="primary" onClick={() => setOpen(p)}>{t('sk_read')}</Button><Button kind="ghost" disabled={!!busy} onClick={() => decide(p, false)}>{t('pr_reject')}</Button></>}
        >
          <p className="t2" dir="auto">{p.description}</p>
          {p.warnings?.length ? <p className="bad">{t('scan_title')}</p> : null}
        </Ask>
      ))}
      {open ? (
        <Dialog title={<span className="mono" dir="ltr">{open.name}</span>} onClose={() => setOpen(null)} wide>
          <p className="t2" dir="auto">{open.reason}</p>
          <ScanWarnings list={open.warnings} />
          <textarea className="m" value={open.body} readOnly rows={14} dir="ltr" aria-label={open.name} />
          <div className="dialog-foot">
            <Button kind="ghost" disabled={!!busy} onClick={() => decide(open, false)}>
              {t('pr_reject')}
            </Button>
            <Button kind="primary" disabled={!!busy} onClick={() => decide(open, true)}>
              {t('pr_approve')}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </section>
  )
}
