import type { Key } from './i18n'
import type { ApprovalRuleView } from './types'

/** One remembered choice, said plainly. */
export function ruleLine(r: ApprovalRuleView, t: (k: Key, vars?: Record<string, string | number>) => string): string {
  return t('ap_ruleLine', {
    effect: t(r.effect === 'allow' ? 'ap_allowWord' : 'ap_denyWord'),
    scope: t(`ap_scope_${r.scope}` as Key),
    duration: t(`ap_duration_${r.duration}` as Key),
    kind: t(`ap_rule_${r.kind}` as Key),
    pattern: r.pattern,
  })
}

