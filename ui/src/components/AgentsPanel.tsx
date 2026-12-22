import { Fragment, useEffect, useMemo, useState } from 'react'
import { useT, type Key } from '../i18n'
import { countStatus, elapsedMs, formatDuration, runStatus, runTotals, traceLayout, type AgentRow, type AgentStatus, type SwarmRunModel } from '../swarm-model'
import { UNDER_A_CENT } from '../transcript'
import { Markdown } from './Markdown'
import { Button, CopyButton } from './ui'
import { Picker } from './Picker'
import { AgentChips, AgentTag } from './MyAgents'
import type { AgentChip } from '../types'

export interface SwarmLimitsView {
  maxTasks: number
  maxParallel: number
  maxModelCalls: number
  maxCostUsd: number | null
}

const STATUS_KEY: Record<AgentStatus, Key> = { waiting: 'sw_waiting', running: 'ag_running', done: 'ag_done', failed: 'ag_failed', skipped: 'sw_skipped' }

/** One tick per second while something is running, so elapsed times move. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return now
}

const money = (n: number): string => (n > 0 && n < 0.01 ? UNDER_A_CENT : `$${n.toFixed(2)}`)

function costText(run: SwarmRunModel, unknown: string): string | null {
  if (run.costUsd === undefined && run.costAtLeast === undefined) return null
  if (run.costUsd !== null && run.costUsd !== undefined) return money(run.costUsd)
  return run.costAtLeast !== undefined ? `${unknown} (≥ ${money(run.costAtLeast)})` : unknown
}

/** The clock above the lanes: a few round marks from the start to now. */
export function axis(ms: number): string[] {
  const s = Math.max(1, Math.round(ms / 1000))
  const step = [5, 10, 15, 30, 60, 120, 300, 600, 1200, 3600].find((x) => s / x <= 5) ?? Math.ceil(s / 5)
  const out: string[] = []
  for (let at = 0; at <= s; at += step) out.push(at === 0 ? '0' : at % 60 ? `${at}s` : `${at / 60}m`)
  return out
}

/** Who did what, beside when they did it. Choosing a row opens what the agent reported. */
function AgentLine({ a, lane, now, open, onToggle, onCancel, mine }: { a: AgentRow; lane: { x0: number; x1: number; timed: boolean }; now: number; open: boolean; onToggle: () => void; onCancel?: () => void; mine?: AgentChip[] | undefined }) {
  const t = useT()
  const ms = elapsedMs(a, now)
  const own = a.role ? mine?.find((m) => m.name.toLowerCase() === a.role!.toLowerCase()) : undefined
  const label = a.role ?? a.id
  return (
    <Fragment>
      <button className="gn" onClick={onToggle} aria-expanded={open} aria-label={`${label}: ${a.title}, ${a.cancelled ? t('ag_cancelled') : t(STATUS_KEY[a.status])}`}>
        <span className="gn-name">
          {own ? <span><AgentTag name={own.name} color={own.color} /></span> : <b className="clip" dir="auto">{label}</b>}
          <span className="t3 small clip" dir="auto">{a.title}</span>
        </span>
        <span className="lane"><i className={`is-${a.status}`} style={{ insetInlineStart: `${lane.x0 * 100}%`, inlineSize: `${Math.max(1, (lane.x1 - lane.x0) * 100)}%` }} /></span>
        <span className="num t2 small">{ms !== null ? formatDuration(ms) : ''}</span>
        <span className="num small">{a.costUsd === undefined ? '' : a.costUsd === null ? <span className="t3">{t('unknown')}</span> : money(a.costUsd)}</span>
      </button>
      {open ? (
        <div className="gn-open">
          <p className="t3 small">
            {a.cancelled ? t('ag_cancelled') : t(STATUS_KEY[a.status])}
            {a.kind ? <>{t('comma')}{t(a.kind === 'work' ? 'ag_kind_work' : 'ag_kind_explore')}</> : null}
            {a.steps ? <>{t('comma')}{t('ag_steps', { n: a.steps })}</> : null}
            {a.calls !== undefined ? <>{t('comma')}{a.calls} {t('calls')}</> : null}
            {a.dependsOn.length ? <>{t('comma')}{t('ag_after')} <bdi dir="ltr">{a.dependsOn.join(', ')}</bdi></> : null}
          </p>
          {onCancel && a.status === 'running' ? <button className="link" onClick={onCancel}>{t('ag_cancelOne')}</button> : null}
        </div>
      ) : null}
    </Fragment>
  )
}

/**
 * Every sub-agent run of the session, live: a run is a small team with roles and dependencies. The lanes show who ran
 * when; under them is what each one found. An agent's cost appears when the engine reports it, never before.
 */
