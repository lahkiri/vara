import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { askedTitle } from '../approval-words'
import { LangContext, useT, type Key } from '../i18n'
import { Picker, type PickerOption } from './Picker'
import { PERMISSION_MODES } from '../types'
import type { Status } from '../status'

/** Tiny inline icon set (stroke icons, 24x24). */
const PATHS: Record<string, string> = {
  send: 'M4 12l16-8-6 16-2.5-6.5L4 12z',
  clip: 'M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l7.9-7.9',
  plus: 'M12 5v14M5 12h14',
  share: 'M16 6l-4-4-4 4M12 2v13M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7',
  users: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM9 19.500a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  copy: 'M9 9h10a2 2 0 012 2v10a2 2 0 01-2 2H9a2 2 0 01-2-2V11a2 2 0 012-2zM5 15H4a2 2 0 01-2-2V3a2 2 0 012-2h10a2 2 0 012 2v1',
  check: 'M20 6L9 17l-5-5',
  x: 'M18 6L6 18M6 6l12 12',
  chevron: 'M9 6l6 6-6 6',
  caret: 'M7 10l5 5 5-5',
  file: 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6',
  terminal: 'M4 17l6-6-6-6M12 19h8',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  panel: 'M3 4h18v16H3zM15 4v16',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  logout: 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9',
  search: 'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.3-4.3',
  branch: 'M6 3v12M18 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM18 9a9 9 0 01-9 9',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8L19 17z',
  trash: 'M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6',
  link: 'M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  more: 'M5 12.500a.5.5 0 100-1 .5.5 0 000 1zM12 12.500a.5.5 0 100-1 .5.5 0 000 1zM19 12.500a.5.5 0 100-1 .5.5 0 000 1z',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  stop: 'M6 6h12v12H6z',
  goal: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 18a6 6 0 100-12 6 6 0 000 12zM12 14a2 2 0 100-4 2 2 0 000 4z',
  command: 'M18 3a3 3 0 00-3 3v12a3 3 0 103-3H6a3 3 0 103 3V6a3 3 0 10-3 3h12a3 3 0 000-6z',
  dock: 'M3 4h18v16H3zM3 14h18',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  trace: 'M3 6h8M7 12h10M13 18h8',
  columns: 'M3 4h18v16H3zM12 4v16',
  edit: 'M4 20l1-4.200L15.500 5.300l3.200 3.200L8.200 19z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  reload: 'M20 11a8 8 0 10-2.300 6.300M20 4v7h-7',
  up: 'M12 20V5M6 11l6-6 6 6',
  key: 'M8 19a4 4 0 100-8 4 4 0 000 8zM11 12.500L20 3.500M16.500 7l2.500 2.500',
  phone: 'M7 3h10v18H7zM11 18h2',
  help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9.1 9a3 3 0 015.8 1c0 2-3 2.5-3 4.5M12 17.5h.01',
  folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
}

export function Icon({ name, size = 16, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? ''} />
    </svg>
  )
}

export function Button({
  children,
  onClick,
  kind = 'default',
  disabled,
  icon,
  title,
  type = 'button',
  small,
}: {
  children?: ReactNode
  onClick?: () => void
  kind?: 'default' | 'primary' | 'ghost' | 'danger'
  disabled?: boolean
  icon?: string
  title?: string
  type?: 'button' | 'submit'
  small?: boolean
}) {
  return (
    <button type={type} className={`btn btn-${kind}${small ? ' btn-sm' : ''}`} onClick={onClick} disabled={disabled} title={title} aria-label={title}>
      {icon ? <Icon name={icon} size={small ? 14 : 16} /> : null}
      {children}
    </button>
  )
}

