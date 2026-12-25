import { SessionRows } from './Home'
import { ErrorNote } from './ErrorNote'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from '../api'
import { useRegisterCommands, type Cmd } from '../commands'
import { showState } from '../favicon'
import { useLiveSession, useResource, useSessions, useStickToBottom } from '../hooks'
import { LangContext, useT } from '../i18n'
import { LIMITS, PRESETS, sizeFromDrag, sizeFromKey, type WorkTab } from '../layout'
import { nameOf, statusOf } from '../status'
import { mergeRuns, swarmFromTranscript } from '../swarm-model'
import { buildItems, costOrTokens } from '../transcript'
import type { BrowserState, Changes, Insights, McpState, Me, ModelsInfo, ProvidersState, SessionView, SettingsState, SkillRow, ThinkLevel } from '../types'
import { PERMISSION_MODES } from '../types'
import { Problem } from './Problem'
import { Approvals, Question } from './Approvals'
import { BrowserLine } from './Browser'
import { blindOf, Composer } from './Composer'
import { FolderDialog, type FolderInfo } from './Folder'
import { CHATGPT_USAGE } from './SignIn'
import { modelChoices, modelDisplay, modelOf, modelValue, Picker } from './Picker'
import type { Route } from './Sidebar'
import { isSimple } from './Simple'
import { Splitter } from './Splitter'
import { Node, Thread } from './Thread'
import { downloadText, useToast } from './toast'
import { Button, Icon, Menu, MenuItem, PermissionSelect, StatusText } from './ui'
import { WorkPane, WorkTabs, type WorkProps } from './Work'
import { useWorkbench } from './Workbench'

