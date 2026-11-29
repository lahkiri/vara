import React, { useState } from 'react'
import { Box, Text, useInput } from 'ink'
import { COMMANDS, helpLines, type HelpLine } from './commands.js'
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
  /** Rows the list may use; the frame adds four (border, title, filter, footer). */
  rows: number
  initialQuery?: string
  onClose: () => void
}): React.ReactElement {
  const [query, setQuery] = useState(initialQuery)
  const [offset, setOffset] = useState(0)

  // Border (2) + padding (2) + the two-space indent of the rows.
  const inner = Math.max(30, columns - 6)
  const lines = helpLines(inner, query)
  const visible = Math.max(3, rows)
  const maxOffset = Math.max(0, lines.length - visible)
  const top = Math.min(offset, maxOffset)
  const page = lines.slice(top, top + visible)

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
  const scrollable = lines.length > visible

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.brand} paddingX={1} marginBottom={1}>
      <Box justifyContent="space-between">
        <Text bold color={theme.brand}>
          Help
        </Text>
        <Text color={theme.muted}>
          {query.trim() ? `${matched} of ${COMMANDS.length} commands` : `${COMMANDS.length} commands`}
        </Text>
      </Box>
      <Box marginBottom={1}>
        <Text color={theme.brand}>▸ </Text>
        {query ? <Text>{query}</Text> : <Text color={theme.muted}>type to filter — e.g. cost, model, undo</Text>}
      </Box>
      {page.map((line, i) => (
        <Row key={top + i} line={line} commandWidth={commandWidth} keyWidth={keyWidth} />
      ))}
      <Box marginTop={1} justifyContent="space-between">
        <Text color={theme.muted}>{scrollable ? '↑↓ PgUp PgDn scroll · ' : ''}type to filter · Esc close</Text>
        {scrollable ? (
          <Text color={theme.muted}>
            {top + 1}–{Math.min(lines.length, top + visible)} of {lines.length}
          </Text>
        ) : null}
      </Box>
    </Box>
  )
}

function Row({ line, commandWidth, keyWidth }: { line: HelpLine; commandWidth: number; keyWidth: number }): React.ReactElement {
  const pad = (n: number): string => ' '.repeat(Math.max(0, n))
  switch (line.kind) {
    case 'section':
      return (
        <Text bold color={theme.accent}>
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
          <Text color={theme.brand}>{line.keys}</Text>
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
