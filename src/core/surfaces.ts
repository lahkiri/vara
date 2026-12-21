/**
 * Where the person is, and where the agent runs.
 *
 * The same engine serves the browser, the terminal, the Android app (as a computer the app is paired with, or as
 * the VARA inside the phone's own Linux), headless runs and chat gateways. Each one shows different screens. An
 * agent that names a screen the person does not have ("Settings → Agent → Other chats" inside the phone app,
 * where there is no such page) sends them looking for something that is not there. So every session carries the
 * client that started it (or the last one that wrote to it), and the agent is told what that client really has,
 * in the person's language, and what to say when something is missing.
 *
 * Clients say who they are with one header, `x-vara-client: <surface>; v=<version>; lang=<ar|en>`. It is a
 * hint about presentation, never a permission: the tools enforce the same rules whatever it says.
 */

export type Surface = 'android-app' | 'pc-web' | 'tui' | 'headless' | 'gateway'
export const SURFACES: readonly Surface[] = ['android-app', 'pc-web', 'tui', 'headless', 'gateway']

export interface ClientInfo {
  surface: Surface
  /** The client's own version (the app's versionName), when it says. */
  appVersion?: string
  lang?: 'ar' | 'en'
}

/** Where this engine itself runs: on a computer, or inside the Linux of the Android app (`VARA_RUNTIME=android-linux`). */
export type Runtime = 'computer' | 'android-linux'

export function runtime(env: NodeJS.ProcessEnv = process.env): Runtime {
  return String(env['VARA_RUNTIME'] ?? '').trim() === 'android-linux' ? 'android-linux' : 'computer'
}

/** Parse `x-vara-client`. Anything unknown or malformed gives null (the session keeps what it had). */
export function parseClientHeader(raw: unknown): ClientInfo | null {
  if (typeof raw !== 'string' || raw.length > 200) return null
  const parts = raw.split(';').map((p) => p.trim()).filter(Boolean)
  const surface = parts.shift()
  if (!surface || !(SURFACES as readonly string[]).includes(surface)) return null
  const out: ClientInfo = { surface: surface as Surface }
  for (const p of parts) {
    const [k, v = ''] = p.split('=').map((x) => x.trim())
    if (k === 'v' && /^[0-9A-Za-z.+-]{1,40}$/.test(v)) out.appVersion = v
    if (k === 'lang' && (v === 'ar' || v === 'en')) out.lang = v
  }
  return out
}

export function sameClient(a: ClientInfo | undefined, b: ClientInfo | undefined): boolean {
  return (a?.surface ?? '') === (b?.surface ?? '') && (a?.appVersion ?? '') === (b?.appVersion ?? '') && (a?.lang ?? '') === (b?.lang ?? '')
}

/** Things a person may want to change, which the agent may have to point them to. */
export type Place = 'otherChats' | 'models' | 'permissions' | 'mode' | 'limits' | 'connectors' | 'secrets' | 'skills' | 'mcp' | 'memory' | 'team' | 'workspaces' | 'schedule' | 'gateways'
export const PLACES: readonly Place[] = ['otherChats', 'models', 'permissions', 'mode', 'limits', 'connectors', 'secrets', 'skills', 'mcp', 'memory', 'team', 'workspaces', 'schedule', 'gateways']

interface Words {
  en: string
  ar: string
}

/** The browser's own pages. There is no web interface inside the phone app. */
const WEB: Record<Place, Words> = {
  otherChats: { en: 'Settings → Agent → Other chats', ar: 'الإعدادات ← الوكيل ← المحادثات الأخرى' },
  models: { en: 'Settings → Models', ar: 'الإعدادات ← النماذج' },
  permissions: { en: 'the Permissions menu beside the mode, under the message box', ar: 'قائمة الصلاحيات بجانب الوضع، أسفل مربع الرسالة' },
  mode: { en: 'the mode menu under the message box', ar: 'قائمة الوضع أسفل مربع الرسالة' },
  limits: { en: 'Settings → Agent → Limits', ar: 'الإعدادات ← الوكيل ← الحدود' },
  connectors: { en: 'Settings → Connectors', ar: 'الإعدادات ← الموصلات' },
  secrets: { en: 'Settings → Connectors (each connector asks for its key)', ar: 'الإعدادات ← الموصلات (كل موصل يطلب مفتاحه)' },
  skills: { en: 'Settings → Skills', ar: 'الإعدادات ← المهارات' },
  mcp: { en: 'Settings → MCP', ar: 'الإعدادات ← MCP' },
  memory: { en: 'Settings → Memory', ar: 'الإعدادات ← الذاكرة' },
  team: { en: 'Team (in the sidebar)', ar: 'الفريق (في الشريط الجانبي)' },
  workspaces: { en: 'the workspace picker above the session list', ar: 'منتقي مساحة العمل أعلى قائمة الجلسات' },
  schedule: { en: 'Scheduling in the VARA app (Settings → Settings on your computer), or `vara schedule` in a terminal — there is no scheduling page in the browser', ar: 'الجدولة في تطبيق VARA (الإعدادات ← إعدادات حاسوبك)، أو `vara schedule` في الطرفية — لا صفحة جدولة في المتصفح' },
  gateways: { en: 'Settings → Gateways', ar: 'الإعدادات ← البوابات' },
}

