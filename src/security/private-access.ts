import { hiddenName, hiddenPath } from './secret-files.js'
import type { ApprovalAnswer, ApprovalAsk } from '../core/types.js'

/**
 * Private files (dot-folders, .env, keys, credentials: `secret-files.ts`) and the agent's own tools.
 *
 *  - `block`: never listed, searched, read or changed.
 *  - `ask` (the default): never listed or searched; opening or changing one by its exact path needs a fresh yes
 *    from the person — also in auto mode, and never from a headless run or a sub-agent.
 *  - `open`: the agent treats them like any file (the owner's explicit choice, Settings → Permissions → Open private files).
 *
 * The owner's bypass mode is `open` for that session whatever this setting says: bypass is the highest
 * permission and nothing in it waits (the engine sets it; the warning where the mode is chosen says so).
 * A guest's agent is always `block`, bypass or not. Checked inside each tool, where the file is touched.
 */
export type PrivacyPolicy = 'block' | 'ask' | 'open'

export interface PrivacyContext {
  /** The session whose attachments folder the tools may read (security/shell-reach.ts). */
  sessionId?: string
  guest?: boolean
  privacy?: PrivacyPolicy
  /** Ask the person for this one file. Absent = nobody to ask = refused. The owner's bypass answers it yes. */
  approvePrivate?: (req: ApprovalAsk) => Promise<ApprovalAnswer>
}

export function privacyOf(ctx: PrivacyContext): PrivacyPolicy {
  if (ctx.guest) return 'block'
  return ctx.privacy ?? 'ask'
}

/** True when private entries stay out of listings and searches. */
export function hidesPrivate(ctx: PrivacyContext): boolean {
  return privacyOf(ctx) !== 'open'
}

export function isPrivateName(name: string): boolean {
  return hiddenName(name)
}

export function isPrivatePath(rel: string): boolean {
  return hiddenPath(rel)
}

export const PRIVATE_NOTE = (n: number): string =>
  n > 0 ? `\n(${n} private ${n === 1 ? 'entry' : 'entries'} not shown: hidden folders, environment files, keys, credentials. Opening one by its exact path asks the user first.)` : ''

/**
 * Null when the agent may touch `rel` (a path relative to the chat's folder), else the refusal to return.
 * `verb` says what the person is asked to allow.
 */
export async function privateGate(rel: string, ctx: PrivacyContext, verb: 'read' | 'change' | 'delete'): Promise<string | null> {
  if (!hiddenPath(rel)) return null
  const policy = privacyOf(ctx)
  if (policy === 'open') return null
  if (ctx.guest) return `${rel} is one of the owner's private files (dot-files, .env, keys, credentials): a guest's agent cannot open, list or search it.`
  if (policy === 'block') return `${rel} is a private file (dot-folders, .env, keys, credentials). The owner keeps these out of the agent's reach (Settings → Permissions → Open private files). Do not try another way to read it.`
  if (!ctx.approvePrivate) return `${rel} is a private file, and nobody is here to allow opening it. Do not try another way to read it; ask the user.`
  const what = verb === 'read' ? 'read' : verb === 'change' ? 'change' : 'delete'
  const answer = await ctx.approvePrivate({ action: 'private_file', kind: 'private', title: `Let the agent ${what} a private file: ${rel}`, detail: `${rel} looks private (a dot-folder, .env, key or credentials file). Allow only if you asked for this.`, rulePattern: rel })
  if (answer.approved) return null
  return `The user did not allow opening ${rel}${answer.note ? ` (${answer.note})` : ''}. Do not try another way to read it.`
}
