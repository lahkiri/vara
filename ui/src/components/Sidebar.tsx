import { useState } from 'react'
import { useT } from '../i18n'
import { groupSessions, nameOf, statusOf } from '../status'
import { relativeTime } from '../transcript'
import type { Me, SessionSummary, Workspace } from '../types'
import { Icon, Menu, MenuItem, StatusText } from './ui'
import { Wordmark } from './Logo'
import { AboutVaraButton, isSimple } from './Simple'
import { WorkspaceDialog, WorkspacePicker } from './Workspaces'
import type { SettingsTab } from './Settings'

export type Route = { page: 'home' } | { page: 'session'; id: string } | { page: 'settings'; tab?: SettingsTab }

export const folderOf = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? ''

function Item({ s, active, showDir, onOpen, onSplit }: { s: SessionSummary; active: boolean; showDir: boolean; onOpen: (id: string) => void; onSplit?: (id: string) => void }) {
  const t = useT()
  const status = statusOf(s)
  return (
    <li className="ss-li">
      <button className={`ss${active ? ' on' : ''}`} onClick={() => onOpen(s.id)} aria-current={active ? 'page' : undefined}>
        <i className={`dot st-${status.tone}`} aria-hidden="true" />
        <span className="ss-title clip" dir="auto">{nameOf(s.objective)}</span>
        <span className="ss-time num">{relativeTime(s.updatedAt)}</span>
        <span className="ss-sub clip" dir="auto">
          {s.participant ? <>{s.participant.name}: </> : null}
          <StatusText status={status} dot={false} />
          {showDir ? <bdi dir="ltr" title={s.cwd}> {folderOf(s.cwd)}</bdi> : null}
        </span>
      </button>
      {onSplit && !active ? (
        <button className="ss-split icon-btn" onClick={() => onSplit(s.id)} aria-label={`${t('wb_splitWith')}: ${s.objective}`} title={t('wb_splitWith')}>
          <Icon name="columns" size={14} />
        </button>
      ) : null}
    </li>
  )
}

