/**
 * VARA's mark and name, from exact geometry (docs/brand). The mark is one rod folded into a V at 30 degrees each side;
 * it ends in a separate point, the proof. The point carries a colour with a meaning: green when nothing is said, or the
 * state of a session. Up to 24 px a bolder drawing with a wider gap is used. Do not mirror, turn, shade or recolour the rod.
 */
const BIG = { rod: 'M21.15 74.22A31 31 0 0 1 74.85 43.22L128 135.28L162.16 76.11Q164.16 72.65 165.54 76.4A46 46 0 0 0 213.91 104.34Q217.85 103.65 215.85 107.11L154.85 212.78A31 31 0 0 1 101.15 212.78Z', x: 208, y: 58.72, r: 34 }
const SMALL = { rod: 'M23.69 81.41A35 35 0 0 1 84.31 46.41L128 122.09L148.98 85.75Q150.48 83.16 151.6 85.94A55 55 0 0 0 208.13 118.57Q211.1 118.16 209.6 120.75L158.31 209.59A35 35 0 0 1 97.69 209.59Z', x: 202, y: 63.91, r: 38 }

export function LogoMark({ size = 32, className, point = 'var(--logo-point, var(--ok))' }: { size?: number; className?: string; point?: string }) {
  const g = size <= 24 ? SMALL : BIG
  return (
    <svg viewBox="14 20 230 214" height={size} width={(size * 230) / 214} className={className} aria-hidden="true" focusable="false">
      <path fill="currentColor" d={g.rod} />
      <circle cx={g.x} cy={g.y} r={g.r} style={{ fill: point }} />
    </svg>
  )
}

/** The name, drawn with the same rod. No crossbar in the A. */
export function Wordmark({ height = 14, className }: { height?: number; className?: string }) {
  return (
    <svg viewBox="0 0 637.56 160" height={height} width={(height * 637.56) / 160} className={className} role="img" aria-label="VARA" fill="currentColor">
      <path d="M1.88 21A14 14 0 0 1 26.12 7L90.21 118L154.3 7A14 14 0 0 1 178.54 21L102.33 153A14 14 0 0 1 78.09 153ZM135.82 139A14 14 0 0 0 160.07 153L224.16 42L288.24 153A14 14 0 0 0 312.49 139L236.28 7A14 14 0 0 0 212.03 7ZM372.37 146A14 14 0 0 1 344.37 146L344.37 14A14 14 0 0 1 372.37 14ZM358.37 0H404.37A51.62 51.62 0 0 1 404.37 103.24H358.37Z M372.37 28V75.24H404.37A23.62 23.62 0 0 0 404.37 28ZM382.24 96.24A14 14 0 0 1 406.49 82.24L439.26 139A14 14 0 0 1 415.01 153ZM459.01 139A14 14 0 0 0 483.26 153L547.35 42L611.43 153A14 14 0 0 0 635.68 139L559.47 7A14 14 0 0 0 535.22 7Z" />
    </svg>
  )
}
