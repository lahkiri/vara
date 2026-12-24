/**
 * Where the person is, and where the agent runs.
 *
 * The same engine serves the browser, the terminal, the Android app (as a computer the app is paired with, or as
 * the VARA inside the phone's own Linux), headless runs and chat gateways. Each one shows different screens. An
 * agent that names a screen the person does not have ("Settings → How it works" inside the phone app,
 * where there is no such page) sends them looking for something that is not there. So every session carries the
 * client that started it (or the last one that wrote to it), and the agent is told what that client really has,
 * in the person's language, and what to say when something is missing.
 *
 * Clients say who they are with one header, `x-vara-client: <surface>; v=<version>; lang=<ar|en>`. It is a
 * hint about presentation, never a permission: the tools enforce the same rules whatever it says.
 */

export type Surface = 'android-app' | 'pc-web' | 'tui' | 'headless' | 'gateway' | 'program'
/** Those a client may name in its header. `program` is not among them: VARA sets it itself (src/embed). */
export const SURFACES: readonly Surface[] = ['android-app', 'pc-web', 'tui', 'headless', 'gateway']

export interface ClientInfo {
  surface: Surface
  /** The client's own version (the app's versionName), when it says. */
  appVersion?: string
  lang?: 'ar' | 'en'
  /** The program that drives this session (`vara acp`, `vara mcp-serve`), by the name it gave itself. */
  program?: string
  /** Which of the two it came through: an `mcp` task belongs to the program that started it. */
  door?: 'acp' | 'mcp'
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
  otherChats: { en: 'Settings → How it works → Read your other sessions', ar: 'الإعدادات ← طريقة العمل ← قراءة جلساتك الأخرى' },
  models: { en: 'Settings → Models', ar: 'الإعدادات ← النماذج' },
  permissions: { en: 'Settings → Permissions (every session), or the permissions menu under the message box (this one)', ar: 'الإعدادات ← الصلاحيات (كل الجلسات)، أو قائمة الصلاحيات أسفل مربع الرسالة (هذه الجلسة)' },
  mode: { en: 'the mode menu under the message box', ar: 'قائمة الوضع أسفل مربع الرسالة' },
  limits: { en: 'Settings → How it works → When to pause; for money, Settings → Cost and limits', ar: 'الإعدادات ← طريقة العمل ← متى يتوقف؛ وللمال: الإعدادات ← التكلفة والحدود' },
  connectors: { en: 'Settings → Tools', ar: 'الإعدادات ← الأدوات' },
  secrets: { en: 'Settings → Tools (each one asks for its key)', ar: 'الإعدادات ← الأدوات (كل أداة تطلب مفتاحها)' },
  skills: { en: 'Settings → Skills', ar: 'الإعدادات ← المهارات' },
  mcp: { en: 'Settings → Tools', ar: 'الإعدادات ← الأدوات' },
  memory: { en: 'Settings → Memory', ar: 'الإعدادات ← الذاكرة' },
  team: { en: 'Settings → Team', ar: 'الإعدادات ← الفريق' },
  workspaces: { en: 'the menu beside the VARA mark, at the top of the sidebar', ar: 'القائمة بجانب شعار VARA أعلى الشريط الجانبي' },
  schedule: { en: 'Settings → Schedule', ar: 'الإعدادات ← الجدولة' },
  gateways: { en: 'Settings → Messaging apps', ar: 'الإعدادات ← تطبيقات المراسلة' },
}

