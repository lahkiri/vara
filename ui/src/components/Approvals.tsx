import { useEffect, useState } from 'react'
import { defaultDecision, formatWait, ruleCovers } from '../approval-model'
import { useT } from '../i18n'
import type { ApprovalDecision, ApprovalDuration, ApprovalRuleKind, ApprovalScope, PendingApproval } from '../types'
import { Button } from './ui'

const SCOPES: ApprovalScope[] = ['action', 'session', 'folder', 'all']
const DURATIONS: ApprovalDuration[] = ['once', 'hour', 'day', 'always']
const KINDS: ApprovalRuleKind[] = ['exact', 'prefix', 'action']

/** A ticking clock for the waiting counter (one per card list, not per card). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return now
}

function Choice<T extends string>({
  label,
  value,
  options,
  disabled,
  onPick,
}: {
  label: string
  value: T
  options: Array<{ id: T; text: string; disabled?: boolean }>
  disabled?: boolean
  onPick: (v: T) => void
}) {
  return (
    <div className="approval-choice">
      <span className="approval-choice-label">{label}</span>
      <div className="approval-seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            className={value === o.id ? 'on' : ''}
            disabled={disabled || o.disabled}
            onClick={() => onPick(o.id)}
          >
            {o.text}
          </button>
        ))}
      </div>
    </div>
  )
}

function ApprovalCard({
  r,
  now,
  onAnswer,
}: {
  r: PendingApproval
  now: number
  onAnswer: (id: string, approved: boolean, decision: ApprovalDecision) => void
}) {
  const t = useT()
  const [d, setD] = useState<ApprovalDecision>(() => defaultDecision(r))
  const [editing, setEditing] = useState(false)
  const [edited, setEdited] = useState(r.editValue ?? r.detail)
  const [ruleTouched, setRuleTouched] = useState(false)
  const waited = r.at ? now - Date.parse(r.at) : 0
  const expiresIn = r.expiresAt ? Date.parse(r.expiresAt) - now : null
  const decision: ApprovalDecision = {
    ...d,
    ...(editing && r.editable ? { editedDetail: edited } : {}),
    // Until the person touches the rule themselves, an exact rule follows the edited text.
    ...(!ruleTouched && editing && r.editable && d.ruleKind === 'exact' ? { rulePattern: edited.slice(0, 500) } : {}),
  }
  const covers = ruleCovers(r, decision)
  const canAnswer = covers && (!editing || edited.trim().length > 0)
  const pickScope = (scope: ApprovalScope): void =>
    setD((cur) => ({ ...cur, scope, duration: scope === 'action' ? 'once' : cur.duration === 'once' ? 'hour' : cur.duration }))
  return (
    <div className="approval-card" role="alertdialog" aria-label={r.title}>
      <div className="approval-head">
        <strong>{t('ap_title')}</strong>
        <span dir="auto">{r.title}</span>
        <span className="approval-wait num" role="timer" aria-label={t('ap_waited', { t: formatWait(waited) })}>
          {t('ap_waited', { t: formatWait(waited) })}
          {expiresIn !== null ? ` · ${t('ap_expiresIn', { t: formatWait(expiresIn) })}` : ''}
        </span>
      </div>
      {r.detail ? (
        <pre className="approval-detail" dir="auto">
          {r.detail}
        </pre>
      ) : null}
      {r.alwaysAsk ? (
        <p className="approval-note">{t('ap_alwaysAsk')}</p>
      ) : (
        <>
          <Choice
            label={t('ap_scope')}
            value={d.scope}
            options={SCOPES.map((id) => ({ id, text: t(`ap_scope_${id}` as 'ap_scope_action') }))}
            onPick={pickScope}
          />
          <Choice
            label={t('ap_duration')}
            value={d.duration}
            options={DURATIONS.map((id) => ({
              id,
              text: t(`ap_duration_${id}` as 'ap_duration_once'),
              disabled: d.scope === 'action' ? id !== 'once' : id === 'once',
            }))}
            onPick={(duration) => setD((cur) => ({ ...cur, duration }))}
          />
          {d.scope !== 'action' ? (
            <div className="approval-rule">
              <Choice
                label={t('ap_rule')}
                value={d.ruleKind}
                options={KINDS.map((id) => ({ id, text: t(`ap_rule_${id}` as 'ap_rule_exact') }))}
                onPick={(ruleKind) => {
                  setRuleTouched(true)
                  setD((cur) => ({ ...cur, ruleKind, rulePattern: ruleKind === 'action' ? r.action : cur.rulePattern }))
                }}
              />
              {d.ruleKind !== 'action' ? (
                <input
                  className="approval-pattern"
                  dir="ltr"
                  value={decision.rulePattern}
                  maxLength={500}
                  aria-label={t('ap_rule')}
                  onChange={(e) => {
                    setRuleTouched(true)
                    setD((cur) => ({ ...cur, rulePattern: e.target.value }))
                  }}
                />
              ) : null}
              <p className="approval-note">{covers ? t('ap_ruleHelp') : t('ap_ruleMismatch')}</p>
              {d.scope === 'folder' && r.folder ? (
                <p className="approval-note mono" dir="ltr">
                  {r.folder}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      {r.editable ? (
        <div className="approval-edit">
          <label className="approval-edit-toggle">
            <input type="checkbox" checked={editing} onChange={(e) => setEditing(e.target.checked)} />
            {t('ap_edit')}
            {r.editLabel ? ` (${r.editLabel})` : ''}
          </label>
          {editing ? (
            <>
              <textarea
                className="approval-editbox"
                dir="auto"
                value={edited}
                rows={Math.min(8, Math.max(2, edited.split('\n').length))}
                aria-label={r.editLabel ?? t('ap_edit')}
                onChange={(e) => setEdited(e.target.value)}
              />
              <p className="approval-note">{t('ap_editHelp')}</p>
            </>
          ) : null}
        </div>
      ) : null}
      <div className="approval-actions">
        <Button kind="ghost" disabled={!canAnswer} onClick={() => onAnswer(r.id, false, decision)}>
          {t('ap_deny')}
        </Button>
        <Button kind="primary" disabled={!canAnswer} onClick={() => onAnswer(r.id, true, decision)}>
          {t('ap_allow')}
        </Button>
      </div>
    </div>
  )
}

/**
 * The agent wants to do something that needs the owner. Nothing happens until they answer here — with the
 * scope, duration and matching rule of the answer, and the action edited first where that is offered.
 */
export function Approvals({
  items,
  onAnswer,
}: {
  items: PendingApproval[]
  onAnswer: (id: string, approved: boolean, decision: ApprovalDecision) => void
}) {
  const t = useT()
  const now = useNow(items.length > 0)
  if (!items.length) return null
  return (
    <div className="approvals" role="region" aria-label={t('ap_title')}>
      <div className="approvals-count" role="status">
        {t('ap_waitingCount', { n: items.length })}
      </div>
      {items.map((r) => (
        <ApprovalCard key={r.id} r={r} now={now} onAnswer={onAnswer} />
      ))}
    </div>
  )
}
