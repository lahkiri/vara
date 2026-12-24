import { ErrorNote } from './ErrorNote'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, auth, onSecretTyped, onUnauthorized } from '../api'
import { makeRegistry, RegistryContext, useRegisterCommands, type Cmd } from '../commands'
import { useMe, useResource, useSessions } from '../hooks'
import { LangContext, applyLang, hasSavedLang, savedLang, useT, type Lang } from '../i18n'
import { DEFAULT_PREFS, PrefsContext, applySize, savedPrefs, storePrefs, type Prefs } from '../prefs'
import { THEMES, applyTheme, hasSavedTheme, savedTheme, type Theme } from '../theme'
import { HostedSignIn, forgetDevice, hostMeta, rememberDevice, isSimple, simpleFlag } from './Simple'
import type { ModelsInfo, ProvidersState, Workspace } from '../types'
import { Home } from './Home'
import { FolderDialog, type FolderInfo } from './Folder'
import { Help } from './Help'
import { Join, SignIn } from './Misc'
import { Palette } from './Palette'
import { Broken } from './Broken'
import { SessionPage } from './SessionPage'
import { Settings, settingsTab } from './Settings'
import { Sidebar, type Route } from './Sidebar'
import { ToastHost, useToast } from './toast'
import { Button, Dialog } from './ui'
import { Workbench } from './Workbench'

/** `#/s/<id>`, `#/team`, `#/settings[/tab]`, anything else = home. */
export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#/, '')
  const s = /^\/s\/([\w-]+)$/.exec(h)
  if (s) return { page: 'session', id: s[1]! }
  if (h === '/team') return { page: 'settings', tab: 'team' }
  const st = /^\/settings(?:\/(\w+))?$/.exec(h)
  if (st) return { page: 'settings', ...(settingsTab(st[1]) ? { tab: settingsTab(st[1]) } : {}) }
  return { page: 'home' }
}
export function routeToHash(r: Route): string {
  return r.page === 'session' ? `#/s/${r.id}` : r.page === 'settings' ? (r.tab ? `#/settings/${r.tab}` : '#/settings') : '#/'
}

/**
 * First thing on load: pick up access from the URL.
 *   /#token=…      the owner's secret link (moved to sessionStorage, then removed from the address bar)
 *   /join/<token>  a guest invite (shown as the join screen)
 */
function bootstrap(): { invite: string | null } {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''))
  const token = hash.get('token')
  if (token) {
    auth.set(token, 'session')
    history.replaceState(null, '', location.pathname)
    void rememberDevice(token)
  }
  const m = /^\/join\/([\w-]+)$/.exec(location.pathname)
  return { invite: m ? m[1]! : null }
}
const boot = bootstrap()

function hideUpdate(): void {
  try {
    sessionStorage.setItem('vara.update.hidden', '1')
  } catch {
    /* only a convenience */
  }
}

/** A key was typed in a message. Nothing has it yet; the vault may keep it, and the message then holds its name. */
function SecretTyped() {
  const t = useT()
  const [ask, setAsk] = useState<((yes: boolean) => void) | null>(null)
  useEffect(() => (onSecretTyped(() => new Promise<boolean>((r) => setAsk(() => r))), () => onSecretTyped(null)), [])
  if (!ask) return null
  const say = (yes: boolean): void => (setAsk(null), ask(yes))
  return (
    <Dialog title={t('pb_secret_in_chat')} onClose={() => say(false)}>
      <p className="t2">{t('pb_secret_in_chat_h')}</p>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={() => say(false)}>{t('sk_edit')}</Button>
        <Button kind="primary" onClick={() => say(true)}>{t('sk_keep')}</Button>
      </div>
    </Dialog>
  )
}

