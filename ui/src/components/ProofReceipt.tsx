import { formatWait } from '../approval-model'
import { useT, type Key } from '../i18n'
import { relativeTime } from '../transcript'
import type { ApprovalRuleView, ProofReceipt as Receipt } from '../types'
import { Icon } from './ui'

/** One remembered choice, said plainly. */
export function ruleLine(r: ApprovalRuleView, t: (k: Key, vars?: Record<string, string | number>) => string): string {
  return t('ap_ruleLine', {
    effect: t(r.effect === 'allow' ? 'ap_allowWord' : 'ap_denyWord'),
    scope: t(`ap_scope_${r.scope}` as Key),
    duration: t(`ap_duration_${r.duration}` as Key),
    kind: t(`ap_rule_${r.kind}` as Key),
    pattern: r.pattern,
  })
}

/**
 * The proof receipt, in the chat where the work happened: the check that ran (or the plain fact that none
 * did), the evidence behind it, and every approval decision with its scope, duration, rule and waiting time.
 * The side panel keeps the full evidence list; this is the receipt a person reads without opening anything.
 */
export function ProofReceipt({ receipt }: { receipt: Receipt }) {
  const t = useT()
  const done = receipt.state === 'completed'
  if (!done && !receipt.decisions.length && !receipt.evidence.total && !receipt.waiting) return null
  const latest = receipt.evidence.latest
  return (
    <section className="proof-receipt" aria-label={t('pf_title')}>
      <header>
        <Icon name="shield" size={14} />
        <strong>{t('pf_title')}</strong>
        {receipt.waiting ? <span className="proof-waiting">{t('pf_waitingNow', { n: receipt.waiting })}</span> : null}
      </header>
      {done ? (
        <p className={receipt.checkedBy ? 'proof-ok' : 'proof-warn'}>
          <Icon name={receipt.checkedBy ? 'check' : 'shield'} size={13} />{' '}
          {receipt.checkedBy ? (
            <>
              {t('pf_checked')} <code dir="ltr">{receipt.checkedBy}</code>
            </>
          ) : (
            t('pf_unchecked')
          )}
        </p>
      ) : null}
      {receipt.evidence.total ? (
        <p className="muted">
          {t('pf_evidence', { ok: receipt.evidence.ok, total: receipt.evidence.total })}
          {latest ? (
            <>
              {' · '}
              {t('pf_latest')}: {t(`ev_${latest.kind}` as Key)} {relativeTime(latest.at)}
              {latest.command ? (
                <>
                  {' '}
                  <code dir="ltr">
                    {latest.command}
                    {latest.exitCode !== undefined ? ` → ${latest.exitCode}` : ''}
                  </code>
                </>
              ) : null}
              {latest.files?.length ? (
                <span dir="ltr">
                  {' '}
                  {latest.files.slice(0, 3).join(', ')}
                  {latest.files.length > 3 ? ` +${latest.files.length - 3}` : ''}
                </span>
              ) : null}
            </>
          ) : null}
        </p>
      ) : null}
      {receipt.decisions.length ? (
        <>
          <h4>{t('pf_decisions')}</h4>
          <ul className="proof-decisions">
            {[...receipt.decisions].reverse().map((d) => (
              <li key={d.id} className={d.approved ? 'ok' : 'bad'}>
                <span className="ev-mark" aria-hidden="true">
                  <Icon name={d.approved ? 'check' : 'x'} size={12} />
                </span>
                <div>
                  <span dir="auto">{d.title}</span>{' '}
                  <span className="muted">
                    {d.expired
                      ? t('pf_expired')
                      : d.autoRule
                        ? t('ap_byRule')
                        : t(d.approved ? 'pf_approvedBy' : 'pf_declinedBy', { by: d.by ?? '—' })}
                    {' · '}
                    {t('pf_waited', { t: formatWait(d.waitedMs) })}
                    {' · '}
                    {t(`ap_scope_${d.scope}` as Key)} · {t(`ap_duration_${d.duration}` as Key)} · {t(`ap_rule_${d.ruleKind}` as Key)}
                    {d.editedDetail ? ` · ${t('ap_edited')}` : ''}
                  </span>
                  <code className="proof-pattern" dir="ltr">
                    {d.editedDetail ?? d.rulePattern}
                  </code>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}
