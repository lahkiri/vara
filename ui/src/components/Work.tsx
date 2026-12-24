import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { LangContext, useT, type Key } from '../i18n'
import { useResource, type LiveEvent } from '../hooks'
import type { WorkTab } from '../layout'
import type { SwarmRunModel } from '../swarm-model'
import { formatCost, formatTokens } from '../transcript'
import type { BrowserNow, Changes, Insights, McpServerRow, SessionView, SkillRow, Workspace } from '../types'
import { AgentsPanel, type SwarmLimitsView } from './AgentsPanel'
import { Browser } from './Browser'
import { ChangesTab } from './ChangesTab'
import { FilesTab } from './FilesTab'
import { ChatMemory } from './Memory'
import { Preview } from './Preview'
import { ProofTab } from './ProofTab'
import { Part, Row, Rows, Toggle } from './rows'
import { PlanUsage, simpleFlag } from './Simple'
import { LogTab, TerminalTab } from './TerminalTab'
import { Icon, Menu, MenuItem } from './ui'
import { WorkspaceMove } from './Workspaces'

function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0
  return (
    <div className="meter-row">
      <span>{label}</span>
      <span className="t3 num">{formatTokens(value)}{max > 0 ? ` / ${formatTokens(max)}` : ''}</span>
      {max > 0 ? <div className="mt" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}><i className={pct >= 90 ? 'is-bad' : pct >= 70 ? 'is-warn' : ''} style={{ width: `${pct}%` }} /></div> : null}
    </div>
  )
}

/** What this session cost and what it had room for. */
function CostTab({ view, insights }: { view: SessionView; insights: Insights | null }) {
  const t = useT()
  const u = view.usage
  const c = insights?.cost
  const sv = insights?.savings
  const b = insights?.budget
  const cost = formatCost(u.costUsd, u.costPartial)
  const money = (v: number | null): string => (v === null ? t('unknown') : `≈ $${v.toFixed(v < 0.01 ? 4 : 2)}`)
  const saved: Array<[string, string]> = []
  if (sv) {
    if (c?.cachedTokens) saved.push([t('sv_cache'), `${money(sv.cacheUsd)}${c.cacheHitPercent !== null ? `, ${c.cacheHitPercent}%` : ''}`])
    if (sv.compactedTokens) saved.push([t('sv_compact'), `${formatTokens(sv.compactedTokens)} ${t('tokens')}, ${money(sv.compactUsd)}`])
    if (sv.dedupedReads) saved.push([t('sv_reads'), String(sv.dedupedReads)])
    if (sv.cheapCalls) saved.push([t('sv_cheap'), String(sv.cheapCalls)])
    if (sv.subagents) saved.push([t('sv_sub'), String(sv.subagents)])
  }
  const kv = (rows: Array<[string, ReactNode]>): ReactNode => <table className="tb"><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{v}</td></tr>)}</tbody></table>
  return (
    <div className="proof">
      <h1 className="num">{cost ?? t('co_unknown')}</h1>
      <p className="t2">{cost === null && u.modelCalls > 0 ? t(u.inputTokens !== null || c?.inputTokens ? 'co_noPrice' : 'costUnknownHelp') : t('co_sub', { n: u.modelCalls })}</p>
      <Part title={t('co_tokens')}>
        {kv([[t('tokensIn'), formatTokens(u.inputTokens)], ...(c?.cachedTokens ? [[t('tokensCached'), formatTokens(c.cachedTokens)] as [string, ReactNode]] : []), [t('tokensOut'), formatTokens(u.outputTokens)], [t('co_toolCalls'), u.toolCalls]])}
      </Part>
      {insights ? (
        <Part title={t('co_room')} about={`${t('ctx_window', { n: formatTokens(insights.context.windowTokens) })}${t('comma')}${t(`ctx_src_${insights.context.source}` as Key)}`}>
          <Meter value={insights.context.usedTokens} max={insights.context.requestBudgetTokens} label={t('contextTitle')} />
          {b ? <Meter value={b.turns} max={b.maxTurns} label={t('a_turns')} /> : null}
          {b ? <Meter value={b.modelCalls} max={b.maxModelCalls} label={t('co_modelCalls')} /> : null}
        </Part>
      ) : null}
      <Part title={t('sv_title')}>{saved.length ? kv(saved) : <p className="t3">{t('sv_none')}</p>}</Part>
    </div>
  )
}

