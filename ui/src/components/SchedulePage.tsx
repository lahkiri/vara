import { useContext, useEffect, useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { LangContext, useT, type Key } from '../i18n'
import { dayName, readSpec, specWords, writeSpec, type When } from '../spec-words'
import { relativeTime, until } from '../transcript'
import type { JobRow, ScheduleView } from '../types'
import { Ask, Box, Page, Part, Row, Rows, Seg, Toggle } from './rows'
import { Picker } from './Picker'
import { useAct } from './toast'
import { Button, Dialog, Field, Menu, MenuItem, Switch } from './ui'
import { usd } from './CostPage'

const BASE = '/api/manage/schedule'

function Editor({ job, limits, onClose, onSaved }: { job: JobRow | null; limits: ScheduleView; onClose: () => void; onSaved: (s: ScheduleView) => void }) {
  const t = useT()
  const { lang } = useContext(LangContext)
  const { act, busy } = useAct()
  const [name, setName] = useState(job?.name ?? '')
  const [prompt, setPrompt] = useState(job?.prompt ?? '')
  const [mode, setMode] = useState<'plan' | 'build'>(job?.mode ?? 'plan')
  const [cwd, setCwd] = useState(job?.cwd ?? '')
  const day = job?.until ? new Date(Date.parse(job.until) - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : ''
  const [until, setUntil] = useState(day)
  const [when, setWhen] = useState<When>(job ? readSpec(job.spec) : { kind: 'day', at: '08:10', day: 1 })
  const kinds: When['kind'][] = ['day', 'weekdays', 'week', 'hours', 'other']
  const at = 'at' in when ? when.at : '08:10'
  const pick = (kind: When['kind']): void => setWhen(kind === 'hours' ? { kind, n: 2 } : kind === 'other' ? { kind, text: writeSpec(when) } : { kind, at, day: 'day' in when ? when.day : 1 })
  const save = (): void => {
    const body = { name: name.trim(), spec: writeSpec(when), prompt, mode, ...(until !== day ? { until } : {}), ...(cwd.trim() ? { cwd: cwd.trim() } : {}) }
    void act('save', () => (job ? api<ScheduleView>('PATCH', `${BASE}/jobs/${job.id}`, body) : api<ScheduleView>('POST', `${BASE}/jobs`, body)), t('saved')).then((r) => r && (onSaved(r), onClose()))
  }
  return (
    <Dialog title={job ? job.name : t('sc_new')} onClose={onClose} wide>
      <Field label={t('sc_name')}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} dir="auto" autoFocus placeholder={t('sc_namePh')} /></Field>
      <Field label={t('sc_what')} hint={t('sc_whatHelp')}><textarea rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={4000} dir="auto" /></Field>
      <Field label={t('sc_when')} hint={when.kind === 'other' ? t('sc_otherHelp') : t('sc_minimum', { n: limits.minIntervalMinutes })}>
        <span className="when">
          <Picker value={when.kind} options={kinds.map((k) => ({ value: k, label: t(`sc_k_${k}` as Key) }))} onChange={(v) => pick(v as When['kind'])} label={t('sc_when')} search={false} />
          {when.kind === 'week' ? <Picker value={String(when.day)} options={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: dayName(d, lang) }))} onChange={(v) => setWhen({ ...when, day: Number(v) })} label={t('sc_dayOf')} search={false} /> : null}
          {'at' in when ? <input type="time" value={when.at} onChange={(e) => e.target.value && setWhen({ ...when, at: e.target.value })} aria-label={t('sc_time')} /> : null}
          {when.kind === 'hours' ? <input type="number" min={1} max={168} value={when.n} onChange={(e) => setWhen({ kind: 'hours', n: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} aria-label={t('sc_k_hours')} /> : null}
          {when.kind === 'other' ? <input className="m" dir="ltr" value={when.text} onChange={(e) => setWhen({ kind: 'other', text: e.target.value })} aria-label={t('sc_k_other')} /> : null}
        </span>
      </Field>
      <Field label={t('sc_may')} hint={t(mode === 'plan' ? 'sc_planHelp' : 'sc_buildHelp')}>
        <Seg value={mode} label={t('sc_may')} options={[{ value: 'plan', label: t('sc_plan') }, { value: 'build', label: t('sc_build') }]} onChange={setMode} />
      </Field>
      <Field label={t('sc_until')} hint={t('sc_untilHelp')}><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
      <Field label={t('folder')} hint={t('sc_folderHelp')}><input className="m" dir="ltr" value={cwd} onChange={(e) => setCwd(e.target.value)} /></Field>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button kind="primary" disabled={!!busy || !name.trim() || !prompt.trim()} onClick={save}>{t('save')}</Button>
      </div>
    </Dialog>
  )
}

