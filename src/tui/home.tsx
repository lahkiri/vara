import React from 'react'
import { Box, Text, useStdout } from 'ink'
import type { Mode } from '../core/types.js'
import { Keys, truncate } from './entries.js'
import { logoCells } from './logo.js'
import { PromptBox } from './prompt.js'
import { glyph, theme } from './theme.js'
import type { SessionSummary } from '../core/store.js'
import { cleanTitle } from './mentions.js'
import { nameOf, standingWords, type Tone } from './steps.js'

export type DraftKind = 'auto' | 'task' | 'goal'

export interface RecentSession {
  id: string
  objective: string
  /** How it stands, in words (tui/steps.ts standingWords). */
  words: string
  tone: Tone
  group: 'need' | 'work' | 'recent'
  changed?: { adds: number; dels: number }
  cost?: string
  updatedAt: string
}

/** A saved session as the lists show it. */
export function sessionRow(x: SessionSummary): RecentSession {
  const w = standingWords(x)
  return {
    id: x.id,
    objective: nameOf(cleanTitle(x.objective)),
    words: w.text,
    tone: w.tone,
    group: x.state === 'waiting_user' || x.state === 'paused' ? 'need' : x.state === 'running' ? 'work' : 'recent',
    ...(x.changed ? { changed: x.changed } : {}),
    ...(x.costUsd !== null ? { cost: `${x.costUsd > 0 && x.costUsd < 0.01 ? '<$0.01' : `$${x.costUsd.toFixed(2)}`}${x.unpricedCalls ? '+' : ''}` } : {}),
    updatedAt: x.updatedAt,
  }
}

export const toneColor = (t: Tone): string | undefined => ({ run: theme.run, wait: theme.warn, ok: theme.ok, soft: theme.soft, bad: theme.err, muted: theme.muted })[t]

/** The mark, drawn with half blocks: the rod in the text colour, the point in the colour of proof. */
function Mark(): React.ReactElement {
  return (
    <Box flexDirection="column">
      {logoCells().map((row, y) => (
        <Text key={y}>
          {row.map((c, x) => (
            <Text key={x} color={c.role === 'point' ? theme.ok : theme.brand}>{c.ch}</Text>
          ))}
        </Text>
      ))}
    </Box>
  )
}

