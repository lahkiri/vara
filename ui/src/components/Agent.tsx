import { useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { SettingsState } from '../types'
import { useAct } from './toast'
import { RowLabelContext, Switch } from './ui'

export function Row({ label, help, children }: { label: ReactNode; help?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <div className="srow">
      <div className="srow-label">
        <strong id={id}>{label}</strong>
        {help ? <span className="muted">{help}</span> : null}
      </div>
      <div className="srow-control">
        {/* The control inside is named by the row: "Tasks per call", not just "On" or nothing. */}
        <RowLabelContext.Provider value={id}>{children}</RowLabelContext.Provider>
      </div>
    </div>
  )
}

/** A number or text box that saves when you leave it (or press Enter) and says what is wrong in plain words. */
function Commit({ value, onCommit, kind = 'text', unit, list, placeholder }: { value: string; onCommit: (v: string) => Promise<boolean>; kind?: 'text' | 'number'; unit?: string; list?: string; placeholder?: string }) {
  const [v, setV] = useState(value)
  const [bad, setBad] = useState(false)
  const row = useContext(RowLabelContext)
  useEffect(() => setV(value), [value])
  const go = async (): Promise<void> => {
    if (v === value) return
    const ok = await onCommit(v)
    setBad(!ok)
    if (!ok) setV(value)
  }
  return (
    <span className="commit">
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => void go()}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), undefined)}
        inputMode={kind === 'number' ? 'numeric' : undefined}
        dir={kind === 'number' ? 'ltr' : 'auto'}
        list={list}
        placeholder={placeholder}
        aria-invalid={bad || undefined}
        aria-labelledby={row}
        className={kind === 'number' ? 'num' : undefined}
      />
      {unit ? <span className="muted">{unit}</span> : null}
    </span>
  )
}

