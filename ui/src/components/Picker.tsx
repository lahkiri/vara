import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import { Icon } from './ui'
import { filterOptions, type PickerOption } from '../picker-model'

export { modelChoices, modelDisplay, modelOf, modelOptions, modelValue, type PickerOption } from '../picker-model'

/**
 * The one menu used instead of the browser's <select> (which phones draw as a huge system sheet and computers as a
 * plain grey list): the choice shown in a quiet button, a small popover anchored to it, groups with headings, a
 * search box when the list is long, arrow keys / Enter / Escape, and right-to-left in Arabic. On a narrow screen
 * the popover sits at the bottom, at the interface's own size.
 */
export function Picker({ value, options, onChange, label, search, className, icon, display, disabled, title }: {
  value: string
  options: PickerOption[]
  onChange: (value: string) => void
  /** What the menu chooses (read aloud; the heading of the sheet on a phone). */
  label: string
  /** Show a search box (default: when there are more than 8 options). */
  search?: boolean
  className?: string
  icon?: ReactNode
  /** What the button shows (default: the chosen option's label). */
  display?: ReactNode
  disabled?: boolean
  title?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; sheet: boolean } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const current = options.find((o) => o.value === value)
  const withSearch = search ?? options.length > 8

  const shown = useMemo(() => filterOptions(options, q), [options, q])

  const place = (): void => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    if (vw < 600) return setPos({ left: 0, bottom: 0, width: vw, sheet: true })
    const width = Math.min(Math.max(r.width, 240), 360)
    const rtl = document.documentElement.dir === 'rtl'
    const left = Math.max(8, Math.min(rtl ? r.right - width : r.left, vw - width - 8))
    // Open towards the larger side (the composer sits at the bottom: the menu opens upwards there).
    if (vh - r.bottom < 320 && r.top > vh - r.bottom) setPos({ left, bottom: vh - r.top + 6, width, sheet: false })
    else setPos({ left, top: r.bottom + 6, width, sheet: false })
  }

  useLayoutEffect(() => {
    if (!open) return
    place()
    setQ('')
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    const onResize = (): void => place()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])

  useEffect(() => {
    if (!open) return
    if (withSearch) setTimeout(() => input.current?.focus(), 0)
    else setTimeout(() => pop.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(), 0)
    const onDown = (e: PointerEvent): void => {
      const tgt = e.target as Node
      if (!pop.current?.contains(tgt) && !btn.current?.contains(tgt)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  useEffect(() => setActive(0), [q])

  const choose = (v: string): void => {
    setOpen(false)
    btn.current?.focus()
    if (v !== value) onChange(v)
  }
  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') (e.preventDefault(), setOpen(false), btn.current?.focus())
    else if (e.key === 'ArrowDown') (e.preventDefault(), setActive((i) => Math.min(shown.length - 1, i + 1)))
    else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((i) => Math.max(0, i - 1)))
    else if (e.key === 'Enter' && shown[active]) (e.preventDefault(), choose(shown[active]!.value))
  }
  useEffect(() => {
    if (open) pop.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  let lastGroup: string | undefined
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`picker${current?.tone ? ` picker-${current.tone}` : ''}${className ? ` ${className}` : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        title={title ?? current?.label ?? label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => (e.key === 'ArrowDown' || e.key === 'ArrowUp') && (e.preventDefault(), setOpen(true))}
      >
        {icon}
        <span className="picker-value">{display ?? current?.label ?? label}</span>
        <Icon name="chevron" size={12} className="picker-caret" />
      </button>
      {open && pos
        ? createPortal(
            <>
              {pos.sheet ? <div className="picker-scrim" onClick={() => setOpen(false)} /> : null}
              <div
                ref={pop}
                className={`picker-pop${pos.sheet ? ' sheet' : ''}`}
                style={pos.sheet ? undefined : { left: pos.left, width: pos.width, ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }) }}
                onKeyDown={onKey}
                dir={document.documentElement.dir || undefined}
              >
                {pos.sheet ? <div className="picker-head">{label}</div> : null}
                {withSearch ? (
                  <label className="picker-search">
                    <Icon name="search" size={14} />
                    <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('pk_search')} aria-label={t('pk_search')} />
                  </label>
                ) : null}
                <div className="picker-list" role="listbox" aria-label={label}>
                  {shown.length === 0 ? <div className="picker-none">{t('pk_none')}</div> : null}
                  {shown.map((o, i) => {
                    const head = o.group !== undefined && o.group !== lastGroup ? o.group : null
                    lastGroup = o.group
                    return (
                      <div key={o.value} className="picker-block">
                        {head !== null ? <div className="picker-group">{head}</div> : null}
                        <button
                          type="button"
                          role="option"
                          data-i={i}
                          aria-selected={o.value === value}
                          className={`picker-opt${i === active ? ' active' : ''}${o.tone ? ` tone-${o.tone}` : ''}`}
                          onMouseEnter={() => setActive(i)}
                          onClick={() => choose(o.value)}
                        >
                          <span className="picker-text">
                            <bdi>{o.label}</bdi>
                            {o.hint ? <span className="picker-hint">{o.hint}</span> : null}
                          </span>
                          {o.value === value ? <Icon name="check" size={14} className="picker-check" /> : null}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  )
}
