import React from 'react'
import { Box, Text } from 'ink'
import type { Proof } from '../core/proof.js'
import type { ApprovalRequest, SessionState } from '../core/types.js'
import { wrapWords } from './commands.js'
import { outputPreview } from './format.js'
import { Markdown } from './markdown.js'
import { checkWords, shortMs, type StepEntry, type ViewEntry } from './steps.js'
import { glyph, theme, wrappedRows } from './theme.js'

export type Entry =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; id: string; name: string; args: string; ok?: boolean; output?: string; ms?: number }
  /**
   * Notes are ephemeral status lines. `group` marks interchangeable notes
   * (e.g. all mode-switch notes): a new note with the same group REPLACES
   * the previous one instead of stacking — the transcript must not flood.
   */
  | { kind: 'note'; text: string; color: string; group?: string }
  | {
      kind: 'summary'
      /** The session state at report time — the heading must match it. */
      state: SessionState
      text: string
      /** What is proven, point by point, by VARA's own record (core/proof.ts). */
      proof?: Proof
      stats: string
    }

export function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

export function firstLine(text: string): string {
  return text.split('\n')[0] ?? ''
}

const DIFF_ROWS = 8
const diffRows = (e: StepEntry): number => (e.diff ? Math.min(DIFF_ROWS, e.diff.length) + (e.diff.length > DIFF_ROWS ? 1 : 0) : 0)

/**
 * Rows an entry occupies at `width` columns. Deliberately generous: the
 * viewport uses it to decide how many entries fit, and over-estimating only
 * means one more Page Up to reveal an entry — under-estimating makes the
 * frame taller than the terminal, which corrupts the display.
 */
export function entryRows(entry: ViewEntry, width: number): number {
  switch (entry.kind) {
    case 'user':
    case 'assistant':
      return wrappedRows(entry.text, width - 4) + 1
    case 'step':
      return 1 + (entry.apart ? 1 : 0) + diffRows(entry) + (entry.output ? Math.min(5, outputPreview(entry.output, 4).split('\n').length) : 0)
    case 'tool':
      return 1
    case 'note':
      return wrappedRows(entry.text, width - 4)
    case 'summary': {
      const p = entry.proof
      const extra = p ? (p.example ? 2 : 0) + (p.notChecked.length || p.outside.length || p.doubts?.length ? 1 + (p.notChecked.length + p.outside.length + (p.doubts?.length ?? 0)) * 2 : 0) : 0
      return 9 + wrappedRows(entry.text, width - 4) + (p?.points.length ?? 0) * 2 + extra
    }
  }
}

function noteColor(color: string): string {
  const map: Record<string, string> = { run: theme.run, gray: theme.muted, yellow: theme.warn, red: theme.err, green: theme.ok, cyan: theme.accent, magenta: theme.user, blue: theme.info }
  return map[color] ?? color
}

/** The thread: one line down the left, from the request to the proof. It turns heavy and coloured where something waits or is proven. */
export function Thread({ children, tone, gap = 0 }: { children: React.ReactNode; tone?: 'wait' | 'ok' | 'bad' | 'run'; gap?: number }): React.ReactElement {
  const color = tone === 'wait' ? theme.warn : tone === 'ok' ? theme.ok : tone === 'bad' ? theme.err : tone === 'run' ? theme.run : theme.border
  return (
    <Box
      flexShrink={0}
      flexDirection="column"
      borderStyle={tone ? 'bold' : 'single'}
      borderColor={color}
      borderTop={false}
      borderBottom={false}
      borderRight={false}
      paddingLeft={1}
      paddingTop={gap}
    >
      {children}
    </Box>
  )
}

function Step({ entry, details, width, gap }: { entry: StepEntry; details: boolean; width: number; gap: number }): React.ReactElement {
  const failed = entry.state === 'failed'
  const right = entry.adds !== undefined || entry.dels ? null : entry.state === 'running' ? 'working' : failed && !entry.result ? 'failed' : shortMs(entry.ms)
  return (
    <Thread gap={gap}>
      <Box justifyContent="space-between">
        <Text wrap="truncate-end">
          {entry.words}
          {details && entry.subject ? <Text color={entry.words === 'Changed' || entry.words === 'Added' || entry.words === 'Deleted' || entry.words === 'Ran' ? undefined : theme.muted}>{entry.words.startsWith('Read ') ? '  ' : ' '}{entry.subject.replace(/\s+/g, ' ')}</Text> : null}
          {entry.result ? <Text color={/failed/.test(entry.result) ? theme.err : theme.muted}>  {entry.result}</Text> : null}
        </Text>
        <Box flexShrink={0} marginLeft={2}>
          {entry.adds !== undefined || entry.dels ? (
            <Text>
              {entry.adds ? <Text color={theme.ok}>+{entry.adds}</Text> : null}
              {entry.adds && entry.dels ? ' ' : ''}
              {entry.dels ? <Text color={theme.err}>−{entry.dels}</Text> : null}
            </Text>
          ) : (
            <Text color={entry.state === 'running' ? theme.run : failed && !entry.result ? theme.err : theme.muted}>{right}</Text>
          )}
        </Box>
      </Box>
      {details && entry.diff ? (
        <>
          {entry.diff.slice(0, DIFF_ROWS).map((l, i) => (
            <Text key={i} wrap="truncate-end" backgroundColor={l.t === '+' ? theme.add : theme.del}>
              <Text color={l.t === '+' ? theme.ok : theme.err}>  {l.t === '+' ? '+' : '−'} </Text>
              {truncate(l.s.replace(/\t/g, '  '), width - 4).padEnd(Math.max(1, width - 4))}
            </Text>
          ))}
          {entry.diff.length > DIFF_ROWS ? <Text color={theme.muted}>    {entry.diff.length - DIFF_ROWS} more lines</Text> : null}
        </>
      ) : null}
      {entry.output ? <Text color={theme.err}>{outputPreview(entry.output, 4)}</Text> : null}
    </Thread>
  )
}

