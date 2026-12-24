import { ErrorNote } from './ErrorNote'
import { Setup } from './Setup'
import { askedTitle } from '../approval-words'
import { useContext, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { Cmd } from '../commands'
import { useResource } from '../hooks'
import { LangContext, useT, type Key, type Lang } from '../i18n'
import { nameOf, needsYou, statusOf } from '../status'
import { formatCost, relativeTime } from '../transcript'
import type { Me, ModeRow, ModelsInfo, ProvidersState, SessionSummary, SessionView, Workspace } from '../types'
import { parseQuestion } from './Approvals'
import { blindOf, Composer } from './Composer'
import { Count } from './Thread'
import { VaraNotice, homeWords, isSimple } from './Simple'
import { folderOf, type Route } from './Sidebar'
import { useToast } from './toast'
import { Ask } from './rows'
import { Button, Icon, PermissionSelect, StatusText } from './ui'
import { modelChoices, modelDisplay, modelOf, modelValue, Picker } from './Picker'

const SUGGESTIONS: Record<Lang, Array<{ text: string; note: Key }>> = {
  en: [
    { text: 'Explain how this project is organised', note: 'hm_reads' },
    { text: 'Run the tests and fix the ones that fail', note: 'hm_changes' },
    { text: 'Review my latest changes for bugs', note: 'hm_reads' },
  ],
  ar: [
    { text: 'اشرح لي كيف نُظّم هذا المشروع', note: 'hm_reads' },
    { text: 'شغّل الاختبارات وأصلح ما يفشل منها', note: 'hm_changes' },
    { text: 'راجع آخر تغييراتي وابحث عن الأخطاء', note: 'hm_reads' },
  ],
}

/** Sessions as rows: name, how it stands, what it changed, its folder when there are several. */
export function SessionRows({ sessions, onPick, cost = true }: { sessions: SessionSummary[]; onPick: (id: string) => void; cost?: boolean }) {
  const many = new Set(sessions.map((s) => s.cwd)).size > 1
  return (
    <ul className="lt lt-recent">
      {sessions.map((s) => (
        <li key={s.id}>
          <button onClick={() => onPick(s.id)}>
            <span className="clip" dir="auto">{nameOf(s.objective)}{many ? <bdi dir="ltr" className="t3 lt-dir" title={s.cwd}>{folderOf(s.cwd)}</bdi> : null}</span>
            <StatusText status={{ ...statusOf(s), asks: undefined }} dot={false} />
            {s.changed ? <Count adds={s.changed.adds} dels={s.changed.dels} /> : <span className="lt-count" />}
            <span className="t3 num">{cost ? (formatCost(s.costUsd, s.unpricedCalls > 0) ?? '') : ''}</span>
            <span className="t3 num">{relativeTime(s.updatedAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

const HAD = 'vara.home.sessions'
const hadSessions = (): boolean => {
  try {
    return localStorage.getItem(HAD) === '1'
  } catch {
    return false
  }
}

/** The start screen: type anything, nothing else is required. */
export function Home({ me, models, sessions, loaded, commands, go, onOpen, onToggleSidebar, workspace, place }: { me: Me; models: ModelsInfo | null; sessions: SessionSummary[]; /** The host has answered: an empty list before that is not "no sessions". */ loaded: boolean; commands: Cmd[]; go: (r: Route) => void; onOpen: (id: string) => void; onToggleSidebar: () => void; /** New chats start in this workspace. */ workspace?: Workspace; /** Where new sessions work, and the folders to switch to (owner). */ place?: { current: string; recent: string[]; pick: (path: string) => void; more: () => void } }) {
  const t = useT()
  const toast = useToast()
  const owner = me.role === 'owner'
  const providers = useResource<ProvidersState>(owner ? '/api/manage/providers' : null)
  const activeP = providers.data?.providers.find((p) => p.active)
  const needsKey = !!providers.data && (!activeP || activeP.key === 'none')
  const [kind, setKind] = useState<'auto' | 'task' | 'goal'>('auto')
  const guest = me.role === 'guest' ? me : null
  const canCreate = !guest || guest.grant.ownSession
  const customModes = useResource<ModeRow[]>(owner ? '/api/manage/modes' : null)
  const [mode, setMode] = useState<string>(guest ? guest.grant.mode : 'build')
  const [model, setModel] = useState<string>('')
  const [perm, setPerm] = useState<string>('')
  const [more, setMore] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const canPickMode = !guest || (guest.grant.canChangeMode && guest.grant.mode === 'build')
  const choices = modelChoices(models, t('p_default'))
  const picked = model ? modelOf(model) : null
  const canPickModel = !guest || guest.grant.modelPolicy !== 'locked'
  const simple = isSimple(me)
  const { lang } = useContext(LangContext)
  const hw = homeWords(lang)
  const suggestions: Array<{ text: string; note?: Key }> = simple ? hw.suggestions.map((text) => ({ text })) : SUGGESTIONS[lang]

  const create = async (message: string, attachments: string[] = []): Promise<void> => {
    setError(null)
    try {
      // Simple hosted interface: the host decides the kind (it understands each message), the mode (the owner's default) and the model.
      const choice = simple ? {} : { kind, mode, ...(picked ? { model: picked.model, provider: picked.provider } : {}), ...(owner && perm ? { permissions: perm } : {}) }
      const v = await api<SessionView>('POST', '/api/sessions', { message, ...choice, ...(attachments.length ? { attachments } : {}), ...(workspace ? { workspaceId: workspace.id } : {}) })
      onOpen(v.id)
    } catch (e) {
      setError(e)
      throw e
    }
  }

  const need = sessions.filter(needsYou).slice(0, 4)
  const recent = sessions.filter((s) => !needsYou(s)).slice(0, 8)
  const folder = me.host.folder.split(/[\\/]/).filter(Boolean).pop() ?? ''
  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(HAD, sessions.length ? '1' : '0')
    } catch {
      /* private mode: the page waits for the list instead */
    }
  }, [loaded, sessions.length])
  // The title and the box are the same with and without sessions, and are there from the first moment: what the list
  // brings (the work so far, or first steps) appears under them and moves nothing.
  const first = loaded ? !sessions.length : false
  // Drawn from the first moment: then it is never taken away again to wait for something.
  const drawn = useRef(hadSessions())
  // The folder of new chats is known from the start; its list comes a moment later and must not push the row around.
  const where = place ?? (owner && me.features?.folder !== false ? { current: me.host.folder, recent: [], pick: () => undefined, more: () => undefined } : undefined)
  // Known from the start as well, so the row under the box has its height before the list of models is here.
  const current = (models?.allowed === 'any' || !guest ? picked?.model || models?.current : models?.current) ?? me.host.model ?? ''
  // A new person without a key gets another page (adding a provider): with nothing to go by, wait instead of guessing.
  if (!loaded && !drawn.current) return <main className="home" aria-busy="true" />
  if (owner && !simple && first && !drawn.current && !providers.data && !providers.error) return <main className="home" aria-busy="true" />
  if (needsKey && first && providers.data) return <Setup state={providers.data} set={providers.set} onDone={() => (providers.reload(), window.dispatchEvent(new Event('vara:models-changed')))} />
  return (
    <main className="home">
      <button className="icon-btn only-narrow home-menu" onClick={onToggleSidebar} aria-label={t('sessions')}><Icon name="menu" /></button>
      <div className="home-in">
        <h1>{simple ? hw.title : t('hm_first', { name: folder })}</h1>
        {simple ? <p className="t2">{hw.sub}</p> : null}
        {workspace ? <p className="t3" dir="auto">{t('ws_in', { name: workspace.name })}</p> : null}
        {simple ? <VaraNotice me={me} /> : null}

        {canCreate ? (
          <>
            <Composer
              big
              autoFocus
              draftKey="home"
              commands={commands}
              files={owner}
              onUnknownCommand={(n) => toast(t('cmd_unknown', { n }), 'err')}
              onSend={create}
              blind={blindOf(models, picked?.model || models?.current)}
              placeholder={simple ? hw.placeholder : t('hm_placeholder')}
              controls={
                simple ? null : (
                  <>
                    {where && !workspace ? (
                      <Picker
                        value={where.current}
                        options={[...new Set([where.current, ...where.recent])].map((p) => ({ value: p, label: folderOf(p) || p, hint: p })).concat({ value: '', label: t('f_other'), hint: '' })}
                        onChange={(p) => (p ? where.pick(p) : where.more())}
                        label={t('f_where')}
                      />
                    ) : null}
                    {canPickMode ? (
                      <Picker
                        value={mode}
                        options={[{ value: 'plan', label: t('mode_s_plan'), hint: t('mode_h_plan') }, { value: 'build', label: t('mode_build'), hint: t('mode_h_build') }, ...(customModes.data ?? []).map((m) => ({ value: m.name, label: m.name }))]}
                        onChange={setMode}
                        label={t('mode')}
                      />
                    ) : (
                      <span className="t3" title={t('mode')}>{mode === 'plan' ? t('mode_s_plan') : mode === 'build' ? t('mode_build') : mode}</span>
                    )}
                    {canPickModel && choices.length > 1 ? (
                      <Picker className="model-picker" value={model || modelValue(models?.provider ?? '', models?.current ?? '')} options={choices} onChange={(m) => setModel(m === modelValue(models?.provider ?? '', models?.current ?? '') ? '' : m)} label={t('model')} display={modelDisplay(current)} search={choices.length > 6} />
                    ) : current ? <span className="t3 clip" title={t('model')}><bdi>{modelDisplay(current)}</bdi></span> : null}
                    {/* Rarely changed, so on a phone they wait behind one button. */}
                    <button type="button" className="icon-btn only-narrow cmp-tune" aria-expanded={more} aria-label={t('more')} onClick={() => setMore(!more)}><Icon name="more" /></button>
                    <span className={`cmp-more${more ? ' on' : ''}`}>
                      {owner ? <PermissionSelect value={perm} onChange={setPerm} allowDefault /> : null}
                      <Picker value={kind} options={[{ value: 'auto', label: t('kind_auto') }, { value: 'task', label: t('kind_task') }, { value: 'goal', label: t('kind_goal') }]} onChange={(k) => setKind(k as typeof kind)} label={t('kind')} />
                    </span>
                  </>
                )
              }
            />
            <ErrorNote error={error} />
          </>
        ) : (
          <p className="note">{t('guestBanner_viewer')}</p>
        )}

        {/* Under the box: it is known a moment later, and must not push the box down. */}
        {needsKey ? (
          <Ask title={activeP ? t('onb_title', { p: activeP.label }) : t('onb_none')} actions={<Button kind="primary" onClick={() => go({ page: 'settings', tab: 'models' })}>{t('onb_cta')}</Button>}>
            <p className="t2">{t('onb_body')}</p>
          </Ask>
        ) : null}

        {need.length ? (
          <section>
            <h2>{t('gr_need')}</h2>
            <ul className="lt">
              {need.map((s) => (
                <li key={s.id}>
                  <button onClick={() => onOpen(s.id)}>
                    <b className="clip" dir="auto">{nameOf(s.objective)}</b>
                    <span className="t2 clip" dir="auto">{s.asks?.kind === 'approval' ? askedTitle(s.asks.text, t, lang) : s.asks ? parseQuestion(s.asks.text).question : t(statusOf(s).key)}</span>
                    <span className="t3 num">{relativeTime(s.updatedAt)}</span>
                    <span className="btn btn-sm" aria-hidden="true">{t(s.asks?.kind === 'question' ? 'hm_answer' : s.asks ? 'hm_review' : 'hm_open')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {recent.length ? (
          <section>
            <h2>{t('hm_recent')}</h2>
            <SessionRows sessions={recent} onPick={onOpen} cost={!simple} />
          </section>
        ) : null}

        {canCreate && (simple || first) ? (
          <section>
            {simple ? null : <h2>{t('hm_try')}</h2>}
            <ul className="lt lt-try">
              {suggestions.map((x) => (
                <li key={x.text}><button onClick={() => void create(x.text).catch(() => {})}><span dir="auto">{x.text}</span>{x.note ? <span className="t3">{t(x.note)}</span> : null}</button></li>
              ))}
            </ul>
            {simple ? null : <p className="t3">{t('hm_tryNote')}</p>}
          </section>
        ) : null}
      </div>
    </main>
  )
}