/** What this one session may use. Other sessions keep their own. */
function ToolsTab({ view, tools, owner }: { view: SessionView; tools: NonNullable<WorkProps['tools']>; owner: boolean }) {
  const t = useT()
  const ws = useResource<Workspace[]>(owner ? '/api/workspaces' : null)
  const skills = tools.skills.filter((s) => s.enabled)
  const servers = tools.servers.filter((s) => s.enabled)
  return (
    <div className="proof">
      <h1>{t('tl_title')}</h1>
      <p className="t2">{t('st_help')}</p>
      {ws.data?.length ? (
        <Rows><Row label={t('ws_title')} help={t('tl_ws')}><WorkspaceMove sessionId={view.id} current={view.workspaceId} list={ws.data} onMoved={() => window.dispatchEvent(new Event('vara:sessions-changed'))} /></Row></Rows>
      ) : null}
      <Part title={t('t_tools')}>
        <Rows>
          {servers.map((s) => <Toggle key={s.name} label={<bdi dir="ltr">{s.name}</bdi>} help={t('st_tools', { n: s.tools })} on={!view.disabledMcp.includes(s.name)} onChange={(v) => tools.onToggle('mcp', s.name, v)} />)}
          {servers.length ? null : <p className="t3 pad">{t('st_none')}</p>}
        </Rows>
      </Part>
      <Part title={t('t_skills')}>
        <Rows>
          {skills.map((s) => <Toggle key={s.name} label={<bdi dir="ltr">{s.name}</bdi>} help={s.description} on={!view.disabledSkills.includes(s.name)} onChange={(v) => tools.onToggle('skill', s.name, v)} />)}
          {skills.length ? null : <p className="t3 pad">{t('st_none')}</p>}
        </Rows>
      </Part>
      {owner ? <ChatMemory sessionId={view.id} /> : null}
    </div>
  )
}

export interface WorkProps {
  view: SessionView
  insights: Insights | null
  changes: Changes | null
  reloadChanges: () => void
  events: LiveEvent[]
  tab: WorkTab
  onTab: (t: WorkTab) => void
  onClose: () => void
  /** Show the conversation as the first tab (one column). */
  talk?: { on: boolean; show: () => void }
  owner: boolean
  swarm: SwarmRunModel[]
  swarmLimits: SwarmLimitsView | null
  busy: boolean
  onPause: () => void
  onStop: () => void
  onCancelAgents: (id?: string) => void
  onForgetRule?: (id: string) => void
  onSend?: (text: string) => void
  /** VARA's browser in this chat; absent where the host has none to offer. */
  browser?: { now: BrowserNow | null; /** The session being worked in: only its picture is fetched. */ focused: boolean; take: boolean; onTook: () => void }
  focusFile?: { path: string; n: number }
  focusCommand?: { id: string; n: number }
  /** Owner only: per-session switches. */
  tools?: { skills: SkillRow[]; servers: McpServerRow[]; onToggle: (kind: 'skill' | 'mcp', name: string, enabled: boolean) => void }
}

const LABEL: Record<WorkTab, Key> = { proof: 'tab_proof', changes: 'tab_changes', terminal: 'tab_terminal', preview: 'tab_preview', browser: 'tab_browser', files: 'tab_files', agents: 'tab_agents', cost: 'tab_cost', tools: 'tab_tools', log: 'tab_log' }

