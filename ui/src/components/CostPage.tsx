import { useContext, useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { LangContext, useT, type Key } from '../i18n'
import { nameOf } from '../status'
import type { CostView, SessionSummary } from '../types'
import { Picker } from './Picker'
import { Box, Page, Part, Row, Rows, Toggle } from './rows'
import { UNDER_A_CENT } from '../transcript'
import { useAct } from './toast'

export const usd = (n: number): string => (n > 0 && n < 0.01 ? UNDER_A_CENT : `$${n.toFixed(2)}`)

/** One bar a day. Hovering or focusing a day names it; the figures are in the label for people who hear the page. */
function Days({ days, today, limit }: { days: number[]; today: number; limit: number | null }) {
  const t = useT()
  const { lang } = useContext(LangContext)
  const [at, setAt] = useState<number | null>(null)
  const perDay = limit ? limit / days.length : null
  const top = Math.max(...days, perDay ?? 0, 0.01) * 1.12
  const shown = at ?? today
  const now = new Date()
  const name = (i: number): string => new Date(now.getFullYear(), now.getMonth(), i + 1).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn' : 'en', { day: 'numeric', month: 'short' })
  return (
    <figure className="days" aria-label={t('co_each')}>
      <figcaption>
        <b>{t('co_each')}</b>
        <span className="sp" />
        {perDay ? <span className="t3 days-key"><i />{t('co_perDay', { a: usd(perDay), b: usd(limit!) })}</span> : null}
      </figcaption>
      <div className="bars" style={{ gridTemplateColumns: `repeat(${days.length}, 1fr)` }} onMouseLeave={() => setAt(null)}>
        {days.map((v, i) => (
          <div key={i} className={`day${i === shown ? ' on' : ''}`} onMouseEnter={() => setAt(i)} tabIndex={v > 0 ? 0 : -1} onFocus={() => setAt(i)} onBlur={() => setAt(null)} role="img" aria-label={`${name(i)}: ${usd(v)}`}>
            <i style={{ blockSize: `${(v / top) * 100}%` }} />
            {i === shown && (v > 0 || at !== null) ? <span className="day-tip num" style={{ insetBlockEnd: `calc(${(v / top) * 100}% + 4px)` }}>{at !== null ? `${name(i)} ` : ''}{usd(v)}</span> : null}
          </div>
        ))}
        {perDay ? <span className="days-line" style={{ insetBlockEnd: `${(perDay / top) * 100}%` }} /> : null}
      </div>
      <div className="days-axis t3 num" style={{ gridTemplateColumns: `repeat(${days.length}, 1fr)` }} aria-hidden="true">{days.map((_, i) => <span key={i}>{[0, 7, 14, 21, 28].includes(i) ? i + 1 : ''}</span>)}</div>
    </figure>
  )
}

/** Settings → Cost and limits: this month in the providers' own prices, and where to stop. */
export function CostPage({ onOpenSession }: { onOpenSession: (id: string) => void }) {
  const t = useT()
  const { lang } = useContext(LangContext)
  const { act } = useAct()
  const res = useResource<CostView>('/api/manage/cost')
  const sessions = useResource<SessionSummary[]>('/api/sessions')
  const [how, setHow] = useState(false)
  const d = res.data
  if (!d) return <Page title={t('t_cost')}><p className="t3">{res.error ?? t('loading')}</p></Page>
  const m = d.month
  const l = d.limits
  const patch = async (limits: unknown): Promise<boolean> => {
    const r = await act('save', () => api<CostView>('PATCH', '/api/manage/cost', { limits }))
    if (r) res.set(r)
    return !!r
  }
  const context = (body: unknown): void => void act('save', () => api<CostView>('PATCH', '/api/manage/cost', { context: body })).then((r) => r && res.set(r))
  const month = new Date().toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { month: 'long' })
  const monthly = l.unit === 'usd' && l.window.kind === 'month' && l.amount > 0 ? l.amount : null
  const title = (id: string): string => nameOf(sessions.data?.find((s) => s.id === id)?.objective ?? id)
  const pct = monthly ? Math.min(100, (m.spent / monthly) * 100) : 0
  return (
    <Page title={t('t_cost')} about={t('co_about')}>
      <div className="figs">
        <div>
          <div className="t3">{month}</div>
          <div className="big">{usd(m.spent)}{monthly ? <small className="t3"> {t('co_of', { a: usd(monthly) })}</small> : null}</div>
          {monthly ? <div className="mt" role="meter" aria-valuemin={0} aria-valuemax={monthly} aria-valuenow={m.spent} aria-label={month}><i className={pct >= 95 ? 'is-bad' : pct >= 80 ? 'is-warn' : ''} style={{ inlineSize: `${pct}%` }} /></div> : null}
          <div className="t2">{m.forecast !== null ? t('co_forecast', { a: usd(m.forecast) }) : t('co_noForecast')}</div>
        </div>
        <div>
          <div className="t3">{t('gr_today')}</div>
          <div className="big">{usd(m.today)}</div>
          <div className="t2">{t('co_sessions', { n: m.sessionsToday })}</div>
        </div>
        <div>
          <div className="t3">{t('co_saved')}</div>
          <div className="big">{m.saved === null ? '—' : usd(m.saved)}</div>
          <div className="t2">{t('co_estimate')} <button className="link" aria-expanded={how} onClick={() => setHow((h) => !h)}>{t('co_how')}</button></div>
        </div>
      </div>
      {how ? <p className="t3 co-how" dir="auto">{t('co_method')}</p> : null}
      <Days days={m.days} today={new Date().getDate() - 1} limit={monthly} />
      {m.unpriced ? <p className="wait small note-line">{t('co_unpriced', { n: m.unpriced })}</p> : null}

      <div className="g2">
        <Part title={t('co_byModel')} about={m.models.length ? undefined : t('co_nothing')}>
          {m.models.length ? <table className="tb c"><tbody>{m.models.map((x) => <tr key={x.model}><td><bdi dir="ltr" className="m">{x.model}</bdi></td><td className="t3 num">{t('co_turns', { n: x.turns })}</td><td className="num">{x.usd === null ? <span className="t3">{t('unknown')}</span> : x.usd === 0 ? <span className="t3">{t('mo_free')}</span> : usd(x.usd)}</td></tr>)}</tbody></table> : null}
        </Part>
        <Part title={t('co_topSessions')} about={m.sessions.length ? undefined : t('co_nothing')}>
          {m.sessions.length ? <table className="tb c"><tbody>{m.sessions.map((x) => <tr key={x.id}><td className="cell-clip"><button className="cell-open" onClick={() => onOpenSession(x.id)}><span className="clip" dir="auto">{title(x.id)}</span></button></td><td className="num">{usd(x.usd)}</td></tr>)}</tbody></table> : null}
        </Part>
      </div>

      <Part title={t('co_limit')}>
        <Rows>
          <Row label={t('co_amount')} help={l.unit === 'none' ? t('co_amountNone') : d.status.message && l.unit !== 'usd' ? d.status.message : t('co_amountHelp')}>
            <Picker value={l.unit} options={(['none', 'usd', 'tokens', 'percent'] as const).map((v) => ({ value: v, label: t(`co_u_${v}` as Key), ...(v === 'percent' ? { hint: t('co_u_percentHelp') } : {}) }))} onChange={(v) => void patch({ unit: v, ...(v === 'usd' && !l.amount ? { amount: 20, window: { kind: 'month' } } : {}) })} label={t('co_limit')} search={false} />
            {l.unit === 'usd' || l.unit === 'tokens' ? <Box number width={l.unit === 'usd' ? 90 : 130} value={String(l.amount)} label={t('co_amount')} {...(l.unit === 'usd' ? { unit: '$' } : {})} onCommit={(v) => patch({ amount: Number(v.replace(/[,_\s$]/g, '')) })} /> : null}
            {l.unit === 'percent' ? <Box number width={90} value="" placeholder={l.readings.at(-1) ? String(l.readings.at(-1)!.percent) : '37'} label={t('co_reading')} unit="%" onCommit={(v) => patch({ addReading: Number(v) })} /> : null}
            {l.unit === 'none' ? null : <Picker value={l.window.kind} options={(['month', 'week', 'day', 'rolling'] as const).map((v) => ({ value: v, label: v === 'rolling' ? t('co_w_rolling', { n: l.window.hours }) : t(`co_w_${v}` as Key) }))} onChange={(v) => void patch({ window: { kind: v } })} label={t('co_window')} search={false} />}
          </Row>
          {l.unit === 'none' ? null : (
            <>
              {l.window.kind === 'rolling' ? <Row label={t('co_hours')} help={t('co_hoursHelp')}><Box number width={90} value={String(l.window.hours)} label={t('co_hours')} unit={t('co_h')} onCommit={(v) => patch({ window: { hours: Number(v) } })} /></Row> : null}
              <Toggle label={t('co_stop')} help={t('co_stopHelp')} on={l.stop ?? false} onChange={(v) => void patch({ stop: v })} />
              <Toggle label={t('co_slow')} help={t('co_slowHelp', { n: l.ecoAt })} on={l.autoEco} onChange={(v) => void patch({ autoEco: v })} />
            </>
          )}
        </Rows>
      </Part>
      <Part title={t('co_less')} about={t('co_lessHelp')}>
        <Rows>
          <Toggle label={t('co_outline')} help={t('co_outlineHelp')} on={d.context.smartRead} onChange={(v) => context({ smartRead: v })} />
          <Toggle label={t('co_fold')} help={t('co_foldHelp')} on={d.context.summarize} onChange={(v) => context({ summarize: v })} />
          <Row label={t('co_out')} help={t('co_outHelp')}><Box number width={150} value={String(d.context.toolOutputChars)} unit={t('co_chars')} label={t('co_out')} onCommit={(v) => act('save', () => api<CostView>('PATCH', '/api/manage/cost', { context: { toolOutputChars: Number(v.replace(/[,_\s]/g, '')) } })).then((r) => (r ? (res.set(r), true) : false))} /></Row>
        </Rows>
      </Part>
    </Page>
  )
}
