import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LOGO_GRID, logoCells, logoText } from '../src/tui/logo.js'

describe('terminal mark', () => {
  it('is the 17 x 16 grid the brand kit keeps', () => {
    expect(LOGO_GRID).toHaveLength(16)
    for (const row of LOGO_GRID) expect(row).toMatch(/^[VD.]{17}$/)
    const kit = readFileSync('docs/brand/terminal/mark-grid.txt', 'utf8')
    for (const row of LOGO_GRID) expect(kit).toContain(row)
  })

  it('keeps the point apart from the rod: no two of their pixels touch', () => {
    const at = (x: number, y: number) => LOGO_GRID[y]?.[x]
    LOGO_GRID.forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c === 'D') for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) expect(at(x + dx, y + dy)).not.toBe('V')
      }),
    )
  })

  it('renders as 8 terminal rows, each cell one colour', () => {
    const cells = logoCells()
    expect(cells).toHaveLength(8)
    for (const row of cells) expect(row).toHaveLength(17)
    const roles = new Set(cells.flat().map((c) => c.role))
    expect(roles).toEqual(new Set(['rod', 'point', null]))
    for (const c of cells.flat()) expect(c.role === null).toBe(c.ch === ' ')
    expect(logoText()).toHaveLength(8)
  })
})
