import React, { useEffect, useState } from 'react'
import { Box, Text, useInput, useStdout } from 'ink'
import { sessionChanges, type ChangedFile } from '../core/session-changes.js'
import { truncate } from './entries.js'
import { Screen, chosen } from './screen.js'
import { theme } from './theme.js'

type Row = { t: ' ' | '+' | '-' | 'gap'; n?: number; s: string }
const NOTE = { private: 'This file can hold secrets, so its text is not shown.', binary: 'Not a text file.', large: 'Too large to show here.', unsaved: 'What it was before was too large to keep, so there is nothing to compare with.' } as const

/** A file's changed places as rows: line number, sign, text, and how many unchanged lines lie between. Pure. */
export function diffRows(f: ChangedFile): Row[] {
  const rows: Row[] = []
  const gap = (n: number): void => void (n > 0 && rows.push({ t: 'gap', s: `${n} unchanged line${n === 1 ? '' : 's'}` }))
  for (const h of f.hunks) {
    gap(h.skipped)
    for (const l of h.lines) rows.push({ t: l.t, n: l.t === '-' ? l.a : (l.b ?? l.a), s: l.s.replace(/\t/g, '  ') })
  }
  gap(f.tail)
  if (f.note) rows.push({ t: 'gap', s: NOTE[f.note] })
  return rows
}

const counts = (f: { adds: number; dels: number }): string => [f.adds ? `+${f.adds}` : '', f.dels ? `−${f.dels}` : ''].filter(Boolean).join(' ')

/** /diff: every file this session changed on the left, what changed in the chosen one on the right. */
export function ChangesScreen({ sessionId, maxRows, onClose, onUndo }: { sessionId: string; maxRows: number; onClose: () => void; /** Put one file back as it was before the session; the answer is a line to show. */ onUndo?: (path: string) => Promise<{ ok: boolean; text: string }> }): React.ReactElement {
  const [data, setData] = useState<Awaited<ReturnType<typeof sessionChanges>> | null>(null)
  const [failed, setFailed] = useState('')
  const [index, setIndex] = useState(0)
  const [offset, setOffset] = useState(0)
  const [asked, setAsked] = useState('')
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const { stdout } = useStdout()
  const width = Math.max(40, (stdout?.columns ?? 100) - 4)
  const narrow = width < 76

  const [round, setRound] = useState(0)
  useEffect(() => {
    let on = true
    sessionChanges(sessionId).then((d) => on && setData(d), (e: Error) => on && setFailed(e.message))
    return () => void (on = false)
  }, [sessionId, round])

  // Files of one folder stay together, in the order their folder first appears.
  const folder = (p: string): string => p.split(/[\\/]/).slice(0, -1).join('/') || 'project'
  const folders = [...new Set((data?.files ?? []).map((f) => folder(f.path)))]
  const files = folders.flatMap((d) => data!.files.filter((f) => folder(f.path) === d))
  const file = files[Math.min(index, files.length - 1)]
  const rows = file ? diffRows(file) : []
  const top = Math.min(offset, Math.max(0, rows.length - maxRows))

  useInput((raw, key) => {
    // Undoing loses work, so it takes two keys: u names the file, y does it.
    if (asked) {
      const path = asked
      setAsked('')
      if (raw.toLowerCase() === 'y' && onUndo) void onUndo(path).then((r) => (setSaid(r), setRound((n) => n + 1)))
      return
    }
    setSaid(null)
    if (key.escape) return onClose()
    if (raw === 'u' && onUndo && file) return setAsked(file.path)
    if (key.upArrow) return setIndex((i) => Math.max(0, i - 1)), setOffset(0)
    if (key.downArrow) return setIndex((i) => Math.min(files.length - 1, i + 1)), setOffset(0)
    if (key.pageUp || raw === 'b') return setOffset(Math.max(0, top - maxRows + 2))
    if (key.pageDown || raw === ' ') return setOffset(Math.min(Math.max(0, rows.length - maxRows), top + maxRows - 2))
  })

  const side = narrow ? 0 : 32
  const right = width - side - 2
  const list: Array<{ head: string } | { f: ChangedFile; i: number }> = []
  files.forEach((f, i) => {
    if (i === 0 || folder(files[i - 1]!.path) !== folder(f.path)) list.push({ head: folder(f.path) })
    list.push({ f, i })
  })
  const listAt = Math.max(0, list.findIndex((r) => 'f' in r && r.f === file))
  const listTop = Math.max(0, Math.min(listAt - Math.floor(maxRows / 2), list.length - maxRows))

  return (
    <Screen
      title="Changes"
      right={data ? `${files.length} file${files.length === 1 ? '' : 's'}    ${counts(data)}` : undefined}
      keys={asked ? [['Y', 'undo it'], ['any key', 'keep it']] : [['↑↓', 'file'], ['Space', 'scroll'], ...(onUndo ? [['U', 'undo this file'] as [string, string]] : []), ['Esc', 'back']]}
      foot={asked ? <Text color={theme.warn} wrap="truncate-middle">Put {asked} back as it was before this session?</Text> : said ? <Text color={said.ok ? theme.ok : theme.err} wrap="truncate-end">{said.text}</Text> : files.length ? <Text color={theme.muted} wrap="truncate-end">Files changed with VARA’s file tools. /undo puts the last change back.</Text> : null}
    >
      {failed ? <Text color={theme.err}>{failed}</Text> : !data ? <Text color={theme.muted}>Reading the files</Text> : !files.length ? <Text color={theme.muted}>This session has not changed any file.</Text> : (
        <Box>
          {narrow ? null : (
            <Box flexDirection="column" width={side} flexShrink={0} borderStyle="single" borderColor={theme.border} borderTop={false} borderBottom={false} borderLeft={false}>
              {list.slice(listTop, listTop + maxRows).map((r) => {
                if ('head' in r) return <Text key={`d-${r.head}`} color={theme.soft} wrap="truncate-start">{r.head}</Text>
                const n = counts(r.f)
                const name = r.f.path.split(/[\\/]/).pop()!
                return <Text key={r.f.path} {...chosen(r.f === file)}>{'  '}{truncate(name, side - 6 - n.length).padEnd(side - 4 - n.length)}<Text color={theme.soft}>{n} </Text></Text>
              })}
            </Box>
          )}
          <Box flexDirection="column" flexGrow={1} paddingLeft={narrow ? 0 : 1}>
            {narrow && file ? <Text bold wrap="truncate-start">{file.path} <Text color={theme.muted}>{counts(file)}</Text></Text> : null}
            {rows.slice(top, top + maxRows).map((r, i) => {
              if (r.t === 'gap') return <Text key={i} color={theme.muted}>      {r.s}</Text>
              const bg = r.t === '+' ? theme.add : r.t === '-' ? theme.del : undefined
              return (
                <Text key={i} wrap="truncate-end" {...(bg ? { backgroundColor: bg } : {})}>
                  <Text color={theme.muted}>{String(r.n ?? '').padStart(4)} </Text>
                  <Text color={r.t === '+' ? theme.ok : theme.err}>{r.t === '-' ? '−' : r.t} </Text>
                  {truncate(r.s, right - 9).padEnd(Math.max(1, right - 9))}
                </Text>
              )
            })}
            {rows.length > maxRows ? <Text color={theme.muted}>      lines {top + 1} to {Math.min(rows.length, top + maxRows)} of {rows.length}</Text> : null}
          </Box>
        </Box>
      )}
    </Screen>
  )
}
