/**
 * Features a hosting operator can turn off for a whole host with `VARA_DISABLE=team,gateways,tunnel,desktop`
 * (comma separated). A hosted service uses it to keep a plan from reaching what it did not pay for, or what makes no
 * sense there. The host enforces it (the routes answer 403, the tool is not offered) and tells the web interface, which
 * hides what is off. Unknown names are ignored.
 */
export const FEATURES = ['team', 'gateways', 'tunnel', 'desktop', 'browser', 'providers', 'mcp', 'connectors', 'folder', 'subagents', 'goals', 'expert'] as const
export type Feature = (typeof FEATURES)[number]

/**
 * `team`: guests, invite links, shared sessions. `gateways`: Telegram, Discord, Slack. `tunnel`: public share links.
 * `desktop`: computer control. `browser`: the browser tool.
 * For hosted setups where the operator supplies the model: `providers`: adding, editing or removing providers, keys
 * and models (reading the list stays, so the model picker works). `mcp`: MCP servers. `connectors`: ready-made
 * connectors. `folder`: changing the working folder. These keep the interface to what a plan offers; they are not
 * a sandbox — an owner with shell access can still reach the machine, so isolate the host itself.
 * Spend and simplicity: `subagents`: the `delegate` tool (parallel sub-agents multiply model calls). `goals`: the
 * long-running goal kind (sessions become tasks). `expert`: the expert controls of the web interface (model, mode
 * and thinking pickers, costs in money, settings beyond language, shortcuts, raw tool names), for a simple hosted UI.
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
