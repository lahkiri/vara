import React from 'react'
import { Box, Text } from 'ink'
import type { Session } from '../core/types.js'
import type { VaraConfig, SidebarSections } from '../config/config.js'
import type { ContextStatus } from '../core/context.js'
import { formatTokens } from '../core/context.js'
import { modeLabel } from '../core/modes.js'
import { formatUsd } from '../llm/cost.js'
import { chatModel } from '../config/providers.js'
import { percentBar } from './format.js'
import { truncate } from './entries.js'
import { glyph, theme } from './theme.js'
import { AgentsSection } from './agents-view.js'
import type { SwarmView } from './agents.js'
import { pointText } from '../core/proof.js'
import { limitOf, ofLimit, runUsage } from '../core/budget.js'

/** Total columns the sidebar occupies (App subtracts this from the transcript). */
export const SIDEBAR_WIDTH = 34

/** Unknown token counts must read as unknown — never as 0. */
function tok(value: number | null): string {
  return value === null ? '?' : formatTokens(value)
}

/** Files the agent wrote/edited/deleted, newest last, derived from the transcript. */
export function changedFiles(session: Session): Array<{ path: string; op: 'new' | 'edit' | 'del' }> {
  const seen = new Map<string, 'new' | 'edit' | 'del'>()
  for (const m of session.transcript) {
    for (const call of m.toolCalls ?? []) {
      if (call.name !== 'write_file' && call.name !== 'edit_file' && call.name !== 'delete_file' && call.name !== 'apply_patch') continue
      try {
        const path = (JSON.parse(call.arguments) as { path?: string }).path
        if (!path) continue
        const op = call.name === 'delete_file' ? 'del' : call.name === 'write_file' && !seen.has(path) ? 'new' : 'edit'
        seen.set(path, seen.get(path) === 'new' && op === 'edit' ? 'new' : op)
      } catch {
        /* unreadable arguments: skip */
      }
    }
  }
  return [...seen.entries()].map(([path, op]) => ({ path, op }))
}