/** The id of the settings row's title, so the control inside it can be named by it. */
export const RowLabelContext = createContext<string | undefined>(undefined)

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  const row = useContext(RowLabelContext)
  const own = useId()
  return (
    <label className={`switch${disabled ? ' is-disabled' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} aria-labelledby={row ? `${row} ${own}` : undefined} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
      <span className="switch-label" id={own}>{label}</span>
    </label>
  )
}

/** The state of a session: a dot whose colour has one meaning, and the words beside it. */
export function StatusText({ status, dot = true }: { status: Status; dot?: boolean }) {
  const t = useT()
  const { lang } = useContext(LangContext)
  return (
    <span className={`state st-${status.tone}`}>
      {dot ? <i className="dot" aria-hidden="true" /> : null}
      <span className="clip">{status.asks && status.key !== 'st_question' ? askedTitle(status.asks, t, lang) : t(status.key, status.vars)}</span>
    </span>
  )
}

export function Badge({ children, tone = 'muted', title }: { children: ReactNode; tone?: 'muted' | 'ok' | 'warn' | 'err' | 'accent' | 'brand' | 'user'; title?: string }) {
  return (
    <span className={`badge tone-${tone}`} title={title}>
      {children}
    </span>
  )
}

export function Dialog({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      prev?.focus?.()
    }
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? ' dialog-wide' : ''}`} role="dialog" aria-modal="true" tabIndex={-1} ref={ref}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t('close')}>
            <Icon name="x" />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </div>
  )
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const t = useT()
  const [done, setDone] = useState(false)
  return (
    <Button
      small
      kind="ghost"
      icon={done ? 'check' : 'copy'}
      title={label ?? t('copy')}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setDone(true)
            setTimeout(() => setDone(false), 1500)
          })
          .catch(() => {})
      }}
    >
      {done ? t('copied') : (label ?? t('copy'))}
    </Button>
  )
}

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

/** A small pop-over menu: opens under its button, closes on outside click or Escape. */
export function Menu({ label, icon = 'more', up, trigger, className, wrap, children }: { label: string; icon?: string; wrap?: string; /** Open upward (for menus at the bottom of the window). */ up?: boolean; /** What the button shows instead of an icon. */ trigger?: ReactNode; className?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') (setOpen(false), ref.current?.querySelector<HTMLElement>('button')?.focus())
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])]
        if (!items.length) return
        e.preventDefault()
        const at = items.indexOf(document.activeElement as HTMLElement)
        items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
      }
    }
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className={`pop-wrap${wrap ? ` ${wrap}` : ''}`} ref={ref}>
      <button className={trigger ? `trigger ${className ?? ''}` : 'icon-btn'} onClick={() => setOpen((o) => !o)} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}>
        {trigger ?? <Icon name={icon} />}
      </button>
      {open ? (
        <div className={`pop${up ? " up" : ""}`} role="menu" aria-label={label}>
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  )
}

export function MenuItem({ icon, children, onClick, danger, disabled }: { icon?: string; children: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button role="menuitem" className={`pop-item${danger ? ' danger' : ''}`} onClick={onClick} disabled={disabled}>
      {icon ? <Icon name={icon} size={16} /> : <span className="pop-gap" />}
      {children}
    </button>
  )
}

/**
 * How freely the agent acts in a session. The host enforces the choice where commands run; this is only the
 * control. `allowDefault` adds an empty choice meaning "whatever the host is set to" (used before a session exists).
 */
/** The choices, in the host's order; `allowDefault` adds "" = whatever the host is set to (sends nothing). */
export function permissionOptions(t: (k: Key) => string, allowDefault?: boolean): PickerOption[] {
  return [
    ...(allowDefault ? [{ value: '', label: t('perm_default') }] : []),
    ...PERMISSION_MODES.map((m) => ({ value: m, label: t(`perm_${m}` as Key), ...(m === 'bypass' ? { hint: t('perm_bypassWarn'), tone: 'warn' as const } : {}) })),
  ]
}

export function PermissionSelect({ value, onChange, allowDefault }: { value: string; onChange: (mode: string) => void; allowDefault?: boolean }) {
  const t = useT()
  const opts = permissionOptions(t, allowDefault)
  const short = t(`perm_s_${value || 'default'}` as 'perm_s_ask')
  return (
    <Picker
      className={`perm-select perm-${value || 'default'}`}
      value={value}
      options={opts}
      onChange={onChange}
      label={t('perm_label')}
      icon={<Icon name="shield" size={14} />}
      display={short}
      title={value === 'bypass' ? t('perm_bypassWarn') : `${t('perm_label')}: ${opts.find((o) => o.value === value)?.label ?? ''}`}
      search={false}
    />
  )
}
