import { isAbsolute, relative, resolve } from 'node:path'
import { personWords } from '../core/follow-up.js'
import type { ApprovalRequest, EngineEvent, TranscriptMessage } from '../core/types.js'
import { scrubAll } from '../security/redact.js'
import { ATTACH_MARK } from '../tui/mentions.js'
import { openShelf } from '../tools/shelf.js'
import { factLines } from '../embed/approvals.js'
import type { Lang } from '../embed/words.js'

/** What VARA's engine says, as the `session/update` variants of the Agent Client Protocol (version 1). */
export type Update = { sessionUpdate: string } & Record<string, unknown>
type ToolKind = 'read' | 'edit' | 'delete' | 'move' | 'search' | 'execute' | 'think' | 'fetch' | 'switch_mode' | 'other'

const KINDS: Record<string, ToolKind> = {
  read_file: 'read', list_dir: 'read', git_status: 'read', git_diff: 'read', git_log: 'read', repo_map: 'read', read_symbol: 'read', tool_output: 'read', vara_system: 'read',
  write_file: 'edit', edit_file: 'edit', apply_patch: 'edit', delete_file: 'delete',
  glob: 'search', grep: 'search', session_search: 'search', find_tool: 'search', web_search: 'search',
  shell: 'execute', process: 'execute', preview: 'execute', git_commit: 'execute', gh: 'execute',
  web_fetch: 'fetch', browser: 'fetch',
  delegate: 'think', complete: 'think', escalate: 'think', skill: 'think',
}
export const kindOfTool = (name: string): ToolKind => KINDS[name] ?? 'other'

const NAMES: Record<string, string> = { write_file: 'Write', edit_file: 'Edit', delete_file: 'Delete', read_file: 'Read', list_dir: 'List', glob: 'Find files', grep: 'Search for', web_search: 'Search the web for', web_fetch: 'Open', delegate: 'Work with helpers', complete: 'Check the work and finish', git_commit: 'Commit' }

/** Shown as what they are, not as a tool call: the plan, and a question to the person. */
const OWN_SHAPE: ReadonlySet<string> = new Set(['todo', 'ask_user'])