/** The tabs over the work, and in one column over the conversation too. The rarely needed ones live under More. */
/** How many tabs from the start fit in `room`, when the chosen one (if it is further back) needs its place too. */
export function fitting(widths: number[], room: number, chosen: number, chosenWidth: number): number {
  if (room <= 0) return widths.length
  for (let n = widths.length; n > 1; n--) {
    const used = widths.slice(0, n).reduce((a, b) => a + b, 0) + (chosen < 0 || chosen >= n ? chosenWidth : 0)
    if (used <= room) return n
  }
  return 1
}

export function WorkTabs(p: WorkProps) {
  const t = useT()
  const { lang } = useContext(LangContext)
  const simple = simpleFlag.on
  const mine = p.owner && !p.view.participant
  const agents = p.swarm.at(-1)?.agents.length ?? 0
  const live = p.swarm.some((r) => r.live)
  const usage = lang === 'ar' ? 'الاستهلاك' : 'Usage'
  const main: WorkTab[] = ['proof', 'changes', ...(agents && !simple ? (['agents'] as WorkTab[]) : []), 'terminal', ...(mine ? (['preview', ...(p.browser ? ['browser'] : []), 'files'] as WorkTab[]) : [])]
  const rest: WorkTab[] = [...(simple || agents ? [] : (['agents'] as WorkTab[])), 'cost', ...(p.tools && !simple ? (['tools'] as WorkTab[]) : []), ...(simple ? [] : (['log'] as WorkTab[]))]
  // In one column there is room for three; elsewhere as many as fit the panel (their widths are measured, languages and
  // panel sizes differ). The chosen one always shows; the rest are under More.
  const bar = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ room: number; tabs: Partial<Record<WorkTab, number>> }>({ room: 0, tabs: {} })
  useLayoutEffect(() => {
    const el = bar.current
    if (!el || p.talk) return
    const measure = (): void =>
      setSize((was) => {
        const tabs = { ...was.tabs }
        for (const b of el.querySelectorAll<HTMLElement>('[id^="wtab-"]')) tabs[b.id.slice(5) as WorkTab] = b.offsetWidth
        // Kept free: the More button, the button that hides the panel, the bar's own padding.
        const now = { room: el.clientWidth - 130, tabs }
        return JSON.stringify(now) === JSON.stringify(was) ? was : now
      })
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    return () => seen.disconnect()
  }, [!!p.talk, agents, lang, p.tab, p.view.proof?.total, p.changes?.files.length])
  const cut = p.talk ? 2 : fitting(main.map((x) => size.tabs[x] ?? 0), size.room, main.indexOf(p.tab), size.tabs[p.tab] ?? 0)
  let shown = main.slice(0, cut)
  let more = [...main.slice(cut), ...rest]
  if (!shown.includes(p.tab) && (!p.talk || !p.talk.on)) ((shown = [...shown, p.tab]), (more = more.filter((x) => x !== p.tab)))
  const chosen = p.talk?.on ? null : p.tab
  const n = (x: WorkTab): ReactNode => {
    const pr = p.view.proof
    if (x === 'proof' && pr?.total) return `${pr.proven}/${pr.total}`
    if (x === 'changes' && p.changes?.files.length) return p.changes.files.length
    if (x === 'agents' && agents) return <span className={live ? 'run' : ''}>{agents}</span>
    return null
  }
  /** A browser is open: seen on its tab, wherever the person is. */
  const seen = p.browser?.now?.open ? p.browser.now : null
  const dot = (x: WorkTab): ReactNode =>
    x === 'browser' && seen ? <><i className={`dot tab-dot st-${seen.ask ? 'wait' : seen.holder === 'agent' && p.busy ? 'run' : 'part'}`} aria-hidden="true" /><span className="sr-only">{t(seen.ask ? 'bw_needs' : seen.holder === 'person' ? 'bw_youHave' : 'bw_agentHas')}</span></> : null
  const name = (x: WorkTab): string => (simple && x === 'cost' ? usage : t(LABEL[x]))
  const onKey = (e: React.KeyboardEvent): void => {
    const rtl = document.documentElement.dir === 'rtl'
    const d = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0
    if (!d || !chosen) return
    e.preventDefault()
    const next = shown[(shown.indexOf(chosen) + d + shown.length) % shown.length]!
    p.onTab(next)
    setTimeout(() => document.getElementById(`wtab-${next}`)?.focus(), 0)
  }
  return (
    <div className="tabs" ref={bar}>
      <div className="tablist" role="tablist" aria-label={t('wb_work')} onKeyDown={onKey}>
        {p.talk ? <button role="tab" aria-selected={p.talk.on} className={`tab${p.talk.on ? ' on' : ''}`} onClick={p.talk.show}>{t('tab_session')}</button> : null}
        {shown.map((x) => (
          <button key={x} role="tab" id={`wtab-${x}`} aria-controls="work-pane" aria-selected={chosen === x} tabIndex={chosen === x || !chosen ? 0 : -1} className={`tab${chosen === x ? ' on' : ''}`} onClick={() => p.onTab(x)}>
            {name(x)}
            {n(x) !== null ? <span className="t3 num">{n(x)}</span> : null}
            {dot(x)}
          </button>
        ))}
      </div>
      {more.length ? (
        <Menu label={t('more')} className="tab" trigger={<>{t('more')}<Icon name="caret" size={13} /></>}>
          {(close) => more.map((x) => <MenuItem key={x} onClick={() => (close(), p.onTab(x))}>{name(x)}{n(x) !== null ? <span className="t3 num"> {n(x)}</span> : null}{dot(x)}</MenuItem>)}
        </Menu>
      ) : null}
      <span className="sp" />
      {p.talk ? null : <button className="icon-btn" onClick={p.onClose} aria-label={t('wb_hideWork')} title={`${t('wb_hideWork')} (Ctrl .)`}><Icon name="panel" /></button>}
    </div>
  )
}