/** How the last run ended, in the same words as everywhere else. */
function LastRun({ j }: { j: JobRow }) {
  const t = useT()
  if (j.running) return <span className="state st-run"><i className="dot" />{t('st_working')}</span>
  if (j.over) return <span className="t3">{t('sc_over')}</span>
  if (!j.lastFinishedAt) return <span className="t3">{t('sc_neverRan')}</span>
  const p = j.lastProof
  const word = j.refused?.length ? <span className="wait">{t('sc_refused')}</span>
    : p?.total && p.proven === p.total ? <span className="ok">{t('st_proven', { n: p.proven, total: p.total })}</span>
    : p?.proven ? <span className="t2">{t('st_partly', { n: p.proven, total: p.total })}</span>
    : j.lastStatus === 'ok' ? <span className="t2">{t('sc_done')}</span> : <span className="bad" title={j.lastNote}>{t('failed')}</span>
  return <>{word}<div className="t3">{relativeTime(j.lastFinishedAt)}</div></>
}

/** Settings → Schedule: work that starts on its own. Nobody is there to ask, so what needs a yes is refused and shown here. */
export function SchedulePage({ onOpenSession }: { onOpenSession: (id: string) => void }) {
  const t = useT()
  const { lang } = useContext(LangContext)
  const { act, busy } = useAct()
  const res = useResource<ScheduleView>(BASE)
  const [editing, setEditing] = useState<JobRow | 'new' | null>(null)
  const [log, setLog] = useState<{ name: string; text: string } | null>(null)
  const s = res.data
  const live = s?.jobs.some((j) => j.running) ?? false
  useEffect(() => {
    if (!live) return
    const id = setInterval(res.reload, 3000)
    return () => clearInterval(id)
  }, [live, res.reload])
  if (!s) return <Page title={t('t_schedule')}><p className="t3">{res.error ?? t('loading')}</p></Page>
  const send = (label: string, method: string, path: string, body?: unknown, ok?: string): Promise<boolean> => act(label, () => api<ScheduleView>(method, `${BASE}${path}`, body), ok).then((r) => (r ? (res.set(r), true) : false))
  const clock = (iso: string): string => new Date(iso).toLocaleTimeString(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' })
  return (
    <Page title={t('t_schedule')} about={t('sc_about')} action={s.enabled ? <Button kind="primary" onClick={() => setEditing('new')}>{t('sc_new')}</Button> : null}>
      <Rows><Toggle label={t('sc_on')} help={t('sc_onHelp')} on={s.enabled} onChange={(v) => void send('on', 'PATCH', '', { enabled: v })} /></Rows>
      {s.jobs.flatMap((j) => (j.refused ?? []).map((r) => (
        <Ask
          key={`${j.id}${r.command}`}
          title={t('sc_wasRefused', { name: `⁨${j.name}⁩` })}
          actions={<><Button kind="primary" disabled={!!busy} onClick={() => void send('allow', 'PATCH', `/jobs/${j.id}`, { allow: r.command }, t('saved'))}>{t('sc_allow')}</Button>{j.lastSession ? <Button onClick={() => onOpenSession(j.lastSession!)}>{t('sc_openSession')}</Button> : null}</>}
        >
          <pre className="m" dir="ltr">{r.command}</pre>
          <p className="t3">{t('sc_allowHelp')}</p>
        </Ask>
      )))}
      <Part title={t('sc_active')} about={s.jobs.length ? undefined : t('sc_none')}>
        {s.jobs.length ? (
          <div className="table-wrap">
            <table className="tb">
              <thead><tr><th>{t('sc_work')}</th><th>{t('sc_when')}</th><th>{t('sc_last')}</th><th>{t('tab_cost')}</th><th /><th /></tr></thead>
              <tbody>
                {s.jobs.map((j) => (
                  <tr key={j.id} className={j.paused || !s.enabled ? 'is-off' : ''}>
                    <td className="cell-clip"><b dir="auto">{j.name}</b><div className="t3 clip" dir="auto" title={j.prompt}>{j.prompt}</div></td>
                    <td>{specWords(j.spec, t, lang)}</td>
                    <td><LastRun j={j} /></td>
                    <td className="num">{j.lastCostUsd != null ? usd(j.lastCostUsd) : ''}</td>
                    <td>
                      <Menu label={`${t('more')}: ${j.name}`}>
                        {(close) => (
                          <>
                            <MenuItem disabled={!s.canRun || !s.enabled || j.running} onClick={() => (close(), void send('run', 'POST', `/jobs/${j.id}/run`, {}, t('sc_started')))}>{t('sc_runNow')}</MenuItem>
                            <MenuItem icon="edit" onClick={() => (close(), setEditing(j))}>{t('edit')}</MenuItem>
                            {j.lastSession ? <MenuItem onClick={() => (close(), onOpenSession(j.lastSession!))}>{t('sc_openSession')}</MenuItem> : null}
                            <MenuItem onClick={() => (close(), void act('log', () => api<{ log: string }>('GET', `${BASE}/jobs/${j.id}/log`)).then((r) => r && setLog({ name: j.name, text: r.log })))}>{t('sc_log')}</MenuItem>
                            {(j.allowed ?? []).map((c) => <MenuItem key={c} onClick={() => (close(), void send('disallow', 'PATCH', `/jobs/${j.id}`, { disallow: c }, t('saved')))}><span className="clip">{t('sc_stopAllow')} <bdi dir="ltr" className="m">{c}</bdi></span></MenuItem>)}
                            <MenuItem icon="trash" danger onClick={() => (close(), void send('rm', 'DELETE', `/jobs/${j.id}`))}>{t('remove')}</MenuItem>
                          </>
                        )}
                      </Menu>
                    </td>
                    <td><Switch checked={!j.paused} disabled={!!busy} onChange={(v) => void send('pause', 'PATCH', `/jobs/${j.id}`, { paused: !v })} label={<span className="sr-only">{j.name}</span>} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Part>
      {s.enabled && s.next?.length ? (
        <Part title={t('sc_next')}>
          <table className="tb c"><tbody>{s.next.map((n, i) => <tr key={i}><td className="num t2">{clock(n.at)}</td><td dir="auto">{n.name}</td><td className="t3">{until(n.at)}</td></tr>)}</tbody></table>
        </Part>
      ) : null}
      {s.enabled ? (
        <Part title={t('sc_limits')}>
          <Rows>
            <Row label={t('sc_longest')} help={t('sc_longestHelp')}><Box number width={110} value={String(s.maxRunMinutes)} unit={t('a_min')} label={t('sc_longest')} onCommit={(v) => send('lim', 'PATCH', '', { maxRunMinutes: Number(v) })} /></Row>
            <Row label={t('sc_shortest')} help={t('sc_shortestHelp')}><Box number width={110} value={String(s.minIntervalMinutes)} unit={t('a_min')} label={t('sc_shortest')} onCommit={(v) => send('lim', 'PATCH', '', { minIntervalMinutes: Number(v) })} /></Row>
          </Rows>
        </Part>
      ) : null}
      {editing ? <Editor job={editing === 'new' ? null : editing} limits={s} onClose={() => setEditing(null)} onSaved={res.set} /> : null}
      {log ? <Dialog title={log.name} onClose={() => setLog(null)} wide><pre className="gate-cmd m" dir="ltr">{log.text || '…'}</pre></Dialog> : null}
    </Page>
  )
}
