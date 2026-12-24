import type { ApprovalRequest } from '../core/types.js'
import { publishes } from '../tools/permissions.js'
import { sendsOut } from '../security/untrusted.js'

/**
 * Which approvals the program that drives VARA may answer. That program (an editor, another agent) may show the question
 * to a person, or say yes by itself: VARA cannot tell. So it may answer only what stays on this machine and in this
 * folder. Everything else waits for the owner in VARA's own interface (core/owner-desk.ts).
 *
 * Written as what IS allowed: a kind of approval added later is the owner's until somebody decides otherwise here.
 */
const ORDINARY: ReadonlySet<string> = new Set(['files', 'commands', 'risky', 'install'])

/** A command that sets up VARA itself. */
const OWN_COMMANDS = /(^|[\s;&|(/\\])vara(\.cmd|\.js)?\s+(setup|config|secret|connectors|github|devices|guests|invite|serve|ui|skills|memory|schedule|gateway|update|run|send|acp|mcp-serve)\b/

/** Null when the program may answer; else why it may not, in words for the person. `theirs`: servers it brought along. */
export function ownerOnly(r: ApprovalRequest, theirs: (to: string) => boolean = () => false): string | null {
  if (r.secret) return 'it asks for a key'
  if (r.github) return 'it asks for a sign-in'
  if (r.kind === 'publish') return 'it publishes'
  if (r.kind === 'private') return 'it touches something private'
  if (r.kind === 'self' || r.kind === 'connect' || !r.kind) return 'it changes VARA itself'
  if (r.alwaysAsk) return 'VARA asks a person every time for this'
  // A tool of a server the program brought itself: a yes gives it nothing it could not do without VARA.
  if (r.kind === 'send') return r.action === 'connector_call' && r.to && theirs(r.to) ? null : 'it sends something out of this machine'
  if (!ORDINARY.has(r.kind)) return 'VARA asks a person every time for this'
  if (r.kind === 'files') return null
  // The kind says the weightiest thing about a command, not everything: a forced push asks as "risky".
  if (publishes(r.detail)) return 'it publishes'
  if (sendsOut(r.detail)) return 'it sends something out of this machine'
  if (OWN_COMMANDS.test(r.detail)) return 'it changes VARA itself'
  // Cut: the end of it was never read by anybody.
  if (r.detail.length >= 20_000) return 'it is too long to be shown in full'
  return null
}

/** The card's own words (ui/src/i18n.ts, `fact_…`). */
const LABEL: Record<string, { en: string; ar: string }> = {
  why: { en: 'Why', ar: 'السبب' },
  touches: { en: 'Touches', ar: 'يغيّر' },
  network: { en: 'Network', ar: 'الشبكة' },
  leaves: { en: 'Leaves', ar: 'يخرج' },
  undo: { en: 'Undo', ar: 'التراجع' },
}

/** VARA's facts about a request, one a line, as they stand on its own card. */
export const factLines = (r: ApprovalRequest, lang: 'en' | 'ar'): string[] => (r.facts ?? []).map((f) => `${LABEL[f.label]?.[lang] ?? f.label}: ${f.text}`)
