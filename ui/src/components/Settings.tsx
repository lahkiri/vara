import { useState, type ReactNode } from 'react'
import { useT, type Key } from '../i18n'
import type { Theme } from '../theme'
import type { Me, ModelsInfo } from '../types'
import { AboutPage } from './AboutPage'
import { AgentPage } from './AgentPage'
import { CostPage } from './CostPage'
import { DevicesPage } from './Devices'
import { LookPage } from './LookPage'
import { MemoryPage } from './Memory'
import { MessagingPage } from './Gateways'
import { ModelsPage } from './Providers'
import { PermissionsPage } from './PermissionsPage'
import { SchedulePage } from './SchedulePage'
import { SimpleSettings, isSimple } from './Simple'
import { SkillsPage } from './Skills'
import { ActivityPage } from './ActivityPage'
import { TeamPage } from './Admin'
import { ConnectionsPage } from './ConnectionsPage'
import { ToolsPage } from './ToolsPage'
import { OutsidePage } from './OutsidePage'
import { Icon, Menu, MenuItem } from './ui'

export type SettingsTab = 'models' | 'perm' | 'agent' | 'memory' | 'skills' | 'connections' | 'tools' | 'outside' | 'messaging' | 'devices' | 'team' | 'cost' | 'schedule' | 'activity' | 'look' | 'about'

/** The same four groups and thirteen names in the browser, the terminal and the app. */
export const GROUPS: Array<{ title: Key; tabs: SettingsTab[] }> = [
  { title: 'sg_agent', tabs: ['models', 'perm', 'agent', 'memory', 'skills'] },
  { title: 'sg_connections', tabs: ['connections', 'tools', 'outside', 'messaging', 'devices', 'team'] },
  { title: 'sg_usage', tabs: ['cost', 'schedule', 'activity'] },
  { title: 'sg_computer', tabs: ['look', 'about'] },
]
export const OWNER_TABS: SettingsTab[] = GROUPS.flatMap((g) => g.tabs)
export const GUEST_TABS: SettingsTab[] = ['look', 'about']

/** Addresses people may have saved from before the pages were regrouped. */
const OLD: Record<string, SettingsTab> = { connectors: 'tools', mcp: 'tools', gateways: 'messaging' }
export const settingsTab = (v: string | undefined): SettingsTab | undefined => (v && (OWNER_TABS as string[]).includes(v) ? (v as SettingsTab) : v ? OLD[v] : undefined)

/** What can be found by name: the title of a setting and the page it is on. */
const INDEX: Array<[SettingsTab, Key[]]> = [
  ['models', ['mo_which', 'mo_strong', 'mo_standard', 'mo_cheap', 'mo_providers', 'p_add', 'mo_floor', 'mo_escalate']],
  ['perm', ['pm_files', 'pm_commands', 'pm_risky', 'pm_install', 'pm_send', 'pm_publish', 'pm_private', 'pm_self', 'pm_saved', 'tf_title']],
  ['agent', ['ag_start', 'ag_each', 'ag_check', 'ag_waits', 'ag_web', 'ag_pages', 'ag_browser', 'bw_kept', 'ag_desktop', 'ag_chats', 'ag_pause', 'ma_title', 'm_title', 'ag_team', 'ag_room', 'ch_title']],
  ['memory', ['mem_enable', 'mem_writes', 'mem_budget', 'mem_user']],
  ['skills', ['t_skills', 's_new']],
  ['connections', ['cx_list', 'cx_matters', 'cx_people', 'cx_keys', 'cx_github']],
  ['activity', ['t_activity']],
  ['tools', ['to_connected', 'to_add']],
  ['outside', ['t_outside', 'oa_list', 'oa_custom']],
  ['messaging', ['t_messaging']],
  ['devices', ['dv_pairTitle', 'dv_listTitle']],
  ['team', ['te_guests', 'te_invites', 'createInvite']],
  ['cost', ['co_limit', 'co_stop', 'co_slow', 'co_byModel']],
  ['schedule', ['t_schedule', 'sc_new']],
  ['look', ['theme', 'language', 'density', 'lk_size', 'font', 'l_thinking', 'lk_beside', 'l_wrap', 'lk_tabs']],
  ['about', ['ab_update', 'a_channel', 'a_updates', 'ab_health', 'k_title', 'ab_report']],
]

export interface SettingsProps {
  me: Me
  models: ModelsInfo | null
  onOpenSession: (id: string) => void
  tab: SettingsTab
  onTab: (t: SettingsTab) => void
  theme: Theme
  onTheme: (t: Theme) => void
  onToggleSidebar: () => void
}

