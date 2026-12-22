import { useEffect, useId, useState, type ReactNode } from 'react'
import { RowLabelContext, Switch } from './ui'

/** The parts every settings page is made of (DESIGN.md): a title, a line of help, and flat rows with the control at the end. */

export function Page({ title, about, action, children }: { title: ReactNode; about?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="sb">
      <header className="hd">
        <div>
          <h1>{title}</h1>
          {about ? <p className="t2">{about}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </div>
  )
}

export function Part({ title, about, count, children, id }: { title: ReactNode; about?: ReactNode; count?: number; children: ReactNode; id?: string }) {
  return (
    <section className="part" id={id}>
      <h2>{title}{count ? <span className="t3 num"> {count}</span> : null}</h2>
      {about ? <p className="t3">{about}</p> : null}
      {children}
    </section>
  )
}

export const Rows = ({ children }: { children: ReactNode }) => <div className="rws">{children}</div>

/** `label` names the control inside for people who hear the page. */
export function Row({ label, help, children, tone }: { label: ReactNode; help?: ReactNode; children?: ReactNode; tone?: 'bad' }) {
  const id = useId()
  return (
    <RowLabelContext.Provider value={id}>
      <div className="rw">
        <div className="rw-text">
          <b id={id}>{label}</b>
          {help ? <div className={tone === 'bad' ? 'bad' : 't3'}>{help}</div> : null}
        </div>
        {children ? <div className="rw-ctl">{children}</div> : null}
      </div>
    </RowLabelContext.Provider>
  )
}

export function Toggle({ label, help, on, onChange, disabled }: { label: ReactNode; help?: ReactNode; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row label={label} {...(help ? { help } : {})}>
      <Switch checked={on} onChange={onChange} label="" {...(disabled ? { disabled } : {})} />
    </Row>
  )
}

/** A choice of a few words, all visible. */
export function Seg<T extends string>({ value, options, onChange, label, disabled }: { value: T; options: Array<{ value: T; label: ReactNode; tone?: 'wait' | 'bad' }>; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  const key = (e: React.KeyboardEvent): void => {
    const rtl = document.documentElement.dir === 'rtl'
    const d = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0
    if (!d) return
    e.preventDefault()
    const i = options.findIndex((o) => o.value === value)
    const next = options[(i + d + options.length) % options.length]!
    onChange(next.value)
    const box = e.currentTarget
    setTimeout(() => box.querySelector<HTMLElement>('[aria-checked=true]')?.focus(), 0)
  }
  return (
    <div className="seg" role="radiogroup" aria-label={label} onKeyDown={key}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} disabled={disabled} className={`${o.value === value ? 'on' : ''}${o.tone ? ` tone-${o.tone}` : ''}`} onClick={() => o.value !== value && onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A text or number box that saves when it is left or Enter is pressed, and goes back when the value is refused. */
export function Box({ value, onCommit, label, width, mono, number, unit, placeholder }: { value: string; onCommit: (v: string) => void | boolean | Promise<void | boolean>; label: string; width?: number; mono?: boolean; number?: boolean; unit?: string; placeholder?: string }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const go = async (): Promise<void> => {
    if (v.trim() === value.trim()) return setV(value)
    if ((await onCommit(v.trim())) === false) setV(value)
  }
  return (
    <span className="entry" style={width ? { width } : undefined}>
      <input
        value={v}
        aria-label={label}
        placeholder={placeholder}
        className={mono ? 'm' : number ? 'num' : undefined}
        {...(mono || number ? { dir: 'ltr' as const } : { dir: 'auto' as const })}
        {...(number ? { inputMode: 'decimal' as const } : {})}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => void go()}
        onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' ? setV(value) : undefined)}
      />
      {unit ? <span className="t3">{unit}</span> : null}
    </span>
  )
}

/** Something that waits for a decision. The only box with a coloured edge. */
export function Ask({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions: ReactNode }) {
  return (
    <div className="ask">
      <div className="ask-text">
        <b>{title}</b>
        {children}
      </div>
      <div className="ask-bar">{actions}</div>
    </div>
  )
}