export function WorkPane(p: WorkProps) {
  const mine = p.owner && !p.view.participant
  const canUndo = p.view.can.send && !p.busy
  const body = (): ReactNode => {
    switch (p.tab) {
      case 'proof':
        return <ProofTab view={p.view} sessionId={p.view.id} onChanges={() => p.onTab('changes')} canUndo={canUndo && !!p.changes?.files.length} reload={p.reloadChanges} {...(p.onSend && p.view.can.send ? { onSend: p.onSend } : {})} {...(p.onForgetRule ? { onForgetRule: p.onForgetRule } : {})} />
      case 'changes':
        return <ChangesTab sessionId={p.view.id} changes={p.changes} reload={p.reloadChanges} canUndo={canUndo} {...(p.focusFile ? { focus: p.focusFile } : {})} />
      case 'terminal':
        return <TerminalTab view={p.view} owner={p.owner} {...(p.focusCommand ? { focus: p.focusCommand } : {})} />
      case 'preview':
        return mine ? <Preview sessionId={p.view.id} /> : null
      case 'browser':
        return mine && p.browser ? <Browser sessionId={p.view.id} focused={p.browser.focused} take={p.browser.take} onTook={p.browser.onTook} /> : null
      case 'files':
        return mine ? <FilesTab sessionId={p.view.id} changes={p.changes} /> : null
      case 'agents':
        return <AgentsPanel mine={p.view.agents} runs={p.swarm} limits={p.swarmLimits} canControl={p.view.can.pause} busy={p.busy} onPause={p.onPause} onStop={p.onStop} onCancel={p.onCancelAgents} />
      case 'cost':
        return simpleFlag.on ? <div className="proof"><PlanUsage view={p.view} /></div> : <CostTab view={p.view} insights={p.insights} />
      case 'tools':
        return p.tools ? <ToolsTab view={p.view} tools={p.tools} owner={mine} /> : null
      case 'log':
        return <LogTab events={p.events} />
    }
  }
  return <div className="work-pane" id="work-pane" role="tabpanel" aria-labelledby={`wtab-${p.tab}`} key={p.tab}>{body()}</div>
}
