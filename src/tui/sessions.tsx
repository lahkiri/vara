import React, { useEffect, useState } from 'react'
import { Box, Text, useInput, useStdout } from 'ink'
import { listSessions, type SessionSummary } from '../core/store.js'
import { SessionLine, sessionRow, type RecentSession } from './home.js'
import { Field, Screen } from './screen.js'
import { theme } from './theme.js'

type Row = RecentSession & { cwd: string }

/** /sessions: every session of this folder, or of every folder, found by name or id while you type. */
export function SessionBrowser({ cwd, currentId, showAllInitially, maxRows = 14, onSwitch, onClose }: {
  cwd: string
  currentId: string
  showAllInitially?: boolean
  maxRows?: number
  onSwitch: (id: string) => void
  onClose: () => void
}): React.ReactElement {
  const [all, setAll] = useState<SessionSummary[] | null>(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [everywhere, setEverywhere] = useState(showAllInitially ?? false)
  const { stdout } = useStdout()
  const width = Math.max(40, (stdout?.columns ?? 100) - 4)

  useEffect(() => {
    void listSessions().then(setAll, () => setAll([]))
  }, [])

  const here = normalize(cwd)
  const rows: Row[] = (all ?? []).filter((s) => everywhere || normalize(s.cwd) === here).map((s) => ({ ...sessionRow(s), cwd: s.cwd }))
  const q = query.toLowerCase()
  const found = rows.filter((r) => r.id.includes(q) || r.objective.toLowerCase().includes(q))
  const sel = Math.min(index, Math.max(0, found.length - 1))
  // The window follows the choice, so the row Enter opens is always one that can be seen.
  const start = Math.max(0, Math.min(sel - Math.floor(maxRows / 2), found.length - maxRows))
  const row = found[sel]

  useInput((raw, key) => {
    if (key.escape) return onClose()
    if (key.tab) return setEverywhere((v) => !v), setIndex(0)
    if (key.return) return void (row && onSwitch(row.id))
    if (key.upArrow) return setIndex(Math.max(0, sel - 1))
    if (key.downArrow) return setIndex(Math.min(found.length - 1, sel + 1))
    // Windows Terminal sends Backspace as \x7f, which ink calls `delete`.
    if (key.backspace || key.delete) return setQuery((x) => x.slice(0, -1)), setIndex(0)
    if (raw && !key.ctrl && !key.meta && raw >= ' ') setQuery((x) => x + raw), setIndex(0)
  })

  const folder = cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd
  return (
    <Screen
      title="Sessions"
      right={all ? `${rows.length} in ${everywhere ? 'every folder' : folder}` : 'reading'}
      keys={[['↑↓', 'move'], ['Enter', 'open'], ['Tab', everywhere ? 'only this folder' : 'every folder'], ['Esc', 'back']]}
      foot={row ? (
        <>
          <Text bold wrap="truncate-end">{row.objective}</Text>
          <Text color={theme.muted} wrap="truncate-end">{row.id === currentId ? 'open now, ' : ''}{row.id}, {row.cwd}, last used {new Date(row.updatedAt).toLocaleString()}</Text>
        </>
      ) : null}
    >
      <Field value={query} hint="type part of a name" />
      <Box flexDirection="column" marginTop={1}>
        {all && !found.length ? <Text color={theme.muted}>{rows.length ? 'No session has that name.' : 'No sessions here yet.'}</Text> : null}
        {found.slice(start, start + maxRows).map((r, i) => <SessionLine key={r.id} r={r} chosen={start + i === sel} width={width} />)}
      </Box>
    </Screen>
  )
}

function normalize(dir: string): string {
  const d = dir.replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? d.toLowerCase() : d
}