const TUI: Record<Place, Words> = {
  otherChats: { en: '/settings → How it works → Other chats (or `vara settings`)', ar: '‏/settings ← How it works ← Other chats (أو `vara settings`)' },
  models: { en: '/providers', ar: '‏/providers' },
  permissions: { en: '/permissions (this session), /settings → Permissions (every session)', ar: '‏/permissions (هذه الجلسة)، ‏/settings ← Permissions (كل الجلسات)' },
  mode: { en: '/mode (or Tab)', ar: '‏/mode (أو Tab)' },
  limits: { en: '/settings → How it works; for money, /limit', ar: '‏/settings ← How it works؛ وللمال: ‏/limit' },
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
  otherChats: { en: 'Settings → your computer (or phone Linux) → How it works → Other chats', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← طريقة العمل ← المحادثات الأخرى' },
  models: { en: 'Settings → your computer (or phone Linux) → Models', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← النماذج' },
  limits: { en: 'Settings → your computer (or phone Linux) → How it works (task and goal limits), or → Limit and savings (money and tokens)', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← طريقة العمل (حدود المهمة والهدف)، أو ← الحد والتوفير (المال والتوكنز)' },
  connectors: { en: 'Settings → your computer (or phone Linux) → Connectors', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← الموصلات' },
  secrets: { en: 'Settings → your computer (or phone Linux) → Connectors (each connector asks for its key)', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← الموصلات (كل موصل يطلب مفتاحه)' },
  memory: { en: 'Settings → your computer (or phone Linux) → Memory', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← الذاكرة' },
  gateways: { en: 'Settings → your computer (or phone Linux) → Messaging apps', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← تطبيقات المراسلة' },
  team: { en: 'Settings → your computer (or phone Linux) → Team', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← الفريق' },
  workspaces: { en: 'Settings → your computer (or phone Linux) → Workspaces', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← مساحات العمل' },
  schedule: { en: 'Settings → your computer (or phone Linux) → Schedule', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← الجدولة' },
  permissions: { en: 'the permissions label under the message box (this session), or Settings → your computer (or phone Linux) → Permissions (every session)', ar: 'الصلاحيات المكتوبة أسفل مربع الرسالة (هذه الجلسة)، أو الإعدادات ← حاسوبك (أو لينكس الهاتف) ← الصلاحيات (كل الجلسات)' },
  mode: { en: 'the mode written under the message box, on the first screen and in a session; your own modes: Settings → your computer (or phone Linux) → Your modes', ar: 'الوضع المكتوب أسفل مربع الرسالة، في الشاشة الأولى وداخل الجلسة؛ وأوضاعك الخاصة: الإعدادات ← حاسوبك (أو لينكس الهاتف) ← أوضاعك' },
  skills: { en: 'Settings → your computer (or phone Linux) → Skills', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← المهارات' },
  mcp: { en: 'Settings → your computer (or phone Linux) → Tools', ar: 'الإعدادات ← حاسوبك (أو لينكس الهاتف) ← الأدوات' },
}

/** The app's screens, as named in the app (Arabic and English). */
export const APP_SCREENS: Words[] = [
  { en: 'the first screen: what needs you, then the sessions, and the box to start one', ar: 'الشاشة الأولى: ما يحتاجك، ثم الجلسات، ومربع لبدء جلسة' },
  { en: 'Settings (the icon at the top of the first screen) → This phone → Models and keys, Remembered approvals, Linux on this phone, Spending limit per session', ar: 'الإعدادات (الأيقونة أعلى الشاشة الأولى) ← هذا الهاتف ← النماذج والمفاتيح، الموافقات المحفوظة، لينكس على هذا الهاتف، حد الإنفاق لكل جلسة' },
  { en: 'Settings → Your computers → the computer: Models, Permissions, How it works, Your agents, Your modes, Limit and savings, Memory, Skills, Tools, Connectors, Messaging apps, Team, Workspaces, Schedule, Remembered choices, About this VARA', ar: 'الإعدادات ← حواسيبك ← الحاسوب: النماذج، الصلاحيات، طريقة العمل، وكلاؤك، أوضاعك، الحد والتوفير، الذاكرة، المهارات، الأدوات، الموصلات، تطبيقات المراسلة، الفريق، مساحات العمل، الجدولة، الخيارات المحفوظة، عن هذا الـVARA' },
  { en: 'Settings → Connection and devices', ar: 'الإعدادات ← الاتصال والأجهزة' },
  { en: 'Settings → App → Notifications, Language, Look, Cost, Updates', ar: 'الإعدادات ← التطبيق ← الإشعارات، اللغة، المظهر، التكلفة، التحديثات' },
  { en: 'in a session: the tabs Session, Changes, Preview, Commands, Agents and Cost (shown when there is something in them), Files in the menu at the top; mode, permissions, model and limit under the message box', ar: 'داخل الجلسة: تبويبات الجلسة والتغييرات والمعاينة والأوامر والوكلاء والتكلفة (تظهر حين يكون فيها شيء)، والملفات في القائمة أعلاها، والوضع والصلاحيات والنموذج والحد أسفل مربع الرسالة' },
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
  // Headless runs, chat gateways and other programs have no screens of VARA's own: the owner changes things where VARA runs.
  return l === 'ar' ? `على الجهاز الذي يشغّل VARA: ${WEB[place].ar} في المتصفح، أو ${TUI[place].ar} في الطرفية` : `on the machine that runs VARA: ${WEB[place].en} in the browser, or ${TUI[place].en} in the terminal`
}

const SURFACE_NAME: Record<Surface, Words> = {
  'android-app': { en: 'the VARA Android app', ar: 'تطبيق VARA على أندرويد' },
  'pc-web': { en: 'the VARA web interface in a browser', ar: 'واجهة VARA في المتصفح' },
  tui: { en: 'the VARA terminal interface', ar: 'واجهة VARA في الطرفية' },
  headless: { en: 'a headless run (nobody is watching a screen)', ar: 'تشغيل بلا واجهة (لا أحد يراقب شاشة)' },
  gateway: { en: 'a chat app (Telegram, Discord, Slack…) through a gateway', ar: 'تطبيق محادثة (تلغرام، ديسكورد، سلاك…) عبر بوابة' },
  program: { en: 'another program (an editor or an agent) that runs VARA inside it', ar: 'برنامج آخر (محرر أو وكيل) يشغّل VARA داخله' },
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
