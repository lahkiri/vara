import type { VaraConfig } from '../config/config.js'
import type { PermissionMode } from '../core/types.js'

/**
 * What the owner lets the agent do, kind by kind: allow, ask, or never. One page (Settings → Permissions) in place of
 * the switches it grew from; those settings still hold the answer where they already did (`agent.shellApproval`,
 * `agent.privacy`, `allowPublish`), so an older config means exactly what it meant.
 *
 * `never` stands in every mode except the owner's bypass, which is the highest permission and skips this page. What
 * tools/permissions.ts refuses outright (wiping the system or the home folder) is refused whatever is chosen here.
 */
export type Rule = 'allow' | 'ask' | 'never'
export const KINDS = ['files', 'commands', 'risky', 'install', 'send', 'publish', 'private', 'self'] as const
export type Kind = (typeof KINDS)[number]
export type Rules = Record<Kind, Rule>

export const PRESETS: Record<'careful' | 'balanced' | 'handsoff', Rules> = {
  careful: { files: 'ask', commands: 'ask', risky: 'ask', install: 'ask', send: 'ask', publish: 'never', private: 'never', self: 'ask' },
  balanced: { files: 'allow', commands: 'allow', risky: 'ask', install: 'ask', send: 'ask', publish: 'ask', private: 'ask', self: 'ask' },
  handsoff: { files: 'allow', commands: 'allow', risky: 'allow', install: 'allow', send: 'allow', publish: 'allow', private: 'allow', self: 'ask' },
}

export function rulesOf(c: Pick<VaraConfig, 'agent' | 'allowPublish'>): Rules {
  const k = c.agent.kinds ?? {}
  return {
    files: k.files ?? 'allow',
    commands: k.commands === 'never' ? 'never' : c.agent.shellApproval === 'all' ? 'ask' : 'allow',
    risky: k.risky === 'never' || k.commands === 'never' ? 'never' : c.agent.shellApproval === 'off' ? 'allow' : 'ask',
    install: k.install ?? 'ask',
    send: k.send ?? 'ask',
    publish: c.allowPublish ? 'allow' : (k.publish ?? 'ask'),
    private: ({ open: 'allow', ask: 'ask', block: 'never' } as const)[c.agent.privacy],
    self: k.self ?? 'ask',
  }
}

export function presetOf(r: Rules): 'careful' | 'balanced' | 'handsoff' | 'custom' {
  for (const [name, p] of Object.entries(PRESETS)) if (KINDS.every((k) => p[k] === r[k])) return name as keyof typeof PRESETS
  return 'custom'
}

/** The config with these rules in it. Asking before every command means asking before the risky ones too. */
export function withRules(c: VaraConfig, patch: Partial<Rules>): VaraConfig {
  const r = { ...rulesOf(c), ...patch }
  if (patch.commands === 'ask' && r.risky === 'allow') r.risky = 'ask'
  if (patch.risky === 'allow' && r.commands === 'ask') r.commands = 'allow'
  if (patch.commands && patch.commands !== 'never' && r.risky === 'never' && patch.risky === undefined && c.agent.kinds?.risky !== 'never') r.risky = 'ask'
  const old = c.agent.kinds ?? {}
  return {
    ...c,
    allowPublish: r.publish === 'allow',
    agent: {
      ...c.agent,
      shellApproval: r.commands === 'ask' ? 'all' : r.risky === 'allow' ? 'off' : 'risky',
      privacy: ({ allow: 'open', ask: 'ask', never: 'block' } as const)[r.private],
      kinds: {
        ...(r.files !== 'allow' ? { files: r.files } : {}),
        ...(r.commands === 'never' ? { commands: 'never' as const } : {}),
        ...(r.risky === 'never' && r.commands !== 'never' ? { risky: 'never' as const } : {}),
        // Written down once the owner has chosen it: a chosen "ask" also binds runs where nobody can answer.
        ...(patch.install || old.install ? { install: r.install } : {}),
        ...(r.send !== 'ask' ? { send: r.send } : {}),
        ...(patch.publish || old.publish ? { publish: r.publish === 'allow' ? ('ask' as const) : r.publish } : {}),
        ...(r.self === 'never' ? { self: 'never' as const } : {}),
      },
    },
  }
}

export interface SessionRules extends Rules {
  /** Nobody chose "ask" for installing: a run with nobody to ask installs as it always did (the malware check still runs). */
  softInstall: boolean
  /** The owner chose what happens with publishing, so an older session's own switch no longer decides. */
  firmPublish: boolean
}

/** The rules as one session has them. `ask`/`risky`/`auto` are about commands; only the owner's bypass lifts a `never`. */
export function sessionRules(c: Pick<VaraConfig, 'agent' | 'allowPublish'>, mode: PermissionMode | undefined, bypass: boolean): SessionRules {
  if (bypass) return { ...PRESETS.handsoff, self: 'allow', softInstall: false, firmPublish: false }
  const r = rulesOf(c)
  if (mode === 'auto' && r.install === 'ask') r.install = 'allow'
  if (mode === 'ask' && r.install === 'allow') r.install = 'ask'
  return { ...r, softInstall: c.agent.kinds?.install === undefined, firmPublish: !c.allowPublish && c.agent.kinds?.publish !== undefined }
}
