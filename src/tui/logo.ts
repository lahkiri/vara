/**
 * The VARA mark for the terminal, drawn by hand on a 17 x 16 grid (docs/brand/terminal/mark-grid.txt): one rod folded
 * into a V, and the separate point that is the proof. Each terminal row holds two pixel rows (half blocks), so the
 * mark is 17 columns wide and 8 rows tall, close to square. No tile: it sits on whatever the terminal's background is.
 *
 * `V` the rod, `D` the point, `.` nothing.
 */
export const LOGO_GRID: readonly string[] = [
  '.VVV.........DDD.',
  'VVVVV.......DDDDD',
  'VVVVV.......DDDDD',
  'VVVVV.......DDDDD',
  '.VVVVV.......DDD.',
  '.VVVVV.....V.....',
  '..VVVVV...VVV....',
  '..VVVVV...VVVVV..',
  '...VVVVV.VVVVV...',
  '...VVVVV.VVVVV...',
  '....VVVVVVVVV....',
  '....VVVVVVVVV....',
  '.....VVVVVVV.....',
  '.....VVVVVVV.....',
  '......VVVVV......',
  '.......VVV.......',
]

export type LogoRole = 'rod' | 'point'

export interface LogoCell {
  ch: ' ' | '▀' | '▄' | '█'
  role: LogoRole | null
}

const roleOf = (c: string | undefined): LogoRole | null => (c === 'V' ? 'rod' : c === 'D' ? 'point' : null)

/** Pairs pixel rows into half-block cells. The rod and the point never share a cell, so one colour each is enough. */
export function logoCells(grid: readonly string[] = LOGO_GRID): LogoCell[][] {
  const rows: LogoCell[][] = []
  for (let y = 0; y < grid.length; y += 2) {
    const upper = grid[y] ?? ''
    const lower = grid[y + 1] ?? ''
    rows.push([...upper].map((_, x) => {
      const u = roleOf(upper[x])
      const l = roleOf(lower[x])
      return { ch: u && l ? '█' : u ? '▀' : l ? '▄' : ' ', role: u ?? l }
    }))
  }
  return rows
}

/** Plain text, for places that cannot colour (logs, tests). */
export function logoText(grid: readonly string[] = LOGO_GRID): string[] {
  return logoCells(grid).map((r) => r.map((c) => c.ch).join('').replace(/\s+$/, ''))
}