export function relativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h`
  const d = Math.round(h / 24)
  return d < 30 ? `${d}d` : new Date(t).toLocaleDateString()
}

export const KIND_HELP: Record<DraftKind, string> = {
  auto: 'VARA decides what each message is',
  task: 'a task, ends when it is proven',
  goal: 'a goal, goes on until you stop it',
}

const GROUP = { need: 'Needs you', work: 'Working', recent: 'Recent' } as const

/** One session on a line: name, how it stands, lines changed, cost, when. The chosen line is a filled row. */
export function SessionLine({ r, chosen, width }: { r: RecentSession; chosen: boolean; width: number }): React.ReactElement {
  const name = Math.max(18, Math.floor(width * 0.4))
  const small = width < 84
  const words = Math.max(12, width - name - 2 - 6 - (small ? 0 : 24))
  const lines = r.changed ? `${r.changed.adds ? `+${r.changed.adds}` : ''}${r.changed.adds && r.changed.dels ? ' ' : ''}${r.changed.dels ? `−${r.changed.dels}` : ''}` : ''
  return (
    <Text wrap="truncate-end" {...(chosen ? { backgroundColor: theme.sel } : {})}>
      {'  '}
      {truncate(r.objective.replace(/\s+/g, ' '), name - 2).padEnd(name)}
      <Text color={toneColor(r.tone === 'wait' ? 'soft' : r.tone)}>{truncate(r.words, words - 2).padEnd(words)}</Text>
      {small ? null : <Text color={theme.soft}>{lines.padEnd(14)}</Text>}
      {small ? null : <Text color={theme.muted}>{(r.cost ?? '').padStart(10)}</Text>}
      <Text color={theme.muted}>{relativeTime(r.updatedAt).padStart(6)}</Text>
    </Text>
  )
}

/** The line at the foot of every screen: how the next message will run. */
export function Footer({ mode, permissions, model, extra, width }: { mode: string; permissions: string; model: string; extra?: string; width: number }): React.ReactElement {
  const left = `  ${mode}    ${permissions}    ${model}${extra ? `    ${extra}` : ''}`
  const right = '? for the keys'
  return <Text color={theme.muted} wrap="truncate-end">{truncate(left, Math.max(10, width - right.length - 2)).padEnd(Math.max(0, width - right.length))}{right}</Text>
}

/**
 * The start screen, at launch and for every new session (Ctrl+N). Nothing is required: type anything, or pick a
 * session with the arrows and Enter. The session is created on the first message.
 */
export function HomeScreen({
  input, kind, mode, model, cwd, branch, permissions, recent, selected, columns, version, notice,
}: {
  input: string
  kind: DraftKind
  mode: Mode
  model: string
  cwd: string
  branch?: string | null
  permissions: string
  recent: RecentSession[]
  /** Index into `recent`, or -1 when the prompt has focus. */
  selected: number
  columns: number
  version: string
  /** A warning to show above the prompt (e.g. no API key). */
  notice?: string
}): React.ReactElement {
  const width = Math.max(36, columns - 4)
  const { stdout } = useStdout()
  // The mark is for the first run: once there is work to show, the work comes first.
  const showMark = !recent.length && (stdout?.rows ?? 24) >= 24 && columns >= 60
  const folder = cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd
  const placeholder = kind === 'goal' ? 'What should I keep doing? For example, keep the tests green' : 'Describe a task, ask a question, or paste an error'
  let last = ''
  return (
    <Box flexDirection="column" flexGrow={1} paddingX={1}>
      <Box justifyContent="space-between">
        <Text bold color={theme.brand}>VARA</Text>
        <Text color={theme.muted} wrap="truncate-start">{[folder, branch, version].filter(Boolean).join('    ')}</Text>
      </Box>
      {showMark ? <Box marginTop={2}><Mark /></Box> : null}
      {notice ? (
        <Box marginTop={1}>
          <Text color={theme.warn}>{notice}</Text>
        </Box>
      ) : null}
      <Box marginY={recent.length > 5 && (stdout?.rows ?? 30) < 28 ? 1 : 2}>
        <PromptBox value={input} label={`${glyph.prompt} `} placeholder={placeholder} width={width} accent={selected >= 0 ? theme.muted : theme.brand} />
      </Box>
      {recent.length ? (
        <Box flexDirection="column">
          {recent.map((r, i) => {
            const head = r.group !== last ? r.group : null
            const first = !last
            last = r.group
            return (
              <Box key={r.id} flexDirection="column" marginTop={head && !first ? 1 : 0}>
                {head ? <Text color={head === 'need' ? theme.warn : theme.muted}>{GROUP[head]}</Text> : null}
                <SessionLine r={r} chosen={i === selected} width={width} />
              </Box>
            )
          })}
        </Box>
      ) : (
        <Text color={theme.muted}>Nothing changes until you ask for it, and file changes can be undone.</Text>
      )}
      <Box flexGrow={1} />
      <Box marginTop={1}>
        <Keys list={[...(recent.length ? [['↑↓', 'move'], ['Enter', 'open']] as Array<[string, string]> : [['Enter', 'start']] as Array<[string, string]>), ['Tab', mode === 'plan' ? 'build' : 'plan'], ['Ctrl K', 'commands'], ['Ctrl O', 'settings']]} />
      </Box>
      <Box marginTop={1}>
        <Footer mode={mode === 'plan' ? 'Plan' : 'Build'} permissions={permissions} model={model} extra={KIND_HELP[kind]} width={width} />
      </Box>
    </Box>
  )
}
