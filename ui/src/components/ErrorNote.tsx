import { useState, type ReactNode } from 'react'
import { ApiError } from '../api'
import { hasText, useT, type Key } from '../i18n'
import type { ProblemCode } from '../types'
import { Icon } from './ui'

type T = ReturnType<typeof useT>
type Said = { title: string; help: string; detail: string; steps?: string }
const DOCS = 'https://github.com/lahkiri/vara/blob/main/docs/'

/** Kinds whose exact message is the useful part: it names the field or the step to change. */
const SPOKEN: ReadonlySet<ProblemCode> = new Set(['invalid', 'unknown', 'gone', 'off_here'])

/** A failure in the person's words. `p` is the provider it is about, when it is about one. */
export function describe(error: unknown, t: T, p?: string): Said {
  const code: ProblemCode = error instanceof ApiError ? error.code : ((error as { code?: ProblemCode } | null)?.code ?? 'unknown')
  const raw = typeof error === 'string' ? error : String((error as { detail?: string; message?: string } | null)?.detail ?? (error as Error | null)?.message ?? '')
  const vars = { p: p ?? t('provider'), host: typeof location === 'undefined' ? '' : location.host }
  const more = `pb_${code}_h`
  const help = hasText(more) ? t(more, vars) : ''
  const title = t(`pb_${code}` as Key, vars)
  if (code === 'invalid' && raw && raw.length <= 220) return { title: raw, help: '', detail: '' } // it names what to change: that is the headline
  if (SPOKEN.has(code) && raw && raw.length <= 220) return { title, help: raw, detail: '' }
  return { title, help, detail: raw, ...(code === 'oauth_app' ? { steps: `${DOCS}OAUTH.md` } : {}) }
}

/** The same in one line, for a message that leaves by itself. */
export function oneLine(error: unknown, t: T): string {
  const s = describe(error, t)
  return s.help && !s.detail ? s.help : s.title
}

/**
 * A failure beside what caused it: what happened, what to do about it, and the exact message for whoever wants it.
 * Never the raw text alone, never an empty page.
 */
export function ErrorNote({ error, provider, children, onClose }: { error: unknown; provider?: string; /** The way out: one or two buttons. */ children?: ReactNode; onClose?: () => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!error) return null
  const s = describe(error, t, provider)
  return (
    <div className="err" role="alert">
      <Icon name="alert" size={16} />
      <div className="err-body">
        <strong>{s.title}</strong>
        {s.help ? <p dir="auto">{s.help}</p> : null}
        {open ? <pre className="err-raw" dir="auto">{s.detail}</pre> : null}
        {children || s.detail || s.steps ? (
          <div className="bar">
            {children}
            {s.steps ? <a className="btn" href={s.steps} target="_blank" rel="noreferrer">{t('er_steps')}</a> : null}
            {s.detail ? <button className="link t2" onClick={() => setOpen(!open)} aria-expanded={open}>{t(open ? 'er_hide' : 'er_details')}</button> : null}
          </div>
        ) : null}
      </div>
      {onClose ? <button className="icon-btn" onClick={onClose} aria-label={t('close')}><Icon name="x" size={14} /></button> : null}
    </div>
  )
}
