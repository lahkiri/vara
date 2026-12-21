import { useContext, useState } from 'react'
import { api } from '../api'
import type { Cmd } from '../commands'
import { useResource } from '../hooks'
import { LangContext, useT } from '../i18n'
import { relativeTime } from '../transcript'
import type { Me, ModeRow, ModelsInfo, ProvidersState, SessionSummary, SessionView, Workspace } from '../types'
import { Composer } from './Composer'
import { VaraNotice, homeWords, isSimple } from './Simple'
import type { Route } from './Sidebar'
import { useToast } from './toast'
import { Button, Icon, PermissionSelect, StateBadge } from './ui'
import { modelDisplay, modelOptions, Picker } from './Picker'

const SUGGESTIONS = {
  en: ['Explain how this project is organised', 'Find and fix the failing tests', 'Review my latest changes', 'Keep the build green and tell me when it breaks'],
  ar: ['اشرح لي كيف نُظّم هذا المشروع', 'اعثر على الاختبارات الفاشلة وأصلحها', 'راجع آخر تغييراتي', 'أبقِ البناء سليمًا وأخبرني إذا تعطّل'],
}

/** The start screen: type anything, nothing else is required. */
export function Home({ me, models, sessions, commands, go, onOpen, onToggleSidebar, workspace }: { me: Me; models: ModelsInfo | null; sessions: SessionSummary[]; commands: Cmd[]; go: (r: Route) => void; onOpen: (id: string) => void; onToggleSidebar: () => void; /** New chats start in this workspace. */ workspace?: Workspace }) {
  const t = useT()
  const toast = useToast()
  const owner = me.role === 'owner'
  const providers = useResource<ProvidersState>(owner ? '/api/manage/providers' : null)
  const activeP = providers.data?.providers.find((p) => p.active)
  const needsKey = !!activeP && activeP.key === 'none'
  const [kind, setKind] = useState<'auto' | 'task' | 'goal'>('auto')
  const guest = me.role === 'guest' ? me : null
  const canCreate = !guest || guest.grant.ownSession
  const customModes = useResource<ModeRow[]>(owner ? '/api/manage/modes' : null)
  const [mode, setMode] = useState<string>(guest ? guest.grant.mode : 'build')
  const [model, setModel] = useState<string>('')
  const [perm, setPerm] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const canPickMode = !guest || (guest.grant.canChangeMode && guest.grant.mode === 'build')
  const modelList = models && models.allowed !== 'any' ? models.allowed : []
  const canPickModel = !guest || guest.grant.modelPolicy !== 'locked'
  const recent = sessions.slice(0, 6)
  const simple = isSimple(me)
  const { lang } = useContext(LangContext)
  const hw = homeWords(lang)
  const suggestions = simple ? hw.suggestions : SUGGESTIONS[lang]

  const create = async (message: string, attachments: string[] = []): Promise<void> => {
    setError(null)
    try {
      // Simple hosted interface: the host decides the kind (it understands each message), the mode (the owner's default) and the model.
      const choice = simple ? {} : { kind, mode, ...(model ? { model } : {}), ...(owner && perm ? { permissions: perm } : {}) }
      const v = await api<SessionView>('POST', '/api/sessions', { message, ...choice, ...(attachments.length ? { attachments } : {}), ...(workspace ? { workspaceId: workspace.id } : {}) })
      onOpen(v.id)
    } catch (e) {
      setError((e as Error).message)
      throw e
    }
  }

  return (
    <main className="home">
      <header className="home-head">
        <button className="icon-btn" onClick={onToggleSidebar} aria-label={t('sessions')}>
          <Icon name="menu" />
        </button>
      </header>
      <div className="home-inner">
        {/* No hero mark: the wordmark in the sidebar is the identity. A 64px logo above a headline is a
            landing page, and this is the window you work in. */}
        <h1>{simple ? hw.title : t('home_title')}</h1>
        <p className="muted">{simple ? hw.sub : t('home_sub')}</p>
        {workspace ? (
          <p className="ws-chip" dir="auto">
            <Icon name="folder" size={14} /> {t('ws_in', { name: workspace.name })}
          </p>
        ) : null}
        {simple ? <VaraNotice me={me} /> : null}

        {needsKey ? (
          <div className="setup-note" role="alert">
            <Icon name="alert" size={18} />
            <div>
              <strong>{t('onb_title', { p: activeP!.label })}</strong>
              <span className="muted">{t('onb_body')}</span>
            </div>
            <Button kind="primary" onClick={() => go({ page: 'settings', tab: 'models' })}>
              {t('onb_cta')}
            </Button>
          </div>
        ) : null}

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
              {...(simple ? { placeholder: hw.placeholder } : {})}
              controls={
                simple ? null : <>
                  <Picker
                    value={kind}
                    options={[
                      { value: 'auto', label: t('kind_auto') },
                      { value: 'task', label: t('kind_task') },
                      { value: 'goal', label: t('kind_goal') },
                    ]}
                    onChange={(k) => setKind(k as typeof kind)}
                    label={t('kind')}
                  />
                  {canPickMode ? (
                    <Picker
                      value={mode}
                      options={[
                        { value: 'plan', label: t('mode_s_plan'), hint: t('mode_h_plan') },
                        { value: 'build', label: t('mode_build'), hint: t('mode_h_build') },
                        ...(customModes.data ?? []).map((m) => ({ value: m.name, label: m.name })),
                      ]}
                      onChange={setMode}
                      label={t('mode')}
                    />
                  ) : (
                    <span className="chip" title={t('mode')}>
                      {mode === 'plan' ? t('mode_s_plan') : mode === 'build' ? t('mode_build') : mode}
                    </span>
                  )}
                  {owner ? <PermissionSelect value={perm} onChange={setPerm} allowDefault /> : null}
                  {canPickModel && modelList.length > 1 ? (
                    <Picker
                      className="model-picker"
                      value={model || models?.current || ''}
                      options={modelOptions(modelList, models?.provider)}
                      onChange={(m) => setModel(m === models?.current ? '' : m)}
                      label={t('model')}
                      display={modelDisplay(model || models?.current || '')}
                      search={modelList.length > 6}
                    />
                  ) : (models?.allowed === 'any' || !guest ? model || models?.current : models?.current) ? (
                    <span className="chip mono" title={t('model')}>
                      <bdi>{modelDisplay((models?.allowed === 'any' || !guest ? model || models?.current : models?.current) ?? '')}</bdi>
                    </span>
                  ) : null}
                </>
              }
            />
            {error ? <div className="inline-error" role="alert">{error}</div> : null}
            <div className="suggestions">
              {suggestions.map((s) => (
                <button key={s} className="suggestion" dir="auto" onClick={() => void create(s).catch(() => {})}>
                  {s}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="notice">{t('guestBanner_viewer')}</div>
        )}

        {recent.length ? (
          <section className="recent">
            <h2>{t('sessions')}</h2>
            <ul>
              {recent.map((s) => (
                <li key={s.id}>
                  <button onClick={() => onOpen(s.id)}>
                    <span dir="auto" className="recent-title">
                      {s.objective}
                    </span>
                    <span className="recent-meta">
                      {s.participant ? <span className="muted">{s.participant.name}</span> : null}
                      <StateBadge state={s.state} />
                      <span className="muted">{relativeTime(s.updatedAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </main>
  )
}
