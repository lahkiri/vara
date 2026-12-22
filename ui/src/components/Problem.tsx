import { useT, type Key } from '../i18n'
import type { ProvidersState } from '../types'
import { errorWords } from './Providers'
import { Node } from './Thread'
import { Button } from './ui'

/**
 * The work stopped before it was done: what happened, what is kept, and the way on. When the provider is the problem
 * (no credit, a refused key) and another one has a key here, one press goes on with that one.
 */
export function Problem({ state, reason, changed, providers, onContinue, onSwitch, onModels }: {
  state: string
  reason: string
  changed: number
  providers: ProvidersState | null
  onContinue: () => void
  onSwitch: (name: string) => void
  onModels: () => void
}) {
  const t = useT()
  const model = /^Model error: ([\s\S]*)$/.exec(reason)?.[1]
  const word = model ? errorWords(model) : null
  const stuck = word === 'mo_noCredit' || word === 'mo_badKey' || word === 'mo_gone'
  const active = providers?.providers.find((p) => p.active)
  const others = stuck ? (providers?.providers ?? []).filter((p) => !p.active && p.key !== 'none' && p.models.some((m) => m.status !== 'fail')) : []
  const title = /^Paused by you/.test(reason) ? t('er_youPaused')
    : /^Spending limit reached/.test(reason) ? t('er_limit')
    : /^Budget exhausted/.test(reason) ? t('er_budget')
    : word ? t(`er_${word}` as Key, { p: active?.label ?? t('provider') })
    : t(`st_${state}` as Key)
  const known = /^Paused by you/.test(reason)
  return (
    <Node icon="alert" tone={state === 'paused' ? 'wait' : 'bad'} end>
      <div className="gate" role="alert">
        <h3>{title}</h3>
        <p className="t2">{t(changed ? 'er_kept' : 'er_safe', { n: changed })}</p>
        {known ? null : <p className="t3 small gate-why" dir="auto">{(model ?? reason).slice(0, 400)}</p>}
        <div className="gate-bar">
          {others[0] ? <Button kind="primary" onClick={() => onSwitch(others[0]!.name)}>{t('er_with', { p: others[0].label })}</Button> : null}
          <Button {...(others[0] ? {} : { kind: 'primary' as const })} onClick={onContinue}>{t(others[0] || stuck ? 'er_again' : /limit|Budget/.test(reason) ? 'er_anyway' : 'er_continue')}</Button>
          {stuck && providers ? <Button kind="ghost" onClick={onModels}>{t('er_models')}</Button> : null}
        </div>
        {others[0] ? <p className="t3 small">{t('er_withHelp', { p: others[0].label })}</p> : null}
      </div>
    </Node>
  )
}
