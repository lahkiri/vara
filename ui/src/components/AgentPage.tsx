import { api } from '../api'
import { useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import type { AgentRow, ChangeRow, ModeRow, SettingsState } from '../types'
import { BrowserAccounts } from './BrowserAccounts'
import { ChangesPanel } from './Changes'
import { ModesPanel } from './Modes'
import { MyAgentsPanel } from './MyAgents'
import { Box, Page, Part, Row, Rows, Seg, Toggle } from './rows'
import { Switch } from './ui'
import { useAct } from './toast'

type Kind = 'task' | 'goal'
type Field = 'maxTurns' | 'maxMinutes' | 'maxModelCalls'
const FALLBACK: Record<Kind, Record<Field, number>> = { task: { maxTurns: 200, maxMinutes: 120, maxModelCalls: 600 }, goal: { maxTurns: 400, maxMinutes: 240, maxModelCalls: 1500 } }

/** Settings → How it works: what VARA does with a message, what it can reach, and when it stops. */
export function AgentPage({ browser = true }: { /** The host offers a browser (VARA_DISABLE). */ browser?: boolean }) {
  const t = useT()
  const { act } = useAct()
  const res = useResource<SettingsState>('/api/manage/settings')
  const modes = useResource<ModeRow[]>('/api/manage/modes')
  const agents = useResource<AgentRow[]>('/api/manage/agents')
  const changes = useResource<ChangeRow[]>('/api/manage/changes')
  const s = res.data
  if (!s) return <Page title={t('t_agent')}><p className="t3">{res.error ?? t('loading')}</p></Page>

  const patch = async (body: unknown): Promise<boolean> => {
    const r = await act('save', () => api<SettingsState>('PATCH', '/api/manage/settings', body))
    if (r) res.set(r)
    return !!r
  }
  const agent = (body: Partial<Record<keyof SettingsState['agent'], unknown>>): Promise<boolean> => patch({ agent: body })
  const whole = (v: string): number => (/^\d+$/.test(v.replace(/[,_\s]/g, '')) ? Number(v.replace(/[,_\s]/g, '')) : NaN)

  const limit = (kind: Kind, field: Field, name: Key) => {
    const v = s.budgets[kind][field]
    const set = (n: number): Promise<boolean> => patch({ budgets: { [kind]: { [field]: n } } })
    return (
      <span className="limit">
        <Switch checked={v > 0} label={<span className="sr-only">{`${t(kind === 'task' ? 'kind_task' : 'kind_goal')}: ${t(name)}`}</span>} onChange={(on) => void set(on ? FALLBACK[kind][field] : 0)} />
        {v > 0 ? <Box number width={field === 'maxMinutes' ? 96 : 76} value={String(v)} label={t(name)} {...(field === 'maxMinutes' ? { unit: t('a_min') } : {})} onCommit={(x) => set(whole(x))} /> : <span className="t3">{t('a_noLimit')}</span>}
      </span>
    )
  }
  const open = (['task', 'goal'] as Kind[]).some((k) => s.budgets[k].maxTurns <= 0 && s.budgets[k].maxMinutes <= 0 && s.budgets[k].maxModelCalls <= 0)
  return (
    <Page title={t('t_agent')} about={t('ag_about')}>
      <Rows>
        <Row label={t('ag_start')} help={t('ag_startHelp')}>
          <Seg value={s.agent.defaultMode} label={t('ag_start')} options={[{ value: 'plan', label: t('mode_s_plan') }, { value: 'build', label: t('mode_build') }]} onChange={(v) => void agent({ defaultMode: v })} />
        </Row>
        <Toggle label={t('ag_each')} help={t('ag_eachHelp')} on={s.agent.autoIntent} onChange={(v) => void agent({ autoIntent: v })} />
        <Row label={t('ag_check')} help={t('ag_checkHelp')}><Box mono width={220} value={s.defaultVerifyCommand} label={t('ag_check')} placeholder="npm test" onCommit={(v) => patch({ defaultVerifyCommand: v })} /></Row>
        <Row label={t('ag_waits')} help={t('ag_waitsHelp')}>
          <Seg value={String(s.agent.approvalTimeoutMin ?? 15)} label={t('ag_waits')} options={['5', '15', '60', '0'].map((v) => ({ value: v, label: t(`a_wait${v === '0' ? 'Off' : v}` as Key) }))} onChange={(v) => void agent({ approvalTimeoutMin: Number(v) })} />
        </Row>
      </Rows>

      <Part title={t('ag_reach')}>
        <Rows>
          <Toggle label={t('ag_web')} help={t('ag_webHelp')} on={s.agent.webSearch.enabled} onChange={(v) => void agent({ webSearch: { enabled: v } })} />
          <Toggle label={t('ag_pages')} help={t('ag_pagesHelp')} on={s.agent.webSearch.fetch} onChange={(v) => void agent({ webSearch: { fetch: v } })} />
          <Toggle label={t('ag_browser')} help={t('ag_browserHelp')} on={s.agent.browser} onChange={(v) => void agent({ browser: v })} />
          <Toggle label={t('ag_desktop')} help={t('ag_desktopHelp')} on={s.agent.desktop} onChange={(v) => void agent({ desktop: v })} />
          <Row label={t('ag_chats')} help={t('ag_chatsHelp')}>
            <Seg value={s.agent.otherChats ?? 'off'} label={t('ag_chats')} options={(['off', 'workspace', 'all'] as const).map((v) => ({ value: v, label: t(`a_chats${v === 'off' ? 'Off' : v === 'workspace' ? 'Workspace' : 'All'}` as Key) }))} onChange={(v) => void agent({ otherChats: v })} />
          </Row>
          {(s.agent.otherChats ?? 'off') !== 'off' ? <Toggle label={t('ag_chatFiles')} help={t('ag_chatFilesHelp')} on={!!s.agent.otherFiles} onChange={(v) => void agent({ otherFiles: v })} /> : null}
          {s.agent.ownFolder !== undefined ? <Toggle label={t('ag_ownFolder')} help={t('ag_ownFolderHelp')} on={s.agent.ownFolder} onChange={(v) => void agent({ ownFolder: v })} /> : null}
        </Rows>
      </Part>

      {browser ? <BrowserAccounts /> : null}

      <Part title={t('ag_pause')} about={t('ag_pauseHelp')}>
        <table className="tb limits">
          <thead><tr><th /><th>{t('ag_turns')}</th><th>{t('ag_minutes')}</th><th>{t('ag_calls')}</th></tr></thead>
          <tbody>
            {(['task', 'goal'] as Kind[]).map((k) => (
              <tr key={k}>
                <td><b>{t(k === 'task' ? 'kind_task' : 'kind_goal')}</b></td>
                <td>{limit(k, 'maxTurns', 'ag_turns')}</td>
                <td>{limit(k, 'maxMinutes', 'ag_minutes')}</td>
                <td>{limit(k, 'maxModelCalls', 'ag_calls')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {open ? <p className="wait small note-line">{t('a_noLimitWarn')}</p> : null}
      </Part>

      <MyAgentsPanel rows={agents.data} set={agents.set} />

      <Part title={t('ag_team')} about={t('ag_teamHelp')}>
        <Rows>
          <Row label={t('sw_tasks')} help={t('sw_tasksHelp', { n: s.swarm.most?.tasks ?? 4 })}><Box number width={90} value={String(s.swarm.maxTasks)} label={t('sw_tasks')} onCommit={(v) => patch({ swarm: { maxTasks: whole(v) } })} /></Row>
          <Row label={t('sw_parallel')} help={t('sw_parallelHelp', { n: s.swarm.most?.parallel ?? 3 })}><Box number width={90} value={String(s.swarm.maxParallel)} label={t('sw_parallel')} onCommit={(v) => patch({ swarm: { maxParallel: whole(v) } })} /></Row>
          <Row label={t('sw_calls')} help={t('sw_callsHelp')}><Box number width={90} value={String(s.swarm.maxModelCalls)} label={t('sw_calls')} onCommit={(v) => patch({ swarm: { maxModelCalls: whole(v) } })} /></Row>
          <Row label={t('sw_cost')} help={t('sw_costHelp')}><Box number width={110} value={s.swarm.maxCostUsd === null ? '' : String(s.swarm.maxCostUsd)} label={t('sw_cost')} placeholder={t('a_noLimit')} unit="$" onCommit={(v) => patch({ swarm: { maxCostUsd: v ? Number(v) : null } })} /></Row>
        </Rows>
      </Part>

      <ModesPanel modes={modes.data} set={modes.set} />

      <Part title={t('ag_room')} about={t('ag_roomHelp')}>
        <Rows>
          <Row label={t('a_window')} help={t('a_windowHelp')}><Box number width={150} unit={t('a_tokens')} value={s.context.windowTokens ? String(s.context.windowTokens) : ''} placeholder={t('p_auto')} label={t('a_window')} onCommit={(v) => patch({ context: { windowTokens: v ? whole(v) : null } })} /></Row>
          <Row label={t('a_reserve')} help={t('a_reserveHelp')}><Box number width={150} unit={t('a_tokens')} value={String(s.context.maxOutputTokens)} label={t('a_reserve')} onCommit={(v) => patch({ context: { maxOutputTokens: whole(v) } })} /></Row>
        </Rows>
      </Part>

      <ChangesPanel rows={changes.data} set={changes.set} />
    </Page>
  )
}
