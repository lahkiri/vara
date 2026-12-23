import { useState } from 'react'
import { api } from '../api'
import { useT, type Key } from '../i18n'
import { relativeTime } from '../transcript'
import type { Proof, SessionView } from '../types'
import { formatWait } from '../approval-model'
import { useAct } from './toast'
import { ruleLine } from '../rule-line'
import { Button, CopyButton, Icon } from './ui'

/** The proof as text a person can paste into a pull request. */
export function proofText(p: Proof, t: (k: Key, v?: Record<string, string | number>) => string): string {
  const out = [p.proven === p.total ? t('pr_all', { n: p.total }) : t('pr_some', { n: p.proven, total: p.total }), '']
  for (const x of p.points) {
    out.push(`- [${x.proven ? 'x' : ' '}] ${x.text}`)
    if (x.files.length) out.push(`  ${t('pr_changed')}: ${x.files.join(', ')}`)
    if (x.check) out.push(`  ${t('pr_checked')}: ${x.check.command ? `\`${x.check.command}\`, ` : ''}${t(`ck_${x.check.failedBefore ? 'failedBefore' : x.check.state}` as Key)}`)
  }
  if (p.example) out.push('', `${p.example.title}: ${p.example.before} → ${p.example.after}`)
  if (p.notChecked.length) out.push('', `${t('pr_notChecked')}: ${p.notChecked.join('; ')}`)
  if (p.outside.length) out.push('', `${t('pr_outside')}: ${p.outside.map((o) => (o.files.length ? `${o.what} (${o.files.join(', ')})` : o.what)).join('; ')}`)
  return out.join('\n')
}

/** Files by name, with the lines when the agent gave them; the whole path is one hover away. */
const Files = ({ list }: { list: string[] }) => (
  <>
    {list.map((f) => {
      const at = /^(.*?)(?::(\d[\d-]*))?$/.exec(f)!
      return <bdi key={f} dir="ltr" className="m" title={f}>{at[1]!.split('/').pop()}{at[2] ? <span className="t3">:{at[2]}</span> : null}{' '}</bdi>
    })}
  </>
)

/** What must be true, what changed for it, how it was checked; then, just as plainly, what was not. */
export function ProofTab({ view, sessionId, onSend, onChanges, onForgetRule, canUndo, reload }: { view: SessionView; sessionId: string; onSend?: (text: string) => void; onChanges: () => void; onForgetRule?: (id: string) => void; canUndo: boolean; reload: () => void }) {
  const t = useT()
  const { act, busy } = useAct()
  const [sure, setSure] = useState(false)
  const p = view.proof
  const done = view.state === 'completed'
  const receipt = view.proofReceipt
  const plan = view.plan ?? []
  const undoAll = async (): Promise<void> => {
    setSure(false)
    const r = await act('undo-all', () => api('POST', `/api/sessions/${encodeURIComponent(sessionId)}/undo`, { all: true }), t('pr_undone'))
    if (r) reload()
  }
  if (!p?.total && (!plan.length || done) && !receipt?.decisions.length)
    return <div className="nothing"><h2>{t('pr_none')}</h2><p className="t2">{t('pr_noneHelp')}</p></div>
  const all = !!p && done && p.total > 0 && p.proven === p.total
  return (
    <div className="proof">
      {p?.total ? (
        <>
          <h1>{!done ? t(view.state === 'running' ? 'pr_working' : 'pr_notYet') : all ? t('pr_all', { n: p.total }) : p.proven ? t('pr_some', { n: p.proven, total: p.total }) : t('pr_zero')}</h1>
          <p className="t2">{!done ? t('pr_notYetHelp') : all ? t('pr_allHelp') : t('pr_someHelp')}</p>
          <table className="mx">
            <thead>
              <tr><th>{t('pr_must')}</th><th>{t('pr_changed')}</th><th>{t('pr_checked')}</th></tr>
            </thead>
            <tbody>
              {p.points.map((x) => (
                <tr key={x.n}>
                  <td dir="auto">{x.text}</td>
                  <td className="t2">{x.files.length ? <button className="link files" onClick={onChanges}><Files list={x.files} /></button> : <span className="t3">{done ? t('pr_noFiles') : '—'}</span>}</td>
                  <td>
                    <div className="ck">
                      <span className={x.proven ? 'ok' : x.check?.state === 'failed' ? 'bad' : 't3'}><Icon name={x.proven ? 'check' : x.check?.state === 'failed' ? 'x' : 'more'} /></span>
                      <div>
                        {x.check?.command ? <bdi dir="ltr" className="m">{x.check.command}</bdi> : null}
                        <div className="t3">{x.check ? t(`ck_${x.check.failedBefore ? 'failedBefore' : x.check.state}` as Key) : t(done ? 'ck_none' : 'ck_later')}{x.check?.at && Date.now() - Date.parse(x.check.at) > 60_000 ? <>{t('comma')}{relativeTime(x.check.at)}</> : null}</div>
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {p?.example ? (
        <>
          <h2 dir="auto">{p.example.title}</h2>
          <div className="ba">
            <div><div className="t2">{t('pr_before')}</div><div className="big bad" dir="auto">{p.example.before}</div></div>
            <div className="ba-ok"><div className="t2">{t('pr_after')}</div><div className="big ok" dir="auto">{p.example.after}</div></div>
          </div>
          <p className="t3 small">{t('pr_exampleNote')}</p>
        </>
      ) : null}

      {p?.doubts?.length ? (
        <div className="doubts" role="note">
          <h2>{t('pr_look')}</h2>
          {p.doubts.map((d) => <p key={d.kind} className="t2">{t(`pr_doubt_${d.kind}` as Key)} <bdi dir="ltr" className="m t3">{d.command ?? d.files?.join(', ')}</bdi></p>)}
        </div>
      ) : null}

      {p && (p.notChecked.length || p.outside.length) ? (
        <div className="two">
          {p.notChecked.length ? <div><h2>{t('pr_notChecked')}</h2>{p.notChecked.map((x) => <p key={x} className="t2" dir="auto">{x}</p>)}</div> : null}
          {p.outside.length ? <div><h2>{t('pr_outside')}</h2>{p.outside.map((x) => <p key={x.what} className="t2" dir="auto">{x.what} <Files list={x.files} /></p>)}</div> : null}
        </div>
      ) : null}

      {done && p?.total ? (
        <div className="bar">
          {onSend ? <Button kind="primary" onClick={() => onSend(t('pr_commitAsk'))}>{t('pr_commit')}</Button> : null}
          {onSend ? <Button onClick={() => onSend(t('pr_pullAsk'))}>{t('pr_pull')}</Button> : null}
          <span className="sp" />
          <CopyButton text={proofText(p, t)} label={t('pr_copy')} />
          {canUndo ? sure ? (
            <>
              <Button kind="danger" disabled={!!busy} onClick={() => void undoAll()}>{t('pr_undoSure')}</Button>
              <Button kind="ghost" onClick={() => setSure(false)}>{t('cancel')}</Button>
            </>
          ) : <Button kind="danger" onClick={() => setSure(true)}>{t('pr_undoAll')}</Button> : null}
        </div>
      ) : null}

      {plan.length && !done ? (
        <>
          <h2>{t('plan_title')}</h2>
          <ol className="plan">
            {plan.map((x, i) => (
              <li key={i} className={x.status}>
                <span className="num t3">{x.status === 'done' ? <span className="ok"><Icon name="check" size={14} /></span> : i + 1}</span>
                <span dir="auto">{x.text}</span>
                {x.status === 'in_progress' ? <span className="run small">{t('st_working')}</span> : null}
              </li>
            ))}
          </ol>
        </>
      ) : null}

      {receipt?.decisions.length ? (
        <>
          <h2>{t('pf_decisions')}</h2>
          <table className="tb">
            <tbody>
              {[...receipt.decisions].reverse().map((d) => (
                <tr key={d.id}>
                  <td><div dir="auto">{d.title}</div><bdi dir="ltr" className="m t3">{d.editedDetail ?? d.rulePattern}</bdi></td>
                  <td className="t3">{d.expired ? t('pf_expired') : d.autoRule ? t('ap_byRule') : t(d.approved ? 'pf_approvedBy' : 'pf_declinedBy', { by: d.by ?? t('pf_you') })}<div className="small num">{t('pf_waited', { t: formatWait(d.waitedMs) })}</div></td>
                  <td className={d.approved ? 't2' : 'bad'}>{t(d.approved ? 'pf_allowed' : 'pf_declined')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {view.approvalRules?.length ? (
        <>
          <h2>{t('ap_rules')}</h2>
          <table className="tb">
            <tbody>
              {view.approvalRules.map((r) => (
                <tr key={r.id}><td dir="auto">{ruleLine(r, t)}</td><td>{onForgetRule ? <button className="link" onClick={() => onForgetRule(r.id)}>{t('ap_forget')}</button> : null}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  )
}
