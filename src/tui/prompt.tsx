import React from 'react'
import { Box, Text } from 'ink'
import { glyph, theme, wrappedRows } from './theme.js'

const MAX_INPUT_ROWS = 6

/**
 * The message line shared by the start screen and a session: no box around it, just the mark where typing starts.
 * Shows a block cursor and keeps long drafts (paste / Ctrl+J) readable by showing only their tail.
 */
export function PromptBox({ value, placeholder, label, accent = theme.brand, width }: {
  value: string
  placeholder: string
  /** Text before the input, e.g. `› `. */
  label: string
  accent?: string
  width?: number
}): React.ReactElement {
  // Show the tail of a long draft so the cursor line is always visible.
  const inner = Math.max(10, (width ?? 80) - 2 - label.length)
  const lines = value.split('\n')
  let shown = value
  let hidden = 0
  if (value && wrappedRows(value, inner) > MAX_INPUT_ROWS) {
    let rows = 0
    const keep: string[] = []
    for (let i = lines.length - 1; i >= 0; i--) {
      const r = wrappedRows(lines[i] ?? '', inner)
      if (rows + r > MAX_INPUT_ROWS && keep.length > 0) break
      keep.unshift(lines[i] ?? '')
      rows += r
    }
    hidden = lines.length - keep.length
    shown = keep.join('\n')
  }
  return (
    <Box width={width} flexShrink={0}>
      <Text color={accent} bold>{label}</Text>
      <Box flexGrow={1}>
        {value ? (
          <Text>
            {hidden > 0 ? <Text color={theme.muted}>… </Text> : null}
            {shown}
            <Text inverse> </Text>
          </Text>
        ) : (
          <Text>
            <Text inverse> </Text>
            <Text color={theme.muted}>{placeholder}</Text>
          </Text>
        )}
      </Box>
    </Box>
  )
}

export { glyph }
