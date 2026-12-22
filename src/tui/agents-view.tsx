import React, { useEffect, useState } from 'react'
import { Box, Text, useInput, useStdout } from 'ink'
import { activeCount, agentLine, costText, isBusy, swarmCost, type AgentRow, type SwarmView } from './agents.js'
import { glyph, theme } from './theme.js'
import { money } from './cost-view.js'
import { Thread, truncate } from './entries.js'
import { Screen, chosen } from './screen.js'
import { shortMs } from './steps.js'

const STATUS_COLOR = (s: AgentRow['status']): string => (s === 'done' ? theme.ok : s === 'failed' ? theme.err : s === 'running' ? theme.run : theme.muted)

/**
 * /agents: the sub-agents of this session, live. ↑/↓ pick one, Enter shows what it reported, c cancels it,
 * C cancels them all, m shows the merged report the main agent received, ←/→ move between swarms.
 */
export function AgentsScreen({
  swarms,
  maxRows,
  onCancel,
  onClose,
}: {
  swarms: SwarmView[]
  maxRows: number
  /** One agent's id, or no id for the whole swarm. Returns whether anything was running. */
  onCancel: (id?: string) => boolean
  onClose: () => void
}): React.ReactElement {
  const [which, setWhich] = useState(Math.max(0, swarms.length - 1))
  const [index, setIndex] = useState(0)
  const [mode, setMode] = useState<'list' | 'detail' | 'merged'>('list')
  const [now, setNow] = useState(Date.now())
  const [note, setNote] = useState('')
  const { stdout } = useStdout()

  const view = swarms[Math.min(which, swarms.length - 1)]
  const busy = isBusy(view)
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [busy])

  const rows = view?.rows ?? []
  const sel = Math.min(index, Math.max(0, rows.length - 1))
  const row = rows[sel]

  useInput((raw, key) => {
    if (key.escape) {
      if (mode !== 'list') setMode('list')
      else onClose()
      return
    }
    if (key.upArrow) return void setIndex((i) => Math.max(0, i - 1))
    if (key.downArrow) return void setIndex((i) => Math.min(rows.length - 1, i + 1))
    if (key.leftArrow) return void (setWhich((w) => Math.max(0, w - 1)), setIndex(0), setMode('list'))
    if (key.rightArrow) return void (setWhich((w) => Math.min(swarms.length - 1, w + 1)), setIndex(0), setMode('list'))
    if (key.return) return void setMode((m) => (m === 'detail' ? 'list' : 'detail'))
    if (raw === 'm') return void setMode((m) => (m === 'merged' ? 'list' : 'merged'))
    if (raw === 'c' && row) {
      const ok = row.status === 'running' ? onCancel(row.id) : false
      setNote(ok ? `stopping ${row.title}` : row.status === 'waiting' ? 'it has not started: C stops all of them' : 'it is not running')
      return
    }
    if (raw === 'C') {
      setNote(onCancel() ? 'stopping all of them' : 'nothing is running')
    }
  })

  if (!view) {
    return (
      <Screen title="Agents" keys={[['Esc', 'back']]}>
        <Text color={theme.soft}>No agents have worked in this session yet.</Text>
        <Text color={theme.muted}>VARA starts them on its own when work splits into separate pieces: looking in several places, or changing files that do not touch each other.</Text>
      </Screen>
    )
  }

  const c = activeCount(view)
  const cost = costText(swarmCost(view))
  const working = c.running + c.waiting
  const body = Math.max(3, maxRows)
  const width = Math.max(40, (stdout?.columns ?? 100) - 6)
  const start = Math.max(0, Math.min(sel - Math.floor(body / 2), rows.length - body))
  const time = (r: AgentRow): number => (r.startedAt ? (r.endedAt ?? now) - r.startedAt : 0)
  const longest = Math.max(1, ...rows.map(time))
  const name = Math.min(24, Math.max(10, ...rows.map((r) => r.title.length)) + 2)
  const room = Math.max(0, Math.min(36, width - name - 34 - 20))
  const doing = width - name - room - 22
  const detailLines = (mode === 'merged' ? (view.report?.merged ?? 'The joined report appears when every agent is done.') : (row?.report ?? (row?.status === 'running' ? 'Still working, there is no report yet.' : 'It left no report.'))).split('\n')
  const about = [c.failed ? `${c.failed} failed` : '', c.skipped ? `${c.skipped} skipped` : ''].filter(Boolean).join(', ')

  return (
    <Screen
      title={<>{rows.length} agent{rows.length === 1 ? '' : 's'}<Text bold={false} color={working ? theme.run : c.failed ? theme.err : theme.muted}>  {working ? `${working} still working` : 'finished'}{about ? `, ${about}` : ''}</Text></>}
      right={`${swarms.length > 1 ? `group ${which + 1} of ${swarms.length}    ` : ''}${cost}`}
      foot={note ? <Text color={theme.warn}>{note}</Text> : null}
      keys={mode === 'list'
        ? [['↑↓', 'move'], ['Enter', 'see its report'], ...(working ? [['c', 'stop this one'], ['C', 'stop all']] as Array<[string, string]> : []), ['m', 'joined report'], ...(swarms.length > 1 ? [['←→', 'other groups']] as Array<[string, string]> : []), ['Esc', 'back']]
        : [['Esc', 'back to the list']]}
    >
      {mode === 'list' ? (
        <Thread tone={working ? 'run' : c.failed ? 'wait' : 'ok'}>
          {rows.slice(start, start + body).map((r) => {
            const long = room ? Math.max(r.startedAt ? 1 : 0, Math.round((time(r) / longest) * room)) : 0
            const words = r.status === 'waiting' ? (r.dependsOn.length ? `waits for ${r.dependsOn.join(', ')}` : 'next in line') : r.status === 'running' ? (r.detail ?? 'working') : r.status === 'skipped' ? `skipped${r.detail ? `, ${r.detail}` : ''}` : r.status === 'failed' ? (r.cancelled ? 'stopped by you' : 'failed') : `done${r.calls ? `, ${r.calls} turns` : ''}`
            return (
              <Text key={r.id} wrap="truncate-end" {...chosen(r.id === row?.id)}>
                {truncate(r.title, name - 2).padEnd(name)}
                <Text color={r.status === 'failed' ? theme.err : theme.soft}>{truncate(words, doing - 2).padEnd(doing)}</Text>
                <Text color={STATUS_COLOR(r.status)}>{'━'.repeat(long)}</Text>{' '.repeat(room - long)}
                <Text color={theme.muted}>{(r.startedAt ? shortMs(time(r)) || '0s' : '').padStart(10)}</Text>
                {(r.costUsd === undefined ? '' : r.costUsd === null ? 'unknown' : money(r.costUsd)).padStart(10)}
              </Text>
            )
          })}
        </Thread>
      ) : (
        <Box flexDirection="column">
          <Text bold wrap="truncate-end">{mode === 'merged' ? 'The joined report, as VARA got it' : `${row?.title ?? ''}${row?.role ? `, ${row.role}` : ''}`}</Text>
          {detailLines.slice(0, body - 2).map((l, i) => <Text key={i} color={theme.soft} wrap="truncate-end">{truncate(l, 200) || ' '}</Text>)}
          {detailLines.length > body - 2 ? <Text color={theme.muted}>{detailLines.length - body + 2} more lines, all of them are in the conversation</Text> : null}
        </Box>
      )}
    </Screen>
  )
}

/** Side-panel section: the latest swarm, compact. */
export function AgentsSection({ view, width, now }: { view: SwarmView; width: number; now: number }): React.ReactElement {
  const c = activeCount(view)
  const busy = c.running + c.waiting > 0
  return (
    <Box flexDirection="column" marginTop={1} flexShrink={0}>
      <Text color={theme.muted} wrap="truncate-end">
        {`Agents, ${busy ? 'working' : 'finished'}`}
      </Text>
      {view.rows.slice(0, 4).map((r) => (
        <Text key={r.id} color={STATUS_COLOR(r.status)} wrap="truncate-end">
          {agentLine(r, now, { width, dependencies: false })}
        </Text>
      ))}
      {view.rows.length > 4 ? <Text color={theme.muted}>… {view.rows.length - 4} more</Text> : null}
      <Text color={theme.muted} wrap="truncate-end">
        {costText(swarmCost(view))}, /agents
      </Text>
    </Box>
  )
}
