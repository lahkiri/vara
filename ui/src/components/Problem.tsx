import { useState } from 'react'
import { useT } from '../i18n'
import type { ProvidersState, SessionView } from '../types'
import { describe } from './ErrorNote'
import { Node } from './Thread'
import { Button } from './ui'

/**
 * The work stopped before it was done: what happened, what is kept, and the way on. When the provider is the problem
 * (no credit, a refused key) and another one has a key here, one press goes on with that one.
 */
export function Problem({ state, problem, changed, providers, onContinue, onSwitch, onModels }: {
  state: string
  problem: NonNullable<SessionView['problem']>
  changed: number
  providers: ProvidersState | null
  onContinue: () => void
  onSwitch: (name: string) => void
  onModels: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const { code } = problem
  const stuck = code === 'no_credit' || code === 'key_refused' || code === 'model_gone' || code === 'provider_busy'
  const active = providers?.providers.find((p) => p.active)
  const others = stuck ? (providers?.providers ?? []).filter((p) => !p.active && p.key !== 'none' && p.models.some((m) => m.status !== 'fail')) : []
  const said = describe(problem, t, active?.label)
  const own = code === 'you_paused' || code === 'limit' || code === 'budget'
  return (
    <Node icon="alert" tone={state === 'paused' ? 'wait' : 'bad'} end>
      <div className="gate" role="alert">
        <h3>{said.title}</h3>
        {said.help && !own ? <p>{said.help}</p> : null}
        <p className="t2">{t(changed ? 'er_kept' : 'er_safe', { n: changed })}</p>
        {open ? <pre className="err-raw" dir="auto">{problem.detail}</pre> : null}
        <div className="gate-bar">
          {others[0] ? <Button kind="primary" onClick={() => onSwitch(others[0]!.name)}>{t('er_with', { p: others[0].label })}</Button> : null}
          <Button {...(others[0] ? {} : { kind: 'primary' as const })} onClick={onContinue}>{t(others[0] || stuck ? 'er_again' : code === 'limit' || code === 'budget' ? 'er_anyway' : 'er_continue')}</Button>
          {problem.detail && code !== 'you_paused' ? <button className="link t2" onClick={() => setOpen(!open)} aria-expanded={open}>{t(open ? 'er_hide' : 'er_details')}</button> : null}
          {stuck && providers ? <Button kind="ghost" onClick={onModels}>{t('er_models')}</Button> : null}
        </div>
        {others[0] ? <p className="t3 small">{t('er_withHelp', { p: others[0].label })}</p> : null}
      </div>
    </Node>
  )
}