const TUI: Record<Place, Words> = {
  otherChats: { en: '/settings → Other chats (or `vara settings`)', ar: '‏/settings ← المحادثات الأخرى (أو `vara settings`)' },
  models: { en: '/providers', ar: '‏/providers' },
  permissions: { en: '/permissions', ar: '‏/permissions' },
  mode: { en: '/mode (or Tab)', ar: '‏/mode (أو Tab)' },
  limits: { en: '/settings → limits', ar: '‏/settings ← الحدود' },
  connectors: { en: '`vara connectors add <id>`', ar: '`vara connectors add <id>`' },
  secrets: { en: '`vara secret set NAME`', ar: '`vara secret set NAME`' },
  skills: { en: '/skills', ar: '‏/skills' },
  mcp: { en: '/mcp', ar: '‏/mcp' },
  memory: { en: '/memory', ar: '‏/memory' },
  team: { en: '`vara ui` → Team (the browser)', ar: '`vara ui` ← الفريق (في المتصفح)' },
  workspaces: { en: '`vara ui` → the workspace picker above the session list (the browser)', ar: '`vara ui` ← منتقي مساحة العمل أعلى قائمة الجلسات (في المتصفح)' },
  schedule: { en: '`vara schedule`', ar: '`vara schedule`' },
  gateways: { en: '`vara gateway`', ar: '`vara gateway`' },
}

/**
 * What the Android app shows natively today: every place below is a native screen of the app, for the paired
 * computer and for phone Linux alike. There is no web interface inside the app.
 */