/** One session: its header, the conversation with the message box, and beside it (or behind a tab) the work. */
export function SessionPage({ id, role, me, models, onChanged, onToggleSidebar, go }: { id: string; role: 'main' | 'split'; me: Me; models: ModelsInfo | null; onChanged: () => void; onToggleSidebar: () => void; go: (r: Route) => void }) {
  const t = useT()
  const simple = isSimple(me)
  const { lang } = useContext(LangContext)
  const toast = useToast()
  const wb = useWorkbench()
  const live = useLiveSession(id)
  const [error, setError] = useState<unknown>(null)
  const [insights, setInsights] = useState<Insights | null>(null)
  const [focusFile, setFocusFile] = useState<{ path: string; n: number } | null>(null)
  const [focusCommand, setFocusCommand] = useState<{ id: string; n: number } | null>(null)
  const { view } = live
  const scroll = useStickToBottom<HTMLDivElement>(`${view?.transcript.length}:${live.stream.length}:${view?.state}`)
  const isOwner = me.role === 'owner'
  // The outside-text note can be put away for this session; a small shield stays, because the rule it speaks of does too.
  const [moving, setMoving] = useState<FolderInfo | null>(null)
  const [noteOff, setNoteOff] = useState(() => stored(`vara.note.${id}`) === 'off')
  const hideNote = (off: boolean): void => {
    setNoteOff(off)
    store(`vara.note.${id}`, off ? 'off' : null)
  }
  const focused = !wb || wb.focused === id
  const tab: WorkTab = wb?.layout.work.tab ?? 'changes'
  const rtl = lang === 'ar'

  // Owner-only data for the composer: thinking levels of the model in use, and the skills on offer.
  const providers = useResource<ProvidersState>(isOwner ? '/api/manage/providers' : null)
  const skills = useResource<SkillRow[]>(isOwner ? '/api/manage/skills' : null)
  const mcp = useResource<McpState>(isOwner ? '/api/manage/mcp' : null)
  const settings = useResource<SettingsState>(isOwner ? '/api/manage/settings' : null)
  // The chat's browser: as it was when this page opened, then as the stream says. A chat shared by a guest has none to show.
  const canBrowse = isOwner && me.features?.browser !== false && !!view && !view.participant
  const browserThen = useResource<BrowserState>(canBrowse ? `/api/sessions/${encodeURIComponent(id)}/browser` : null)
  const [taking, setTaking] = useState(false)
  const then = browserThen.data
  const thenTab = then?.tabs.find((x) => x.id === then.active)
  const browser = !canBrowse ? null : (live.browser ?? (then ? { open: then.status === 'open', holder: then.holder, url: thenTab?.url ?? '', title: thenTab?.title ?? '', ...(then.ask ? { ask: then.ask } : {}) } : null))

  // Sub-agent runs: what the saved transcript knows, plus what happened live on this page.
  const runs = useMemo(() => (view ? mergeRuns(swarmFromTranscript(buildItems(view)), live.swarm) : live.swarm), [view, live.swarm])

  // The header's context meter, the cost tab and the changes follow the session: read again (debounced) when it moves on.
  const stamp = `${view?.state}:${view?.updatedAt}:${view?.transcript.length}`
  const changes = useResource<Changes>(view ? `/api/sessions/${encodeURIComponent(id)}/changes` : null)
  const reloadChanges = useRef(changes.reload)
  reloadChanges.current = changes.reload
  useEffect(() => {
    if (!view || !focused) return
    let alive = true
    const timer = setTimeout(() => {
      api<Insights>('GET', `/api/sessions/${encodeURIComponent(id)}/insights`).then((r) => alive && setInsights(r)).catch(() => {})
      reloadChanges.current()
    }, 400)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, focused, stamp])

  // The browser tab shows the state of the session in front.
  useEffect(() => {
    if (focused && !simple) showState(view?.state ?? null)
  }, [focused, simple, view?.state])
  useEffect(() => () => showState(null), [])

  const run = async (fn: () => Promise<unknown>, ok?: string): Promise<void> => {
    setError(null)
    try {
      await fn()
      live.reload()
      onChanged()
      if (ok) toast(ok)
    } catch (e) {
      setError(e)
    }
  }
  const post = (path: string, body: unknown = {}): Promise<unknown> => api('POST', `/api/sessions/${encodeURIComponent(id)}${path}`, body)
  const busy = view?.state === 'running'
  const choices = modelChoices(models, t('p_default'))
  const modelList = [...new Set(choices.map((c) => modelOf(c.value).model))]
  /** A model typed by name: this chat's provider first, then the default one, then whoever has it. */
  const pickModel = (id: string, provider?: string): Promise<unknown> => {
    const has = (p?: string): boolean => !!p && choices.some((c) => c.value === modelValue(p, id))
    const from = provider ?? (has(view?.provider) ? view?.provider : has(models?.provider) ? models?.provider : choices.map((c) => modelOf(c.value)).find((c) => c.model === id)?.provider)
    return post('/model', { model: id, ...(isOwner && from ? { provider: from } : {}) })
  }

  const activeProv = providers.data?.providers.find((p) => p.name === (view?.provider ?? providers.data?.active.name))
  const thinkRow = activeProv?.models.find((m) => m.id === (view?.model ?? providers.data?.active.model))
  const setThink = (level: ThinkLevel): void => {
    if (!activeProv || !thinkRow) return
    void run(async () => providers.set(await api<ProvidersState>('POST', `/api/manage/providers/${encodeURIComponent(activeProv.name)}/model`, { action: 'thinking', id: thinkRow.id, level })), t('saved'))
  }

  /** What `@` can point at besides files. */
  // Your agents come first: they are what @ is mostly for. A guest gets them too (names and colours only).
  const agentMentions = (view?.agents ?? []).map((a) => ({ name: a.name, detail: a.description || t(a.kind === 'work' ? 'ma_k_work' : 'ma_k_explore'), color: a.color }))
  const mentionList = isOwner
    ? [
        ...agentMentions,
        ...(skills.data ?? []).filter((s) => s.enabled && !(view?.disabledSkills ?? []).includes(s.name)).map((s) => ({ name: s.name, detail: s.description || t('m_skill') })),
        ...(mcp.data?.servers ?? []).filter((m) => m.enabled).map((m) => ({ name: m.name, detail: t('m_mcp') })),
        { name: 'agents', detail: t('m_agents') },
        { name: 'web', detail: t('m_web') },
        { name: 'browser', detail: t('m_browser') },
      ]
    : agentMentions.length
      ? agentMentions
      : undefined

  const cancelAgents = (taskId?: string): void => {
    void run(async () => {
      const r = (await post('/agents/cancel', taskId ? { id: taskId } : {})) as { cancelled?: boolean }
      toast(r.cancelled ? t('ag_cancelSent') : t('ag_nothingToCancel'), r.cancelled ? 'ok' : 'err')
    })
  }

  const exportMd = async (): Promise<void> => {
    try {
      const r = await api<{ filename: string; markdown: string }>('GET', `/api/sessions/${encodeURIComponent(id)}/export`)
      downloadText(r.filename, r.markdown)
    } catch (e) {
      toast(e, 'err')
    }
  }
  const sendText = (text: string, attachments: string[] = []): Promise<void> => run(() => post('/messages', { text, ...(attachments.length ? { attachments } : {}) }))
  const openWork = (to: WorkTab): void => wb?.openWork(to)

  // Everything the person may do here, as one list: slash commands, palette, menu. Only the focused pane offers them.
  const cmds: Cmd[] = useMemo(() => {
    if (!view || !focused) return []
    const list: Cmd[] = []
    const add = (c: Cmd): void => void list.push(c)
    if (view.can.setMode)
      add({ id: 'mode', slash: 'mode', args: view.modeChoices.join('|'), options: view.modeChoices, group: 'session', title: t('cmd_mode'), description: t('cmd_modeHelp'), shortcut: 'Alt M', run: (a) => (view.modeChoices.includes(a) ? run(() => post('/mode', { mode: a }), t('saved')) : toast(t('cmd_usage', { u: `/mode ${view.modeChoices.join(' | ')}` }), 'err')) })
      if (view.can.setPermissions) add({ id: 'permissions', slash: 'permissions', args: PERMISSION_MODES.join('|'), options: [...PERMISSION_MODES], group: 'session', title: t('cmd_permissions'), description: t('perm_label'), run: (a) => ((PERMISSION_MODES as readonly string[]).includes(a) ? run(() => post('/permissions', { permissions: a }), a === 'bypass' ? t('perm_bypassWarn') : t('saved')) : toast(t('cmd_usage', { u: `/permissions ${PERMISSION_MODES.join(' | ')}` }), 'err')) })
    if (view.can.manage)
      add({ id: 'kind', slash: 'kind', args: 'task|goal', options: ['task', 'goal'], group: 'session', title: t('cmd_kind'), description: t('cmd_kindHelp'), run: (a) => (a === 'task' || a === 'goal' ? run(() => post('/kind', { kind: a }), t('saved')) : toast(t('cmd_usage', { u: '/kind task | goal' }), 'err')) })
    if (view.can.setModel && modelList.length > 1)
      add({ id: 'model', slash: 'model', args: '<model>', options: modelList, group: 'session', title: t('cmd_model'), description: t('cmd_modelHelp'), run: (a) => (a ? run(() => pickModel(a), t('saved')) : toast(t('cmd_usage', { u: '/model <id>' }), 'err')) })
    if (view.can.manage && thinkRow?.thinking) {
      const levels = thinkRow.thinking.levels
      add({ id: 'think', slash: 'think', args: levels.join('|'), options: levels, group: 'session', title: t('cmd_think'), description: thinkRow.thinking.note, run: (a) => (levels.includes(a as ThinkLevel) ? setThink(a as ThinkLevel) : toast(t('cmd_usage', { u: `/think ${levels.join(' | ')}` }), 'err')) })
    }
    add({
      id: 'undo',
      slash: 'undo',
      args: '[n]',
      group: 'session',
      title: t('cmd_undo'),
      description: t('cmd_undoHelp'),
      run: (a) =>
        void run(async () => {
          const r = (await post('/undo', { count: Number(a) || 1 })) as { restored?: Array<{ path: string; what: string }>; failed?: Array<{ path: string; why: string }> }
          const done = (r.restored ?? []).map((x) => `${x.path}: ${x.what}`)
          const bad = (r.failed ?? []).map((x) => `${x.path}: ${x.why}`)
          toast(done.length || bad.length ? [...done, ...bad].join(' · ') : t('cmd_undoNothing'), bad.length || !done.length ? 'err' : 'ok')
        }),
    })
    add({
      id: 'compact',
      slash: 'compact',
      args: t('cmd_compactArgs'),
      group: 'session',
      title: t('cmd_compact'),
      description: t('cmd_compactHelp'),
      run: (a) =>
        void run(async () => {
          const r = (await post('/compact', a ? { focus: a } : {})) as { folded?: number; savedTokens?: number } | null
          toast(r ? t('cmd_compactDone', { n: String(r.folded ?? 0), tokens: (r.savedTokens ?? 0).toLocaleString() }) : t('cmd_compactNothing'), r ? 'ok' : 'err')
        }),
    })
    add({ id: 'cost', slash: 'cost', group: 'session', title: t('cmd_cost'), description: t('cmd_costHelp'), run: () => openWork('cost') })
    add({ id: 'context', slash: 'context', group: 'session', title: t('cmd_context'), description: t('cmd_contextHelp'), run: () => openWork('cost') })
    add({ id: 'status', slash: 'status', group: 'session', title: t('cmd_status'), description: t('cmd_statusHelp'), run: () => openWork('proof') })
    add({ id: 'evidence', slash: 'evidence', group: 'session', title: t('cmd_evidence'), description: t('cmd_evidenceHelp'), run: () => openWork('proof') })
    add({ id: 'diff', slash: 'diff', group: 'session', title: t('cmd_diff'), description: t('cmd_diffHelp'), run: () => openWork('changes') })
    add({ id: 'last', slash: 'last', group: 'session', title: t('cmd_last'), description: t('cmd_lastHelp'), run: () => openWork('terminal') })
    if (isOwner)
      add({
        id: 'preview',
        slash: 'preview',
        args: '[start <command> | stop | logs]',
        options: ['start', 'stop', 'logs'],
        group: 'session',
        title: t('cmd_preview'),
        description: t('cmd_previewHelp'),
        run: (a) => {
          const [sub = '', ...rest] = a.trim().split(/\s+/)
          if (sub === 'start' && rest.length) return run(() => api('POST', `/api/sessions/${encodeURIComponent(id)}/preview`, { command: rest.join(' ') }).then(() => openWork('preview')))
          if (sub === 'stop') return run(() => api('DELETE', `/api/sessions/${encodeURIComponent(id)}/preview`), t('cmd_previewStopped'))
          openWork('preview')
        },
      })
    if (canBrowse) add({ id: 'browser', slash: 'browser', group: 'session', title: t('cmd_browser'), description: t('cmd_browserHelp'), run: () => openWork('browser') })
    add({ id: 'export', slash: 'export', group: 'session', title: t('cmd_export'), description: t('cmd_exportHelp'), run: () => void exportMd() })
    if (view.can.pause) {
      if (busy) add({ id: 'pause', slash: 'pause', group: 'session', title: t('pause'), description: t('cmd_pauseHelp'), run: () => run(() => post('/pause')) })
      add({ id: 'stop', slash: 'stop', group: 'session', title: t('cmd_stop'), description: t('cmd_stopHelp'), run: () => run(() => post('/stop'), t('stopped')) })
    }
    if (view.can.manage && me.features?.team !== false) add({ id: 'share', slash: 'share', group: 'session', title: view.shared ? t('unshare') : t('share'), run: () => run(() => post('/share', { shared: !view.shared })) })
    if (view.can.send) add({ id: 'attach', slash: 'attach', group: 'session', title: t('cmd_attach'), description: t('cmd_attachHelp'), run: () => void window.dispatchEvent(new CustomEvent('vara:attach', { detail: { id } })) })
    if (isOwner && view.pendingApprovals.length) {
      const pick = (a: string): string | undefined => (a ? view.pendingApprovals.find((p) => p.id.startsWith(a))?.id : view.pendingApprovals[0]?.id)
      const answer = (approved: boolean) => (a: string): void | Promise<void> => {
        const aid = pick(a.trim())
        return aid ? run(() => post(`/approvals/${encodeURIComponent(aid)}`, { approved })) : toast(t('cmd_noApproval'), 'err')
      }
      add({ id: 'approve', slash: 'approve', args: '[id]', options: view.pendingApprovals.map((p) => p.id.slice(0, 8)), group: 'session', title: t('cmd_approve'), description: view.pendingApprovals[0]?.title, run: answer(true) })
      add({ id: 'deny', slash: 'deny', args: '[id]', options: view.pendingApprovals.map((p) => p.id.slice(0, 8)), group: 'session', title: t('cmd_deny'), description: view.pendingApprovals[0]?.title, run: answer(false) })
    }
    if (view.can.manage && skills.data) {
      const on = skills.data.filter((s) => s.enabled && !view.disabledSkills.includes(s.name))
      add({
        id: 'skill',
        slash: 'skill',
        args: '<name> [about]',
        options: on.map((s) => s.name),
        group: 'skill',
        title: t('cmd_skill'),
        description: t('cmd_skillHelp'),
        run: (a) => {
          const [name = '', ...rest] = a.split(/\s+/)
          const s = on.find((x) => x.name === name.toLowerCase())
          if (!s) return toast(t('cmd_noSkill', { n: name || '…' }), 'err')
          return sendText(`Use the "${s.name}" skill${rest.length ? `: ${rest.join(' ')}` : ' on the current work.'}`)
        },
      })
      for (const s of on) add({ id: `skill:${s.name}`, slash: s.name, args: '[about]', group: 'skill', title: t('cmd_useSkill', { n: s.name }), description: s.description, run: (a) => sendText(`Use the "${s.name}" skill${a ? `: ${a}` : ' on the current work.'}`) })
    }
    if (view.can.manage && (skills.data || mcp.data)) {
      // /enable and /disable: this session only, for a skill or an MCP server.
      const toggle = (enabled: boolean) => (a: string): void | Promise<void> => {
        const name = a.trim().toLowerCase()
        const sk = skills.data?.find((s) => s.name === name)
        const sv = mcp.data?.servers.find((s) => s.name.toLowerCase() === name)
        if (sk) return run(() => post('/toggle', { kind: 'skill', name: sk.name, enabled }), t('saved'))
        if (sv) return run(() => post('/toggle', { kind: 'mcp', name: sv.name, enabled }), t('saved'))
        return toast(t('cmd_noTool', { n: name || '…' }), 'err')
      }
      const names = [...(skills.data ?? []).map((s) => s.name), ...(mcp.data?.servers ?? []).map((s) => s.name)]
      add({ id: 'enable', slash: 'enable', args: '<skill|server>', options: names, group: 'session', title: t('cmd_enable'), description: t('cmd_enableHelp'), run: toggle(true) })
      add({ id: 'disable', slash: 'disable', args: '<skill|server>', options: names, group: 'session', title: t('cmd_disable'), description: t('cmd_disableHelp'), run: toggle(false) })
    }
    add({ id: 'new', slash: 'new', group: 'go', title: t('newSession'), shortcut: 'Ctrl Shift O', run: () => go({ page: 'home' }) })
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, t, busy, skills.data, mcp.data, thinkRow, modelList.join('|'), id, focused, canBrowse])
  useRegisterCommands(`session:${id}`, cmds)

  // Terminal keys that survive in the browser: Alt+M flips plan/build, Ctrl+G jumps to the latest message.
  useEffect(() => {
    if (!focused || !view) return
    const on = (e: KeyboardEvent): void => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'm' && view.can.setMode && view.modeChoices.includes('plan') && view.modeChoices.includes('build')) {
        e.preventDefault()
        void run(() => post('/mode', { mode: view.mode === 'plan' ? 'build' : 'plan' }), t('saved'))
      } else if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        scroll.jump()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, view?.mode, view?.can.setMode, view?.modeChoices.join('|')])

  if (live.error && !view) {
    return (
      <main className="session" aria-label={t('sessions')}>
        <button className="icon-btn only-narrow" onClick={onToggleSidebar} aria-label={t('sessions')}><Icon name="menu" /></button>
        <Lost error={live.error} onPick={(x) => go({ page: 'session', id: x })} onHome={() => go({ page: 'home' })} {...(live.error.code === 'offline' ? { onRetry: live.reload } : {})} {...(wb ? { onClose: () => wb.closeTab(id) } : {})} />
      </main>
    )
  }
  if (!view) return <main className="session" aria-busy="true"><p className="t3 pad">{t('loading')}</p></main>

  const finished = view.state === 'stopped'
  const status = statusOf({ state: view.state, ...(view.intent ? { intent: view.intent } : { intent: undefined }), ...(view.proof?.total ? { proof: { proven: view.proof.proven, total: view.proof.total } } : {}) })
  const cost = costOrTokens(view.usage.costUsd, view.usage.costPartial, view.usage.inputTokens === null && view.usage.outputTokens === null ? null : (view.usage.inputTokens ?? 0) + (view.usage.outputTokens ?? 0), (n) => t('sb_tokens', { n }))
  const both = !!wb && !wb.single && wb.layout.work.open
  const talkOn = !wb?.single || wb.showing === 'talk'
  const work: WorkProps = {
    view,
    insights,
    changes: changes.data,
    reloadChanges: changes.reload,
    events: live.events,
    tab,
    onTab: (x) => wb?.openWork(x),
    onClose: () => wb?.closeWork(),
    ...(wb?.single ? { talk: { on: talkOn, show: () => wb.show('talk') } } : {}),
    owner: isOwner,
    swarm: runs,
    swarmLimits: settings.data?.swarm ?? null,
    busy: !!busy,
    onPause: () => void run(() => post('/pause')),
    onStop: () => void run(() => post('/stop'), t('stopped')),
    onCancelAgents: cancelAgents,
    onSend: (text) => (wb?.single ? wb.show('talk') : undefined, void sendText(text)),
    ...(isOwner ? { onForgetRule: (ruleId: string) => void run(() => api('DELETE', `/api/sessions/${encodeURIComponent(id)}/approval-rules/${encodeURIComponent(ruleId)}`), t('saved')) } : {}),
    ...(canBrowse ? { browser: { now: browser, focused, take: taking, onTook: () => setTaking(false) } } : {}),
    ...(focusFile ? { focusFile } : {}),
    ...(focusCommand ? { focusCommand } : {}),
    ...(isOwner && skills.data && mcp.data ? { tools: { skills: skills.data, servers: mcp.data.servers, onToggle: (kind: 'skill' | 'mcp', name: string, enabled: boolean) => void run(() => post('/toggle', { kind, name, enabled })) } } : {}),
  }
  const waiting = isOwner && view.pendingApprovals.length > 0
  const browserShown = tab === 'browser' && (both || (!!wb?.single && !talkOn))
  const tail = waiting ? (
    <Approvals items={view.pendingApprovals} onExpired={() => live.reload()} {...(canBrowse ? { onTakeBrowser: () => (setTaking(true), openWork('browser')) } : {})} onAnswer={(aid, approved, decision, secret) => void run(async () => {
      try {
        await post(`/approvals/${encodeURIComponent(aid)}`, { approved, decision, ...(approved && secret ? { secret } : {}) })
      } catch (e) {
        // Nobody waits for it any more: say so once; reading the session again takes the card away.
        if (e instanceof ApiError && (e.status === 404 || e.status === 409 || e.status === 410)) return toast(t('ap_over'), 'err')
        throw e
      }
    })} />
  ) : view.state === 'waiting_user' ? (
    <Question text={view.pendingQuestion?.text ?? view.stateReason ?? ''} canSend={view.can.send} onPick={(a) => void sendText(a)} />
  ) : view.can.send && view.problem ? (
    <Problem
      state={view.state}
      problem={view.problem}
      changed={changes.data?.files.length ?? 0}
      providers={isOwner ? providers.data : null}
      onContinue={() => void sendText(t('er_continueSay'))}
      onSwitch={(name) => void run(async () => {
        const s = await api<ProvidersState>('POST', '/api/manage/providers/activate', { name })
        providers.set(s)
        await post('/model', { model: s.active.model })
        await sendText(t('er_continueSay'))
      })}
      onModels={() => go({ page: 'settings', tab: 'models' })}
    />
  ) : undefined

  return (
    <main className="session" aria-label={view.objective}>
      <header className="top">
        <button className="icon-btn only-narrow" onClick={onToggleSidebar} aria-label={t('sessions')}><Icon name="menu" /></button>
        <h1 className="clip" dir="auto" title={view.objective}>{nameOf(view.objective)}</h1>
        <span className="top-state"><StatusText status={{ ...status, asks: undefined }} /></span>
        {view.shared ? <span className="chip" title={t('share')}><Icon name="users" size={12} /> {t('sharedBadge')}</span> : null}
        {view.participant ? <span className="chip">{view.participant.name}</span> : null}
        {view.permissions === 'bypass' && !simple ? <span className="wait small top-perm" title={t('perm_bypassWarn')}>{t('perm_bypass')}</span> : null}
        {isOwner && view.outside && noteOff ? <button className="icon-btn wait" onClick={() => hideNote(false)} aria-label={t('outside_show')} title={t('outside_show')}><Icon name="shield" size={14} /></button> : null}
        {!live.connected ? <span className="t3 small">{t('connecting')}</span> : null}
        <span className="sp" />
        {view.branch && !simple ? <span className="top-item t2 only-wide" title={t('hd_branch')}><Icon name="branch" size={14} /><bdi dir="ltr" className="m clip">{view.branch}</bdi></span> : null}
        {insights && !simple ? (
          <button className="top-item t2 only-wide" onClick={() => openWork('cost')} title={t('hd_context', { p: insights.context.percent })}>
            {t('hd_ctx')} <span className="gau"><i className={insights.context.percent >= 90 ? 'is-bad' : insights.context.percent >= 70 ? 'is-warn' : ''} style={{ width: `${insights.context.percent}%` }} /></span>
          </button>
        ) : null}
        {simple ? null : <button className="top-item t2 num" onClick={() => openWork('cost')} title={t('cost')}>{cost}</button>}
        <Menu label={t('more')}>
          {(close) => (
            <>
              {view.can.manage && me.features?.team !== false ? <MenuItem icon="users" onClick={() => (close(), void run(() => post('/share', { shared: !view.shared })))}>{view.shared ? t('unshare') : t('share')}</MenuItem> : null}
              <MenuItem icon="download" onClick={() => (close(), void exportMd())}>{t('cmd_export')}</MenuItem>
              {view.can.manage && (view.kind === 'task' || view.kind === 'goal') ? (
                <MenuItem icon="goal" onClick={() => (close(), void run(() => post('/kind', { kind: view.kind === 'goal' ? 'task' : 'goal' }), t('saved')))}>{view.kind === 'goal' ? t('menu_toTask') : t('menu_toGoal')}</MenuItem>
              ) : null}
              {wb && !wb.single ? PRESETS.map((x) => <MenuItem key={x.id} icon={wb.preset === x.id ? 'check' : 'columns'} onClick={() => (close(), wb.setPreset(x.id))}>{`${t('wb_layout')}: ${t(`wb_preset_${x.id}` as 'wb_preset_focus')}`}</MenuItem>) : null}
              {view.can.pause && !finished ? <MenuItem icon="stop" danger onClick={() => (close(), void run(() => post('/stop'), t('stopped')))}>{t('cmd_stop')}</MenuItem> : null}
            </>
          )}
        </Menu>
        {role === 'split' && wb ? (
          <button className="icon-btn" onClick={() => wb.closeTab(id)} aria-label={t('wb_closeTab')} title={t('wb_closeTab')}><Icon name="x" /></button>
        ) : wb && !wb.single && !wb.layout.work.open ? (
          <button className="icon-btn" onClick={() => wb.openWork(tab)} aria-label={t('wb_showWork')} title={`${t('wb_showWork')} (Ctrl .)`}><Icon name="panel" /></button>
        ) : null}
      </header>
      {wb?.single ? <WorkTabs {...work} /> : null}

      <div className={`split${both ? '' : ' one'}`} style={both ? { gridTemplateColumns: `${wb!.talkWidth}px 0 minmax(0,1fr)` } : undefined}>
        <section className="talk" hidden={!talkOn} aria-label={t('s_conversation')}>
          <div className="scroller" ref={scroll.ref} tabIndex={0}>
            <Thread
              view={view}
              stream={live.stream}
              thinking={live.thinking}
              waiting={live.waiting}
              {...(activeProv ? { provider: activeProv.label } : {})}
              activeTool={live.activeTool}
              swarm={runs}
              isOwner={isOwner}
              tail={tail}
              {...(browser?.open && browser.holder === 'agent' && busy && !browserShown ? { beside: <Node icon="globe"><BrowserLine now={browser} onWatch={() => openWork('browser')} /></Node> } : {})}
              actions={{
                onPause: () => void run(() => post('/pause')),
                onAgents: () => openWork('agents'),
                onChange: (path) => (setFocusFile((f) => ({ path, n: (f?.n ?? 0) + 1 })), openWork('changes')),
                onCommand: (cid) => (setFocusCommand((f) => ({ id: cid, n: (f?.n ?? 0) + 1 })), openWork('terminal')),
              }}
            />
          </div>
          {!scroll.atBottom ? <button className="jump" onClick={scroll.jump}><Icon name="down" size={14} /> {t('newMessages')}</button> : null}
          <ErrorNote error={error} />
          {isOwner && view.folderRefused ? (
            <div className="note" role="status">
              <Icon name="shield" size={14} />
              <span>{t('fr_note')} <button className="link" onClick={() => void run(async () => setMoving(await api<FolderInfo>('GET', '/api/folder')))}>{t('fr_choose')}</button></span>
            </div>
          ) : null}
          {browser?.open && browser.holder === 'person' && !browserShown ? (
            <div className="note" role="status">
              <Icon name="globe" size={14} />
              <span>{t('bw_stillYours')} <button className="link" onClick={() => openWork('browser')}>{t('bw_goTo')}</button></span>
            </div>
          ) : null}
          {moving ? <FolderDialog info={moving} session={view.id} onClose={() => setMoving(null)} onChanged={(f) => void sendText(t('fr_say', { f }))} /> : null}
          {isOwner && view.projectOff?.length ? (
            <div className="note" role="status">
              <Icon name="shield" size={14} />
              <span>
                {t('po_note', { n: view.projectOff.length })} <bdi className="m">{view.projectOff.slice(0, 3).join(', ')}{view.projectOff.length > 3 ? '…' : ''}</bdi>{' '}
                <button className="link" onClick={() => void run(() => post('/trust-folder'), t('po_trusted'))}>{t('po_trust')}</button>
              </span>
            </div>
          ) : null}
          {isOwner && view.outside && !noteOff ? (
            <div className="note note-shut" role="status">
            <details>
              <summary><Icon name="shield" size={14} /> <span>{t('outside_title', { what: outsideName(view, t) })} {t(view.permissions === 'bypass' ? 'outside_rule_bypass' : 'outside_rule')}</span></summary>
              <p className="t3">{t('outside_why')}</p>
            </details>
            <button className="icon-btn note-x" onClick={() => hideNote(true)} aria-label={t('outside_hide')} title={t('outside_hide')}><Icon name="x" size={14} /></button>
            </div>
          ) : null}
          <Composer
            key={id}
            draftKey={id}
            disabled={!view.can.send}
            busy={!!busy}
            canPause={view.can.pause}
            onPause={() => void run(() => post('/pause'))}
            placeholder={!view.can.send ? t('placeholderReadOnly') : simple ? (lang === 'ar' ? 'اكتب ردّك…' : 'Reply…') : t(view.state === 'waiting_user' && !waiting ? 'cp_answer' : busy ? 'cp_busy' : view.state === 'completed' ? 'cp_done' : 'cp_reply')}
            commands={cmds}
            files={isOwner}
            mentions={mentionList}
            onUnknownCommand={(n) => toast(t('cmd_unknown', { n }), 'err')}
            onSend={sendText}
            blind={blindOf(models, view.model)}
            controls={
              simple ? null : (
                <>
                  {view.can.setMode ? (
                    <Picker
                      value={view.customMode ?? view.mode}
                      options={view.modeChoices.map((m) => ({ value: m, label: m === 'plan' ? t('mode_s_plan') : m === 'build' ? t('mode_build') : m, ...(m === 'plan' ? { hint: t('mode_h_plan') } : m === 'build' ? { hint: t('mode_h_build') } : {}) }))}
                      onChange={(m) => void run(() => post('/mode', { mode: m }))}
                      label={t('mode')}
                    />
                  ) : null}
                  {view.can.setPermissions && view.permissions ? <PermissionSelect value={view.permissions} onChange={(m) => void run(() => post('/permissions', { permissions: m }), m === 'bypass' ? t('perm_bypassWarn') : t('saved'))} /> : null}
                  {view.can.setModel && choices.length > 1 ? (
                    <Picker className="model-picker" value={modelValue(view.provider ?? models?.provider ?? '', view.model ?? '')} options={choices} onChange={(m) => void run(() => pickModel(modelOf(m).model, modelOf(m).provider))} label={t('model')} display={modelDisplay(view.model ?? '')} search={choices.length > 6} />
                  ) : view.model ? <span className="t3 clip" title={t('model')}><bdi>{modelDisplay(view.model)}</bdi></span> : null}
                  {isOwner && view.provider === 'chatgpt' ? <span className="t3 small plan-use">{t('si_using')} <a className="link" href={CHATGPT_USAGE} target="_blank" rel="noreferrer noopener">{t('si_usage')}</a></span> : null}
                  {view.can.manage && thinkRow?.thinking ? (
                    <Picker
                      value={thinkRow.thinking.level}
                      options={thinkRow.thinking.levels.map((l) => ({ value: l, label: t(`think_${l}` as 'think_off') }))}
                      onChange={(l) => setThink(l as ThinkLevel)}
                      label={t('p_thinking')}
                      display={`${t('p_thinking')}: ${t(`think_${thinkRow.thinking.level}` as 'think_off')}`}
                      title={thinkRow.thinking.note}
                    />
                  ) : null}
                  {!view.can.send ? <span className="t3"><Icon name="eye" size={14} /> {t('watching')}</span> : null}
                </>
              )
            }
          />
        </section>
        {both ? (
          <Splitter
            label={t('wb_resizeWork')}
            now={wb!.talkWidth}
            min={LIMITS.talk.min}
            max={LIMITS.talk.max}
            start={() => wb!.layout.talk.size}
            onMove={(v, dx) => wb!.resizeTalk(sizeFromDrag('talk', v, dx, rtl))}
            onKey={(e) => {
              const n = sizeFromKey('talk', wb!.layout.talk.size, e.key, e.shiftKey, rtl)
              if (n !== null) (e.preventDefault(), wb!.resizeTalk(n))
            }}
            onReset={() => wb!.resizeTalk(LIMITS.talk.def)}
          />
        ) : null}
        {both || (wb?.single && !talkOn) ? (
          <section className="work" aria-label={t('wb_work')}>
            {both ? <WorkTabs {...work} /> : null}
            <WorkPane {...work} />
          </section>
        ) : null}
      </div>
    </main>
  )
}

