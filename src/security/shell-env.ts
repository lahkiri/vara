import type { VaraConfig } from '../config/config.js'

/**
 * What a session's shell (and verify command, and preview) gets as its environment. It used to be all of
 * `process.env` plus every secret in the vault, so a command the model wrote could read VARA's own credentials:
 * the provider keys that pay for the model, the Telegram/Discord/Slack bot tokens, the owner token, the keys MCP
 * servers and web search use. Those are VARA's, not the project's: they are taken out. Secrets the owner stored for
 * their own work (a `GITHUB_TOKEN`, a database URL) stay, as before. A guest's session gets no vault secrets at all.
 */

/** Names VARA itself uses, whatever the config says. */
export const VARA_OWN_NAMES: readonly string[] = [
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'XAI_API_KEY', 'GROQ_API_KEY', 'MISTRAL_API_KEY',
  'DEEPSEEK_API_KEY', 'OPENROUTER_API_KEY', 'TOGETHER_API_KEY',
  'TELEGRAM_BOT_TOKEN', 'DISCORD_BOT_TOKEN', 'SLACK_BOT_TOKEN', 'SLACK_APP_TOKEN',
  'VARA_OWNER_TOKEN',
]

/** VARA's own settings variables that carry a credential (`VARA_PLAN_KEY`, `VARA_..._TOKEN`). */
const VARA_CREDENTIAL = /^VARA_.*(TOKEN|KEY|SECRET|PASSWORD)$/i

/** The secret and variable names this config uses for VARA's own connections. */
export function internalSecretNames(config: VaraConfig, env: NodeJS.ProcessEnv = process.env): string[] {
  const names = new Set<string>()
  const add = (n: unknown): void => {
    if (typeof n === 'string' && n.trim()) names.add(n.trim())
  }
  for (const p of [config.provider as { apiKeySecret?: string; apiKeyEnv?: string }, ...Object.values(config.providers ?? {})]) {
    add(p?.apiKeySecret)
    add(p?.apiKeyEnv)
  }
  for (const s of Object.values(config.mcp?.servers ?? {})) {
    for (const n of s.secretEnv ?? []) add(n)
    add(s.bearerSecret)
  }
  for (const n of Object.values(config.agent?.webSearch?.keyNames ?? {})) add(n)
  add(env['VARA_PLAN_KEY_ENV'])
  return [...names]
}

export interface ShellEnv {
  env: Record<string, string>
  /** Every secret value VARA knows about here (vault and its own variables), to scrub from output. */
  values: Array<{ name: string; value: string }>
}

export function buildShellEnv(base: NodeJS.ProcessEnv, vault: Record<string, string>, opts: { internal: Iterable<string>; guest: boolean }): ShellEnv {
  const internal = new Set([...VARA_OWN_NAMES, ...opts.internal])
  const hidden = (name: string): boolean => internal.has(name) || VARA_CREDENTIAL.test(name)
  const env: Record<string, string> = {}
  const values: ShellEnv['values'] = []
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined) continue
    if (hidden(name)) values.push({ name, value })
    else env[name] = value
  }
  for (const [name, value] of Object.entries(vault)) {
    values.push({ name, value })
    if (!opts.guest && !hidden(name)) env[name] = value
  }
  return { env, values }
}