/** `width`: the columns there are for the thread, so a changed line can be drawn across all of them. */
export function EntryView({ entry, compact = false, width = 80 }: { entry: ViewEntry; compact?: boolean; width?: number }): React.ReactElement | null {
  if (entry.kind === 'step') return <Step entry={entry} details={!compact} width={width - 2} gap={entry.apart ? 1 : 0} />
  if (entry.kind === 'tool') return null
  if (entry.kind === 'user') {
    return (
      <Thread gap={1}>
        <Text color={theme.muted}>{entry.text}</Text>
      </Thread>
    )
  }
  if (entry.kind === 'assistant') {
    return (
      <Thread gap={1}>
        <Markdown text={entry.text} width={width - 3} />
      </Thread>
    )
  }
  if (entry.kind === 'summary') return <Closing entry={entry} width={width} />
  return (
    <Thread>
      <Text color={noteColor(entry.color)}>{entry.text}</Text>
    </Thread>
  )
}

/** The end of the thread: what is proven and how, and as plainly, what is not. The heading never says more than the record does. */
function Closing({ entry, width }: { entry: Extract<Entry, { kind: 'summary' }>; width: number }): React.ReactElement {
  const p = entry.proof
  const wide = width >= 92
  const left = Math.min(56, Math.max(0, ...(p?.points ?? []).map((x) => x.text.length)) + 4)
  const done = entry.state === 'completed'
  const all = done && !!p && p.total > 0 && p.proven === p.total
  const title = !done
    ? `Stopped before it was finished (${entry.state.replace('_', ' ')})`
    : all
      ? p.total === 1 ? 'Proven' : `All ${p.total} points are proven`
      : p?.proven
        ? `${p.proven} of ${p.total} points are proven`
        : 'Finished, but nothing was proven'
  return (
    <Thread tone={all ? 'ok' : done ? undefined : 'wait'} gap={1}>
      <Text bold>{title}</Text>
      <Text color={theme.muted}>{all ? 'VARA ran every check itself, on the final code.' : done ? 'The points say what is missing.' : 'Send a message to go on.'}</Text>
      <Text> </Text>
      <Markdown text={entry.text} width={width - 3} />
      {p?.points.length ? (
        <Box flexDirection="column" marginTop={1}>
          {p.points.map((x) => {
            const mark = <Text color={x.proven ? theme.ok : x.check?.state === 'failed' ? theme.err : theme.muted}>{x.proven ? glyph.ok : x.check?.state === 'failed' ? glyph.fail : '○'} </Text>
            const words = x.text.replace(/\s+/g, ' ')
            // Side by side where there is room: the point, and what proves it.
            if (wide) return <Text key={x.n} wrap="truncate-end">{mark}{truncate(words, left - 2).padEnd(left)}<Text color={theme.muted}>{checkWords(x)}</Text></Text>
            return (
              <Box key={x.n} flexDirection="column">
                <Text wrap="truncate-end">{mark}{words}</Text>
                <Text color={theme.muted} wrap="truncate-end">{'  '}{checkWords(x)}</Text>
              </Box>
            )
          })}
        </Box>
      ) : null}
      {p?.example ? (
        <Box marginTop={1}>
          <Text wrap="truncate-end">
            {p.example.title}    before <Text color={theme.err}>{p.example.before}</Text>    after <Text color={theme.ok}>{p.example.after}</Text>
          </Text>
        </Box>
      ) : null}
      {p && (p.notChecked.length || p.outside.length || p.doubts?.length) ? (
        <Box flexDirection="column" marginTop={1}>
          {(p.doubts ?? []).map((d) => (
            <Aside key={d.kind} label="Worth a look" text={`${DOUBT[d.kind]}: ${d.command ?? d.files?.join(', ') ?? ''}`} width={width} />
          ))}
          {p.notChecked.map((x) => (
            <Aside key={x} label="Not checked" text={x} width={width} />
          ))}
          {p.outside.map((x) => (
            <Aside key={x.what} label="Outside the request" text={`${x.what}${x.files.length ? ` ${x.files.join(', ')}` : ''}`} width={width} />
          ))}
        </Box>
      ) : null}
      <Box marginTop={1}>
        <Text color={theme.muted} wrap="truncate-end">{entry.stats}</Text>
      </Box>
      {done && p ? <Box marginTop={1}><Keys list={[['/diff', 'every change'], ['/undo', 'put the last one back']]} /></Box> : null}
    </Thread>
  )
}