function Section({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  return (
    <Box flexDirection="column" marginTop={1} flexShrink={0}>
      <Text color={theme.muted}>{title}</Text>
      {children}
    </Box>
  )
}

/**
 * Right-hand status panel. Every section can be switched off in /settings
 * (ui.sections); the defaults answer the questions people actually have while
 * an agent works: which model, how full is the context, what is left to
 * prove, which files changed, what did it cost.
 */
export function Sidebar({
  session,
  config,
  ctx,
  usedTokens,
  sections,
  skillNames,
  think,
  mcpReady = 0,
  agents = [],
  now = 0,
}: {
  session: Session
  config: VaraConfig
  ctx: ContextStatus
  usedTokens: number
  sections: SidebarSections
  skillNames: string[]
  think?: string
  mcpReady?: number
  /** Sub-agent swarms of this session (see tui/agents.ts); the latest is shown. */
  agents?: SwarmView[]
  now?: number
}): React.ReactElement {
  const inner = SIDEBAR_WIDTH - 4
  const ctxPercent = Math.min(100, Math.round((usedTokens / Math.max(1, ctx.requestBudgetTokens)) * 100))
  const budget = session.config.budget
  const windowSource = { configured: 'set by you', detected: 'known', fallback: 'a guess' }[ctx.source]
  const costPartial = session.usage.costPartial || session.usage.unpricedCalls > 0
  const requirements = session.activeRequirements ?? []
  const verified = new Set(session.completionClaim?.verifiedRequirements ?? [])
  const files = changedFiles(session)
  const intent = session.intent ?? session.config.kind
  return (
    <Box flexDirection="column" borderStyle="single" borderColor={theme.border} borderTop={false} borderBottom={false} borderRight={false} paddingLeft={2} width={SIDEBAR_WIDTH} flexShrink={0} overflow="hidden">
      <Text color={theme.soft} wrap="truncate-start">{session.config.cwd}</Text>

      {sections.session ? (
        <Section title="Session">
          <Text wrap="truncate-end">{modeLabel(session.config).replace(/^./, (x) => x.toUpperCase())}, {session.usage.turns} turn{session.usage.turns === 1 ? '' : 's'}</Text>
          <Text color={theme.soft} wrap="truncate-end">{session.config.model ?? config.provider.model}, {chatModel(config, session.config).provider}</Text>
          {think || mcpReady ? (
            <Text color={theme.muted} wrap="truncate-end">{[think ? (think === 'off' ? 'thinking off' : `thinks ${think}`) : '', mcpReady ? `${mcpReady} outside tools` : ''].filter(Boolean).join(', ')}</Text>
          ) : null}
        </Section>
      ) : null}

      {sections.context ? (
        <Section title="Conversation">
          <Text>
            {formatTokens(usedTokens)} of {formatTokens(ctx.requestBudgetTokens)} tokens
          </Text>
          {percentBar(ctxPercent, inner - 6)}
          <Text color={theme.muted} wrap="truncate-end">
            the model holds {formatTokens(ctx.windowTokens)}, {windowSource}
          </Text>
        </Section>
      ) : null}

      {sections.requirements && requirements.length ? (
        <Section title={`To prove, ${verified.size} of ${requirements.length} done`}>
          {requirements.slice(0, 5).map((r, i) => (
            <Text key={i} wrap="truncate-end">
              <Text color={verified.has(String(i + 1)) ? theme.ok : theme.muted}>{verified.has(String(i + 1)) ? glyph.ok : '○'} </Text>
              {truncate(pointText(r).replace(/\s+/g, ' '), inner - 2)}
            </Text>
          ))}
          {requirements.length > 5 ? <Text color={theme.muted}>… {requirements.length - 5} more</Text> : null}
        </Section>
      ) : null}

      {sections.agents && agents.length ? <AgentsSection view={agents[agents.length - 1]!} width={inner} now={now || Date.now()} /> : null}

      {sections.files && files.length ? (
        <Section title={`Changed files, ${files.length}`}>
          {files.slice(-6).map((f) => (
            <Text key={f.path} wrap="truncate-start">
              <Text color={f.op === 'del' ? theme.err : f.op === 'new' ? theme.ok : theme.warn}>{f.op === 'del' ? '−' : f.op === 'new' ? '+' : '~'} </Text>
              {f.path}
            </Text>
          ))}
        </Section>
      ) : null}

      {sections.cost ? (
        <Section title="Cost">
          <Text color={costPartial ? theme.warn : undefined}>
            {session.usage.costUsd === null
              ? session.usage.unpricedCalls > 0
                ? `unknown (${session.usage.unpricedCalls} unpriced)`
                : 'unknown'
              : `${formatUsd(session.usage.costUsd)}${costPartial ? '+' : ''}`}
          </Text>
          <Text color={theme.muted} wrap="truncate-end">
            {tok(session.usage.inputTokens)} in, {tok(session.usage.outputTokens)} out{session.usage.cachedInputTokens !== null ? `, ${formatTokens(session.usage.cachedInputTokens)} cached` : ''}
          </Text>
          {session.savings && (session.savings.compactedChars || session.savings.dedupedReads || session.savings.cheapCalls || session.savings.subagents) ? (
            <Text color={theme.ok} wrap="truncate-end">
              {formatTokens(Math.round(session.savings.compactedChars / 4))} tokens saved
            </Text>
          ) : null}
        </Section>
      ) : null}

      {sections.budget ? (
        <Section title="Before it pauses">
          <Text>
            {ofLimit(runUsage(session).turns, budget.maxTurns)} turns
          </Text>
          {percentBar(Math.max(runUsage(session).turns / limitOf(budget.maxTurns), runUsage(session).modelCalls / limitOf(budget.maxModelCalls)) * 100, inner - 6)}
          <Text color={theme.muted}>
            {session.usage.toolCalls} steps, {session.evidence.length} checks kept
          </Text>
        </Section>
      ) : null}

      {sections.skills && skillNames.length ? (
        <Section title={`Skills, ${skillNames.length}`}>
          <Text color={theme.muted} wrap="truncate-end">
            {skillNames.join(', ')}
          </Text>
        </Section>
      ) : null}
    </Box>
  )
}