/** Settings → Agent: how VARA decides what to do, and the limits it works within. */
export function AgentPanel({ state, set, models }: { state: SettingsState | null; set: (s: SettingsState) => void; models: string[] }) {
  const t = useT()
  const { act } = useAct()
  if (!state) return <p className="muted pad">{t('loading')}</p>

  const patch = async (body: unknown, ok = true): Promise<boolean> => {
    const r = await act('save', () => api<SettingsState>('PATCH', '/api/manage/settings', body), ok ? t('saved') : undefined)
    if (r) set(r)
    return !!r
  }
  const num = (path: (n: number) => unknown, min = 1) => async (v: string): Promise<boolean> => {
    const n = Number(v.trim())
    if (!Number.isInteger(n) || n < min) return patch(path(NaN)) // the server answers with the exact message
    return patch(path(n))
  }
  /** A work budget: a number, or switched off (0 = no limit). */
  const limit = (kind: 'task' | 'goal', field: 'maxTurns' | 'maxMinutes' | 'maxModelCalls', fallback: number, unit?: string) => {
    const v = state.budgets[kind][field]
    const set = (n: number) => ({ budgets: { [kind]: { [field]: n } } })
    return (
      <span className="limit-cell">
        <Switch checked={v > 0} label={t('a_limitOn')} onChange={(on) => void patch(set(on ? fallback : 0))} />
        {v > 0 ? <Commit kind="number" {...(unit ? { unit } : {})} value={String(v)} onCommit={num(set)} /> : <span className="muted">{t('a_noLimit')}</span>}
      </span>
    )
  }
  const budget = (kind: 'task' | 'goal') => {
    const d = kind === 'task' ? { maxTurns: 60, maxMinutes: 60, maxModelCalls: 300 } : { maxTurns: 400, maxMinutes: 240, maxModelCalls: 1500 }
    return (
      <>
        <Row label={t('a_turns')} help={t(kind === 'task' ? 'a_turnsTask' : 'a_turnsGoal')}>
          {limit(kind, 'maxTurns', d.maxTurns)}
        </Row>
        <Row label={t('a_minutes')} help={t('a_minutesHelp')}>
          {limit(kind, 'maxMinutes', d.maxMinutes, t('a_min'))}
        </Row>
        <Row label={t('a_calls')} help={t('a_callsHelp')}>
          {limit(kind, 'maxModelCalls', d.maxModelCalls)}
        </Row>
        {state.budgets[kind].maxTurns <= 0 && state.budgets[kind].maxMinutes <= 0 && state.budgets[kind].maxModelCalls <= 0 ? <p className="warn small">{t('a_noLimitWarn')}</p> : null}
      </>
    )
  }
  return (
    <div className="agent-panel">
      <datalist id="model-ids">
        {models.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <h3 className="sec">{t('a_behaviour')}</h3>
      <Row label={t('a_auto')} help={t('a_autoHelp')}>
        <Switch checked={state.agent.autoIntent} onChange={(v) => void patch({ agent: { autoIntent: v } })} label={state.agent.autoIntent ? t('on') : t('off')} />
      </Row>
      <Row label={t('a_mode')} help={t('a_modeHelp')}>
        <div className="seg" role="radiogroup" aria-label={t('a_mode')}>
          {(['plan', 'build'] as const).map((m) => (
            <button key={m} role="radio" aria-checked={state.agent.defaultMode === m} className={state.agent.defaultMode === m ? 'on' : ''} onClick={() => void patch({ agent: { defaultMode: m } })}>
              {t(m === 'plan' ? 'mode_plan' : 'mode_build')}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t('a_ask')} help={t('a_askHelp')}>
        <div className="seg" role="radiogroup" aria-label={t('a_ask')}>
          {(['risky', 'all', 'off'] as const).map((m) => (
            <button key={m} role="radio" aria-checked={state.agent.shellApproval === m} className={state.agent.shellApproval === m ? 'on' : ''} onClick={() => void patch({ agent: { shellApproval: m } })}>
              {t(m === 'risky' ? 'a_askRisky' : m === 'all' ? 'a_askAll' : 'a_askOff')}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t('a_privacy')} help={t('a_privacyHelp')}>
        <div className="seg" role="radiogroup" aria-label={t('a_privacy')}>
          {(['ask', 'block', 'open'] as const).map((m) => (
            <button key={m} role="radio" aria-checked={(state.agent.privacy ?? 'ask') === m} className={(state.agent.privacy ?? 'ask') === m ? 'on' : ''} onClick={() => void patch({ agent: { privacy: m } })}>
              {t(m === 'ask' ? 'a_privacyAsk' : m === 'block' ? 'a_privacyBlock' : 'a_privacyOpen')}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t('a_wait')} help={t('a_waitHelp')}>
        <div className="seg" role="radiogroup" aria-label={t('a_wait')}>
          {([5, 15, 60, 0] as const).map((m) => (
            <button key={m} role="radio" aria-checked={(state.agent.approvalTimeoutMin ?? 15) === m} className={(state.agent.approvalTimeoutMin ?? 15) === m ? 'on' : ''} onClick={() => void patch({ agent: { approvalTimeoutMin: m } })}>
              {t(m === 5 ? 'a_wait5' : m === 15 ? 'a_wait15' : m === 60 ? 'a_wait60' : 'a_waitOff')}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t('a_chats')} help={t('a_chatsHelp')}>
        <div className="seg" role="radiogroup" aria-label={t('a_chats')}>
          {(['off', 'workspace', 'all'] as const).map((m) => (
            <button key={m} role="radio" aria-checked={(state.agent.otherChats ?? 'off') === m} className={(state.agent.otherChats ?? 'off') === m ? 'on' : ''} onClick={() => void patch({ agent: { otherChats: m } })}>
              {t(m === 'off' ? 'a_chatsOff' : m === 'workspace' ? 'a_chatsWorkspace' : 'a_chatsAll')}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t('a_verify')} help={t('a_verifyHelp')}>
        <Commit value={state.defaultVerifyCommand} placeholder="npm test" onCommit={(v) => patch({ defaultVerifyCommand: v })} />
      </Row>
      <Row label={t('a_cheap')} help={t('a_cheapHelp')}>
        <Commit value={state.agent.cheapModel} list="model-ids" placeholder={t('a_cheapNone')} onCommit={(v) => patch({ agent: { cheapModel: v } })} />
      </Row>
      <Row label={t('a_browser')} help={t('a_browserHelp')}>
        <Switch checked={state.agent.browser} onChange={(v) => void patch({ agent: { browser: v } })} label={state.agent.browser ? t('on') : t('off')} />
      </Row>
      <Row label={t('a_web')} help={t('a_webHelp')}>
        <Switch checked={state.agent.webSearch.enabled} onChange={(v) => void patch({ agent: { webSearch: { enabled: v } } })} label={state.agent.webSearch.enabled ? t('on') : t('off')} />
      </Row>
      <Row label={t('a_webFetch')} help={t('a_webFetchHelp')}>
        <Switch checked={state.agent.webSearch.fetch} onChange={(v) => void patch({ agent: { webSearch: { fetch: v } } })} label={state.agent.webSearch.fetch ? t('on') : t('off')} />
      </Row>
      <Row label={t('a_desktop')} help={t('a_desktopHelp')}>
        <Switch checked={state.agent.desktop} onChange={(v) => void patch({ agent: { desktop: v } })} label={state.agent.desktop ? t('on') : t('off')} />
      </Row>
      <Row label={t('a_publish')} help={t('a_publishHelp')}>
        <Switch checked={state.allowPublish} onChange={(v) => void patch({ allowPublish: v })} label={state.allowPublish ? t('on') : t('off')} />
      </Row>

      <h3 className="sec">{t('sw_title')}</h3>
      <Row label={t('sw_tasks')} help={t('sw_tasksHelp')}>
        <Commit kind="number" value={String(state.swarm.maxTasks)} onCommit={num((n) => ({ swarm: { maxTasks: n } }))} />
      </Row>
      <Row label={t('sw_parallel')} help={t('sw_parallelHelp')}>
        <Commit kind="number" value={String(state.swarm.maxParallel)} onCommit={num((n) => ({ swarm: { maxParallel: n } }))} />
      </Row>
      <Row label={t('sw_calls')} help={t('sw_callsHelp')}>
        <Commit kind="number" value={String(state.swarm.maxModelCalls)} onCommit={num((n) => ({ swarm: { maxModelCalls: n } }))} />
      </Row>
      <Row label={t('sw_cost')} help={t('sw_costHelp')}>
        <Commit value={state.swarm.maxCostUsd === null ? '' : String(state.swarm.maxCostUsd)} placeholder={t('p_auto')} onCommit={(v) => patch({ swarm: { maxCostUsd: v.trim() ? Number(v.trim()) : null } })} />
      </Row>

      <Row label={t('a_updates')} help={t('a_updatesHelp')}>
        <Switch checked={state.updates.check} onChange={(v) => void patch({ updates: { check: v } })} label={state.updates.check ? t('on') : t('off')} />
      </Row>
      <Row label={t('a_channel')} help={t('a_channelHelp')}>
        <div className="seg" role="radiogroup" aria-label={t('a_channel')}>
          {(['stable', 'beta'] as const).map((ch) => (
            <button key={ch} role="radio" aria-checked={state.updates.channel === ch} className={state.updates.channel === ch ? 'on' : ''} onClick={() => void patch({ updates: { channel: ch } })}>
              {t(ch === 'stable' ? 'a_channelStable' : 'a_channelBeta')}
            </button>
          ))}
        </div>
      </Row>

      <h3 className="sec">{t('a_taskLimits')}</h3>
      {budget('task')}
      <h3 className="sec">{t('a_goalLimits')}</h3>
      {budget('goal')}

      <h3 className="sec">{t('a_contextTitle')}</h3>
      <Row label={t('a_window')} help={t('a_windowHelp')}>
        <Commit
          kind="number"
          value={state.context.windowTokens ? String(state.context.windowTokens) : ''}
          placeholder={t('p_auto')}
          unit={t('a_tokens')}
          onCommit={(v) => (v.trim() ? patch({ context: { windowTokens: Number(v.trim().replace(/[,_\s]/g, '')) } }) : patch({ context: { windowTokens: null } }))}
        />
      </Row>
      <Row label={t('a_reserve')} help={t('a_reserveHelp')}>
        <Commit kind="number" unit={t('a_tokens')} value={String(state.context.maxOutputTokens)} onCommit={(v) => patch({ context: { maxOutputTokens: Number(v.trim().replace(/[,_\s]/g, '')) } })} />
      </Row>
    </div>
  )
}
