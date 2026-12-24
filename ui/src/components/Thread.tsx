import { useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { LangContext, useT, type Key } from '../i18n'
import { usePrefs } from '../prefs'
import { buildThread, readNames, shortMs, type Block, type Step, type StepKind } from '../steps'
import { countStatus, type SwarmRunModel } from '../swarm-model'
import { buildItems, toolSummary } from '../transcript'
import type { SessionView, Waiting } from '../types'
import { AttachedImage } from './Attached'
import { describe } from './ErrorNote'
import { dirOf } from '../md'
import { Markdown } from './Markdown'
import { withAgentTags } from './MyAgents'
import { QUIET_TOOLS, simpleFlag, toolWord } from './Simple'
import { useToast } from './toast'
import { Button, CopyButton, Icon } from './ui'

const ICON: Record<StepKind, string> = { read: 'eye', find: 'search', change: 'edit', add: 'edit', delete: 'trash', run: 'terminal', web: 'globe', page: 'globe', browser: 'globe', agents: 'branch', plan: 'list', ask: 'help', done: 'check', tool: 'link', outside: 'branch' }

/** `+5 −2`, always left to right. */
export function Count({ adds, dels }: { adds: number; dels: number }) {
  return (
    <bdi dir="ltr" className="count num">
      {adds || !dels ? <span className="ok">+{adds}</span> : null}
      {adds && dels ? ' ' : null}
      {dels ? <span className="bad">−{dels}</span> : null}
    </bdi>
  )
}

/** One node of the thread: the line that runs from the request to the proof passes through its mark. */
export function Node({ icon, tone, end, children, className }: { icon?: string; tone?: 'wait' | 'run' | 'ok' | 'bad'; end?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={`tr${end ? ' end' : ''}${className ? ` ${className}` : ''}`}>
      <span className={`nd${tone ? ` nd-${tone}` : ''}`}>{icon ? <Icon name={icon} size={14} /> : <i className="nd-dot" />}</span>
      <div className="tr-body">{children}</div>
    </div>
  )
}

/** A step in words: "Read 6 files", "Changed coupons.ts", "Ran npm test". */
function useStepWords(): (s: Step) => { words: string; subject: ReactNode } {
  const t = useT()
  const { lang } = useContext(LangContext)
  const { prefs } = usePrefs()
  return (s) => {
    const mono = (x: string): ReactNode => (prefs.toolDetails && x ? <bdi dir="ltr" className="m clip">{x}</bdi> : null)
    if (simpleFlag.on) return { words: toolWord(s.items[0]!.name, lang), subject: mono(s.kind === 'run' ? '' : s.subject) }
    switch (s.kind) {
      case 'read': {
        const names = readNames(s)
        const [a, b] = names
        const rest = names.length - 2
        if (s.items.length === 1) return { words: t(s.items[0]!.name === 'read_file' ? 'step_read1' : 'step_look'), subject: mono(names[0] ?? '') }
        return { words: t('step_read', { n: s.items.length }), subject: prefs.toolDetails ? <span className="t3 clip"><bdi dir="ltr">{a}{b ? `, ${b}` : ''}</bdi>{rest > 0 ? ` ${t('step_more', { n: rest })}` : ''}</span> : null }
      }
      case 'tool':
        return { words: t('step_tool'), subject: mono(s.subject) }
      case 'agents':
        return { words: t('ag_title'), subject: null }
      default:
        return { words: t(`step_${s.kind}` as Key), subject: mono(s.subject) }
    }
  }
}

function StepRow({ step, onOpen, selected }: { step: Step; onOpen?: () => void; selected?: boolean }) {
  const t = useT()
  const say = useStepWords()
  const [open, setOpen] = useState(false)
  const { words, subject } = say(step)
  const failed = step.state === 'failed'
  return (
    <Node icon={failed ? 'x' : ICON[step.kind]} {...(step.state === 'running' ? { tone: 'run' as const } : failed ? { tone: 'bad' as const } : {})} className={selected ? 'sel' : ''}>
      <button className="step" onClick={() => (onOpen ? onOpen() : setOpen((o) => !o))} {...(onOpen ? {} : { 'aria-expanded': open })}>
        <span className="step-words">{words}</span>
        {subject}
        {step.result ? <span className={/failed/.test(step.result) ? 'bad' : 't3'}>{t(/failed/.test(step.result) ? 'tr_failed' : 'tr_passed', { n: Number.parseInt(step.result, 10) })}</span> : null}
        <span className="sp" />
        {step.adds !== undefined ? <Count adds={step.adds} dels={step.dels ?? 0} /> : null}
        {step.state === 'running' ? <span className="run small">{t('st_working')}</span> : failed && !step.result ? <span className="bad small">{t('failed')}</span> : step.adds === undefined && step.ms !== undefined && step.ms >= 50 ? <span className="t3 num small">{shortMs(step.ms)}</span> : null}
      </button>
      {open ? (
        <div className="step-more">
          {step.items.map((i) => (
            <div key={i.id} dir="ltr">
              <div className="step-call m">{i.name} <span className="t3">{toolSummary({ name: i.name, arguments: i.args })}</span></div>
              {i.output !== undefined && i.output.trim() ? <pre>{i.output.length > 6000 ? `${i.output.slice(0, 6000)}\n… (${i.output.length - 6000} more characters)` : i.output}</pre> : null}
            </div>
          ))}
        </div>
      ) : null}
    </Node>
  )
}

/** What a folded run did, in words: "Read, changed 5 files, ran commands". */
function foldedWords(b: Extract<Block, { kind: 'folded' }>, t: (k: Key, v?: Record<string, string | number>) => string): string {
  const has = (k: StepKind): boolean => b.kinds.includes(k)
  const parts = [has('read') || has('find') ? t('fold_read') : '', b.files ? t('fold_files', { n: b.files }) : '', has('run') ? t('fold_run') : '', has('web') || has('page') ? t('fold_web') : '', has('browser') ? t('fold_browser') : '', has('agents') ? t('fold_agents') : ''].filter(Boolean)
  return parts.join(t('comma'))
}

export interface ThreadActions {
  /** Show a file's change in the Changes tab. */
  onChange?: (path: string) => void
  /** Show a command's output in the Terminal tab. */
  onCommand?: (id: string) => void
  onAgents: () => void
  /** Stop waiting: the work is kept and goes on with the next message. */
  onPause?: () => void
}

/** Copy and share, small and quiet under a message. Sharing shows only where the system can do it. */
function MessageTools({ text }: { text: string }) {
  const t = useT()
  const can = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  return (
    <div className="say-tools">
      <CopyButton text={text} />
      {can ? <Button small kind="ghost" icon="share" title={t('shareText')} onClick={() => void navigator.share({ text }).catch(() => {})}>{t('shareText')}</Button> : null}
    </div>
  )
}

const HOLD_MS = 550
/** Holding a message copies it. Moving, selecting words or pressing something inside it is not holding. */
function useHoldToCopy(text: string): { onPointerDown: (e: PointerEvent) => void; onPointerMove: (e: PointerEvent) => void; onPointerUp: () => void; onPointerCancel: () => void; onPointerLeave: () => void } {
  const t = useT()
  const toast = useToast()
  const held = useRef<{ id: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
  const drop = (): void => {
    if (held.current) clearTimeout(held.current.id)
    held.current = null
  }
  return {
    onPointerDown: (e) => {
      drop()
      if (e.button !== 0 || (e.target as Element).closest('a, button, input, summary, pre')) return
      const id = setTimeout(() => {
        held.current = null
        if (String(window.getSelection() ?? '')) return
        void navigator.clipboard?.writeText(text).then(() => toast(t('copied'))).catch(() => {})
      }, HOLD_MS)
      held.current = { id, x: e.clientX, y: e.clientY }
    },
    onPointerMove: (e) => {
      if (held.current && Math.hypot(e.clientX - held.current.x, e.clientY - held.current.y) > 6) drop()
    },
    onPointerUp: drop,
    onPointerCancel: drop,
    onPointerLeave: drop,
  }
}

function Held({ text, className, dir, children }: { text: string; className?: string; dir?: string; children: ReactNode }) {
  return <div className={className} dir={dir} {...useHoldToCopy(text)}>{children}</div>
}

/**
 * The run is quiet: which model was asked, for how long, and what happens if it stays quiet. After a few seconds only,
 * so a quick answer does not flicker; a request that goes out again says why at once.
 */
function WaitLine({ w, provider, onStop }: { w: Waiting; provider?: string; onStop?: () => void }) {
  const t = useT()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const s = Math.max(0, Math.floor((now - Date.parse(w.since)) / 1000))
  const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const who = provider ?? t('provider')
  if (w.phase === 'asking' && s < 4) return <span className="t3 working">{t('working')}</span>
  const left = Math.max(0, Math.ceil((w.inMs ?? 0) / 1000) - s)
  return (
    <div className="waitline" role="status">
      <span className="working">{w.phase === 'again' ? describe({ code: w.code ?? 'unknown' }, t, who).title : t('wt_asking', { p: who })}</span>
      <bdi dir="ltr" className="m t3">{w.model}</bdi>
      {w.phase === 'again'
        ? <span className="t3">{t(left ? 'wt_again' : 'wt_againNow', { s: left, n: w.attempt ?? 1, of: w.of ?? 1 })}</span>
        : <bdi className="t3 num" dir="ltr">{clock}</bdi>}
      {onStop && s >= 4 ? <button className="link" onClick={onStop}>{t('wt_stop')}</button> : null}
      {w.phase === 'asking' && s >= 30 ? <p className="t3 small">{t('wt_long')}</p> : null}
    </div>
  )
}

/**
 * The model has begun, and nothing new is on the page: it thinks, or writes a long step that shows when it is whole. How
 * long that has lasted is counted from the last thing that changed (`mark`), so it never looks as if everything stopped.
 */
function QuietLine({ mark, onStop }: { mark: string; onStop?: () => void }) {
  const t = useT()
  const [from, setFrom] = useState({ mark, at: Date.now() })
  if (from.mark !== mark) setFrom({ mark, at: Date.now() })
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const s = Math.max(0, Math.floor((now - from.at) / 1000))
  if (s < 5) return <span className="t3 working">{t('working')}</span>
  return (
    <div className="waitline" role="status">
      <span className="working">{t('wt_writing')}</span>
      <bdi className="t3 num" dir="ltr">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</bdi>
      {onStop && s >= 15 ? <button className="link" onClick={onStop}>{t('wt_stop')}</button> : null}
    </div>
  )
}

export function Thread({ view, stream, thinking, waiting, provider, activeTool, swarm, actions, isOwner, beside, tail }: {
  view: SessionView
  stream: string
  thinking: string
  waiting?: Waiting | null
  /** The provider in use, by its name. */
  provider?: string
  activeTool: string | null
  swarm: SwarmRunModel[]
  actions: ThreadActions
  isOwner: boolean
  /** What goes on at the same time and can be watched: VARA's browser. */
  beside?: ReactNode
  /** What waits for the person: an approval, a question, a problem. It ends the thread. */
  tail?: ReactNode
}) {
  const t = useT()
  const { prefs } = usePrefs()
  const [unfolded, setUnfolded] = useState<Record<number, boolean>>({})
  // While an approval waits, the call it is about has not failed: it has not run yet, and the card stands for it.
  const asking = view.state === 'waiting_user' && view.pendingApprovals.length > 0
  const running = view.state === 'running'
  const items = buildItems(view).filter((i) => !(simpleFlag.on && i.kind === 'tool' && QUIET_TOOLS.has(i.name) && i.name !== 'complete'))
  const blocks = buildThread(items, running || asking)
  const done = view.state === 'completed'
  // A question that still waits is the card below; saying "Asked you" above it adds nothing.
  const end = blocks.at(-1)
  if (view.state === 'waiting_user' && end?.kind === 'step' && (end.step.kind === 'ask' || (asking && end.step.state === 'running'))) blocks.pop()

  const draw = (b: Block, key: string, last: boolean): ReactNode => {
    if (b.kind === 'user')
      return (
        <div className="you" key={key}>
          {b.item.author ? <div className="t3 small">{b.item.author}</div> : null}
          <Held text={b.item.text} dir={dirOf(b.item.text)} className="you-text">{withAgentTags(b.item.text, view.agents)}</Held>
          {b.item.images?.length || b.item.files?.length ? (
            <div className="attached">
              {b.item.images?.map((im) => <AttachedImage key={im.id} sessionId={view.id} file={im.id} name={im.name} />)}
              {b.item.files?.map((f) => <span className="chip" key={f}><Icon name="file" size={12} /> {f}</span>)}
            </div>
          ) : null}
          <MessageTools text={b.item.text} />
        </div>
      )
    if (b.kind === 'say')
      return (
        <Node key={key} className="say" end={last} {...(last && done && view.proof && view.proof.total > 0 && view.proof.proven === view.proof.total ? { icon: 'check', tone: 'ok' as const } : {})}>
          <Held text={b.item.text}><Markdown text={b.item.text} /></Held>
          <MessageTools text={b.item.text} />
        </Node>
      )
    if (b.kind === 'folded') {
      const n = Number(key)
      if (unfolded[n]) return b.steps.map((x, i) => draw(x, `${key}.${i}`, false))
      return (
        <Node key={key} icon="list">
          <button className="step" onClick={() => setUnfolded((u) => ({ ...u, [n]: true }))} aria-expanded={false}>
            <span className="step-words">{t('fold_steps', { n: b.count })}</span>
            <span className="t3 clip">{foldedWords(b, t)}</span>
            <span className="sp" />
            {b.ms !== undefined ? <span className="t3 num small">{shortMs(b.ms)}</span> : null}
          </button>
        </Node>
      )
    }
    const s = b.step
    const first = s.items[0]!
    if (s.kind === 'agents') {
      const run = swarm.find((r) => r.key === first.id)
      if (run) return <AgentsStep key={key} run={run} onOpen={actions.onAgents} />
    }
    const path = ((): string => {
      try {
        return String((JSON.parse(first.args) as { path?: unknown }).path ?? '')
      } catch {
        return ''
      }
    })()
    const open = simpleFlag.on || s.state === 'failed' ? undefined : (s.kind === 'change' || s.kind === 'add' || s.kind === 'delete') && path && actions.onChange ? () => actions.onChange!(path) : s.kind === 'run' && first.name === 'shell' && actions.onCommand ? () => actions.onCommand!(first.id) : undefined
    return <StepRow key={key} step={s} {...(open ? { onOpen: open } : {})} />
  }

  const pendingRuns = swarm.filter((r) => r.live && !items.some((i) => i.kind === 'tool' && i.id === r.key))
  const problem = view.stateReason && ['paused', 'failed', 'interrupted'].includes(view.state) ? view.stateReason : null
  const ended = !running && !tail && !problem
  return (
    <div className="thread" role="log" aria-live="off">
      {blocks.map((b, i) => draw(b, String(i), ended && i === blocks.length - 1))}
      {pendingRuns.map((r) => <AgentsStep key={r.key} run={r} onOpen={actions.onAgents} />)}
      {beside}
      {isOwner && prefs.showThinking && thinking && running ? (
        <Node tone="run">
          <details className="thinking"><summary>{t('thinking')}</summary><p dir="auto">{thinking}</p></details>
        </Node>
      ) : null}
      {stream ? (
        <Node className="say" end><Markdown text={stream} /></Node>
      ) : running && !activeTool && !pendingRuns.length ? (
        <Node tone="run" end>{waiting ? <WaitLine w={waiting} {...(provider ? { provider } : {})} {...(view.can.pause && actions.onPause ? { onStop: actions.onPause } : {})} /> : <QuietLine mark={`${view.id} ${items.length} ${thinking.length}`} {...(view.can.pause && actions.onPause ? { onStop: actions.onPause } : {})} />}</Node>
      ) : null}
      {problem && !tail ? (
        <Node icon="alert" tone={view.state === 'paused' ? 'wait' : 'bad'} end>
          <div className="gate">
            <h3>{t(`st_${view.state}` as Key)}</h3>
            <p className="t2" dir="auto">{problem}</p>
          </div>
        </Node>
      ) : null}
      {tail}
    </div>
  )
}

/** A delegate call, drawn as what it is: a small team, with live status per agent. */
function AgentsStep({ run, onOpen }: { run: SwarmRunModel; onOpen: () => void }) {
  const t = useT()
  const c = countStatus(run)
  return (
    <Node icon="branch" {...(run.live ? { tone: 'run' as const } : {})}>
      <button className="step" onClick={onOpen}>
        <span className="step-words">{t(run.live ? 'ag_stepLive' : 'ag_stepDone', { n: run.agents.length })}</span>
        <span className="t3 clip">{run.agents.map((a) => a.title).join(t('comma'))}</span>
        <span className="sp" />
        <span className={`num small ${run.live ? 'run' : c.failed ? 'bad' : 't3'}`}>{c.done + c.failed + c.skipped}/{run.agents.length}</span>
      </button>
      {run.rejected ? <p className="bad" role="alert">{t('ag_rejected')}: {run.rejected}</p> : null}
    </Node>
  )
}
