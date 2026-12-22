/** A small line diff (Myers), for showing what changed in a file. Pure; no dependency. */

export interface DiffLine {
  /** ' ' unchanged, '-' removed, '+' added. */
  t: ' ' | '-' | '+'
  /** Line number in the old file (removed and unchanged lines) or in the new one (added lines). */
  a?: number
  b?: number
  s: string
}

export interface FileDiff {
  adds: number
  dels: number
  /** Changed places with a few unchanged lines around them. `skipped` = unchanged lines hidden before the hunk. */
  hunks: Array<{ skipped: number; lines: DiffLine[] }>
  /** Unchanged lines after the last hunk. */
  tail: number
  /** The files are too different or too large to compare line by line: everything old was replaced by everything new. */
  coarse?: true
}

/** Work limit: past it the diff falls back to "all of it changed" instead of making a request slow. */
const MAX_EDITS = 4000

const split = (text: string): string[] => {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

/** The edit script between two lists of lines, or null when it would take too long. */
function edits(a: string[], b: string[]): DiffLine[] | null {
  const n = a.length
  const m = b.length
  const max = Math.min(n + m, MAX_EDITS)
  const offset = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!) ? v[offset + k + 1]! : v[offset + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) (x++, y++)
      v[offset + k] = x
      if (x >= n && y >= m) return walk(a, b, trace, d)
    }
    // The saved rows grow with d: stop before they cost real memory.
    if (d * d > 4_000_000) return null
  }
  return null
}

function walk(a: string[], b: string[], trace: Int32Array[], depth: number): DiffLine[] {
  const out: DiffLine[] = []
  let x = a.length
  let y = b.length
  for (let d = depth; d > 0; d--) {
    // trace[d] holds v[-d-1 .. d+1] as it was before round d.
    const row = trace[d]!
    const at = (k: number): number => row[k + d + 1]!
    const k = x - y
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const prevX = at(prevK)
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) (x--, y--, out.push({ t: ' ', a: x + 1, b: y + 1, s: a[x]! }))
    if (x === prevX) (y--, out.push({ t: '+', b: y + 1, s: b[y]! }))
    else (x--, out.push({ t: '-', a: x + 1, s: a[x]! }))
  }
  while (x > 0 && y > 0) (x--, y--, out.push({ t: ' ', a: x + 1, b: y + 1, s: a[x]! }))
  return out.reverse()
}

export function diffLines(before: string, after: string, context = 3): FileDiff {
  const a = split(before)
  const b = split(after)
  // Same start and same end: only the middle needs the real work.
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let end = 0
  while (end < a.length - head && end < b.length - head && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const midA = a.slice(head, a.length - end)
  const midB = b.slice(head, b.length - end)
  let coarse = false
  let mid = edits(midA, midB)
  if (!mid) {
    coarse = true
    mid = [...midA.map((s, i): DiffLine => ({ t: '-', a: i + 1, s })), ...midB.map((s, i): DiffLine => ({ t: '+', b: i + 1, s }))]
  }
  const all: DiffLine[] = [
    ...a.slice(0, head).map((s, i): DiffLine => ({ t: ' ', a: i + 1, b: i + 1, s })),
    ...mid.map((l): DiffLine => ({ ...l, ...(l.a !== undefined ? { a: l.a + head } : {}), ...(l.b !== undefined ? { b: l.b + head } : {}) })),
    ...a.slice(a.length - end).map((s, i): DiffLine => ({ t: ' ', a: a.length - end + i + 1, b: b.length - end + i + 1, s })),
  ]
  const keep = new Uint8Array(all.length)
  all.forEach((l, i) => {
    if (l.t !== ' ') for (let j = Math.max(0, i - context); j <= Math.min(all.length - 1, i + context); j++) keep[j] = 1
  })
  const hunks: FileDiff['hunks'] = []
  let skipped = 0
  let open: DiffLine[] | null = null
  all.forEach((l, i) => {
    if (!keep[i]) return void ((open = null), skipped++)
    if (!open) (hunks.push({ skipped, lines: (open = []) }), (skipped = 0))
    open.push(l)
  })
  return { adds: all.filter((l) => l.t === '+').length, dels: all.filter((l) => l.t === '-').length, hunks, tail: skipped, ...(coarse ? { coarse: true as const } : {}) }
}