const parse = (args: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(args || '{}') as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
const text = (t: string): { type: 'content'; content: { type: 'text'; text: string } } => ({ type: 'content', content: { type: 'text', text: t } })
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
/** A fence longer than any in the text, so that a command cannot close it and write below it. */
export function fenced(body: string, info = ''): string {
  const longest = Math.max(2, ...[...body.matchAll(/`+/g)].map((m) => m[0].length))
  const f = '`'.repeat(longest + 1)
  return `${f}${info}\n${body}\n${f}`
}
const OUTPUT_CHARS = 20_000

interface Shown { id: string; name: string; args: Record<string, unknown>; diff: unknown[] }

export class Updates {
  private readonly calls = new Map<string, Shown>()
  private n = 0
  private message = 0
  /** The call that runs now: an approval belongs to it. */
  current: Shown | null = null
  /** Something was said in this turn already. */
  spoken = false
  private spokenIn = -1

  constructor(
    private readonly cwd: () => string,
    private readonly client: { plan: boolean; notices: boolean },
  ) {}

  private path(p: string): string {
    return isAbsolute(p) ? p : resolve(this.cwd(), p)
  }

  /** VARA's own words, as a message of their own. The empty line is for clients that put all messages in one. */
  say(t: string): Update {
    const apart = this.spoken ? '\n\n' : ''
    this.spoken = true
    return { sessionUpdate: 'agent_message_chunk', messageId: `vara-${++this.message}`, content: { type: 'text', text: `${apart}${t}` } }
  }

  notice(severity: 'info' | 'warning' | 'error', title: string, description?: string): Update[] {
    return this.client.notices ? [{ sessionUpdate: 'notice', severity, title, ...(description ? { description } : {}) }] : []
  }

  plan(items: Array<{ text: string; status: string }>): Update {
    const entries = items.map((i) => ({ content: scrubAll(i.text), priority: 'medium', status: i.status === 'done' ? 'completed' : i.status }))
    return this.client.plan ? { sessionUpdate: 'plan_update', plan: { type: 'items', planId: 'vara', entries } } : { sessionUpdate: 'plan', entries }
  }

  /** A tool call as it starts. */
  private start(id: string, name: string, args: string): Update[] {
    const a = parse(args)
    if (OWN_SHAPE.has(name)) {
      this.calls.set(id, { id, name, args: a, diff: [] })
      if (name !== 'todo') return []
      const items = Array.isArray(a['items']) ? (a['items'] as Array<{ text: string; status: string }>).filter((i) => typeof i?.text === 'string') : []
      return items.length ? [this.plan(items)] : []
    }
    // A model may use an id twice in one conversation; here each call has its own.
    const call: Shown = { id: `call-${++this.n}`, name, args: a, diff: [] }
    this.calls.set(id, call)
    this.current = call
    const path = str(a['path'])
    if (path && name === 'edit_file') call.diff = [{ type: 'diff', path: this.path(path), oldText: str(a['oldString']), newText: str(a['newString']) }]
    else if (path && name === 'write_file') call.diff = [{ type: 'diff', path: this.path(path), oldText: null, newText: str(a['content']) }]
    return [
      {
        sessionUpdate: 'tool_call',
        toolCallId: call.id,
        title: this.title(name, a),
        name,
        kind: kindOfTool(name),
        status: 'in_progress',
        ...(call.diff.length ? { content: call.diff } : {}),
        ...(path && kindOfTool(name) !== 'other' ? { locations: [{ path: this.path(path), ...(typeof a['offset'] === 'number' ? { line: a['offset'] } : {}) }] } : {}),
        rawInput: a,
      },
    ]
  }

  private title(name: string, a: Record<string, unknown>): string {
    if (name === 'shell') return `\`${str(a['command']).replace(/\s+/g, ' ').replace(/`/g, "'").slice(0, 200)}\``
    const what = str(a['path']) || str(a['pattern']) || str(a['query']) || str(a['url']) || str(a['command']) || str(a['message'])
    return `${NAMES[name] ?? name.replace(/^mcp__client_/, '').replace(/^mcp__/, '').replace(/_+/g, ' ')}${what ? ` ${what.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`
  }

  private end(id: string, name: string, ok: boolean, output: string): Update[] {
    const before: Update[] = []
    // Refused before it began: the engine reports only the end of it.
    if (!this.calls.has(id)) before.push(...this.start(id, name, '{}'))
    const call = this.calls.get(id)!
    this.calls.delete(id)
    if (this.current === call) this.current = null
    if (OWN_SHAPE.has(name)) return before
    const out = output.length > OUTPUT_CHARS ? `${output.slice(0, OUTPUT_CHARS)}\n…` : output
    return [...before, { sessionUpdate: 'tool_call_update', toolCallId: call.id, status: ok ? 'completed' : 'failed', content: [...(ok ? call.diff : []), ...(out && !(ok && call.diff.length) ? [text(fenced(out))] : [])] }]
  }

  from(e: EngineEvent): Update[] {
    switch (e.type) {
      case 'text': {
        if (!e.delta) return []
        const apart = this.spoken && this.message !== this.spokenIn ? '\n\n' : ''
        this.spoken = true
        this.spokenIn = this.message
        return [{ sessionUpdate: 'agent_message_chunk', messageId: `m-${this.message}`, content: { type: 'text', text: apart + e.delta } }]
      }
      case 'thinking':
        return e.text ? [{ sessionUpdate: 'agent_thought_chunk', messageId: `t-${this.message}`, content: { type: 'text', text: e.text } }] : []
      case 'turn':
        this.message++
        return []
      case 'tool_start':
        return this.start(e.id, e.name, e.args)
      case 'tool_end':
        return this.end(e.id, e.name, e.ok, scrubAll(e.output))
      case 'subagent': {
        const call = this.current
        if (!call) return []
        return [{ sessionUpdate: 'tool_call_update', toolCallId: call.id, content: [text(`${e.title}: ${e.status}${e.detail ? ` (${scrubAll(e.detail)})` : ''}`)] }]
      }
      case 'evidence': {
        // The checks VARA runs itself at the end are no tool calls of the model, and a person wants to see them.
        const r = e.record
        if (r.kind !== 'verification' || !r.command) return []
        return [{ sessionUpdate: 'tool_call', toolCallId: `call-${++this.n}`, title: `VARA checks: \`${r.command.replace(/`/g, "'").slice(0, 200)}\``, kind: 'execute', status: r.ok ? 'completed' : 'failed', ...(r.output ? { content: [text(fenced(r.output))] } : {}) }]
      }
      case 'model_wait':
        return e.phase === 'again' ? this.notice('warning', 'The model did not answer; asking again', e.reason) : []
      case 'compacted':
        return this.notice('info', 'The older part of the conversation was shortened')
      case 'budget_warning':
      case 'usage_limit':
        return this.notice('warning', e.message)
      case 'completed':
        this.message++
        return e.summary ? [this.say(scrubAll(e.summary))] : []
      case 'question':
        return [this.say(scrubAll(e.question.text))]
      default:
        return []
    }
  }

  /** What a permission request shows: the exact text of what would run, then VARA's facts. */
  permission(r: ApprovalRequest, lang: Lang): Record<string, unknown> {
    const call = this.current
    const path = r.kind === 'files' ? r.rule.pattern : ''
    return {
      toolCallId: call?.id ?? `ask-${r.id}`,
      title: r.title,
      kind: r.kind === 'files' ? (call ? kindOfTool(call.name) : 'edit') : 'execute',
      status: 'pending',
      content: [...(call?.diff.length ? call.diff : [text(fenced(r.detail))]), text(factLines(r, lang).join('\n\n'))],
      ...(path ? { locations: [{ path: this.path(path) }] } : {}),
      rawInput: call?.args ?? { detail: r.detail },
    }
  }

  /** A stored conversation, from its first word. */
  replay(transcript: TranscriptMessage[]): Update[] {
    const out: Update[] = []
    for (const m of transcript) {
      if (m.role === 'user') {
        const words = personWords(m.content)
        if (words === null) continue
        this.message++
        out.push({ sessionUpdate: 'user_message_chunk', messageId: `u-${this.message}`, content: { type: 'text', text: scrubAll(words.split(ATTACH_MARK)[0]!) } })
      } else if (m.role === 'assistant') {
        this.message++
        if (m.content.trim() && m.content !== '(no output)') out.push({ sessionUpdate: 'agent_message_chunk', messageId: `m-${this.message}`, content: { type: 'text', text: scrubAll(m.content) } })
        for (const c of (m.toolCalls ?? []).map(openShelf)) out.push(...this.start(c.id, c.name, scrubAll(c.arguments)))
      } else if (m.role === 'tool' && m.toolCallId) out.push(...this.end(m.toolCallId, m.toolName ?? 'tool', m.content.startsWith('[OK]'), scrubAll(m.content.replace(/^\[(?:OK|FAIL)\]\s*/, ''))))
    }
    // A call whose answer was never stored did not finish.
    for (const [id, c] of this.calls) if (!OWN_SHAPE.has(c.name)) out.push({ sessionUpdate: 'tool_call_update', toolCallId: c.id, status: 'failed' }), this.calls.delete(id)
    this.current = null
    return out
  }
}

/** A file a client linked, as VARA names it: from the session's folder when it is in it. */
export function linkedPath(uri: string, cwd: string): string {
  try {
    const u = new URL(uri)
    if (u.protocol !== 'file:') return uri
    const p = decodeURIComponent(u.pathname).replace(/^\/([A-Za-z]:)/, '$1')
    const rel = relative(cwd, p)
    return (rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : p) + (/^#L?\d/.test(u.hash) ? `:${u.hash.replace(/^#L?/, '')}` : '')
  } catch {
    return uri
  }
}
