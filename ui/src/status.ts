import type { Key } from './i18n'
import type { SessionSummary } from './types'

/** How a session stands, in one word and one tone. The same words in the sidebar, the header, the home page and the app. */
export type Tone = 'run' | 'wait' | 'ok' | 'part' | 'bad' | 'idle'
export interface Status { tone: Tone; key: Key; vars?: Record<string, number>; /** What it asks, in its own words. */ asks?: string }

export function statusOf(s: Pick<SessionSummary, 'state' | 'proof' | 'asks' | 'intent'>): Status {
  switch (s.state) {
    case 'running':
      return { tone: 'run', key: 'st_working' }
    case 'waiting_user':
      return { tone: 'wait', key: s.asks?.kind === 'question' ? 'st_question' : 'st_waits', ...(s.asks ? { asks: s.asks.text.split('\nOptions:')[0]! } : {}) }
    case 'paused':
      return { tone: 'wait', key: 'st_paused' }
    case 'failed':
      return { tone: 'bad', key: 'st_failed' }
    case 'interrupted':
      return { tone: 'bad', key: 'st_interrupted' }
    case 'stopped':
      return { tone: 'idle', key: 'st_stopped' }
    case 'completed':
      if (!s.proof || !s.proof.total) return { tone: 'idle', key: s.intent === 'chat' || s.intent === 'question' ? 'st_answered' : 'st_unchecked' }
      if (s.proof.proven === s.proof.total) return { tone: 'ok', key: 'st_proven', vars: { n: s.proof.proven, total: s.proof.total } }
      if (s.proof.proven) return { tone: 'part', key: 'st_partly', vars: { n: s.proof.proven, total: s.proof.total } }
      return { tone: 'idle', key: 'st_unchecked' }
    default:
      return { tone: 'idle', key: 'st_answered' }
  }
}

/** What to call a session: the first sentence of what was asked, without the full stop. The whole request is in the conversation. */
export function nameOf(objective: string): string {
  const line = objective.trim().split('\n').find((l) => l.trim())?.trim() ?? ''
  const first = /^(.{8,90}?)[.!?؟。](\s|$)/.exec(line)
  return first ? (/[?؟]/.test(line[first[1]!.length]!) ? first[1]! + line[first[1]!.length] : first[1]!) : line
}

export const needsYou = (s: Pick<SessionSummary, 'state'>): boolean => s.state === 'waiting_user' || s.state === 'paused'

export interface Group { key: Key; list: SessionSummary[] }

/** Needs you first, then by when it was last touched: today, the last seven days, older. */
export function groupSessions(list: SessionSummary[], now = new Date()): Group[] {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const week = midnight - 6 * 86_400_000
  const groups: Group[] = [
    { key: 'gr_need', list: [] },
    { key: 'gr_today', list: [] },
    { key: 'gr_week', list: [] },
    { key: 'gr_older', list: [] },
  ]
  for (const s of list) {
    const at = Date.parse(s.updatedAt)
    groups[needsYou(s) ? 0 : at >= midnight ? 1 : at >= week ? 2 : 3]!.list.push(s)
  }
  return groups.filter((g) => g.list.length)
}
