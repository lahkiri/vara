import { FileBrowser } from './FileBrowser'
import { useContext } from 'react'
import { PlanUsage, simpleFlag } from './Simple'
import { LangContext, useT, type Key } from '../i18n'
import { changedFiles, formatCost, formatTokens, relativeTime } from '../transcript'
import type { Insights, McpServerRow, SessionView, SkillRow } from '../types'
import { SessionTools } from './SessionTools'
import { ChatMemory } from './Memory'
import { Icon } from './ui'
import { useResource } from '../hooks'
import { WorkspaceMove } from './Workspaces'
import type { Workspace } from '../types'
import { AgentsPanel, type SwarmLimitsView } from './AgentsPanel'
import { ProofReceipt, ruleLine } from './ProofReceipt'
import type { SideTab } from '../layout'
import type { SwarmRunModel } from '../swarm-model'

export type PanelTab = SideTab

function Gauge({ value, max, label, tone }: { value: number; max: number; label: string; tone?: 'warn' | 'err' }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0
  const t = tone ?? (pct >= 90 ? 'err' : pct >= 70 ? 'warn' : undefined)
  return (
    <div className="gauge-row">
      <div className="gauge-label">
        <span>{label}</span>
        <span className="muted num">
          {formatTokens(value)} / {max > 0 ? formatTokens(max) : '∞'}
        </span>
      </div>
      <div className="gauge" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
        <i className={t ? `g-${t}` : ''} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** Which workspace this chat is in (the owner's own chats). Hidden when the host has workspaces off or there are none. */
function WorkspaceSection({ view }: { view: SessionView }) {
  const t = useT()
  const list = useResource<Workspace[]>('/api/workspaces')
  if (!list.data?.length) return null
  return (
    <section>
      <h3>{t('ws_title')}</h3>
      <WorkspaceMove sessionId={view.id} current={view.workspaceId} list={list.data} onMoved={() => window.dispatchEvent(new Event('vara:sessions-changed'))} />
    </section>
  )
}

function Proof({ view, insights, onForgetRule }: { view: SessionView; insights: Insights | null; onForgetRule?: (id: string) => void }) {
  const t = useT()
  const verified = new Set(view.verified)
  const work = view.intent !== 'chat' && view.intent !== 'question'
  const b = insights?.budget
  return (
    <>
      {view.proofReceipt ? <ProofReceipt receipt={view.proofReceipt} /> : null}
      {view.approvalRules?.length ? (
        <section>
          <h3>
            {t('ap_rules')} <span className="count">{view.approvalRules.length}</span>
          </h3>
            <ul className="approval-rules">
              {view.approvalRules.map((r) => (
                <li key={r.id}>
                  <span dir="auto">{ruleLine(r, t)}</span>
                  {r.expiresAt ? <span className="muted"> · {relativeTime(r.expiresAt)}</span> : null}
                  {onForgetRule ? (
                    <button type="button" className="link-btn" onClick={() => onForgetRule(r.id)}>
                      {t('ap_forget')}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
        </section>
      ) : null}
      {view.plan?.length ? (
        <section>
          <h3>{t('plan_title')}</h3>
          <ul className="reqs">
            {view.plan.map((p, i) => (
              <li key={i} className={p.status === 'done' ? 'done' : p.status === 'in_progress' ? 'doing' : ''}>
                <span className="req-mark">{p.status === 'done' ? <Icon name="check" size={13} /> : p.status === 'in_progress' ? <span className="pulse" /> : null}</span>
                <span dir="auto">{p.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* The receipt above already says who checked the work; this line is for a host that sends no receipt. */}
      {!view.proofReceipt && view.state === 'completed' && view.checkedBy !== undefined ? (
        <p className={`verify-note ${view.checkedBy ? 'is-ok' : 'is-warn'}`} role="note">
          <Icon name={view.checkedBy ? 'check' : 'shield'} size={14} />
          {view.checkedBy ? (
            <span>
              {t('verify_checked')} <code dir="ltr">{view.checkedBy}</code>
            </span>
          ) : (
            <span>{t('verify_unchecked')}</span>
          )}
        </p>
      ) : null}

      {work ? (
        <section>
          <h3>{t('requirements')}</h3>
          {view.requirements.length ? (
            <ul className="reqs">
              {view.requirements.map((r, i) => (
                <li key={i} className={verified.has(String(i + 1)) ? 'done' : ''}>
                  <span className="req-mark">{verified.has(String(i + 1)) ? <Icon name="check" size={13} /> : null}</span>
                  <span dir="auto">{r.replace(/^The stated objective is achieved and verified:\s*/, '').replace(/^\[follow-up \w+\]\s*/, '')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t('empty')}</p>
          )}
        </section>
      ) : null}

      {work && insights && insights.evidence.length ? (
        <section>
          <h3>
            {t('evidence')} <span className="count">{insights.budget.evidence}</span>
          </h3>
          <ol className="evidence">
            {[...insights.evidence].reverse().map((e, i) => (
              <li key={`${e.at}-${i}`} className={e.ok ? 'ok' : 'bad'}>
                <span className="ev-mark" role="img" aria-label={e.ok ? t('ok') : t('failed')}>
                  <Icon name={e.ok ? 'check' : 'x'} size={12} />
                </span>
                <div className="ev-main">
                  <div className="ev-title">
                    <span>{t(`ev_${e.kind}` as Key)}</span>
                    <span className="muted">{relativeTime(e.at)}</span>
                  </div>
                  {e.command ? (
                    <code className="ev-cmd" dir="ltr">
                      {e.command}
                      {e.exitCode !== undefined ? ` → ${e.exitCode}` : ''}
                    </code>
                  ) : null}
                  {e.files?.length ? <span className="muted ev-files" dir="ltr">{e.files.slice(0, 3).join(', ')}{e.files.length > 3 ? ` +${e.files.length - 3}` : ''}</span> : null}
                  {e.output ? (
                    <details>
                      <summary>{t('output')}</summary>
                      <pre dir="ltr">{e.output}</pre>
                    </details>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {b ? (
        <section>
          <h3>{t('limits')}</h3>
          <Gauge value={b.turns} max={b.maxTurns} label={t('a_turns')} />
          <Gauge value={b.modelCalls} max={b.maxModelCalls} label={t('calls')} />
          <Gauge value={insights.context.usedTokens} max={insights.context.requestBudgetTokens} label={t('contextTitle')} />
          <dl className="kv">
            <dt>{t('st_minutes')}</dt>
            <dd className="num">{b.maxMinutes}</dd>
            <dt>{t('evidence')}</dt>
            <dd className="num">{b.evidence}</dd>
          </dl>
        </section>
      ) : null}
    </>
  )
}

function Cost({ view, insights }: { view: SessionView; insights: Insights | null }) {
  const t = useT()
  const u = view.usage
  const cost = formatCost(u.costUsd, u.costPartial)
  const sv = insights?.savings
  const c = insights?.cost
  const money = (v: number | null): string => (v === null ? t('unknown') : `≈ $${v.toFixed(v < 0.01 ? 4 : 2)}`)
  const rows: Array<[string, string]> = []
  if (sv) {
    if (c?.cachedTokens) rows.push([t('sv_cache'), `${money(sv.cacheUsd)}${c.cacheHitPercent !== null ? ` · ${c.cacheHitPercent}%` : ''}`])
    if (sv.compactedTokens) rows.push([t('sv_compact'), `${formatTokens(sv.compactedTokens)} ${t('tokens')} · ${money(sv.compactUsd)}`])
    if (sv.dedupedReads) rows.push([t('sv_reads'), String(sv.dedupedReads)])
    if (sv.cheapCalls) rows.push([t('sv_cheap'), String(sv.cheapCalls)])
    if (sv.subagents) rows.push([t('sv_sub'), String(sv.subagents)])
  }
  return (
    <>
      <section>
        <div className="big-number" aria-label={t('cost')}>
          {cost ?? '—'}
        </div>
        {cost === null && u.modelCalls > 0 ? <p className="muted small">{t('costUnknownHelp')}</p> : null}
        <dl className="kv">
          <dt>{t('calls')}</dt>
          <dd>{u.modelCalls}</dd>
          <dt>{t('tools')}</dt>
          <dd>{u.toolCalls}</dd>
          <dt>{t('tokensIn')}</dt>
          <dd>{formatTokens(u.inputTokens)}</dd>
          {c?.cachedTokens ? (
            <>
              <dt>{t('tokensCached')}</dt>
              <dd>{formatTokens(c.cachedTokens)}</dd>
            </>
          ) : null}
          <dt>{t('tokensOut')}</dt>
          <dd>{formatTokens(u.outputTokens)}</dd>
        </dl>
      </section>

      <section>
        <h3>{t('sv_title')}</h3>
        {rows.length ? (
          <dl className="kv">
            {rows.map(([k, v]) => (
              <div key={k} className="kv-row">
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="muted small">{t('sv_none')}</p>
        )}
      </section>

      {insights ? (
        <section>
          <h3>{t('contextTitle')}</h3>
          <Gauge value={insights.context.usedTokens} max={insights.context.requestBudgetTokens} label={`~${insights.context.percent}%`} />
          <p className="muted small">
            {t('ctx_window', { n: formatTokens(insights.context.windowTokens) })} · {t(`ctx_src_${insights.context.source}` as Key)}
          </p>
        </section>
      ) : null}
    </>
  )
}

function Files({ view, browse }: { view: SessionView; browse: boolean }) {
  const t = useT()
  const files = changedFiles(view)
  const changed = files.length ? (
    <section>
      <h3>
        {t('files')} <span className="count">{files.length}</span>
      </h3>
      <ul className="files" dir="ltr">
        {files.map((f) => (
          <li key={f.path}>
            <span className={`op op-${f.op}`}>{f.op === 'del' ? '−' : f.op === 'new' ? '+' : '~'}</span>
            <span className="path">{f.path}</span>
          </li>
        ))}
      </ul>
    </section>
  ) : null
  // The owner browses the whole working folder (changed files are marked in it); others see what changed.
  if (browse)
    return (
      <>
        <section>
          <h3>{t('fb_title')}</h3>
          <FileBrowser sessionId={view.id} changed={new Set(files.map((f) => f.path))} />
        </section>
        {changed}
      </>
    )
  return changed ?? <p className="muted">{t('files_none')}</p>
}

export interface PanelProps {
  view: SessionView
  insights: Insights | null
  tab: PanelTab
  onTab: (t: PanelTab) => void
  owner?: boolean
  onClose?: () => void
  swarm: SwarmRunModel[]
  swarmLimits?: SwarmLimitsView | null
  busy: boolean
  onPause: () => void
  onStop: () => void
  onCancelAgents: (id?: string) => void
  onForgetRule?: (id: string) => void
  /** Owner only: per-session switches. */
  tools?: { skills: SkillRow[]; servers: McpServerRow[]; onToggle: (kind: 'skill' | 'mcp', name: string, enabled: boolean) => void }
}

/** The side panel of the focused session: proof, cost, agents, files and tools. */
export function Panel({ view, insights, tab, onTab, owner, tools, swarm, swarmLimits, busy, onPause, onStop, onCancelAgents, onForgetRule, onClose }: PanelProps) {
  const t = useT()
  const files = changedFiles(view).length
  const live = swarm.some((r) => r.live)
  const agentsN = swarm.length ? swarm[swarm.length - 1]!.agents.length : 0
  const simple = simpleFlag.on
  const { lang } = useContext(LangContext)
  // Simple hosted interface: no sub-agents and no per-session tool switches to show.
  const tabs: Array<[PanelTab, Key]> = [
    ['proof', 'tab_proof'],
    ['cost', 'tab_cost'],
    ...(simple ? [] : ([['agents', 'tab_agents']] as Array<[PanelTab, Key]>)),
    ['files', 'tab_files'],
    ...(tools && !simple ? ([['tools', 'tab_tools']] as Array<[PanelTab, Key]>) : []),
  ]
  const cur = tabs.some(([id]) => id === tab) ? tab : 'proof'
  const onKey = (e: React.KeyboardEvent): void => {
    const rtl = document.documentElement.dir === 'rtl'
    const d = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0
    const i = tabs.findIndex(([id]) => id === cur)
    if (d) {
      e.preventDefault()
      const next = tabs[(i + d + tabs.length) % tabs.length]![0]
      onTab(next)
      setTimeout(() => document.getElementById(`ptab-${next}`)?.focus(), 0)
    }
  }
  return (
    <div className="panel">
      <div className="panel-tabs">
        <div className="panel-tablist" role="tablist" aria-label={t('details')} onKeyDown={onKey}>
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" id={`ptab-${id}`} aria-controls={`ppane-${id}`} aria-selected={cur === id} tabIndex={cur === id ? 0 : -1} className={cur === id ? 'on' : ''} onClick={() => onTab(id)}>
            {simple && id === 'cost' ? (lang === 'ar' ? 'الاستهلاك' : 'Usage') : t(label)}
            {id === 'files' && files ? <span className="count">{files}</span> : null}
            {id === 'agents' && agentsN ? <span className={`count${live ? ' count-live' : ''}`}>{agentsN}</span> : null}
          </button>
        ))}
        </div>
        {onClose ? (
          <button className="icon-btn panel-close" onClick={onClose} aria-label={t('close')} title={t('close')}>
            <Icon name="x" size={16} />
          </button>
        ) : null}
      </div>
      <div className="panel-body" role="tabpanel" id={`ppane-${cur}`} aria-labelledby={`ptab-${cur}`}>
        {cur === 'proof' && owner && !view.participant && !simple ? <WorkspaceSection view={view} /> : null}
        {cur === 'proof' ? <Proof view={view} insights={insights} onForgetRule={onForgetRule} /> : null}
        {cur === 'cost' ? simple ? <PlanUsage view={view} /> : <Cost view={view} insights={insights} /> : null}
        {cur === 'agents' ? <AgentsPanel mine={view.agents} runs={swarm} limits={swarmLimits ?? null} canControl={view.can.pause} busy={busy} onPause={onPause} onStop={onStop} onCancel={onCancelAgents} /> : null}
        {cur === 'files' ? <Files view={view} browse={!!owner && !view.participant} /> : null}
        {cur === 'tools' && tools ? <SessionTools view={view} skills={tools.skills} servers={tools.servers} onToggle={tools.onToggle} /> : null}
        {cur === 'tools' && tools && owner && !view.participant ? <ChatMemory sessionId={view.id} /> : null}
      </div>
    </div>
  )
}
