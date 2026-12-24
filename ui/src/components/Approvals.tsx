import { Fragment, useContext, useEffect, useState } from 'react'
import { defaultDecision, formatWait, ruleCovers } from '../approval-model'
import { approvalTitle, factText } from '../approval-words'
import { LangContext, useT, type Key } from '../i18n'
import type { ApprovalDecision, ApprovalDuration, ApprovalRuleKind, ApprovalScope, PendingApproval } from '../types'
import { GithubSteps } from './Github'
import { Node } from './Thread'
import { Icon, Field } from './ui'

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
    <div className="choice">
      <span className="t3">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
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

/** The rule a plain "always in this project" makes: what the host proposed, in this folder, until forgotten. */
export function alwaysHere(r: PendingApproval): ApprovalDecision | null {
  if (r.alwaysAsk || !r.folder) return null
  const d: ApprovalDecision = { ...defaultDecision(r), scope: 'folder', duration: 'always' }
  return ruleCovers(r, d) ? d : null
}

function ApprovalCard({ r, now, first, onAnswer, onTakeBrowser }: { r: PendingApproval; now: number; first: boolean; onTakeBrowser?: () => void; onAnswer: (id: string, approved: boolean, decision: ApprovalDecision, secret?: string) => void }) {
  const t = useT()
  const { lang } = useContext(LangContext)
  const [d, setD] = useState<ApprovalDecision>(() => defaultDecision(r))
  const [more, setMore] = useState(false)
  const [editing, setEditing] = useState(false)
  const [edited, setEdited] = useState(r.editValue ?? r.detail)
  const [ruleTouched, setRuleTouched] = useState(false)
  const [secret, setSecret] = useState('')
  const title = approvalTitle(r, t, lang)
  const expiresIn = r.expiresAt ? Date.parse(r.expiresAt) - now : null
  const decision: ApprovalDecision = {
    ...d,
    ...(editing && r.editable ? { editedDetail: edited } : {}),
    // Until the person touches the rule themselves, an exact rule follows the edited text.
    ...(!ruleTouched && editing && r.editable && d.ruleKind === 'exact' ? { rulePattern: edited.slice(0, 500) } : {}),
  }
  const covers = ruleCovers(r, decision)
  const canAnswer = covers && (!editing || edited.trim().length > 0)
  const canAllow = canAnswer && (!r.secret || secret.trim().length > 0)
  const always = alwaysHere(r)
  const once = defaultDecision(r)
  const pickScope = (scope: ApprovalScope): void => setD((cur) => ({ ...cur, scope, duration: scope === 'action' ? 'once' : cur.duration === 'once' ? 'hour' : cur.duration }))

  // Y and N answer the first card, unless the person is typing or the card is being changed.
  useEffect(() => {
    if (!first || more || editing || r.alwaysAsk || r.browser) return
    const on = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || el?.closest?.('input, textarea, select, [contenteditable], [role=dialog], [role=menu]')) return
      const k = e.key.toLowerCase()
      if (k === 'y' || k === 'n') (e.preventDefault(), onAnswer(r.id, k === 'y', once))
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [first, more, editing, r.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="gate" role="alertdialog" aria-label={title}>
      <header className="gate-head"><h3 dir="auto">{title}</h3>{(!r.alwaysAsk || r.editable) && !r.github && !r.browser ? <button className="icon-btn" aria-expanded={more} aria-label={t(more ? 'ap_less' : 'ap_more')} title={t(more ? 'ap_less' : 'ap_more')} onClick={() => (setMore((m) => !m), setEditing(false))}><Icon name="more" /></button> : null}</header>
      {r.browser ? <><p className="gate-why" dir="auto">{r.browser.reason}</p><p className="t3 small gate-why">{t('bw_cardHelp')}</p></> : null}
      {r.detail && !editing && !r.browser ? <pre className="gate-cmd m" dir="auto">{r.detail}</pre> : null}
      {editing ? <textarea className="gate-edit m" dir="auto" value={edited} rows={Math.min(8, Math.max(2, edited.split('\n').length))} aria-label={r.editLabel ?? t('ap_edit')} onChange={(e) => setEdited(e.target.value)} /> : null}
      <dl className="facts">
        {(r.facts ?? []).map((f) => (
          <Fragment key={f.label}>
            <dt>{t(`fact_${f.label}` as Key)}</dt>
            <dd dir="auto">{factText(f, t)}</dd>
          </Fragment>
        ))}
        {expiresIn !== null && expiresIn < 5 * 60_000 ? (<><dt>{t('fact_waits')}</dt><dd className="num" role="timer">{t('ap_declinesIn', { t: formatWait(expiresIn) })}</dd></>) : null}
      </dl>
      {r.github ? <GithubSteps {...(r.github.repo ? { want: r.github.repo } : {})} {...(r.github.write ? { write: true } : {})} {...(r.github.here ? { here: true } : {})} done={t('gh_openIt')} onDone={(repo, copy) => onAnswer(r.id, true, { ...once, editedDetail: repo + (copy ? ' copy' : '') })} /> : null}
      {r.secret ? (
        <Field label={r.secret.label} hint={r.secret.help}>
          <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" placeholder={t('ap_secret')} />
        </Field>
      ) : null}
      {r.secret ? <p className="t3 small">{t('ap_secretHelp')}</p> : r.alwaysAsk && !r.github && !r.browser ? <p className="t3 small">{t('ap_alwaysAsk')}</p> : null}
      {more ? (
        <div className="gate-more">
          {r.alwaysAsk ? null : (
            <>
              <Choice label={t('ap_scope')} value={d.scope} options={SCOPES.map((id) => ({ id, text: t(`ap_scope_${id}` as Key) }))} onPick={pickScope} />
              <Choice
                label={t('ap_duration')}
                value={d.duration}
                options={DURATIONS.map((id) => ({ id, text: t(`ap_duration_${id}` as Key), disabled: d.scope === 'action' ? id !== 'once' : id === 'once' }))}
                onPick={(duration) => setD((cur) => ({ ...cur, duration }))}
              />
              {d.scope !== 'action' ? (
                <>
                  <Choice
                    label={t('ap_rule')}
                    value={d.ruleKind}
                    options={KINDS.map((id) => ({ id, text: t(`ap_rule_${id}` as Key) }))}
                    onPick={(ruleKind) => {
                      setRuleTouched(true)
                      setD((cur) => ({ ...cur, ruleKind, rulePattern: ruleKind === 'action' ? r.action : cur.rulePattern }))
                    }}
                  />
                  {d.ruleKind !== 'action' ? (
                    <input
                      className="m"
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
                  <p className={covers ? 't3 small' : 'bad small'}>{covers ? t('ap_ruleHelp') : t('ap_ruleMismatch')}</p>
                </>
              ) : null}
            </>
          )}
          {r.editable ? (
            <label className="gate-check">
              <input type="checkbox" checked={editing} onChange={(e) => setEditing(e.target.checked)} /> {t('ap_edit')}{r.editLabel ? ` (${r.editLabel})` : ''}
            </label>
          ) : null}
          {editing ? <p className="t3 small">{t('ap_editHelp')}</p> : null}
        </div>
      ) : null}
      <div className="gate-bar">
        {/* Taking the browser is the answer: the host settles the card itself once a person has it. */}
        {r.browser ? <button className="btn btn-primary" disabled={!onTakeBrowser} onClick={onTakeBrowser}>{t('bw_take')}</button> : null}
        {r.github || r.browser ? null : <button className="btn btn-primary" disabled={!canAllow} onClick={() => onAnswer(r.id, true, more ? decision : once, r.secret ? secret.trim() : undefined)}>
          {r.secret ? t('ap_connect') : more ? t('ap_allow') : t('ap_once')} {first && !more && !r.alwaysAsk ? <kbd>Y</kbd> : null}
        </button>}
        {always && !more && !r.browser ? <button className="btn" onClick={() => onAnswer(r.id, true, always)}>{t('ap_always')}</button> : null}
        <button className="btn btn-ghost" disabled={!canAnswer} onClick={() => onAnswer(r.id, false, more ? decision : once)}>
          {t(r.github || r.browser ? 'gh_notNow' : 'ap_deny')} {first && !more && !r.alwaysAsk && !r.browser ? <kbd>N</kbd> : null}
        </button>
      </div>
    </div>
  )
}

/**
 * VARA wants to do something that needs the owner. Nothing happens until they answer here. The card says what and why;
 * who else the answer covers, for how long, and editing the command first are one press away.
 */
export function Approvals({ items, onAnswer, onExpired, onTakeBrowser }: { items: PendingApproval[]; onExpired?: () => void; /** Take VARA's browser and show it. */ onTakeBrowser?: () => void; onAnswer: (id: string, approved: boolean, decision: ApprovalDecision, secret?: string) => void }) {
  const t = useT()
  const now = useNow(items.length > 0)
  // Time ran out while the card was open (a few seconds after the host's own clock): it goes, and the session is read again.
  const over = items.filter((r) => r.expiresAt && now > Date.parse(r.expiresAt) + 4_000).map((r) => r.id).join()
  useEffect(() => {
    if (over) onExpired?.()
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps
  if (over) items = items.filter((r) => !over.split(',').includes(r.id))
  if (!items.length) return null
  return (
    <Node icon="shield" tone="wait" end>
      <div role="region" aria-label={t('ap_title')} className="gates">
        {items.length > 1 ? <p className="t3 small" role="status">{t('ap_waitingCount', { n: items.length })}</p> : null}
        {items.map((r, i) => <ApprovalCard key={r.id} r={r} now={now} first={i === 0} onAnswer={onAnswer} {...(onTakeBrowser ? { onTakeBrowser } : {})} />)}
      </div>
    </Node>
  )
}

/** "Which schema?\nOptions: v2 | v3" as the question and its choices (tools/control-tools.ts writes it so). */
export function parseQuestion(text: string): { question: string; options: string[] } {
  const at = text.lastIndexOf('\nOptions: ')
  if (at < 0) return { question: text, options: [] }
  return { question: text.slice(0, at).trim(), options: text.slice(at + 10).split(' | ').map((o) => o.trim()).filter(Boolean).slice(0, 8) }
}

/** VARA asks something. A choice sends itself; anything else is typed in the message box. */
export function Question({ text, canSend, onPick }: { text: string; canSend: boolean; onPick: (answer: string) => void }) {
  const t = useT()
  const { question, options } = parseQuestion(text)
  return (
    <Node icon="help" tone="wait" end>
      <div className="gate" role="group" aria-label={t('st_question')}>
        <h3 dir="auto">{question}</h3>
        {options.length ? (
          <div className="gate-options">
            {options.map((o) => <button key={o} className="opt" dir="auto" disabled={!canSend} onClick={() => onPick(o)}>{o}</button>)}
          </div>
        ) : null}
        <p className="t3 small">{t('q_typeIt')}</p>
      </div>
    </Node>
  )
}