const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const store = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* a convenience */
  }
}

/**
 * A session that cannot be shown. Never an empty page: what happened, and the sessions that are here, from every
 * folder, one press away.
 */
function Lost({ error, onPick, onHome, onRetry, onClose }: { error: ApiError; onPick: (id: string) => void; onHome: () => void; onRetry?: () => void; onClose?: () => void }) {
  const t = useT()
  const { sessions } = useSessions(error.code !== 'offline', true)
  return (
    <div className="lost">
      <ErrorNote error={error.code === 'gone' ? new ApiError(404, error.message, 'session_gone') : error}>
        {onRetry ? <Button kind="primary" onClick={onRetry}>{t('er_again')}</Button> : <Button kind="primary" onClick={onHome}>{t('newSession')}</Button>}
        {onClose ? <Button kind="ghost" onClick={onClose}>{t('wb_closeTab')}</Button> : null}
      </ErrorNote>
      {sessions.length ? (
        <section>
          <h2 className="sh">{t('s_here')}</h2>
          <SessionRows sessions={sessions.slice(0, 8)} onPick={onPick} />
        </section>
      ) : null}
    </div>
  )
}

/** The outside source in the person's language: a web page (host), search results, an MCP server, a guest. */
function outsideName(view: SessionView, t: ReturnType<typeof useT>): string {
  const d = view.outsideDetail
  switch (view.outsideKind) {
    case 'search': return t('outside_search')
    case 'chat': return t('outside_chat')
    case 'mcp': return d ? t('outside_mcpNamed', { name: d }) : t('outside_mcp')
    case 'agent': return t('outside_agentNamed', { name: d ?? '' })
    case 'guest': return t('outside_guest', { name: d ?? '' })
    case 'web': return d ? t('outside_webNamed', { host: d }) : t('outside_web')
    default: return view.outside ?? ''
  }
}
