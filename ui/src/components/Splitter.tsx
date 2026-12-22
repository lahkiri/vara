import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

/** The text size setting zooms the page, so a pointer moves fewer page pixels than screen pixels. */
const zoom = (): number => Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1

/**
 * A drag handle between two panes. It is a real ARIA separator: focusable, announces its size,
 * resizes with the arrow keys (Shift = big step, Home/End = limits, Enter = reset) and resets on
 * double click. Dragging uses pointer capture, so it keeps working when the pointer leaves the handle
 * or crosses an iframe (the body gets `wb-dragging`, which switches iframe hit-testing off).
 */
export function Splitter({
  label,
  now,
  min,
  max,
  start,
  onMove,
  onKey,
  onReset,
  className,
}: {
  label: string
  now: number
  min: number
  max: number
  /** Value at the moment a drag begins. */
  start: () => number
  /** Called while dragging with the pointer movement since the drag began. */
  onMove: (startValue: number, dx: number) => void
  onKey: (e: KeyboardEvent<HTMLDivElement>) => void
  onReset: () => void
  className?: string
}) {
  const drag = useRef<{ x: number; v: number } | null>(null)

  const down = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, v: start() }
    document.body.classList.add('wb-dragging')
    e.preventDefault()
  }
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (d) onMove(d.v, (e.clientX - d.x) / zoom())
  }
  const up = (e: PointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return
    drag.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    document.body.classList.remove('wb-dragging')
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(now)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className={`splitter${className ? ` ${className}` : ''}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={() => {
        drag.current = null
        document.body.classList.remove('wb-dragging')
      }}
      onDoubleClick={onReset}
      onKeyDown={onKey}
      title={label}
    />
  )
}