const DOUBT = { 'tests-off': 'Tests were switched off, or a failure is ignored', 'tests-changed': 'Checks in tests that were already there were changed or removed', 'nothing-ran': 'This command ran no test at all' } as const

function Aside({ label, text, width }: { label: string; text: string; width: number }): React.ReactElement {
  return (
    <Box>
      <Box width={21} flexShrink={0}><Text color={theme.muted}>{label}</Text></Box>
      <Text>{wrapWords(text, width - 24).join('\n')}</Text>
    </Box>
  )
}

const LABEL = { why: 'Why', touches: 'Touches', network: 'Network', leaves: 'Leaves', undo: 'Undo' } as const

/** Rows the waiting card takes: the viewport gives them up first. */
export function gateRows(r: ApprovalRequest, width: number): number {
  const lines = r.detail.split('\n').length
  return 4 + Math.min(11, lines) + (r.facts ?? []).reduce((n, f) => n + wrapWords(f.text, width - 13).length, 0)
}

/** A message that is only y, a or n (or the words) answers what waits. `always` only where a rule can be kept. */
export function answerOf(text: string, r: ApprovalRequest): 'once' | 'always' | 'no' | null {
  const t = text.trim().toLowerCase()
  if (t === 'y' || t === 'yes') return 'once'
  if (t === 'n' || t === 'no') return 'no'
  return (t === 'a' || t === 'always') && canAlways(r) ? 'always' : null
}
const canAlways = (r: ApprovalRequest): boolean => !r.alwaysAsk && !r.rule.partial && !!r.folder

/** What waits for the person, at the end of the thread. `typed` is what the message line holds, so the choice about to be made shows. */
export function Gate({ r, more, typed = '', width = 80 }: { r: ApprovalRequest; more: number; typed?: string; width?: number }): React.ReactElement {
  const lines = r.detail.split('\n')
  const about = answerOf(typed, r)
  return (
    <Thread tone="wait" gap={1}>
      <Text bold>{/[?]$/.test(r.title) ? r.title : `${r.title}?`}</Text>
      {lines.slice(0, 10).map((l, i) => {
        const diff = r.kind === 'files' ? (l.startsWith('+ ') ? theme.add : l.startsWith('- ') ? theme.del : undefined) : undefined
        return <Text key={i} wrap="truncate-end" {...(diff ? { backgroundColor: diff } : {})}>{diff ? truncate(l, width - 2).padEnd(width - 2) : l || ' '}</Text>
      })}
      {lines.length > 10 ? <Text color={theme.muted}>{lines.length - 10} more lines, shown in full in the browser</Text> : null}
      {r.github ? <Text color={theme.soft}>{wrapWords(`In another terminal: vara github connect ${r.github.repo ?? 'owner/name'}${r.github.write ? ' --write' : ''}   Then answer y here. (In the browser and the app this card has the steps on it.)`, width - 3).join('\n')}</Text> : null}
      {(r.facts ?? []).map((f) => (
        <Box key={f.label}>
          <Box width={10} flexShrink={0}><Text color={theme.muted}>{LABEL[f.label]}</Text></Box>
          <Text color={theme.soft}>{wrapWords(f.text, width - 13).join('\n')}</Text>
        </Box>
      ))}
      <Box marginTop={1}>
        <Keys list={about ? [['Enter', about === 'once' ? 'allows it this time' : about === 'always' ? 'allows it from now on in this project' : 'declines it']] : [['y', 'allow once'], ...(canAlways(r) ? [['a', 'always in this project'] as [string, string]] : []), ['n', 'decline'], ['', 'then Enter'], ...(more ? [['', `${more} more waiting`] as [string, string]] : [])]} />
      </Box>
    </Thread>
  )
}

/** Keys and what they do: the key in plain weight, the words quieter. The same line at the foot of every screen. */
export function Keys({ list }: { list: Array<[key: string, does: string]> }): React.ReactElement {
  return (
    <Text wrap="truncate-end">
      {list.map(([k, does], i) => (
        <Text key={`${k}${does}`}>
          {i ? '    ' : ''}
          {k ? <Text bold>{k} </Text> : null}
          <Text color={theme.soft}>{does}</Text>
        </Text>
      ))}
    </Text>
  )
}
