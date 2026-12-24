import type { VaraConfig } from '../config/config.js'

/**
 * What a session's shell (and verify command, and preview) gets as its environment. It used to be all of
 * `process.env` plus every secret in the vault, so a command the model wrote could read VARA's own credentials:
 * the provider keys that pay for the model, the Telegram/Discord/Slack bot tokens, the owner token, the keys MCP
 * servers and web search use. Those are VARA's, not the project's: they are taken out. Secrets the owner stored for
 * their own work (a `GITHUB_TOKEN`, a database URL) stay, as before. The owner can give a name back on purpose
 * (`agent.shellPassthrough`, e.g. a project that calls the OpenAI API in its tests). A guest's session gets no vault
 * secrets and only the basic variables a command needs to run (`PATH`, `HOME`, locale, temp folder…).
 */

/** Names VARA itself uses, whatever the config says. */
export const VARA_OWN_NAMES: readonly string[] = [
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'XAI_API_KEY', 'GROQ_API_KEY', 'MISTRAL_API_KEY',
  'DEEPSEEK_API_KEY', 'OPENROUTER_API_KEY', 'TOGETHER_API_KEY',
  'TELEGRAM_BOT_TOKEN', 'DISCORD_BOT_TOKEN', 'SLACK_BOT_TOKEN', 'SLACK_APP_TOKEN',
  'VARA_OWNER_TOKEN', 'GITHUB_SIGN_IN',
]

/** VARA's own settings variables that carry a credential (`VARA_PLAN_KEY`, `VARA_..._TOKEN`). */
const VARA_CREDENTIAL = /^VARA_.*(TOKEN|KEY|SECRET|PASSWORD)$/i

/**
 * Vault entries VARA writes for its own connections, by name shape: MCP sign-in tokens (access + refresh) and the
 * OAuth app credentials stored for them (`src/mcp/oauth.ts`). Never the project's, so never passed through.
 */
const VARA_OAUTH = /^OAUTH_(TOKENS|CLIENT_ID|CLIENT_SECRET)_/

/** What a guest's commands get from the host's environment: enough to run, nothing of the owner's. */
const GUEST_BASE = /^(PATH|HOME|USER|LOGNAME|SHELL|TERM|LANG|LANGUAGE|LC_[A-Z]+|TZ|TMPDIR|TMP|TEMP|PWD|SYSTEMROOT|SYSTEMDRIVE|COMSPEC|PATHEXT|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES)$/i

/**
 * The secret and variable names this config uses for VARA's own connections (built-in names included), minus the
 * ones the owner chose to pass through. `VARA_*` credentials can never be passed through.
 */
export function internalSecretNames(config: VaraConfig, env: NodeJS.ProcessEnv = process.env): string[] {
  const names = new Set<string>(VARA_OWN_NAMES)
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
    // A key sent in another header is referenced as ${NAME} (Settings → Tools, its key, e.g. X-API-Key).
    for (const v of Object.values(s.headers ?? {})) for (const m of String(v).matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) add(m[1])
  }
  for (const n of Object.values(config.agent?.webSearch?.keyNames ?? {})) add(n)
  add(env['VARA_PLAN_KEY_ENV'])
  for (const n of config.agent?.shellPassthrough ?? []) if (!VARA_CREDENTIAL.test(n) && !VARA_OAUTH.test(n) && n !== 'VARA_OWNER_TOKEN') names.delete(n)
  return [...names]
}

export interface ShellEnv {
  env: Record<string, string>
  /** Every secret value VARA knows about here (vault and its own variables), to scrub from output. */
  values: Array<{ name: string; value: string }>
}

/** `internal`: names to keep out (from `internalSecretNames`; without a config, the built-in list). */
export function buildShellEnv(base: NodeJS.ProcessEnv, vault: Record<string, string>, opts: { internal: Iterable<string>; guest: boolean }): ShellEnv {
  const internal = new Set([...opts.internal, 'VARA_OWNER_TOKEN'])
  const hidden = (name: string): boolean => internal.has(name) || VARA_CREDENTIAL.test(name) || VARA_OAUTH.test(name)
  const env: Record<string, string> = {}
  const values: ShellEnv['values'] = []
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined) continue
    if (hidden(name)) values.push({ name, value })
    else if (!opts.guest || GUEST_BASE.test(name)) env[name] = value
  }
  for (const [name, value] of Object.entries(vault)) {
    values.push({ name, value })
    if (!opts.guest && !hidden(name)) env[name] = value
  }
  return { env, values }
}
