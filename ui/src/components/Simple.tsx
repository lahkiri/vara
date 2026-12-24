import { useContext, useEffect, useState } from 'react'
import { api, auth } from '../api'
import { useResource } from '../hooks'
import { LangContext, type Lang } from '../i18n'
import type { Me, MemoryState, SessionView, SettingsState } from '../types'
import { useToast } from './toast'
import { Button, Dialog, Icon, Switch } from './ui'

/**
 * The simple hosted interface (VARA_DISABLE=expert): one plain settings page and friendly words in place of
 * raw tool names. The host enforces the same limits (config/hosted.ts); this only shows what is left to choose.
 */
export const isSimple = (me: Me | null | undefined): boolean => me?.features?.expert === false

/** The host's words: who runs it (VARA_OPERATOR) and what the person's folder is (VARA_SUBJECT: a bot or a project). */
function hostWords(lang: 'ar' | 'en') {
  const m = hostMeta()
  const bot = m.subject === 'bot'
  const op = m.operator
  return lang === 'ar'
    ? { the: bot ? 'البوت' : 'المشروع', your: bot ? 'بوتك' : 'مشروعك', op: op ?? 'الاستضافة', panel: op ? `لوحة ${op}` : 'لوحة التحكم', bot }
    : { the: bot ? 'the bot' : 'the project', your: bot ? 'your bot' : 'your project', op: op ?? 'your host', panel: op ? `the ${op} panel` : 'the control panel', bot }
}

function words(lang: 'ar' | 'en') {
  const h = hostWords(lang)
  return lang === 'ar'
    ? {
        settings: 'الإعدادات',
        language: 'اللغة',
        work: 'طريقة العمل',
        readOnly: 'اقرأ واقترح فقط',
        readOnlyHint: `الوكيل يقرأ ملفات ${h.the} ويشرح ويقترح، وما يعدّل شي بدون ما تطلب منه وضع التعديل.`,
        web: 'البحث في الإنترنت',
        webHint: 'يبحث ويقرأ صفحات عامة لما يحتاج معلومة حديثة.',
        memory: 'الذاكرة',
        memoryHint: `يحفظ ملاحظات قصيرة عن ${h.your} بين المحادثات.`,
        spend: 'التحكم في الصرف',
        spendHint: `رصيدك وحدود باقتك تُحسب في ${h.panel} ولا يمكن تجاوزها. هنا تقدر تخفّض حد المهمة الواحدة عشان توفّر رصيدك.`,
        calls: 'أقصى خطوات للمهمة',
        minutes: 'أقصى مدة للمهمة',
        min: 'دقيقة',
        max: (n: number) => `الحد الأعلى ${n}`,
        tools: 'الأدوات المتصلة',
        panelTool: h.bot ? `${h.panel}: حالة البوت، الكونسول، التشغيل والإيقاف، النسخ الاحتياطي` : `أدوات ${h.op}`,
        managed: `تديرها ${h.op}`,
        saved: 'تم الحفظ',
      }
    : {
        settings: 'Settings',
        language: 'Language',
        work: 'How it works',
        readOnly: 'Read and suggest only',
        readOnlyHint: `The agent reads ${h.your} files, explains and suggests, and changes nothing until you ask it to.`,
        web: 'Web search',
        webHint: 'Searches and reads public pages when it needs up-to-date facts.',
        memory: 'Memory',
        memoryHint: `Keeps short notes about ${h.your} between conversations.`,
        spend: 'Spending',
        spendHint: `Your balance and plan limits are counted in ${h.panel} and cannot be exceeded. Here you can lower the limit of one task to save balance.`,
        calls: 'Most steps per task',
        minutes: 'Longest a task may run',
        min: 'min',
        max: (n: number) => `Up to ${n}`,
        tools: 'Connected tools',
        panelTool: h.bot ? `${h.panel[0]!.toUpperCase()}${h.panel.slice(1)}: bot status, console, start and stop, backups` : `Tools from ${h.op}`,
        managed: `Managed by ${h.op}`,
        saved: 'Saved',
      }
}

export function useWords(): ReturnType<typeof words> {
  const { lang } = useContext(LangContext)
  return words(lang === 'ar' ? 'ar' : 'en')
}

