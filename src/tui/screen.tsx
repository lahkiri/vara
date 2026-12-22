import React from 'react'
import { Box, Text } from 'ink'
import { Keys } from './entries.js'
import { glyph, theme } from './theme.js'

/** The frame every full screen shares: its name, one quiet fact on the right, the content, and the keys at the foot. */
export function Screen({ title, right, children, foot, keys }: {
  title: React.ReactNode
  right?: React.ReactNode
  children: React.ReactNode
  /** What the chosen row is about, or what just happened. */
  foot?: React.ReactNode
  keys: Array<[key: string, does: string]>
}): React.ReactElement {
  return (
    <Box flexDirection="column" flexGrow={1}>
      <Box justifyContent="space-between">
        <Text bold wrap="truncate-end">{title}</Text>
        {right ? <Box flexShrink={0} marginLeft={2}><Text color={theme.muted}>{right}</Text></Box> : null}
      </Box>
      <Box flexDirection="column" marginTop={1} flexGrow={1} overflow="hidden">{children}</Box>
      {foot ? <Box flexDirection="column" marginTop={1} flexShrink={0}>{foot}</Box> : null}
      <Box marginTop={1} flexShrink={0}><Keys list={keys} /></Box>
    </Box>
  )
}

/** A line to type in: the mark, what is typed, the cursor; the hint while it is empty. */
export function Field({ value, hint }: { value: string; hint: string }): React.ReactElement {
  return (
    <Text wrap="truncate-start">
      <Text bold color={theme.brand}>{glyph.prompt} </Text>
      {value}
      <Text inverse> </Text>
      {value ? null : <Text color={theme.muted}>{hint}</Text>}
    </Text>
  )
}

/** The background of a chosen row, to spread on its Text. */
export const chosen = (yes: boolean): { backgroundColor?: string } => (yes ? { backgroundColor: theme.sel } : {})
