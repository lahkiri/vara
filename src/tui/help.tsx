import React, { useState } from 'react'
import { Box, Text, useInput } from 'ink'
import { COMMANDS, helpLines, type HelpLine } from './commands.js'
import { Screen } from './screen.js'
import { theme } from './theme.js'

/**
 * /help: every command by group, then the keyboard, laid out for the terminal's
 * width. Typing filters (also `/help cost`), ↑/↓ and PgUp/PgDn scroll, Esc closes
 * (the keymap resolves Esc before this view sees it). Enter closes too.
 */
export function HelpView({
  columns,
  rows,
  initialQuery = '',
  onClose,
}: {
  /** Terminal width. */
  columns: number
  /** Rows the list may use. */
  rows: number
  initialQuery?: string
  onClose: () => void
}): React.ReactElement {
  const [query, setQuery] = useState(initialQuery)
  const [offset, setOffset] = useState(0)

  // The screen's padding and the two-space indent of the rows.
  const inner = Math.max(30, columns - 6)
  const lines = helpLines(inner, query)
  const half = Math.floor((columns - 4) / 2)
  const lead: Array<[Cell, Cell]> = query || columns < 76 ? [] : [...leadRows(), [null, null], [{ head: 'Every command' }, null], [null, null]]
  const total = lead.length + lines.length
  const visible = Math.max(3, rows)
  const maxOffset = Math.max(0, total - visible)
  const top = Math.min(offset, maxOffset)

  useInput((raw, key) => {
    if (key.escape || key.return) return onClose()
    if (key.upArrow) return setOffset(Math.max(0, top - 1))
    if (key.downArrow) return setOffset(Math.min(maxOffset, top + 1))
    if (key.pageUp) return setOffset(Math.max(0, top - (visible - 1)))
    if (key.pageDown) return setOffset(Math.min(maxOffset, top + (visible - 1)))
    if (key.backspace || key.delete) {
      setQuery((q) => q.slice(0, -1))
      return setOffset(0)
    }
    if (raw && !key.ctrl && !key.meta && raw >= ' ' && !raw.startsWith('\x1b')) {
      setQuery((q) => q + raw)
      setOffset(0)
    }
  })

  const commandWidth = Math.max(0, ...lines.map((l) => (l.kind === 'command' && l.text ? l.head.length : 0)))
  const keyWidth = Math.max(0, ...lines.map((l) => (l.kind === 'key' ? l.keys.length : 0)))
  const matched = query.trim() ? COMMANDS.filter((c) => lines.some((l) => l.kind === 'command' && l.name === c.name)).length : COMMANDS.length
  const scrollable = lines.length + lead.length > visible

  return (
    <Screen
      title={query ? <>Keys and commands  <Text bold={false}>{query}</Text><Text inverse> </Text></> : 'Keys and commands'}
      right={query ? `${matched} of ${COMMANDS.length} commands` : 'type to filter'}
      keys={[...(scrollable ? [['↑↓', 'scroll']] as Array<[string, string]> : []), ['Esc', 'back'], ...(scrollable ? [['', `${top + 1} to ${Math.min(total, top + visible)} of ${total}`]] as Array<[string, string]> : [])]}
    >
      {Array.from({ length: Math.min(visible, total - top) }, (_, i) => top + i).map((i) =>
        i < lead.length ? <Pair key={i} row={lead[i]!} half={half} /> : <Row key={i} line={lines[i - lead.length]!} commandWidth={commandWidth} keyWidth={keyWidth} />,
      )}
    </Screen>
  )
}

type Cell = { head: string } | { k: string; does: string } | null

/** The keys people use, in two columns: what comes first when nothing is typed. */
function leadRows(): Array<[Cell, Cell]> {
  const column = (groups: Array<[string, Array<[string, string]>]>): Cell[] => groups.flatMap(([head, list], i): Cell[] => [...(i ? [null] : []), { head }, ...list.map(([k, does]) => ({ k, does }))])
  const left = column([
    ['Session', [['Enter', 'send'], ['Ctrl J', 'new line'], ['Esc Esc', 'pause the work'], ['@', 'attach a file'], ['/', 'commands'], ['Tab', 'plan or build'], ['Ctrl N', 'new session'], ['Ctrl W', 'close this tab']]],
    ['Look around', [['Ctrl K', 'find anything'], ['Ctrl O', 'settings'], ['Ctrl B', 'side panel'], ['PgUp PgDn', 'scroll'], ['Ctrl G', 'back to the latest']]],
  ])
  const right = column([
    ['When VARA asks', [['y Enter', 'allow once'], ['a Enter', 'always in this project'], ['n Enter', 'decline']]],
    ['Commands people use most', [['/diff', 'every change so far'], ['/undo', 'put back the last change'], ['/cost', 'what this costs'], ['/model', 'use another model'], ['/agents', 'agents at work'], ['/mode plan', 'read only'], ['/export', 'save the conversation'], ['/help word', 'search this page']]],
  ])
  return Array.from({ length: Math.max(left.length, right.length) }, (_, i) => [left[i] ?? null, right[i] ?? null])
}

function Pair({ row, half }: { row: [Cell, Cell]; half: number }): React.ReactElement {
  const cell = (c: Cell): React.ReactElement => (!c ? <Text> </Text> : 'head' in c ? <Text color={theme.muted}>{c.head}</Text> : <Text wrap="truncate-end"><Text bold>{c.k.padEnd(14)}</Text><Text color={theme.soft}>{c.does}</Text></Text>)
  return <Box><Box width={half} flexShrink={0}>{cell(row[0])}</Box><Box>{cell(row[1])}</Box></Box>
}

function Row({ line, commandWidth, keyWidth }: { line: HelpLine; commandWidth: number; keyWidth: number }): React.ReactElement {
  const pad = (n: number): string => ' '.repeat(Math.max(0, n))
  switch (line.kind) {
    case 'section':
      return (
        <Text color={theme.muted}>
          {line.text}
        </Text>
      )
    case 'command': {
      const [name, ...args] = line.head.split(' ')
      const isName = line.name !== '' && name === line.name
      return (
        <Text wrap="truncate-end">
          {'  '}
          <Text color={isName ? theme.brand : theme.muted} bold={isName}>
            {isName ? name : line.head}
          </Text>
          {isName && args.length ? <Text color={theme.muted}> {args.join(' ')}</Text> : null}
          {line.text ? (
            <>
              {pad(commandWidth + 2 - line.head.length)}
              <Text>{line.text}</Text>
              {line.hint ? <Text color={theme.muted}>{'  '}{line.hint}</Text> : null}
            </>
          ) : null}
        </Text>
      )
    }
    case 'more':
      return (
        <Text wrap="truncate-end">
          {pad(2 + (line.under === 'key' ? keyWidth : commandWidth) + 2)}
          <Text>{line.text}</Text>
          {line.hint ? <Text color={theme.muted}>{line.text ? '  ' : ''}{line.hint}</Text> : null}
        </Text>
      )
    case 'key':
      return (
        <Text wrap="truncate-end">
          {'  '}
          <Text bold>{line.keys}</Text>
          {pad(keyWidth + 2 - line.keys.length)}
          <Text>{line.text}</Text>
        </Text>
      )
    case 'blank':
      return <Text> </Text>
    case 'none':
      return <Text color={theme.muted}>{line.text}</Text>
  }
}