/** The home page's words in the simple interface. */
export function homeWords(lang: Lang): { title: string; sub: string; placeholder: string; suggestions: string[] } {
  const ar = lang === 'ar'
  const h = hostWords(ar ? 'ar' : 'en')
  if (ar)
    return {
      title: `وش تبي تسوي في ${h.your}؟`,
      sub: h.bot ? 'اكتب طلبك بكلامك. الوكيل يشوف ملفات البوت والكونسول ويشتغل عليها.' : `اكتب طلبك بكلامك. الوكيل يشوف ملفات ${h.the} ويشتغل عليها.`,
      placeholder: `اطلب أي شي عن ${h.your}…`,
      suggestions: h.bot
        ? ['وش حالة البوت الحين؟', 'اشرح لي كيف مرتب كود البوت', 'شف آخر أخطاء الكونسول وقل لي السبب', 'أضف أمر جديد للبوت']
        : ['اشرح لي كيف مرتب المشروع', 'دوّر على الأخطاء وصلّحها', 'راجع آخر تغييراتي', 'أضف ميزة جديدة'],
    }
  return {
    title: `What should we do with ${h.your}?`,
    sub: h.bot ? 'Say it in your own words. The agent sees your bot files and console and works on them.' : `Say it in your own words. The agent sees ${h.your} files and works on them.`,
    placeholder: `Ask anything about ${h.your}…`,
    suggestions: h.bot
      ? ['How is my bot doing right now?', 'Explain how my bot code is organised', 'Check the latest console errors and tell me why', 'Add a new command to my bot']
      : ['Explain how this project is organised', 'Find the bugs and fix them', 'Review my latest changes', 'Add a new feature'],
  }
}

const TOOL_WORDS: Record<string, [string, string]> = {
  read_file: ['قراءة ملف', 'Reading a file'],
  write_file: ['كتابة ملف', 'Writing a file'],
  edit_file: ['تعديل ملف', 'Editing a file'],
  delete_file: ['حذف ملف', 'Deleting a file'],
  list_dir: ['استعراض المجلد', 'Listing a folder'],
  glob: ['البحث عن ملفات', 'Finding files'],
  grep: ['البحث في الكود', 'Searching the code'],
  shell: ['تشغيل أمر', 'Running a command'],
  skill: ['استخدام مهارة', 'Using a skill'],
  ask_user: ['سؤال لك', 'A question for you'],
  web_search: ['بحث في الإنترنت', 'Searching the web'],
  web_fetch: ['قراءة صفحة', 'Reading a page'],
  memory: ['الذاكرة', 'Memory'],
  bot_status: ['حالة البوت', 'Bot status'],
  bot_console: ['قراءة الكونسول', 'Reading the console'],
  bot_command: ['أمر في الكونسول', 'Console command'],
  bot_power: ['تشغيل/إيقاف البوت', 'Bot power'],
  bot_backups: ['النسخ الاحتياطية', 'Backups'],
  bot_backup_create: ['نسخة احتياطية جديدة', 'New backup'],
}

/** A friendly name for a tool: `mcp__host-panel__bot_status` → "حالة البوت". Unknown: the bare name, without the server prefix. */
export function toolWord(name: string, lang: Lang): string {
  const bare = name.replace(/^mcp__[^_]+(?:[-_][^_]+)*__/, '')
  const w = TOOL_WORDS[bare]
  return w ? w[lang === 'ar' ? 0 : 1] : bare.replace(/_/g, ' ')
}

/** Tools the simple interface does not show as a row: they are bookkeeping, the answer itself says it. */
export const QUIET_TOOLS = new Set(['complete', 'escalate'])