export function AgentsPanel({ runs, limits, canControl, busy, onPause, onStop, onCancel, mine }: {
  /** The agents this chat can call with @Name: listed when nothing ran yet, and their colour on their rows. */
  mine?: AgentChip[]
  runs: SwarmRunModel[]
  limits?: SwarmLimitsView | null
  canControl: boolean
  busy: boolean
  onPause: () => void
  onStop: () => void
  /** Cancel one agent by its task id, or every agent of the swarm; the session itself carries on. */
  onCancel: (id?: string) => void
}) {
  const t = useT()
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [confirm, setConfirm] = useState(false)
  const latest = runs[runs.length - 1]
  const [runKey, setRunKey] = useState<string | null>(null)
  const run = runs.find((r) => r.key === runKey) ?? latest
  const anyLive = runs.some((r) => r.live)
  const now = useNow(anyLive)
  const lanes = useMemo(() => (run ? traceLayout(run, now) : []), [run, now])

  // A new run takes the view over unless the person picked an older one on purpose.
  useEffect(() => {
    if (latest && (!runKey || !runs.some((r) => r.key === runKey))) setRunKey(latest.key)
  }, [latest?.key, runs.length])
  useEffect(() => {
    if (!anyLive) setConfirm(false)
  }, [anyLive])

  if (!run) {
    return (
      <div className="proof">
        <h1>{t('ag_emptyTitle')}</h1>
        <p className="t2">{t('ag_emptyBody')}</p>
        <p className="gate-cmd" dir="auto">{t('ag_emptyExample')} <CopyButton text={t('ag_emptyExample')} /></p>
        {limits ? <p className="t3">{t('ag_limits', { tasks: limits.maxTasks, par: limits.maxParallel, calls: limits.maxModelCalls })}</p> : null}
        <AgentChips agents={mine} />
      </div>
    )
  }

  const c = countStatus(run)
  const st = runStatus(run)
  const totals = runTotals(run)
  const cost = totals.any ? costText({ ...run, costUsd: totals.costUsd, ...(totals.costUsd === null && totals.atLeast > 0 ? { costAtLeast: totals.atLeast } : {}) }, t('unknown')) : null
  const dur = run.startedAt ? Math.max(0, (run.endedAt ?? (run.live ? now : run.startedAt)) - run.startedAt) : null
  const timed = lanes.some((l) => l.timed)
  const found = run.agents.filter((a) => a.report || a.detail)
  const id = (a: AgentRow): string => `${run.key}:${a.id}`
  return (
    <div className="proof">
      <header className="hd">
        <div>
          <h1>{run.live ? t('ag_headLive', { n: run.agents.length, m: c.running + c.waiting }) : t('ag_headDone', { n: run.agents.length })}</h1>
          <p className="t2">
            {st === 'failed' || st === 'partial' || st === 'rejected' ? <><span className="bad">{t(`ag_run_${st}` as Key)}</span>{t('comma')}</> : null}
            {cost ? (limits?.maxCostUsd ? t('ag_spentOf', { c: cost, max: money(limits.maxCostUsd) }) : t('ag_spent', { c: cost })) : t('ag_costLater')}
          </p>
        </div>
        {runs.length > 1 ? <Picker className="boxed" value={run.key} options={runs.map((r, i) => ({ value: r.key, label: `${t('ag_runN', { n: i + 1 })}${r.live ? ` (${t('ag_live')})` : ''}` }))} onChange={setRunKey} label={t('ag_runs')} /> : null}
        {canControl && run.live ? <Button onClick={() => onCancel()} title={t('ag_cancelNote')}>{t('ag_cancelAll')}</Button> : null}
      </header>
      {run.rejected ? <div className="inline-error" role="alert">{t('ag_rejected')}: {run.rejected}</div> : null}

      <div>
        <div className="gn gn-head" aria-hidden="true">
          <span>{t('ag_agent')}</span>
          <span className="gn-axis num">{timed && dur ? axis(dur).map((x) => <span key={x}>{x}</span>) : null}</span>
          <span>{t('ag_time')}</span>
          <span>{t('tab_cost')}</span>
        </div>
        {run.agents.map((a, i) => (
          <AgentLine key={a.id} a={a} lane={lanes[i]!} now={now} mine={mine} open={!!open[id(a)]} onToggle={() => setOpen((o) => ({ ...o, [id(a)]: !o[id(a)] }))} {...(canControl && run.live ? { onCancel: () => onCancel(a.id) } : {})} />
        ))}
      </div>
      {timed ? null : <p className="t3 small">{t('ag_schematic')}</p>}

      <h2>{t('ag_found')}</h2>
      {found.length ? (
        <ul className="plan">
          {found.map((a) => (
            <li key={a.id} className="found">
              <b dir="auto" className="clip">{a.role ?? a.id}</b>
              <div dir="auto">{a.report ? <Markdown text={a.report} /> : <span className="t2">{a.detail}</span>}</div>
              <span className={a.status === 'done' ? 'ok' : a.status === 'failed' ? 'bad' : a.status === 'running' ? 'run' : 't3'}>{a.cancelled ? t('ag_cancelled') : t(STATUS_KEY[a.status])}</span>
            </li>
          ))}
        </ul>
      ) : <p className="t3">{t('ag_noReportYet')}</p>}

      {run.merged && !run.rejected ? (
        <details className="merged"><summary className="t2">{t('ag_merged')}</summary><CopyButton text={run.merged} /><pre className="gate-cmd" dir="auto">{run.merged}</pre></details>
      ) : null}
      {canControl && run.live ? (
        <div className="bar">
          <Button kind="ghost" onClick={onPause} disabled={!busy}>{t('ag_pauseSession')}</Button>
          {confirm ? (
            <>
              <Button kind="danger" onClick={() => (setConfirm(false), onStop())}>{t('ag_stopConfirm')}</Button>
              <Button kind="ghost" onClick={() => setConfirm(false)}>{t('cancel')}</Button>
            </>
          ) : <Button kind="danger" onClick={() => setConfirm(true)}>{t('ag_stopAll')}</Button>}
        </div>
      ) : null}
      <AgentChips agents={mine} />
      <span className="sr-only" aria-live="polite">{run.live ? t('ag_progress', { done: c.done + c.failed + c.skipped, total: run.agents.length }) : ''}</span>
    </div>
  )
}
