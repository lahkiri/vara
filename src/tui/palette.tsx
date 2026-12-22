import React, { useEffect, useState } from 'react'
import { Box, Text, useInput, useStdout } from 'ink'
import type { VaraConfig } from '../config/config.js'
import { listSessions } from '../core/store.js'
import { COMMANDS } from './commands.js'
import { truncate } from './entries.js'
import { sessionRow, toneColor, type RecentSession } from './home.js'
import { pageOf, settingItems, type Page } from './settings.js'
import { glyph, mixHex, theme } from './theme.js'

export type Pick = { kind: 'command'; insert: string } | { kind: 'setting'; page: Page } | { kind: 'session'; id: string }
type Item = { group: 'Commands' | 'Settings' | 'Sessions'; name: string; about: string; color?: string; pick: Pick }

/** The first clause of a command's description: the list has room for one line. */
const short = (d: string): string => (d.split(/[:;(]| — |\. /)[0] ?? d).trim()

/**
 * Ctrl+K: one place that finds commands, settings and sessions. Type to filter, ↑/↓ to move, Enter to go. A command
 * that needs something after it is put in the message line to finish instead of being run blind.
 */
export function CommandPalette({ config, onPick, onClose, maxRows = 14 }: { config: VaraConfig; onPick: (p: Pick) => void; onClose: () => void; maxRows?: number }): React.ReactElement {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [sessions, setSessions] = useState<RecentSession[]>([])
  const { stdout } = useStdout()
  const columns = stdout?.columns ?? 100
  const width = Math.min(76, columns - 8)

  useEffect(() => {
    let on = true
    void listSessions().then((s) => on && setSessions(s.map(sessionRow)), () => undefined)
    return () => void (on = false)
  }, [])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const has = (text: string): boolean => words.every((w) => text.toLowerCase().includes(w))
  // A name that starts with what was typed comes before one that only mentions it.
  const near = (name: string): number => (words[0] && name.replace(/^\//, '').toLowerCase().startsWith(words[0]) ? 0 : 1)
  const items: Item[] = [
    ...COMMANDS.filter((c) => has(`${c.name} ${c.args ?? ''} ${c.description}`))
      .sort((a, b) => near(a.name) - near(b.name))
      .map((c): Item => ({ group: 'Commands', name: c.name, about: short(c.description), pick: { kind: 'command', insert: c.args && c.needsArgs !== false ? `${c.name} ` : c.name } })),
    ...(words.length ? settingItems([]).filter((i) => has(`${i.label} ${pageOf(i)}`)).slice(0, 4) : []).map((i): Item => ({ group: 'Settings', name: i.group === 'Side panel' ? `${i.label.trim()} in the side panel` : i.label.trim(), about: i.show(config), pick: { kind: 'setting', page: pageOf(i) } })),
    ...(words.length ? sessions.filter((s) => has(s.objective)).slice(0, 4) : []).map((s): Item => ({ group: 'Sessions', name: s.objective, about: s.words, color: toneColor(s.tone), pick: { kind: 'session', id: s.id } })),
  ]
  const sel = Math.min(index, Math.max(0, items.length - 1))

  useInput((raw, key) => {
    if (key.escape) return onClose()
    if (key.return) return void (items[sel] && onPick(items[sel].pick))
    if (key.upArrow) return setIndex(Math.max(0, sel - 1))
    if (key.downArrow) return setIndex(Math.min(items.length - 1, sel + 1))
    if (key.backspace || key.delete) return setQuery((q) => q.slice(0, -1)), setIndex(0)
    if (raw && !key.ctrl && !key.meta && raw >= ' ') setQuery((q) => q + raw), setIndex(0)
  })

  type Line = { text?: string; item?: Item; at?: boolean; quiet?: boolean }
  const lines: Line[] = []
  let last = ''
  items.forEach((item, i) => {
    if (item.group !== last) lines.push(...(last ? [{ text: '' }] : []), { text: item.group, quiet: true })
    last = item.group
    lines.push({ item, at: i === sel })
  })
  if (!items.length) lines.push({ text: `Nothing is called “${query}”.`, quiet: true })
  const at = Math.max(0, lines.findIndex((l) => l.at))
  const start = at < maxRows - 1 ? 0 : Math.max(0, Math.min(at - maxRows + 2, lines.length - maxRows))
  const page = lines.slice(start, start + maxRows)

  const bg = mixHex(theme.sel, 45, theme.onAccent === '#FFFFFF' ? '#FFFFFF' : '#101112')
  const name = Math.min(28, Math.floor(width * 0.38))
  const Line = ({ children, sel: on, used }: { children?: React.ReactNode; sel?: boolean; used: number }): React.ReactElement => (
    <Text backgroundColor={on ? theme.sel : bg} wrap="truncate-end">{'  '}{children}{' '.repeat(Math.max(0, width - 2 - used))}</Text>
  )
  return (
    <Box flexDirection="column" marginLeft={Math.max(0, Math.floor((columns - 4 - width) / 2))} width={width} flexShrink={0}>
      <Line used={0} />
      <Line used={2 + Math.max(query.length + 1, query ? 0 : 38)}>
        <Text bold>{glyph.prompt} </Text>{query}<Text inverse> </Text>{query ? null : <Text color={theme.muted}>find a command, setting or session</Text>}{query ? '' : '  '}
      </Line>
      <Line used={0} />
      {page.map((l, i) => {
        if (!l.item) return <Line key={i} used={(l.text ?? '').length}><Text color={theme.muted}>{l.text}</Text></Line>
        const n = truncate(l.item.name.replace(/\s+/g, ' '), name - 2).padEnd(name)
        const about = truncate(l.item.about.replace(/\s+/g, ' '), width - 4 - name)
        return <Line key={i} sel={l.at} used={n.length + about.length}>{n}<Text color={l.item.color ?? theme.soft}>{about}</Text></Line>
      })}
      <Line used={0} />
      <Line used={41}><Text color={theme.soft}>↑↓ move    Enter run    Esc close</Text>{'        '}</Line>
      <Line used={0} />
    </Box>
  )
}