/** The one settings page of the simple hosted interface. */
export function SimpleSettings({ me, onToggleSidebar }: { me: Me; onToggleSidebar: () => void }) {
  const w = useWords()
  const toast = useToast()
  const { lang, setLang } = useContext(LangContext)
  const settings = useResource<SettingsState>('/api/manage/settings')
  const memory = useResource<MemoryState>('/api/manage/memory')
  const caps = me.caps ?? { calls: 300, turns: 60, minutes: 60 }
  const s = settings.data

  const patch = async (body: unknown): Promise<void> => {
    try {
      settings.set(await api<SettingsState>('PATCH', '/api/manage/settings', body))
      toast(w.saved, 'ok')
    } catch (e) {
      toast(e, 'err')
    }
  }
  const setMemory = async (enabled: boolean): Promise<void> => {
    try {
      memory.set(await api<MemoryState>('PUT', '/api/manage/memory', { enabled }))
      toast(w.saved, 'ok')
    } catch (e) {
      toast(e, 'err')
    }
  }

  return (
    <main className="page settings simple-settings">
      <header className="page-head">
        <button className="icon-btn only-narrow" onClick={onToggleSidebar} aria-label="menu">
          <Icon name="menu" />
        </button>
        <h1>{w.settings}</h1>
      </header>
      <div className="ss-body">
        <section className="ss-card">
          <h2>{w.language}</h2>
          <div className="seg" role="radiogroup" aria-label={w.language}>
            <button role="radio" aria-checked={lang === 'ar'} className={lang === 'ar' ? 'on' : ''} onClick={() => setLang('ar')}>
              العربية
            </button>
            <button role="radio" aria-checked={lang === 'en'} className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>
              English
            </button>
          </div>
        </section>

        <section className="ss-card">
          <h2>{w.work}</h2>
          <Row title={w.readOnly} hint={w.readOnlyHint}>
            <Switch label="" checked={s?.agent.defaultMode === 'plan'} disabled={!s} onChange={(v) => void patch({ agent: { defaultMode: v ? 'plan' : 'build' } })} />
          </Row>
          <Row title={w.web} hint={w.webHint}>
            <Switch label="" checked={!!s?.agent.webSearch.enabled} disabled={!s} onChange={(v) => void patch({ agent: { webSearch: { enabled: v, fetch: v } } })} />
          </Row>
          <Row title={w.memory} hint={w.memoryHint}>
            <Switch label="" checked={!!memory.data?.enabled} disabled={!memory.data} onChange={(v) => void setMemory(v)} />
          </Row>
        </section>

        <section className="ss-card">
          <h2>{w.spend}</h2>
          <p className="ss-hint">{w.spendHint}</p>
          <Row title={w.calls} hint={w.max(caps.calls)}>
            <NumberBox value={s?.budgets.task.maxModelCalls} max={caps.calls} onCommit={(n) => void patch({ budgets: { task: { maxModelCalls: n } } })} />
          </Row>
          <Row title={w.minutes} hint={w.max(caps.minutes)}>
            <NumberBox value={s?.budgets.task.maxMinutes} max={caps.minutes} unit={w.min} onCommit={(n) => void patch({ budgets: { task: { maxMinutes: n } } })} />
          </Row>
        </section>

        <section className="ss-card">
          <h2>{w.tools}</h2>
          <div className="ss-tool">
            <span className="ss-dot" aria-hidden="true" />
            <span className="ss-tool-name">{w.panelTool}</span>
            <span className="ss-badge">{w.managed}</span>
          </div>
        </section>
      </div>
    </main>
  )
}

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="ss-row">
      <div className="ss-text">
        <strong>{title}</strong>
        <span>{hint}</span>
      </div>
      <div className="ss-ctl">{children}</div>
    </div>
  )
}

function NumberBox({ value, max, unit, onCommit }: { value: number | undefined; max: number; unit?: string; onCommit: (n: number) => void }) {
  const [v, setV] = useState(value === undefined ? '' : String(value))
  useEffect(() => setV(value === undefined ? '' : String(value)), [value])
  const commit = (): void => {
    const n = Math.round(Number(v))
    if (!Number.isFinite(n) || n < 1) return setV(value === undefined ? '' : String(value))
    const c = Math.min(n, max)
    if (c !== value) onCommit(c)
    else setV(String(c))
  }
  return (
    <span className="ss-num">
      <input type="number" inputMode="numeric" min={1} max={max} value={v} disabled={value === undefined} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
      {unit ? <span className="ss-unit">{unit}</span> : null}
    </span>
  )
}

/** Set once /api/me is known (App), read where passing `me` down would touch many components (chat rows). */
export const simpleFlag = { on: false, mark: 'V' }