export function App() {
  // A hosted page suggests its language and theme before anyone signs in (browsers that chose their own keep it).
  const [lang, setLangState] = useState<Lang>(() => (!hasSavedLang() && hostMeta().lang) || savedLang())
  // Read before the first render stores a language: only a browser with no choice of its own follows the host's VARA_LANG.
  const [langChosen] = useState(hasSavedLang)
  const [theme, setTheme] = useState<Theme>(() => (!hasSavedTheme() && THEMES.find((x) => x.id === hostMeta().theme)) || savedTheme())
  const [prefs, setPrefsState] = useState<Prefs>(() => (typeof localStorage === 'undefined' ? DEFAULT_PREFS : savedPrefs()))
  const [authed, setAuthed] = useState(() => !!auth.get())
  const [invite, setInvite] = useState<string | null>(boot.invite)
  const [route, setRouteState] = useState<Route>(() => parseRoute(location.hash))
  const [navOpen, setNavOpen] = useState(false)
  const [scopeAll, setScopeAllState] = useState(() => {
    try {
      // Every folder's sessions, unless the person asked for this folder's only: a session must never have to be found by its folder first.
      return localStorage.getItem('vara.scope') !== 'here'
    } catch {
      return true
    }
  })
  const setScopeAll = useCallback((v: boolean) => {
    setScopeAllState(v)
    try {
      localStorage.setItem('vara.scope', v ? 'all' : 'here')
    } catch {
      /* a convenience */
    }
  }, [])
  const [workspace, setWorkspaceState] = useState<string | null>(() => {
    try {
      return localStorage.getItem('vara.workspace') || null
    } catch {
      return null
    }
  })
  const setWorkspace = useCallback((id: string | null) => {
    setWorkspaceState(id)
    try {
      if (id) localStorage.setItem('vara.workspace', id)
      else localStorage.removeItem('vara.workspace')
    } catch {
      /* a convenience */
    }
  }, [])
  const [models, setModels] = useState<ModelsInfo | null>(null)
  const registry = useRef(makeRegistry()).current

  useEffect(() => applyLang(lang), [lang])
  useEffect(() => applyTheme(theme), [theme])
  useEffect(() => applySize(prefs.size), [prefs.size])
  useEffect(() => onUnauthorized(() => setAuthed(false)), [])
  useEffect(() => {
    const on = (): void => setRouteState(parseRoute(location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const setRoute = useCallback((r: Route) => {
    location.hash = routeToHash(r)
    setRouteState(r)
  }, [])
  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((cur) => {
      const next = { ...cur, ...p }
      storePrefs(next)
      return next
    })
  }, [])

  const { me, error: meError } = useMe(authed)
  // Workspaces are the owner's; a guest never asks for them.
  const ownerMe = me?.role === 'owner'
  const workspaces = useResource<Workspace[]>(ownerMe ? '/api/workspaces' : null)
  const wsList = ownerMe ? (workspaces.data ?? []) : []
  const activeWorkspace = ownerMe && workspace && wsList.some((w) => w.id === workspace) ? workspace : null
  const { sessions, reload: reloadSessions, loaded: sessionsLoaded } = useSessions(!!me, scopeAll, activeWorkspace)

  useEffect(() => {
    const on = (): void => void api<ModelsInfo>('GET', '/api/models').then(setModels).catch(() => {})
    window.addEventListener('vara:models-changed', on)
    return () => window.removeEventListener('vara:models-changed', on)
  }, [])

  useEffect(() => {
    if (me?.lang && !langChosen) setLangState(me.lang)
  }, [me?.lang, langChosen])

  // The simple hosted interface (VARA_DISABLE=expert): a class for the stylesheet, the host's theme and name.
  simpleFlag.on = isSimple(me)
  simpleFlag.mark = me?.brand?.trim().charAt(0).toUpperCase() || 'V'
  useEffect(() => {
    if (!me) return
    document.documentElement.classList.toggle('simple', isSimple(me))
    if (me.brand) document.title = me.brand
    if (me.theme && (isSimple(me) || !hasSavedTheme())) {
      const th = THEMES.find((x) => x.id === me.theme)
      if (th) setTheme(th)
    }
  }, [me])

  useEffect(() => {
    if (!me) return
    api<ModelsInfo>('GET', '/api/models').then(setModels).catch(() => {})
  }, [me])

  const ctx = { lang, setLang: setLangState }

  if (invite && !authed) {
    return (
      <LangContext.Provider value={ctx}>
        <Join invite={invite} onJoined={() => (setInvite(null), setAuthed(true))} />
      </LangContext.Provider>
    )
  }
  if (!authed) {
    return (
      <LangContext.Provider value={ctx}>
        {hostMeta().brand ? <HostedSignIn meta={hostMeta()} /> : <SignIn onIn={() => setAuthed(true)} aim={route.page === 'session'} />}
      </LangContext.Provider>
    )
  }

  return (
    <LangContext.Provider value={ctx}>
      <PrefsContext.Provider value={{ prefs, setPrefs }}>
        <RegistryContext.Provider value={registry}>
          <ToastHost>
            {me?.role === 'owner' ? <SecretTyped /> : null}
            <Shell
              me={me}
              meError={meError}
              sessions={sessions}
              route={route}
              setRoute={setRoute}
              models={models}
              reloadSessions={reloadSessions}
              theme={theme}
              setTheme={setTheme}
              navOpen={navOpen}
              setNavOpen={setNavOpen}
              scopeAll={scopeAll}
              setScopeAll={setScopeAll}
              sessionsLoaded={sessionsLoaded}
              signOut={() => void forgetDevice().then(() => setAuthed(false))}
              workspaces={wsList}
              workspace={activeWorkspace}
              setWorkspace={setWorkspace}
              reloadWorkspaces={workspaces.reload}
            />
          </ToastHost>
        </RegistryContext.Provider>
      </PrefsContext.Provider>
    </LangContext.Provider>
  )
}

function Shell({
  me,
  meError,
  sessions,
  route,
  setRoute,
  models,
  reloadSessions,
  theme,
  setTheme,
  navOpen,
  setNavOpen,
  scopeAll,
  setScopeAll,
  sessionsLoaded,
  signOut,
  workspaces,
  workspace,
  setWorkspace,
  reloadWorkspaces,
}: {
  me: ReturnType<typeof useMe>['me']
  meError: unknown
  sessions: ReturnType<typeof useSessions>['sessions']
  route: Route
  setRoute: (r: Route) => void
  models: ModelsInfo | null
  reloadSessions: () => void
  theme: Theme
  setTheme: (t: Theme) => void
  navOpen: boolean
  setNavOpen: (v: boolean) => void
  scopeAll: boolean
  setScopeAll: (v: boolean) => void
  sessionsLoaded: boolean
  signOut: () => void
  workspaces: Workspace[]
  workspace: string | null
  setWorkspace: (id: string | null) => void
  reloadWorkspaces: () => void
}) {
  const t = useT()
  const toast = useToast()
  const { lang, setLang } = useContext(LangContext)
  const [palette, setPalette] = useState(false)
  const [help, setHelp] = useState(false)
  const [updateHidden, setUpdateHidden] = useState(() => {
    try {
      return sessionStorage.getItem('vara.update.hidden') !== null
    } catch {
      return false
    }
  })
  const [folder, setFolder] = useState<FolderInfo | null>(null)
  const [pickFolder, setPickFolder] = useState(false)
  const owner = me?.role === 'owner'
  const loadFolder = useCallback(() => {
    if (owner) api<FolderInfo>('GET', '/api/folder').then(setFolder).catch(() => {})
  }, [owner])
  /** Work somewhere else from now on: one press, no dialog. */
  const pickHere = (path: string): void => {
    api('POST', '/api/folder', { path }).then(() => (loadFolder(), reloadSessions()), (e: unknown) => toast(e, 'err'))
  }
  useEffect(loadFolder, [loadFolder])
  const providers = useResource<ProvidersState>(owner ? '/api/manage/providers' : null)
  const open = useCallback((id: string) => setRoute({ page: 'session', id }), [setRoute])

  // Commands that exist everywhere: places to go, appearance.
  const globals: Cmd[] = useMemo(() => {
    const list: Cmd[] = []
    const add = (c: Cmd): void => void list.push(c)
    add({ id: 'g:new', slash: 'new', group: 'go', title: t('newSession'), shortcut: 'Ctrl Shift O', run: () => setRoute({ page: 'home' }) })
    if (owner) {
      add({ id: 'g:team', slash: 'team', group: 'go', title: t('admin'), description: t('cmd_teamHelp'), run: () => setRoute({ page: 'settings', tab: 'team' }) })
      add({ id: 'g:providers', slash: 'providers', group: 'settings', title: t('t_models'), description: t('cmd_providersHelp'), run: () => setRoute({ page: 'settings', tab: 'models' }) })
      add({ id: 'g:agent', slash: 'agent', group: 'settings', title: t('t_agent'), description: t('cmd_agentHelp'), run: () => setRoute({ page: 'settings', tab: 'agent' }) })
      add({ id: 'g:limit', slash: 'limit', group: 'settings', title: t('co_limit'), description: t('cmd_limitHelp'), run: () => setRoute({ page: 'settings', tab: 'cost' }) })
      add({ id: 'g:savings', slash: 'savings', group: 'settings', title: t('co_saved'), description: t('cmd_savingsHelp'), run: () => setRoute({ page: 'settings', tab: 'cost' }) })
      add({ id: 'g:route', slash: 'route', group: 'settings', title: t('mo_which'), description: t('cmd_routeHelp'), run: () => setRoute({ page: 'settings', tab: 'models' }) })
      add({ id: 'g:schedule', slash: 'schedule', group: 'settings', title: t('t_schedule'), description: t('cmd_scheduleHelp'), run: () => setRoute({ page: 'settings', tab: 'schedule' }) })
      add({ id: 'g:gateway', slash: 'gateway', group: 'settings', title: t('t_messaging'), description: t('cmd_gatewayHelp'), run: () => setRoute({ page: 'settings', tab: 'messaging' }) })
      add({ id: 'g:skills', slash: 'skills', group: 'settings', title: t('t_skills'), description: t('cmd_skillsHelp'), run: () => setRoute({ page: 'settings', tab: 'skills' }) })
      add({ id: 'g:memory', slash: 'memory', group: 'settings', title: t('t_memory'), description: t('cmd_memoryHelp'), run: () => setRoute({ page: 'settings', tab: 'memory' }) })
      add({ id: 'g:models', slash: 'models', group: 'settings', title: t('cmd_models'), description: t('cmd_modelsHelp'), run: () => setRoute({ page: 'settings', tab: 'models' }) })
      add({ id: 'g:connectors', slash: 'connectors', group: 'settings', title: t('to_add'), description: t('cmd_connectorsHelp'), run: () => setRoute({ page: 'settings', tab: 'tools' }) })
      add({
        id: 'g:provider',
        slash: 'provider',
        args: '<name> [model]',
        options: providers.data?.providers.map((p) => p.name) ?? [],
        group: 'settings',
        title: t('cmd_provider'),
        description: t('cmd_providerHelp'),
        run: async (a) => {
          const [name = '', model] = a.trim().split(/\s+/)
          const p = providers.data?.providers.find((x) => x.name.toLowerCase() === name.toLowerCase())
          if (!p) return toast(t('cmd_noProvider', { n: name || '…' }), 'err')
          try {
            providers.set(await api<ProvidersState>('POST', '/api/manage/providers/activate', { name: p.name, ...(model ? { model } : {}) }))
            toast(t('p_nowDefault', { model: model ?? p.label }))
          } catch (e) {
            toast(e, 'err')
          }
        },
      })
      add({ id: 'g:mcp', slash: 'mcp', group: 'settings', title: t('t_tools'), description: t('cmd_mcpHelp'), run: () => setRoute({ page: 'settings', tab: 'tools' }) })
    }
    add({ id: 'g:palette', slash: 'palette', group: 'go', title: t('pal_title'), shortcut: 'Ctrl K', run: () => setPalette(true) })
    add({ id: 'g:help', slash: 'help', group: 'go', title: t('cmd_help'), description: t('cmd_helpHelp'), run: () => setHelp(true) })
    add({
      id: 'g:sessions',
      slash: 'sessions',
      args: '[--all]',
      options: ['--all'],
      group: 'go',
      title: t('cmd_sessions'),
      description: t('cmd_sessionsHelp'),
      run: (a) => {
        if (a.trim() === '--all') setScopeAll(true)
        setNavOpen(true)
        window.dispatchEvent(new Event('vara:sessions'))
      },
    })
    add({
      id: 'g:resume',
      slash: 'resume',
      args: '<id>',
      options: sessions.slice(0, 12).map((x) => x.id),
      group: 'go',
      title: t('cmd_resume'),
      description: t('cmd_resumeHelp'),
      run: (a) => {
        const q = a.trim().toLowerCase()
        const hits = q ? sessions.filter((x) => x.id.toLowerCase().startsWith(q)) : []
        if (hits.length === 1) return setRoute({ page: 'session', id: hits[0]!.id })
        toast(hits.length ? t('cmd_resumeMany', { n: hits.length }) : t('cmd_resumeNone', { q: q || '…' }), 'err')
      },
    })
    add({ id: 'g:settings', slash: 'settings', group: 'settings', title: t('settings'), run: () => setRoute({ page: 'settings' }) })
    add({ id: 'g:theme', slash: 'theme', args: '<name>', options: THEMES.map((x) => x.id), group: 'theme', title: t('theme'), run: (a) => setTheme(THEMES.find((x) => x.id === a.toLowerCase() || x.label.toLowerCase() === a.toLowerCase()) ?? theme) })
    add({ id: 'g:lang', slash: 'lang', args: 'en|ar', options: ['en', 'ar'], group: 'theme', title: t('language'), run: (a) => (a === 'en' || a === 'ar' ? setLang(a) : setLang(lang === 'en' ? 'ar' : 'en')) })
    for (const th of THEMES) if (th.id !== theme.id) add({ id: `g:theme:${th.id}`, group: 'theme', title: `${t('theme')}: ${th.label}`, run: () => setTheme(th) })
    return list
  }, [t, owner, setRoute, setTheme, theme, lang, setLang, sessions, providers.data, toast, setScopeAll, setNavOpen])
  useRegisterCommands('global', globals)

  // Keyboard: palette, new session, details panel.
  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') (e.preventDefault(), setPalette((p) => !p))
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'o') (e.preventDefault(), setRoute({ page: 'home' }))
      else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') (e.preventDefault(), setRoute({ page: 'settings' }))
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [setRoute])
  useEffect(() => {
    const on = (): void => setHelp(true)
    window.addEventListener('vara:help', on)
    return () => window.removeEventListener('vara:help', on)
  }, [])
  useEffect(() => {
    const on = (): void => (reloadSessions(), reloadWorkspaces())
    window.addEventListener('vara:sessions-changed', on)
    return () => window.removeEventListener('vara:sessions-changed', on)
  }, [reloadSessions, reloadWorkspaces])

  if (meError && !me) {
    return (
      <div className="center-screen">
        <div className="door"><ErrorNote error={meError} /></div>
      </div>
    )
  }
  if (!me) {
    return <div className="center-screen t3">{t('loading')}</div>
  }
  const toggle = (): void => setNavOpen(true)

  return (
    <div className="app">
      {me.role === 'owner' && me.host.update && !updateHidden ? (
        <div className="topnote" role="status">
          {t('upd_available', { v: me.host.update.latest, c: me.host.update.current })}{' '}
          <button className="link" onClick={() => setRoute({ page: 'settings', tab: 'about' })}>{t('ab_now')}</button>
          <button className="link" onClick={() => (setUpdateHidden(true), hideUpdate())}>
            {t('close')}
          </button>
        </div>
      ) : null}
      {me.role === 'owner' && me.share ? (
        <div className="topnote topnote-wait" role="alert">
          <strong>{t('share_live')}</strong> <span dir="ltr">{me.share.url}</span>
          {me.share.expiresAt ? <span> · {t('share_until', { t: new Date(me.share.expiresAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) })}</span> : null}
          <span> — {t('share_risk')}</span>
        </div>
      ) : null}
      <Workbench
        sessions={sessions}
        route={route}
        onRoute={setRoute}
        navOpen={navOpen}
        sessionsLoaded={sessionsLoaded}
        nav={({ onSplit }) => <Sidebar me={me} host={me.host} sessions={sessions} loaded={sessionsLoaded} route={route} onRoute={setRoute} onSignOut={signOut} open={navOpen} onClose={() => setNavOpen(false)} onPalette={() => setPalette(true)} scopeAll={scopeAll} onScope={setScopeAll} onSplit={onSplit} {...(owner && me.features?.workspaces !== false ? { workspaces, workspace, onWorkspace: setWorkspace, onWorkspacesChanged: () => (reloadWorkspaces(), reloadSessions()) } : {})} {...(owner && folder && me.features?.folder !== false ? { folder: folder.current, recent: folder.recent, onPick: pickHere, onFolder: () => (loadFolder(), setPickFolder(true)) } : {})} />}
        renderSession={(id, role) => <Broken of={id}><SessionPage key={id} id={id} role={role} me={me} models={models} onChanged={reloadSessions} onToggleSidebar={toggle} go={setRoute} /></Broken>}
        page={
          <>
            {route.page === 'home' ? <Home me={me} models={models} sessions={sessions} loaded={sessionsLoaded} commands={globals} go={setRoute} {...(owner && workspace ? { workspace: workspaces.find((w) => w.id === workspace) } : {})} {...(owner && folder && me.features?.folder !== false ? { place: { ...folder, pick: pickHere, more: () => setPickFolder(true) } } : {})} onOpen={(id) => (reloadSessions(), open(id))} onToggleSidebar={toggle} /> : null}
            {route.page === 'settings' ? <Settings me={me} models={models} onOpenSession={open} tab={route.tab ?? (owner ? 'models' : 'look')} onTab={(tab) => setRoute({ page: 'settings', tab })} theme={theme} onTheme={setTheme} onToggleSidebar={toggle} /> : null}
          </>
        }
      />
      {pickFolder && folder ? <FolderDialog info={folder} onClose={() => setPickFolder(false)} onChanged={() => (loadFolder(), reloadSessions(), setRoute({ page: 'home' }))} /> : null}
      {help ? <Help onClose={() => setHelp(false)} /> : null}
      {palette ? <Palette onClose={() => setPalette(false)} sessions={sessions} onOpen={open} /> : null}
    </div>
  )
}

