import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useStickToBottom, type LiveEvent } from '../hooks'
import { useT } from '../i18n'
import { shortMs, stepOf } from '../steps'
import { buildItems } from '../transcript'
import type { SessionView } from '../types'
import { CopyButton, Icon } from './ui'

const strip = (s: string): string => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')

/** One line of output with the colours people expect: ticks green, crosses red, the rest quiet. */
function Line({ s }: { s: string }) {
  if (/^\s*(✓|✔|√|PASS\b|ok \d)/.test(s)) return <div><span className="ok">{s}</span></div>
  if (/^\s*(✗|✘|×|FAIL\b|not ok|Error:|error\b)/.test(s)) return <div><span className="bad">{s}</span></div>
  return <div>{s || ' '}</div>
}

/** Every command VARA ran in this session, and what each one printed. */
export function TerminalTab({ view, owner, focus }: { view: SessionView; owner: boolean; focus?: { id: string; n: number } }) {
  const t = useT()
  const running = view.state === 'running'
  const runs = useMemo(() => buildItems(view).filter((i) => i.kind === 'tool' && i.name === 'shell').map((i) => ({ item: i as Extract<typeof i, { kind: 'tool' }>, step: stepOf(i as never, running) })), [view, running])
  const [picked, setPicked] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ state: string; command: string } | null>(null)
  useEffect(() => {
    if (focus) setPicked(focus.id)
  }, [focus?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!owner) return
    let live = true
    api<{ preview: { state: string; command: string } | null }>('GET', `/api/sessions/${encodeURIComponent(view.id)}/preview`).then((r) => live && setPreview(r.preview)).catch(() => {})
    return () => {
      live = false
    }
  }, [owner, view.id, view.updatedAt])
  const cur = runs.find((r) => r.item.id === picked) ?? runs.at(-1)
  const out = strip(cur?.item.output ?? '')
  const scroll = useStickToBottom<HTMLDivElement>(`${cur?.item.id}:${out.length}`)
  if (!cur) return <div className="nothing"><h2>{t('tm_none')}</h2><p className="t2">{t('tm_noneHelp')}</p></div>
  const lines = out.split('\n').slice(-3000)
  return (
    <div className="rev wide-tree">
      <nav className="tree" aria-label={t('tm_ran')}>
        <h2 className="sh">{t('tm_ran')}</h2>
        {runs.map(({ item, step }) => (
          <button key={item.id} className={`fl${item.id === cur.item.id ? ' on' : ''}`} onClick={() => setPicked(item.id)}>
            {step.state === 'running' ? <i className="dot st-run" /> : <span className={step.state === 'ok' ? 'ok' : 'bad'}><Icon name={step.state === 'ok' ? 'check' : 'x'} size={12} /></span>}
            <bdi dir="ltr" className="m clip">{step.subject}</bdi>
            <span className="sp" />
            {step.ms !== undefined ? <span className="t3 num small">{shortMs(step.ms)}</span> : null}
          </button>
        ))}
        {preview?.state === 'running' ? (
          <>
            <h2 className="sh">{t('tm_still')}</h2>
            <div className="fl"><i className="dot st-run" /><bdi dir="ltr" className="m clip">{preview.command}</bdi></div>
          </>
        ) : null}
      </nav>
      <div className="term" ref={scroll.ref} tabIndex={0} dir="ltr" role="log" aria-label={cur.step.subject}>
        <div className="term-head"><span className="t2">$ {cur.step.subject}</span><span className="sp" /><CopyButton text={out} /></div>
        {lines.map((l, i) => <Line key={i} s={l} />)}
        {cur.step.state === 'running' ? <div className="run">{t('st_working')}</div> : <div className="t3 term-end" dir="auto">{t(cur.step.state === 'ok' ? 'tm_ok' : 'tm_bad')}</div>}
      </div>
    </div>
  )
}

/** The raw event log, for finding out what happened when something looks wrong. */
export function LogTab({ events }: { events: LiveEvent[] }) {
  const t = useT()
  const scroll = useStickToBottom<HTMLDivElement>(events.length)
  const clock = (at: number): string => new Date(at).toLocaleTimeString('en-GB')
  return (
    <div className="term" ref={scroll.ref} tabIndex={0} role="log" aria-label={t('tab_log')}>
      <div className="term-head"><span className="t3" dir="auto">{t('dock_eventsNote')}</span><span className="sp" />{events.length ? <CopyButton text={events.map((e) => `${clock(e.at)} ${e.type} ${e.text}`).join('\n')} /> : null}</div>
      {events.length ? events.map((e, i) => <div key={i} dir="ltr"><span className="t3">{clock(e.at)}</span> <span className="t2">{e.type}</span> {e.text}</div>) : <p className="t3">{t('dock_eventsEmpty')}</p>}
    </div>
  )
}