/** What a hosted page says before sign-in (`<meta name="vara-host">`, see server/features.ts brandPage). */
export interface HostMeta {
  brand?: string
  theme?: string
  lang?: Lang
  signin?: string
  remember?: number
  renew?: string
  operator?: string
  subject?: 'bot' | 'project'
}

export function hostMeta(): HostMeta {
  try {
    const raw = document.querySelector('meta[name="vara-host"]')?.getAttribute('content')
    return raw ? (JSON.parse(raw) as HostMeta) : {}
  } catch {
    return {}
  }
}

function signinText(ar: boolean, meta: HostMeta): string {
  const bot = meta.subject === 'bot'
  if (ar) return `لحماية حسابك، الدخول للوكيل يكون من صفحة ${bot ? 'البوت' : 'المشروع'} في ${meta.operator ? `لوحة ${meta.operator}` : 'لوحة التحكم'}. اضغط الزر، وبعدها «افتح الوكيل».`
  return `To keep your account safe, the agent opens from your ${bot ? 'bot' : 'project'}’s page in ${meta.operator ? `the ${meta.operator} panel` : 'your control panel'}. Press the button, then “Open the agent”.`
}

/** The hosted sign-in screen: no terminal talk, one way back to where the customer opens their agent. */
export function HostedSignIn({ meta }: { meta: HostMeta }) {
  const { lang } = useContext(LangContext)
  const ar = lang === 'ar'
  const brand = meta.brand ?? 'VARA'
  return (
    <div className="center-screen hosted-signin" dir={ar ? 'rtl' : 'ltr'}>
      <div className="hs-card">
        <span className="brand-mark hs-mark" aria-hidden="true">{brand.charAt(0).toUpperCase()}</span>
        <h1>{ar ? 'افتح الوكيل من لوحة التحكم' : `Open ${brand} from your control panel`}</h1>
        <p>{signinText(ar, meta)}</p>
        {meta.signin ? (
          <a className="hs-btn" href={meta.signin}>
            {ar ? 'الذهاب للوحة التحكم' : 'Go to the control panel'}
          </a>
        ) : null}
      </div>
    </div>
  )
}

const DEVICE = 'vara.device'

/**
 * The owner's link, just opened, is traded for this browser's own device token, kept across visits and tabs. The
 * owner's token itself is not kept. Nothing happens where the host turned this off (VARA_REMEMBER_DAYS=0).
 */
export async function rememberDevice(ownerToken: string): Promise<void> {
  if (!hostMeta().remember) return
  try {
    // The token this browser had before is replaced; another browser's, however alike the two look, is left alone.
    const was = localStorage.getItem(DEVICE)
    const r = await fetch('/api/device', { method: 'POST', headers: { authorization: `Bearer ${ownerToken}`, ...(was ? { 'x-vara-was': was } : {}) } })
    if (!r.ok) return
    const d = (await r.json()) as { token?: string }
    if (d.token) localStorage.setItem(DEVICE, d.token)
    if (d.token && auth.get() === ownerToken) auth.set(d.token, 'local')
  } catch {
    /* stays signed in for this tab only */
  }
}

/** Sign this browser out; a remembered device is also forgotten by the host. */
export async function forgetDevice(): Promise<void> {
  const token = auth.get()
  if (token.startsWith('vd_')) await fetch('/api/device', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }).catch(() => {})
  localStorage.removeItem(DEVICE)
  auth.clear()
}

/** The plan as the operator's service reports it (GET /api/plan): plan tokens only, never money. */
export interface PlanInfo {
  plan: string
  balance: { total: number; plan: number; trial: number; topup: number }
  limits: { daily: number; weekly: number; monthly: number } | null
  used: { day: number; week: number; month: number }
  weights: { input: number; cacheRead: number; cacheWrite: number; output: number } | null
}

const fmtT = (n: number): string => (n >= 1e6 ? `${Math.round(n / 1e4) / 100}M` : n >= 1e3 ? `${Math.round(n / 100) / 10}K` : String(Math.round(n)))

/** This conversation in plan tokens, counted with the plan's own weights. */
export function sessionPlanTokens(u: SessionView['usage'], w: NonNullable<PlanInfo['weights']>): number {
  return (u.inputTokens ?? 0) * w.input + (u.cacheReadTokens ?? 0) * w.cacheRead + (u.cacheWriteTokens ?? 0) * w.cacheWrite + (u.outputTokens ?? 0) * w.output
}

