import type { VaraConfig } from './config/config.js'
import { findModel } from './llm/registry.js'
import { makeSessionRunner } from './core/runner-factory.js'
import type { SessionRunner } from './core/runner.js'
import { saveSession } from './core/store.js'
import type { Session, SessionState } from './core/types.js'
import type { Provider } from './llm/provider.js'
import { formatUsd } from './llm/cost.js'
import type { McpHub } from './mcp/hub.js'
import { scrubAll } from './security/redact.js'

/**
 * Exit codes of `vara run`, `vara send` and `vara resume --headless`, so a script can tell
 * how a run ended. It used to exit 0 whatever happened.
 */
export const EXIT = {
  /** Completed (a task with its evidence), or the agent answered and waits for the next message. */
  done: 0,
  /** Failed, or the run ended in an unexpected state. */
  failed: 1,
  /** The agent is waiting for you: a question (`ask_user`) or an approval nobody was there to give. */
  needsYou: 3,
  /** Paused (by you, Ctrl-C, or a spent limit), stopped, or interrupted: resumable, not done. */
  stopped: 4,
} as const

export function exitCodeFor(state: SessionState): number {
  switch (state) {
    case 'completed':
    case 'ready':
      return EXIT.done
    case 'waiting_user':
      return EXIT.needsYou
    case 'paused':
    case 'stopped':
    case 'interrupted':
      return EXIT.stopped
    default:
      return EXIT.failed
  }
}

/** Run a session to its next stop without the interface, printing what happens. Returns the session as it ended. */
export async function driveHeadless(opts: {
  session: Session
  config: VaraConfig
  provider: Provider
  hub: McpHub
  /** A message for the agent (a follow-up for a saved session). */
  message?: string
  out: (text: string) => void
  err: (text: string) => void
  onRunner?: (runner: SessionRunner) => void
}): Promise<Session> {
  const { session, out } = opts
  const runner = makeSessionRunner({
    session,
    provider: () => opts.provider,
    config: () => opts.config,
    hub: opts.hub,
    onEvent: (event) => {
      if (event.type === 'text') out(event.delta)
      else if (event.type === 'tool_start') out(`\n[${session.usage.turns}] > ${event.name} ${scrubAll(event.args).slice(0, 140)}\n`)
      else if (event.type === 'tool_end') out(`${event.ok ? '  ok' : '  FAIL'}: ${scrubAll(event.output).split('\n')[0]}\n`)
      else if (event.type === 'state') out(`\n-- ${event.state}${event.reason ? `: ${event.reason}` : ''} --\n`)
      else if (event.type === 'completed') out(`\n== COMPLETED ==\n${event.summary}\n`)
      else if (event.type === 'budget_warning') out(`\n** ${event.message}\n`)
      else if (event.type === 'session_summary') {
        out(`\n== SESSION SUMMARY ==\n${event.summary}\n`)
        for (const r of event.requirements) out(`  ${r.verified ? '[x]' : '[ ]'} ${r.id}. ${r.text.slice(0, 160)}\n`)
        out(`  ${event.turns} turns, ${event.toolCalls} tool calls, ${Math.round(event.elapsedMs / 1000)}s\n`)
        out(
          event.costUsd === null || event.costUsd === undefined
            ? `  cost: unknown (${findModel(session.config.model ?? '')?.pricing ? 'the provider reported no usage' : `no price is known for ${session.config.model}; to set it: vara providers price ${session.config.model} <in> <out>`})\n`
            : `  cost: ${formatUsd(event.costUsd)}${event.costPartial ? ' (partial — some calls unpriced)' : ''}\n`,
        )
      } else if (event.type === 'error') opts.err(`\n!! ${event.message}\n`)
    },
  })
  opts.onRunner?.(runner)
  if (opts.message) runner.send(opts.message)
  await runner.start()
  await saveSession(session)
  return session
}