const APP: Partial<Record<Place, Words>> = {
  otherChats: { en: 'Settings → Your computer and phone Linux → Agent settings → Other chats', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← إعدادات الوكيل ← المحادثات الأخرى' },
  models: { en: 'Settings → Your computer and phone Linux → Models and providers', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← النماذج والمزوّدون' },
  limits: { en: 'Settings → Your computer and phone Linux → Agent settings (task and goal budgets)', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← إعدادات الوكيل (حدود المهمة والهدف)' },
  connectors: { en: 'Settings → Your computer and phone Linux → Connectors', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← الموصلات' },
  secrets: { en: 'Settings → Your computer and phone Linux → Connectors (each connector asks for its key)', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← الموصلات (كل موصل يطلب مفتاحه)' },
  memory: { en: 'Settings → Your computer and phone Linux → Memory', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← الذاكرة' },
  gateways: { en: 'Settings → Your computer and phone Linux → Gateways', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← البوابات' },
  team: { en: 'Settings → Settings on your computer (or phone Linux) → Team and guests', ar: 'الإعدادات ← إعدادات حاسوبك (أو لينكس الهاتف) ← الفريق والضيوف' },
  workspaces: { en: 'Settings → Settings on your computer (or phone Linux) → Workspaces', ar: 'الإعدادات ← إعدادات حاسوبك (أو لينكس الهاتف) ← مساحات العمل' },
  schedule: { en: 'Settings → Settings on your computer (or phone Linux) → Scheduling', ar: 'الإعدادات ← إعدادات حاسوبك (أو لينكس الهاتف) ← الجدولة' },
  permissions: { en: 'the permissions chip at the top of this chat', ar: 'شارة الصلاحيات أعلى هذه المحادثة' },
  mode: { en: 'the mode chip at the top of this chat', ar: 'شارة الوضع أعلى هذه المحادثة' },
  skills: { en: 'Settings → Your computer and phone Linux → Skills', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← المهارات' },
  mcp: { en: 'Settings → Your computer and phone Linux → MCP servers', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← خوادم MCP' },
}

/** The app's screens, as named in the app (Arabic and English). */
export const APP_SCREENS: Words[] = [
  { en: 'Sessions', ar: 'الجلسات' },
  { en: 'Needs you', ar: 'بانتظارك' },
  { en: 'Devices', ar: 'الأجهزة' },
  { en: 'Settings → Agent on this phone → Model and key', ar: 'الإعدادات ← الوكيل على هذا الهاتف ← الموديل والمفتاح' },
  { en: 'Settings → Agent on this phone → Spending limit per session', ar: 'الإعدادات ← الوكيل على هذا الهاتف ← حد الإنفاق لكل جلسة' },
  { en: 'Settings → Linux on this phone', ar: 'الإعدادات ← لينكس على هذا الهاتف' },
  { en: 'Settings → Your computer and phone Linux → models and providers, agent settings, skills, MCP servers, memory, connectors, gateways, workspaces, team and guests, scheduling', ar: 'الإعدادات ← حاسوبك ولينكس الهاتف ← النماذج والمزوّدون، إعدادات الوكيل، المهارات، خوادم MCP، الذاكرة، الموصلات، البوابات، مساحات العمل، الفريق والضيوف، الجدولة' },
  { en: 'Settings → Updates', ar: 'الإعدادات ← التحديثات' },
  { en: 'Settings → Language and look', ar: 'الإعدادات ← اللغة والمظهر' },
  { en: 'Settings → Spending and history', ar: 'الإعدادات ← الإنفاق والسجل' },
  { en: 'in a chat: the mode and permissions chips at the top, Files, Stop', ar: 'داخل المحادثة: شارتا الوضع والصلاحيات في الأعلى، والملفات، والإيقاف' },
]

const lang = (c: ClientInfo | undefined): 'ar' | 'en' => c?.lang ?? 'en'

/**
 * Where `place` is for this person, in their language, or what to say when their client does not have it.
 * Always a real place: never a page the client does not show.
 */
export function whereIs(place: Place, client: ClientInfo | undefined, rt: Runtime = runtime()): string {
  const l = lang(client)
  const s = client?.surface ?? 'pc-web'
  if (s === 'pc-web') return WEB[place][l]
  if (s === 'tui') return TUI[place][l]
  if (s === 'android-app') {
    const here = APP[place]
    if (here) return here[l]
    return l === 'ar' ? `ليست في التطبيق بعد. البديل: من متصفح الجهاز الذي يشغّل VARA: ${WEB[place].ar}` : `not in the app yet. Instead: in the browser of the machine that runs VARA: ${WEB[place].en}`
  }
  // Headless runs and chat gateways have no screens of their own: the owner changes things where VARA runs.
  return l === 'ar' ? `على الجهاز الذي يشغّل VARA: ${WEB[place].ar} في المتصفح، أو ${TUI[place].ar} في الطرفية` : `on the machine that runs VARA: ${WEB[place].en} in the browser, or ${TUI[place].en} in the terminal`
}

const SURFACE_NAME: Record<Surface, Words> = {
  'android-app': { en: 'the VARA Android app', ar: 'تطبيق VARA على أندرويد' },
  'pc-web': { en: 'the VARA web interface in a browser', ar: 'واجهة VARA في المتصفح' },
  tui: { en: 'the VARA terminal interface', ar: 'واجهة VARA في الطرفية' },
  headless: { en: 'a headless run (nobody is watching a screen)', ar: 'تشغيل بلا واجهة (لا أحد يراقب شاشة)' },
  gateway: { en: 'a chat app (Telegram, Discord, Slack…) through a gateway', ar: 'تطبيق محادثة (تلغرام، ديسكورد، سلاك…) عبر بوابة' },
}

/** The facts, for vara_system (topic "surface") and the prompt. */
export function surfaceFacts(client: ClientInfo | undefined, rt: Runtime = runtime()): Record<string, unknown> {
  const s = client?.surface ?? 'pc-web'
  return {
    seenIn: SURFACE_NAME[s].en,
    ...(client?.appVersion ? { appVersion: client.appVersion } : {}),
    language: lang(client),
    runsOn: rt === 'android-linux' ? 'inside the Linux of the VARA Android app, on the person\'s phone (a full engine: shell, npm, git)' : 'a computer (this host)',
    ...(s === 'android-app' ? { screens: APP_SCREENS.map((w) => (lang(client) === 'ar' ? w.ar : w.en)) } : {}),
    whereToChange: Object.fromEntries(PLACES.map((p) => [p, whereIs(p, client, rt)])),
    known: client ? true : 'no client said who it is: assumed the browser',
  }
}

/**
 * The system prompt section. Stable for a session (it changes only when the person moves to another kind of
 * client), so it does not break the prompt cache turn after turn.
 */
export function surfaceBlock(client: ClientInfo | undefined, rt: Runtime = runtime()): string {
  const s = client?.surface ?? 'pc-web'
  const l = lang(client)
  const lines = [
    '',
    '# Where you are',
    `The person sees this conversation in ${SURFACE_NAME[s].en}${client?.appVersion ? ` (version ${client.appVersion})` : ''}${client ? '' : ' (assumed: the client did not say)'}. Their interface language is ${l === 'ar' ? 'Arabic' : 'English'}.`,
    `You run ${rt === 'android-linux' ? "inside the Linux of the VARA Android app on the person's own phone: you have a real shell, npm and git, in /root/work" : 'on a computer'}.`,
  ]
  if (s === 'android-app') {
    lines.push(`The app's real screens: ${APP_SCREENS.map((w) => (l === 'ar' ? w.ar : w.en)).join('; ')}.`)
  }
  lines.push(
    'When you tell the person where to change something, use exactly these places, written as they appear on their screen:',
    ...PLACES.map((p) => `- ${p}: ${whereIs(p, client, rt)}`),
    "Never invent a menu path. If what they ask for is not in their client, say so plainly and give the alternative above. When unsure, call vara_system with topic \"surface\".",
  )
  return `${lines.join('\n')}\n`
}