/** Settings: thirteen pages in four groups. A guest sees how it looks and what they may do. */
export function Settings({ me, models, onOpenSession, tab, onTab, theme, onTheme, onToggleSidebar }: SettingsProps) {
  const t = useT()
  const [q, setQ] = useState('')
  const owner = me.role === 'owner'
  if (owner && isSimple(me)) return <SimpleSettings me={me} onToggleSidebar={onToggleSidebar} />
  // A page whose feature the host turned off (VARA_DISABLE) is not shown.
  const f = me.features
  const off = (x: SettingsTab): boolean =>
    (x === 'messaging' && f?.gateways === false) || (x === 'models' && f?.providers === false) || (x === 'connections' && f?.connectors === false) || (x === 'tools' && f?.mcp === false && f?.connectors === false) || (x === 'outside' && f?.outside === false) || (x === 'team' && f?.team === false)
  const tabs = (owner ? OWNER_TABS : GUEST_TABS).filter((x) => !off(x))
  const active = tabs.includes(tab) ? tab : tabs[0]!
  const words = q.trim().toLowerCase()
  const hits = words ? INDEX.filter(([p]) => tabs.includes(p)).flatMap(([p, keys]) => keys.filter((k) => `${t(k)} ${t(`t_${p}` as Key)}`.toLowerCase().includes(words)).map((k) => ({ p, k }))).slice(0, 12) : []
  const page = (): ReactNode => {
    switch (active) {
      case 'models': return <ModelsPage />
      case 'perm': return <PermissionsPage me={me} />
      case 'agent': return <AgentPage browser={f?.browser !== false} />
      case 'memory': return <MemoryPage folder={me.host.folder} />
      case 'skills': return <SkillsPage />
      case 'connections': return <ConnectionsPage onAdd={() => onTab('tools')} />
      case 'activity': return <ActivityPage onOpenSession={onOpenSession} />
      case 'tools': return <ToolsPage me={me} />
      case 'outside': return <OutsidePage />
      case 'messaging': return <MessagingPage />
      case 'devices': return <DevicesPage />
      case 'team': return <TeamPage models={models} onOpenSession={onOpenSession} />
      case 'cost': return <CostPage onOpenSession={onOpenSession} />
      case 'schedule': return <SchedulePage onOpenSession={onOpenSession} />
      case 'look': return <LookPage theme={theme} onTheme={onTheme} owner={owner} />
      case 'about': return <AboutPage me={me} />
    }
  }
  return (
    <main className="settings">
      <header className="top">
        <button className="icon-btn only-narrow" onClick={onToggleSidebar} aria-label={t('sessions')}><Icon name="menu" /></button>
        <h1>{t('settings')}</h1>
        {/* On a narrow window the list of pages is a menu: a strip of thirteen tabs hides most of them, even the open one. */}
        <Menu label={t('settings')} className="set-pick" wrap="set-pick-wrap" trigger={<>{t(`t_${active}` as Key)}<Icon name="caret" size={14} /></>}>
          {(close) => GROUPS.map((g) => {
            const mine = g.tabs.filter((x) => tabs.includes(x))
            return mine.length ? (
              <div key={g.title} role="group" aria-label={t(g.title)}>
                <p className="pop-note">{t(g.title)}</p>
                {mine.map((x) => <MenuItem key={x} {...(x === active ? { icon: 'check' } : {})} onClick={() => (close(), onTab(x))}>{t(`t_${x}` as Key)}</MenuItem>)}
              </div>
            ) : null
          })}
        </Menu>
        <span className="sp" />
        <div className="set-find">
          <label className="find"><Icon name="search" size={14} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} placeholder={t('set_find')} aria-label={t('set_find')} /></label>
          {words ? (
            <div className="pop" role="listbox" aria-label={t('set_find')}>
              {hits.map(({ p, k }) => (
                <button key={`${p}${k}`} role="option" aria-selected={false} className="pop-item" onClick={() => (setQ(''), onTab(p))}>
                  <span className="clip">{t(k)}</span><span className="sp" /><span className="t3">{t(`t_${p}` as Key)}</span>
                </button>
              ))}
              {hits.length ? null : <p className="pop-note">{t('set_none')}</p>}
            </div>
          ) : null}
        </div>
      </header>
      <div className="sett">
        <nav className="sn" aria-label={t('settings')}>
          {GROUPS.map((g) => {
            const mine = g.tabs.filter((x) => tabs.includes(x))
            return mine.length ? (
              <div key={g.title}>
                <h2 className="sh">{t(g.title)}</h2>
                {mine.map((x) => (
                  <button key={x} className={`nb${x === active ? ' on' : ' t2'}`} aria-current={x === active ? 'page' : undefined} onClick={() => onTab(x)}>{t(`t_${x}` as Key)}</button>
                ))}
              </div>
            ) : null
          })}
        </nav>
        <div className="set-page" key={active}>{page()}</div>
      </div>
    </main>
  )
}
