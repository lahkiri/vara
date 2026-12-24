import type { VaraConfig } from '../config/config.js'
import type { Session } from '../core/types.js'
import { listSessions, loadSession } from '../core/store.js'
import { FILE_TOOLS } from '../core/proof-tools.js'
import { KINDS, PRESETS, presetOf, rulesOf, withRules, type Kind, type Rule, type Rules } from '../security/kinds.js'
import { sendsOut } from '../security/untrusted.js'
import { packagesIn } from '../tools/package-check.js'
import { publishes, riskyCommand } from '../tools/permissions.js'

/** Settings → Permissions: the rules, the preset they match, and what happened with each kind in the last seven days. */
export interface Used { done: number; asked: number; allowed: number }
export interface PermissionsView { rules: Rules; preset: ReturnType<typeof presetOf>; presets: typeof PRESETS; week: Record<Kind, Used> }

const WEEK = 7 * 86_400_000
const ACTION: Record<string, Kind> = { shell: 'risky', install: 'install', publish: 'publish', file_change: 'files', shell_reach: 'private', private_file: 'private', send_out: 'send', 'outside.run': 'commands', 'outside.permission': 'commands' }

export function countKinds(sessions: Array<Pick<Session, 'transcript' | 'approvalDecisions'>>, since: number): Record<Kind, Used> {
  const out = Object.fromEntries(KINDS.map((k) => [k, { done: 0, asked: 0, allowed: 0 }])) as Record<Kind, Used>
  for (const s of sessions) {
    const ok = new Set(s.transcript.filter((m) => m.role === 'tool' && m.content.startsWith('[OK]')).map((m) => m.toolCallId))
    for (const m of s.transcript) {
      if (!m.toolCalls || Date.parse(m.at) < since) continue
      for (const c of m.toolCalls) {
        if (!ok.has(c.id)) continue
        if (FILE_TOOLS.has(c.name)) out.files.done++
        if (c.name !== 'shell') continue
        let command = ''
        try {
          command = String((JSON.parse(c.arguments) as { command?: unknown }).command ?? '')
        } catch {
          continue
        }
        const kind: Kind = riskyCommand(command) ? 'risky' : publishes(command) ? 'publish' : packagesIn(command).length ? 'install' : sendsOut(command) ? 'send' : 'commands'
        out[kind].done++
      }
    }
    for (const d of s.approvalDecisions ?? []) {
      if (Date.parse(d.at) < since) continue
      const kind = d.action === 'shell' ? (riskyCommand(d.detail) ? 'risky' : 'commands') : (ACTION[d.action] ?? 'self')
      out[kind].asked++
      if (d.approved) out[kind].allowed++
    }
  }
  return out
}

let kept: { at: number; week: Record<Kind, Used> } | null = null

export async function permissionsView(c: VaraConfig, now = Date.now()): Promise<PermissionsView> {
  // Reading every session of the week takes a moment: the counts are at most a minute old.
  if (!kept || now - kept.at > 60_000) {
    const recent = (await listSessions()).filter((s) => Date.parse(s.updatedAt) > now - WEEK).slice(0, 80)
    const loaded = (await Promise.all(recent.map((s) => loadSession(s.id).catch(() => null)))).filter((s): s is Session => !!s)
    kept = { at: now, week: countKinds(loaded, now - WEEK) }
  }
  const rules = rulesOf(c)
  return { rules, preset: presetOf(rules), presets: PRESETS, week: kept.week }
}

/** Apply `{preset}` or `{rules: {kind: rule}}`. Throws an Error with a plain message on bad input. */
export function applyPermissionsPatch(c: VaraConfig, body: Record<string, unknown>): VaraConfig {
  if (body['preset'] !== undefined) {
    const p = PRESETS[String(body['preset']) as keyof typeof PRESETS]
    if (!p) throw new Error('Preset: careful, balanced or handsoff.')
    return withRules(c, p)
  }
  const rules = body['rules']
  if (!rules || typeof rules !== 'object') throw new Error('Nothing to change.')
  const patch: Partial<Rules> = {}
  for (const [k, v] of Object.entries(rules)) {
    if (!(KINDS as readonly string[]).includes(k)) throw new Error(`Unknown permission: ${k.slice(0, 40)}`)
    if (v !== 'allow' && v !== 'ask' && v !== 'never') throw new Error('Choose allow, ask or never.')
    // Changing VARA itself would let the agent change this very page: it always asks, or never.
    if (k === 'self' && v === 'allow') throw new Error('Changes to VARA itself always ask first.')
    patch[k as Kind] = v as Rule
  }
  return withRules(c, patch)
}
