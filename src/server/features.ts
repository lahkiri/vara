/**
 * Features a hosting operator can turn off for a whole host with `VARA_DISABLE=team,gateways,tunnel,desktop`
 * (comma separated). A hosted service uses it to keep a plan from reaching what it did not pay for, or what makes no
 * sense there. The host enforces it (the routes answer 403, the tool is not offered) and tells the web interface, which
 * hides what is off. Unknown names are ignored.
 */
export const FEATURES = ['team', 'gateways', 'tunnel', 'desktop', 'browser', 'providers', 'mcp', 'connectors', 'folder', 'subagents', 'outside', 'goals', 'expert', 'workspaces', 'schedule'] as const
export type Feature = (typeof FEATURES)[number]

/**
 * `team`: guests, invite links, shared sessions. `gateways`: Telegram, Discord, Slack. `tunnel`: public share links.
 * `desktop`: computer control. `browser`: the browser tool.
 * For hosted setups where the operator supplies the model: `providers`: adding, editing or removing providers, keys
 * and models (reading the list stays, so the model picker works). `mcp`: MCP servers. `connectors`: ready-made
 * connectors. `folder`: changing the working folder. These keep the interface to what a plan offers; they are not
 * a sandbox — an owner with shell access can still reach the machine, so isolate the host itself.
 * Spend and simplicity: `subagents`: the `delegate` tool (parallel sub-agents multiply model calls). `outside`:
 * coding agents of other makers (programs that run with the rights of this account). `goals`: the
 * long-running goal kind (sessions become tasks). `expert`: the expert controls of the web interface (model, mode
 * and thinking pickers, costs in money, settings beyond language, shortcuts, raw tool names), for a simple hosted UI.
 * `workspaces`: grouping chats into workspaces with shared instructions. `schedule`: recurring headless runs
 * (the app's Scheduling screen and `vara schedule`); off means the manage routes refuse and nothing is added.
 */
export function disabledFeatures(env: NodeJS.ProcessEnv = process.env): Set<Feature> {
  const out = new Set<Feature>()
  for (const raw of String(env['VARA_DISABLE'] ?? '').split(',')) {
    const name = raw.trim().toLowerCase()
    if ((FEATURES as readonly string[]).includes(name)) out.add(name as Feature)
  }
  return out
}

/** The interface language a host suggests (`VARA_LANG=en|ar`) to browsers that have not picked one. */
export function hostLang(env: NodeJS.ProcessEnv = process.env): 'en' | 'ar' | undefined {
  const v = String(env['VARA_LANG'] ?? '').trim().toLowerCase()
  return v === 'en' || v === 'ar' ? v : undefined
}

/** For the web interface: true = available. */
export function featureMap(disabled: ReadonlySet<string>): Record<Feature, boolean> {
  return Object.fromEntries(FEATURES.map((f) => [f, !disabled.has(f)])) as Record<Feature, boolean>
}

/** What a hosted page may say before anyone signs in: the product's name, theme and language, and where to sign in. */
export interface HostedHints {
  brand?: string
  theme?: string
  lang?: 'en' | 'ar'
  /** Where a visitor without a valid link goes to get one: a path on this host or an https URL. */
  signin?: string
  /** Days a browser stays signed in after the owner's link was opened once (VARA_REMEMBER_DAYS). */
  remember?: number
  /** The command that prints a new secret link on this host. */
  renew?: string
  /** The hosting operator's name, for "managed by …" and "in …'s panel" (VARA_OPERATOR). */
  operator?: string
  /** What the person's folder is, for the simple interface's words: a bot or a project (VARA_SUBJECT). */
  subject?: 'bot' | 'project'
}

export function hostedHints(env: NodeJS.ProcessEnv = process.env): HostedHints {
  const brand = String(env['VARA_BRAND'] ?? '').trim().slice(0, 40)
  const theme = String(env['VARA_THEME'] ?? '').trim().slice(0, 40)
  const raw = String(env['VARA_SIGNIN_URL'] ?? '').trim().slice(0, 300)
  const signin = /^\/[\w\-./?=&%]*$/.test(raw) || /^https:\/\/[^\s"'<>]+$/.test(raw) ? raw : ''
  const lang = hostLang(env)
  const remember = Number(env['VARA_REMEMBER_DAYS'])
  const days = Number.isInteger(remember) && remember >= 1 && remember <= 365 ? remember : 0
  const operator = String(env['VARA_OPERATOR'] ?? '').trim().slice(0, 40)
  const subject = String(env['VARA_SUBJECT'] ?? '').trim() === 'bot' ? 'bot' : ''
  return { ...(brand ? { brand } : {}), ...(theme ? { theme } : {}), ...(lang ? { lang } : {}), ...(signin ? { signin } : {}), ...(days ? { remember: days } : {}), ...(operator ? { operator } : {}), ...(subject ? { subject } : {}) }
}

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * The page as a hosted product shows it: its own title and icon instead of VARA's, and the hints above in a
 * `<meta name="vara-host">` the interface reads before sign-in. Unchanged when nothing is set.
 */
export function brandPage(html: string, hints: HostedHints): string {
  if (!hints.brand && !hints.signin && !hints.theme && !hints.remember && !hints.operator && !hints.subject) return html
  let out = html.replace('</head>', `<meta name="vara-host" content="${attr(JSON.stringify(hints))}" />\n</head>`)
  if (hints.brand) {
    const letter = attr(hints.brand.charAt(0).toUpperCase())
    const icon = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='#3b82f6'/><text x='50' y='68' font-family='Arial,sans-serif' font-size='58' font-weight='700' fill='#fff' text-anchor='middle'>${letter}</text></svg>`)}`
    out = out.replace(/<title>[^<]*<\/title>/, `<title>${attr(hints.brand)}</title>`).replace(/<link rel="icon" href="[^"]*" \/>/, `<link rel="icon" href="${attr(icon)}" />`)
  }
  return out
}

/** The browser tool is on unless somebody turned it off; on a host whose operator owns the settings, unless they turned it on. */
export const browserOn = (agent: { browser?: boolean | undefined; browserSet?: boolean | undefined }): boolean =>
  !disabledFeatures().has('browser') && (agent.browser === true || (agent.browserSet ? false : !disabledFeatures().has('expert')))
