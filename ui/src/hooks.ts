import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, streamEvents } from './api'
import { EMPTY_TEXT, liveWords, withBreak, withSnapshot, withText, type LiveText } from './live-text'
import { EMPTY_SWARM, reduceSwarm, type SwarmRunModel, type SwarmState } from './swarm-model'
import type { BrowserNow, HostEvent, Me, SessionSummary, SessionView, Waiting } from './types'

export function useMe(authed: boolean): { me: Me | null; error: unknown; reload: () => void } {
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!authed) {
      setMe(null)
      return
    }
    let live = true
    api<Me>('GET', '/api/me')
      .then((m) => live && (setMe(m), setError(null)))
      .catch((e: unknown) => {
        if (!live) return
        setError(e)
        // The host is starting again, or the network is away: this page comes back by itself.
        if (e instanceof ApiError && e.code === 'offline') setTimeout(() => live && setTick((t) => t + 1), 3000)
      })
    return () => {
      live = false
    }
  }, [authed, tick])
  return { me, error, reload: () => setTick((t) => t + 1) }
}

/**
 * Run `fn` every `ms` while the page is shown; stop while it is hidden (a sleeping phone tab
 * hammering the host through a tunnel helps nobody), and run it at once when the page is shown
 * again or the network comes back.
 */
export function usePolling(fn: () => void, ms: number, enabled = true): void {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (!enabled) return
    const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden'
    ref.current()
    const id = setInterval(() => {
      if (!hidden()) ref.current()
    }, ms)
    const wake = (): void => {
      if (!hidden()) ref.current()
    }
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearInterval(id)
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [ms, enabled])
}

/** The session list, refreshed every few seconds while shown, and on demand. */
export function useSessions(enabled: boolean, all = false, workspace: string | null = null): { sessions: SessionSummary[]; reload: () => void; loaded: boolean } {
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const reload = useCallback(() => {
    // A workspace shows its chats from every folder.
    const path = workspace ? `/api/sessions?workspace=${encodeURIComponent(workspace)}` : all ? '/api/sessions?all=1' : '/api/sessions'
    api<SessionSummary[]>('GET', path)
      .then((s) => {
        setSessions(s)
        setLoaded(true)
      })
      .catch(() => {})
  }, [all, workspace])
  usePolling(reload, 4000, enabled)
  return { sessions, reload, loaded }
}

export interface LiveSession {
  view: SessionView | null
  /** Text the model is writing right now (not yet in the saved transcript). */
  stream: string
  /** The model's private reasoning stream (owner only; the host never sends it to guests). */
  thinking: string
  /** What the run waits for while nothing else is said. */
  waiting: Waiting | null
  activeTool: string | null
  /** Sub-agent runs seen live since this page opened (the saved transcript supplies the rest). */
  swarm: SwarmRunModel[]
  /** The last events as they arrived, newest last (for the Events log). */
  events: LiveEvent[]
  connected: boolean
  /** The chat's browser, when it changed since this page opened. */
  browser: BrowserNow | null
  error: ApiError | null
  reload: () => void
}

export interface LiveEvent {
  at: number
  type: string
  text: string
}

const EVENT_LOG = 300

/** One short line per event for the log; the model's text and reasoning streams are left out (they would flood it). */
export function eventLine(e: HostEvent): string {
  const s = (k: string): string => (typeof e[k] === 'string' ? (e[k] as string) : '')
  switch (e.type) {
    case 'tool_start':
      return `${s('name')} ${s('args').slice(0, 140)}`
    case 'tool_end':
      return `${s('name')} ${e['ok'] === false ? 'failed' : 'ok'}`
    case 'subagent':
      return `${s('id')} ${s('status')}${s('detail') ? ` ${s('detail')}` : ''}`
    case 'state':
      return `${s('state')}${s('reason') ? ` ${s('reason')}` : ''}`
    case 'intent':
      return `${s('intent')} ${s('reason')}`.trim()
    case 'verification':
      return `${e['ok'] === false ? 'not verified' : 'verified'} ${s('detail').slice(0, 140)}`
    case 'error':
      return s('message') || s('error') || 'error'
    case 'reopened':
      return `reopened after ${s('from')}: a new run (${s('limits')})`
    default:
      return Object.entries(e).filter(([k]) => k !== 'type' && k !== 'at').map(([k, v]) => `${k}=${typeof v === 'string' ? v.slice(0, 60) : JSON.stringify(v)?.slice(0, 60)}`).join(' ')
  }
}

/** Events that mean the saved transcript changed: refetch it (debounced). */
const REFRESH_ON = new Set(['resync', 'state', 'tool_start', 'tool_end', 'intent', 'completed', 'session_summary', 'message', 'followup_applied', 'subagent', 'swarm_report', 'error', 'verification', 'waiting', 'budget_warning', 'usage_limit', 'route', 'budget_exhausted', 'approval_request', 'approval_resolved', 'reopened', 'outside_read', 'project_untrusted', 'model_changed'])

/** How far back the event log and the running agents are read when a session is opened. */
const LOOK_BACK = 400

/**
 * One session, kept fresh: a snapshot from the host, plus every event after it. The snapshot says which event it
 * holds last (live-text.ts), so what the model is writing is complete from the first moment and never doubled.
 */