/** Sessions whose id or objective contains every word typed (the terminal's /sessions filter). */
export function filterSessions(list: SessionSummary[], query: string): SessionSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return list
  return list.filter((s) => {
    const hay = `${s.id} ${s.objective} ${s.participant?.name ?? ''} ${s.cwd}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

const MOST = 60

export function Sidebar({
  me, host, sessions, loaded, route, onRoute, onSignOut, open, onClose, onPalette, folder, onFolder, recent, onPick, scopeAll, onScope, onSplit, workspaces, workspace, onWorkspace, onWorkspacesChanged,
}: {
  me: Me
  host: { folder: string; version: string } | null
  sessions: SessionSummary[]
  /** False until the host has answered once. */
  loaded: boolean
  route: Route
  onRoute: (r: Route) => void
  onSignOut: () => void
  open: boolean
  onClose: () => void
  onPalette: () => void
  /** Full path of the working folder (owner can change it). */
  folder?: string
  onFolder?: () => void
  /** Folders used lately, to switch in one press. */
  recent?: string[]
  onPick?: (path: string) => void
  /** Show the sessions of every folder, not only this one (the terminal's `/sessions --all`). */
  scopeAll: boolean
  onScope: (all: boolean) => void
  onSplit?: (id: string) => void
  /** The owner's workspaces; absent for guests. */
  workspaces?: Workspace[]
  workspace?: string | null
  onWorkspace?: (id: string | null) => void
  onWorkspacesChanged?: () => void
}) {
  const t = useT()
  const [all, setAll] = useState(false)
  const [newWs, setNewWs] = useState(false)
  const activeId = route.page === 'session' ? route.id : null
  const owner = me.role === 'owner'
  const simple = isSimple(me)
  const shown = all ? sessions : sessions.slice(0, MOST)
  // The folder is said only where it tells sessions apart.
  const many = new Set(sessions.map((s) => s.cwd)).size > 1
  const name = folderOf(folder ?? host?.folder ?? '')
  const go = (r: Route): void => {
    onRoute(r)
    onClose()
  }
  return (
    <>
      {open ? <div className="scrim" onClick={onClose} /> : null}
      <nav className={`side${open ? ' open' : ''}`} aria-label={t('sessions')}>
        <div className="brand">
          {me.brand ? (
            <>
              <span className="brand-mark" aria-hidden="true">{me.brand.trim().charAt(0).toUpperCase()}</span>
              <strong className="clip">{me.brand}</strong>
            </>
          ) : (
            <Wordmark height={13} />
          )}
          <span className="sp" />
          {simple ? null : onFolder ? (
            <Menu label={`${t('folder')}: ${folder ?? name}`} trigger={<><bdi className="clip" dir="ltr">{name}</bdi><Icon name="caret" size={12} /></>} className="brand-folder">
              {(close) => (
                <>
                  <p className="pop-note mono" dir="ltr">{folder}</p>
                  {(recent ?? []).filter((p) => p !== folder).slice(0, 5).map((p) => <MenuItem key={p} icon="folder" onClick={() => (close(), onPick?.(p))}><bdi dir="ltr" title={p}>{folderOf(p)}</bdi></MenuItem>)}
                  <MenuItem icon="plus" onClick={() => (close(), onFolder())}>{t('f_other')}</MenuItem>
                  <MenuItem icon={scopeAll ? undefined : 'check'} onClick={() => (close(), onScope(!scopeAll))}>{t('sb_onlyHere')}</MenuItem>
                  {onWorkspace ? <MenuItem icon="plus" onClick={() => (close(), setNewWs(true))}>{t('ws_new')}</MenuItem> : null}
                </>
              )}
            </Menu>
          ) : host ? (
            <bdi className="t3 clip" dir="ltr">{name}</bdi>
          ) : null}
        </div>

        <button className={`nb${route.page === 'home' ? ' on' : ''}`} onClick={() => go({ page: 'home' })}>
          <Icon name="plus" /> {t('newSession')} <span className="sp" /> <kbd>Ctrl Shift O</kbd>
        </button>
        {simple ? null : (
          <button className="nb" onClick={() => (onClose(), onPalette())}>
            <Icon name="search" /> {t('nav_search')} <span className="sp" /> <kbd>Ctrl K</kbd>
          </button>
        )}
        {workspaces?.length && onWorkspace ? <WorkspacePicker list={workspaces} current={workspace ?? null} onPick={onWorkspace} onChanged={() => onWorkspacesChanged?.()} /> : null}

        {newWs ? <WorkspaceDialog ws={null} onClose={() => setNewWs(false)} onSaved={(w) => (setNewWs(false), onWorkspacesChanged?.(), onWorkspace?.(w ? w.id : null))} /> : null}

        <div className="side-scroll">
          {loaded && sessions.length === 0 ? <p className="t3 side-empty">{t('nav_empty')}</p> : null}
          {groupSessions(shown).map((g) => (
            <section key={g.key} aria-label={t(g.key)}>
              <h2 className="sh">{t(g.key)}</h2>
              <ul>
                {g.list.map((s) => (
                  <Item key={s.id} s={s} active={s.id === activeId} showDir={many} onOpen={(id) => go({ page: 'session', id })} {...(onSplit ? { onSplit } : {})} />
                ))}
              </ul>
            </section>
          ))}
          {shown.length < sessions.length ? (
            <button className="link side-empty" onClick={() => setAll(true)}>{t('nav_more', { n: sessions.length - shown.length })}</button>
          ) : null}
        </div>

        <div className="side-foot">
          <button className={`nb${route.page === 'settings' ? ' on' : ''}`} onClick={() => go({ page: 'settings' })}>
            <Icon name="settings" /> {t('settings')}
          </button>
          {simple ? <AboutVaraButton me={me} /> : null}
          {!owner || simple ? (
            <button className="nb" onClick={onSignOut}>
              <Icon name="logout" /> <span className="clip">{t('signOut')}{owner ? '' : ` (${me.name})`}</span>
            </button>
          ) : null}
        </div>
      </nav>
    </>
  )
}
