import React, { useEffect, useState } from 'react'
import { Box, Text, useInput, useStdout } from 'ink'
import type { VaraConfig } from '../config/config.js'
import { bar } from '../core/cost-report.js'
import { listSessions } from '../core/store.js'
import { sharedMeter, type MonthReport, monthReport } from '../core/usage-meter.js'
import { truncate } from './entries.js'
import { cleanTitle } from './mentions.js'
import { Screen } from './screen.js'
import { nameOf } from './steps.js'
import { theme } from './theme.js'

export const money = (n: number | null): string => (n === null ? 'unknown' : n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`)

/** The month as columns of blocks, one per day, `rows` high. Pure. */
export function monthChart(days: readonly number[], rows = 5): string[] {
  const max = Math.max(...days, 0.01)
  return Array.from({ length: rows }, (_, r) => days.map((d) => ' ▁▂▃▄▅▆▇█'[Math.max(0, Math.min(8, Math.max(d > 0 && r === rows - 1 ? 1 : 0, Math.round((d / max) * rows * 8) - (rows - 1 - r) * 8)))]!).join(''))
}

/** /cost: the month against its limit, day by day, and where it went. What the open session cost is the last line. */
export function CostScreen({ config, session, report, onLimit, onClose }: {
  config: VaraConfig
  /** The open session in a few words, when there is one. */
  session?: string
  /** For tests; otherwise read from the meter. */
  report?: MonthReport
  onLimit: () => void
  onClose: () => void
}): React.ReactElement {
  const m = report ?? monthReport(sharedMeter().all())
  const [names, setNames] = useState<Record<string, string>>({})
  const { stdout } = useStdout()
  const width = Math.max(40, (stdout?.columns ?? 100) - 4)
  useEffect(() => {
    let on = true
    void listSessions().then((s) => on && setNames(Object.fromEntries(s.map((x) => [x.id, nameOf(cleanTitle(x.objective))]))), () => undefined)
    return () => void (on = false)
  }, [])
  useInput((raw, key) => {
    if (key.escape || key.return) return onClose()
    if (raw === 'l') onLimit()
  })
  const now = new Date()
  const cap = config.limits.unit === 'usd' && config.limits.window.kind === 'month' && config.limits.amount > 0 ? config.limits.amount : null
  const used = cap ? Math.round((m.spent / cap) * 100) : null
  const tone = used === null ? undefined : used >= 100 ? theme.err : used >= 80 ? theme.warn : undefined
  const step = width >= m.days.length * 3 + 4 ? 3 : width >= m.days.length * 2 + 4 ? 2 : 1
  const today = now.getDate() - 1
  const half = Math.floor((width - 6) / 2)
  const label = (d: number): string => (d % 7 === 0 ? String(d + 1) : '')
  let axis = ''
  m.days.forEach((_, d) => (axis = axis.padEnd(d * step) + (axis.length <= d * step ? label(d) : '')))
  return (
    <Screen title="Cost and limits" right="from the providers’ own prices" keys={[['l', 'change the limit'], ['Esc', 'back']]} foot={session ? <Text color={theme.soft} wrap="truncate-end">{session}</Text> : null}>
      <Text wrap="truncate-end">
        {now.toLocaleString('en', { month: 'long' }).padEnd(13)}<Text bold>{money(m.spent)}</Text>{cap ? <> of {money(cap)}    <Text color={tone}>{bar(used, Math.min(40, Math.max(10, width - 50)))}</Text>  <Text color={tone}>{used}%</Text></> : <Text color={theme.muted}>    no monthly limit</Text>}
      </Text>
      <Text color={theme.soft}>{m.forecast !== null ? `On this pace the month ends near ${money(m.forecast)}.` : 'A forecast needs a few days of work.'}</Text>
      <Box marginTop={1} flexDirection="column">
        <Text>{'Today'.padEnd(13)}<Text bold>{money(m.today)}</Text><Text color={theme.muted}>  {m.sessionsToday} session{m.sessionsToday === 1 ? '' : 's'}</Text></Text>
        {m.saved !== null ? <Text>{'Saved'.padEnd(13)}<Text bold>{money(m.saved)}</Text><Text color={theme.muted}>  an estimate, /savings says how it is counted</Text></Text> : null}
        {m.unpriced ? <Text color={theme.warn}>{m.unpriced} call{m.unpriced === 1 ? '' : 's'} had no known price, so the month costs more than this.</Text> : null}
      </Box>
      <Box marginTop={1} flexDirection="column">
        {monthChart(m.days).map((l, r) => (
          <Text key={r}>
            {[...l].map((c, d) => <Text key={d} color={d === today ? theme.brand : theme.muted}>{(step === 3 ? c + c : c).padEnd(step)}</Text>)}
          </Text>
        ))}
        <Text color={theme.muted}>{axis}</Text>
      </Box>
      <Box marginTop={1}>
        <Box flexDirection="column" width={half} marginRight={4} flexShrink={0}>
          <Text color={theme.muted}>By model</Text>
          {m.models.length ? null : <Text color={theme.soft}>nothing yet</Text>}
          {m.models.slice(0, 5).map((x) => {
            const right = `${`${x.turns} turn${x.turns === 1 ? '' : 's'}`.padStart(11)}`
            const usd = (x.usd === 0 ? 'free' : money(x.usd)).padStart(10)
            return <Text key={x.model}>{truncate(x.model, half - 23).padEnd(Math.max(1, half - 21))}<Text color={theme.muted}>{right}</Text>{usd}</Text>
          })}
        </Box>
        <Box flexDirection="column" flexGrow={1}>
          <Text color={theme.muted}>Most expensive sessions</Text>
          {m.sessions.length ? null : <Text color={theme.soft}>nothing yet</Text>}
          {m.sessions.slice(0, 5).map((x) => <Text key={x.id}>{truncate(names[x.id] ?? x.id, half - 12).padEnd(Math.max(1, half - 10))}{money(x.usd).padStart(10)}</Text>)}
        </Box>
      </Box>
    </Screen>
  )
}