export function useLiveSession(id: string | null): LiveSession {
  const [view, setView] = useState<SessionView | null>(null)
  const [text, setText] = useState<LiveText>(EMPTY_TEXT)
  const [thinking, setThinking] = useState('')
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [activeTool, setActiveTool] = useState<string | null>(null)
  const [swarm, setSwarm] = useState<SwarmState>(EMPTY_SWARM)
  const [events, setEvents] = useState<LiveEvent[]>([])
  const [connected, setConnected] = useState(false)
  const [browser, setBrowser] = useState<BrowserNow | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const idRef = useRef(id)
  idRef.current = id

  const load = useCallback(async (): Promise<SessionView | null> => {
    const current = idRef.current
    if (!current) return null
    try {
      const v = await api<SessionView>('GET', `/api/sessions/${encodeURIComponent(current)}`)
      if (idRef.current !== current) return null
      setError(null)
      const at = v.seq ?? 0
      // An answer that was overtaken by a newer one: what is on screen is fresher.
      if (at < seq.current) return v
      seq.current = at
      setView(v)
      setWaiting((w) => (v.state !== 'running' ? null : (w ?? v.waiting ?? null)))
      setText((s) => withSnapshot(s, at, v.draft) ?? s)
      return v
    } catch (e) {
      if (idRef.current === current) setError(e as ApiError)
      return null
    }
  }, [])

  const schedule = useCallback(() => {
    if (timer.current) return
    timer.current = setTimeout(() => {
      timer.current = null
      void load()
    }, 140)
  }, [load])

  useEffect(() => {
    setView(null)
    setText(EMPTY_TEXT)
    setThinking('')
    setWaiting(null)
    setActiveTool(null)
    setSwarm(EMPTY_SWARM)
    setEvents([])
    setBrowser(null)
    setError(null)
    seq.current = 0
    if (!id) return
    let stop: (() => void) | null = null
    let over = false
    const onEvent = (e: HostEvent): void => {
      const n = typeof e['seq'] === 'number' ? (e['seq'] as number) : 0
      if (e.type === 'model_wait') {
        // Counted from here: the host's clock may differ from this one.
        setWaiting({ ...(e as unknown as Waiting), since: new Date().toISOString() })
        return
      }
      if (e.type === 'browser') {
        // Kept out of the event list: an address can hold what the person searched for.
        setBrowser({ open: e['open'] === true, holder: e['holder'] === 'person' ? 'person' : 'agent', url: String(e['url'] ?? ''), title: String(e['title'] ?? ''), ...(typeof e['ask'] === 'string' && e['ask'] ? { ask: e['ask'] } : {}) })
        return
      }
      if (e.type === 'text' || e.type === 'thinking' || e.type === 'tool_start' || e.type === 'state') setWaiting(null)
      if (e.type === 'text') {
        setText((s) => withText(s, n, String(e['delta'] ?? '')))
        return
      }
      if (e.type === 'thinking') {
        setThinking((t) => (t + String(e['text'] ?? '')).slice(-4000))
        return
      }
      // Timestamps come from the host, so a replayed stream (after a reload) keeps the real timeline.
      const stamp = typeof e.at === 'string' && Number.isFinite(Date.parse(e.at)) ? Date.parse(e.at) : Date.now()
      if (e.type !== 'turn') setEvents((list) => [...list, { at: stamp, type: e.type, text: eventLine(e) }].slice(-EVENT_LOG))
      if (e.type === 'tool_start') setActiveTool(String(e['name'] ?? ''))
      if (e.type === 'tool_end') setActiveTool(null)
      if (e.type === 'tool_start' || e.type === 'tool_end' || e.type === 'subagent' || e.type === 'swarm_report' || e.type === 'state') setSwarm((st) => reduceSwarm(st, e, stamp))
      if (e.type === 'revoked') setError(new ApiError(401, 'revoked', 'signed_out'))
      // The host started its numbering again (another host, a restored folder): take what it says from here.
      if (e.type === 'resync') {
        seq.current = 0
        setText(EMPTY_TEXT)
      }
      if (n && n <= seq.current) return // the snapshot on screen already holds it
      if (e.type === 'turn' || e.type === 'tool_start') {
        setThinking('')
        setText((s) => withBreak(s, n))
      }
      if (REFRESH_ON.has(e.type)) schedule()
    }
    const open = async (wait = 600): Promise<void> => {
      const v = await load()
      if (over) return
      if (!v) {
        // No answer at all (the network, a restart): keep trying. A refusal is final and is on the screen.
        setTimeout(() => !over && idRef.current === id && seq.current === 0 && void open(Math.min(wait * 2, 15_000)), wait)
        return
      }
      const onStatus = (up: boolean, reconnected?: boolean): void => {
        setConnected(up)
        // Back after a drop: the stream resumes where it was; the snapshot settles the rest.
        if (up && reconnected) schedule()
      }
      stop = streamEvents(id, { onEvent, onStatus }, { after: Math.max(0, (v.seq ?? 0) - LOOK_BACK) })
    }
    void open()
    return () => {
      over = true
      stop?.()
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
  }, [id, load, schedule])

  return { view, stream: liveWords(text), thinking, waiting, activeTool, swarm: swarm.runs, events, connected, browser, error, reload: () => void load() }
}

/** Stick to the bottom while new content arrives, unless the reader scrolled up. */
export function useStickToBottom<T extends HTMLElement>(dep: unknown): { ref: React.RefObject<T>; atBottom: boolean; jump: () => void } {
  const ref = useRef<T>(null)
  const [atBottom, setAtBottom] = useState(true)
  const stick = useRef(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onScroll = (): void => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      stick.current = near
      setAtBottom(near)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => {
    const el = ref.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [dep])
  return {
    ref,
    atBottom,
    jump: () => {
      const el = ref.current
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    },
  }
}

/** A GET that can be reloaded and replaced by a fresh server answer (after a change the server returns the new state). */
export function useResource<T>(path: string | null): { data: T | null; error: string | null; loading: boolean; reload: () => void; set: (v: T) => void } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!!path)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    setLoading(true)
    api<T>('GET', path)
      .then((v) => live && (setData(v), setError(null)))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [path, tick])
  return { data, error, loading, reload: () => setTick((t) => t + 1), set: setData }
}
