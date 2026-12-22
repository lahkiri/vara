import type { Key } from './i18n'

/** A schedule as the host writes it ("every 2h", or a cron line) and as a person says it. Pure, tested in tests/schedule-words.test.ts. */
export type When = { kind: 'day' | 'weekdays' | 'week'; at: string; day: number } | { kind: 'hours'; n: number } | { kind: 'other'; text: string }

const pad = (n: number): string => String(n).padStart(2, '0')

export function readSpec(spec: string): When {
  const s = spec.trim()
  const every = /^every\s+(\d+)\s*(m|h|d)/i.exec(s)
  if (every) {
    const n = Number(every[1])
    if (every[2]!.toLowerCase() === 'h') return { kind: 'hours', n }
    return { kind: 'other', text: s }
  }
  const f = s.split(/\s+/)
  if (f.length === 5 && /^\d+$/.test(f[0]!) && /^\d+$/.test(f[1]!) && f[2] === '*' && f[3] === '*') {
    const at = `${pad(Number(f[1]))}:${pad(Number(f[0]))}`
    if (f[4] === '*') return { kind: 'day', at, day: 1 }
    if (f[4] === '1-5') return { kind: 'weekdays', at, day: 1 }
    if (/^[0-6]$/.test(f[4]!)) return { kind: 'week', at, day: Number(f[4]) }
  }
  return { kind: 'other', text: s }
}

export function writeSpec(w: When): string {
  if (w.kind === 'hours') return `every ${w.n}h`
  if (w.kind === 'other') return w.text
  const [h, m] = w.at.split(':').map(Number)
  return `${m} ${h} * * ${w.kind === 'day' ? '*' : w.kind === 'weekdays' ? '1-5' : w.day}`
}

export function dayName(day: number, lang: string): string {
  // 2024-01-07 was a Sunday.
  return new Date(2024, 0, 7 + day).toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { weekday: 'long' })
}

export function specWords(spec: string, t: (k: Key, v?: Record<string, string | number>) => string, lang: string): string {
  const w = readSpec(spec)
  if (w.kind === 'hours') return t('sc_everyHours', { n: w.n })
  if (w.kind === 'other') return w.text
  return t(w.kind === 'day' ? 'sc_everyDay' : w.kind === 'weekdays' ? 'sc_everyWeekday' : 'sc_everyWeek', { at: `\u2068${w.at}\u2069`, day: dayName(w.day, lang) })
}