/** The usage tab of the simple interface: this conversation and the plan, in plan tokens. */
export function PlanUsage({ view }: { view: SessionView }) {
  const { lang } = useContext(LangContext)
  const ar = lang === 'ar'
  const plan = useResource<PlanInfo>('/api/plan')
  const d = plan.data
  const u = view.usage
  const mine = d?.weights ? sessionPlanTokens(u, d.weights) : null
  const bar = (used: number, limit: number | undefined) => {
    if (!limit) return null
    const pct = Math.min(100, Math.round((used * 100) / limit))
    return (
      <div className={`pu-bar${pct >= 100 ? ' full' : pct >= 80 ? ' warn' : ''}`}>
        <i style={{ inlineSize: `${pct}%` }} />
      </div>
    )
  }
  const row = (label: string, used: number, limit?: number) => (
    <div className="pu-row">
      <div className="pu-line">
        <span>{label}</span>
        <span>
          <b>{fmtT(used)}</b>
          {limit ? ` / ${fmtT(limit)}` : ''}
        </span>
      </div>
      {bar(used, limit)}
    </div>
  )
  return (
    <div className="plan-usage">
      <section>
        <h3>{ar ? 'هذي المحادثة' : 'This conversation'}</h3>
        <div className="big-number">{mine === null ? '—' : `≈ ${fmtT(mine)}`}</div>
        <p className="muted small">{ar ? 'توكن من رصيد باقتك' : 'tokens from your plan'}</p>
        <dl className="kv">
          <dt>{ar ? 'خطوات الوكيل' : 'Agent steps'}</dt>
          <dd>{u.modelCalls}</dd>
          <dt>{ar ? 'أدوات استخدمها' : 'Tools used'}</dt>
          <dd>{u.toolCalls}</dd>
        </dl>
      </section>
      {d ? (
        <section>
          <h3>{ar ? 'باقتك' : 'Your plan'}</h3>
          <div className="pu-left">
            <span>{ar ? 'المتبقي الآن' : 'Left now'}</span>
            <b>{fmtT(d.balance.total)}</b>
          </div>
          {row(ar ? 'اليوم' : 'Today', d.used.day, d.limits?.daily)}
          {row(ar ? 'هذا الأسبوع' : 'This week', d.used.week, d.limits?.weekly)}
          {row(ar ? 'هذا الشهر' : 'This month', d.used.month, d.limits?.monthly)}
          <p className="muted small">
            {(ar ? 'الخطة: ' : 'Plan: ') + (d.plan === 'none' ? (ar ? 'بدون' : 'none') : d.plan)}
            {d.balance.trial ? ` · ${ar ? 'تجربة' : 'trial'} ${fmtT(d.balance.trial)}` : ''}
            {d.balance.topup ? ` · ${ar ? 'رصيد إضافي' : 'top-up'} ${fmtT(d.balance.topup)}` : ''}
          </p>
        </section>
      ) : plan.error ? (
        <p className="muted small">{ar ? 'تعذّر جلب رصيد الباقة الآن.' : 'Could not load your plan right now.'}</p>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ the project behind a hosted agent

const ABOUT = {
  ar: {
    notice: (b: string) => `${b} مبني على VARA، وكيل ذكاء اصطناعي مفتوح المصدر. نسخته الكاملة فيها مميزات أوسع بكثير.`,
    more: 'اضغط للتفاصيل',
    title: 'عن VARA',
    lead: (b: string) => `VARA وكيل برمجة مفتوح المصدر ومجاني (رخصة MIT)، يشتغل في المتصفح وفي الطرفية. ${b} نسخة مستضافة منه: مربوطة بمشروعك، ومحدودة بباقتك، وفيها الأدوات اللي تناسب الاستضافة بس.`,
    selfTitle: 'لما تشغّله بنفسك على جهازك أو سيرفرك، تحصل على:',
    features: [
      'أي مزوّد ونموذج بمفتاحك أنت: Anthropic وOpenAI وGemini وOpenRouter وDeepSeek وOllama وغيرها',
      'وكلاء فرعيين يشتغلون مع بعض، وأهداف يكمل عليها لين تخلص',
      'متصفح معزول وتحكم بسطح المكتب، بإذنك',
      'موصّلات جاهزة (GitHub وNotion وSentry وSupabase) وأي خادم MCP',
      'تكلّمه من Telegram أو Discord أو Slack، ومهام مجدولة',
      'واجهة طرفية كاملة، ومحرّك يوفّر تكلفة النموذج',
      'مشاركة جلسة مع ناس بصلاحيات تحددها أنت',
    ],
    note: 'هذي المميزات مو متاحة في هذه النسخة المستضافة.',
    repo: 'المستودع على GitHub',
    close: 'إغلاق',
    version: 'الإصدار',
    agent: 'هذا الوكيل',
  },
  en: {
    notice: (b: string) => `${b} is built on VARA, an open-source AI agent. The full version does much more.`,
    more: 'Details',
    title: 'About VARA',
    lead: (b: string) => `VARA is a free, open-source coding agent (MIT licence) that works in the browser and the terminal. ${b} is a hosted copy of it: tied to your project, limited by your plan, and with only the tools that suit hosting.`,
    selfTitle: 'Run it yourself, on your computer or your server, and you also get:',
    features: [
      'Any provider and model with your own key: Anthropic, OpenAI, Gemini, OpenRouter, DeepSeek, Ollama and more',
      'Sub-agents that work together, and goals it keeps working on until they are done',
      'An isolated browser and desktop control, with your permission',
      'Ready connectors (GitHub, Notion, Sentry, Supabase) and any MCP server',
      'Talk to it from Telegram, Discord or Slack, and scheduled tasks',
      'A full terminal interface, and an engine that cuts model costs',
      'Share a session with people, with the permissions you choose',
    ],
    note: 'These features are not available in this hosted copy.',
    repo: 'Repository on GitHub',
    close: 'Close',
    version: 'Version',
    agent: 'This agent',
  },
}

function useAbout(): (typeof ABOUT)['ar'] {
  const { lang } = useContext(LangContext)
  return ABOUT[lang === 'ar' ? 'ar' : 'en']
}

/** What VARA is and what running it yourself adds, with a link to its repository. Hosted interfaces only. */
export function AboutVara({ me, onClose }: { me: Me; onClose: () => void }) {
  const a = useAbout()
  const p = me.project
  if (!p) return null
  const name = me.brand ?? a.agent
  return (
    <Dialog title={a.title} onClose={onClose}>
      <div className="about-vara">
        <p>{a.lead(name)}</p>
        <h3>{a.selfTitle}</h3>
        <ul>
          {a.features.map((f) => (
            <li key={f}>
              <Icon name="check" size={15} />
              <span>{f}</span>
            </li>
          ))}
        </ul>
        <p className="muted about-note">{a.note}</p>
        <div className="dialog-foot">
          <span className="muted about-version" dir="ltr">
            {p.name} {p.version}
          </span>
          <Button kind="ghost" onClick={onClose}>
            {a.close}
          </Button>
          <a className="btn btn-primary" href={p.repo} target="_blank" rel="noopener noreferrer">
            <Icon name="link" size={17} />
            {a.repo}
          </a>
        </div>
      </div>
    </Dialog>
  )
}

/** One quiet line on the home page: this agent runs on VARA, with a way to read more. */
export function VaraNotice({ me }: { me: Me }) {
  const a = useAbout()
  const [open, setOpen] = useState(false)
  if (!me.project) return null
  return (
    <>
      <div className="vara-notice">
        <span className="vara-notice-mark" aria-hidden="true">V</span>
        <span className="vara-notice-text">{a.notice(me.brand ?? a.agent)}</span>
        <button type="button" className="vara-notice-more" onClick={() => setOpen(true)}>
          {a.more}
        </button>
      </div>
      {open ? <AboutVara me={me} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** The same window from the sidebar, so it can be found from any page. */
export function AboutVaraButton({ me }: { me: Me }) {
  const a = useAbout()
  const [open, setOpen] = useState(false)
  if (!me.project) return null
  return (
    <>
      <button className="nav-btn" onClick={() => setOpen(true)}>
        <span className="about-vara-mark" aria-hidden="true">V</span> {a.title}
      </button>
      {open ? <AboutVara me={me} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
