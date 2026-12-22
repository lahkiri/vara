/**
 * Very small syntax colouring for changes and files: comments, strings, keywords, numbers and calls. It works line by
 * line, so a diff never depends on text that is not shown; a block comment is only recognised on its own line.
 */
export type Token = { t: 'k' | 's' | 'f' | 'n' | 'c' | ''; s: string }

const C_LIKE = 'abstract|as|async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|final|finally|fn|for|from|func|function|go|if|impl|implements|import|in|instanceof|interface|internal|let|match|mod|mut|namespace|new|nil|null|object|of|override|package|private|protected|pub|public|readonly|return|sealed|static|struct|super|switch|this|throw|trait|true|try|type|typeof|undefined|use|val|var|void|when|where|while|with|yield'
const PY = 'and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|self|True|try|while|with|yield'
const SH = 'case|do|done|elif|else|esac|export|fi|for|function|if|in|local|return|set|then|until|while'
const SQL = 'ADD|ALTER|AND|AS|BY|CREATE|DELETE|DROP|FROM|GROUP|INDEX|INSERT|INTO|JOIN|KEY|LEFT|LIMIT|NOT|NULL|ON|OR|ORDER|PRIMARY|REFERENCES|SELECT|SET|TABLE|UNIQUE|UPDATE|VALUES|WHERE'

type Lang = { re: RegExp } | null
const make = (words: string, comment: string, flags = 'g'): Lang => ({
  re: new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'?|\`(?:\\\\.|[^\`\\\\])*\`?)|\\b(${words})\\b|\\b(\\d[\\w.]*)\\b|\\b([A-Za-z_$][\\w$]*)(?=\\()`, flags),
})
const JS = make(C_LIKE, '//.*$|/\\*.*?(?:\\*/|$)|^\\s*\\*(?:\\s.*|/)?$')
const HASH = make(SH, '(?<![\\w$])#.*$')
const BY_EXT: Record<string, Lang> = {
  py: make(PY, '#.*$'), rb: make(`${PY}|end|do|module|require|then|unless`, '#.*$'), sh: HASH, bash: HASH, zsh: HASH, yml: make('true|false|null', '#.*$'), yaml: make('true|false|null', '#.*$'), toml: make('true|false', '#.*$'),
  sql: make(SQL, '--.*$', 'gi'), json: make('true|false|null', '//.*$'), css: make('important', '/\\*.*?(?:\\*/|$)'),
}
const JS_LIKE = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'java', 'kt', 'kts', 'go', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'swift', 'php', 'dart', 'scala', 'vue', 'svelte', 'gradle'])

const langOf = (path: string): Lang => {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return BY_EXT[ext] ?? (JS_LIKE.has(ext) ? JS : null)
}

export function highlight(line: string, path: string): Token[] {
  const lang = langOf(path)
  if (!lang || line.length > 2000) return [{ t: '', s: line }]
  const out: Token[] = []
  let at = 0
  for (const m of line.matchAll(lang.re)) {
    if (m.index > at) out.push({ t: '', s: line.slice(at, m.index) })
    out.push({ t: m[1] !== undefined ? 'c' : m[2] !== undefined ? 's' : m[3] !== undefined ? 'k' : m[4] !== undefined ? 'n' : 'f', s: m[0] })
    at = m.index + m[0].length
  }
  if (at < line.length) out.push({ t: '', s: line.slice(at) })
  return out
}

export type Span = [from: number, to: number]
const words = (s: string): string[] => s.match(/[\p{L}\p{N}_$]+|\s+|[^\p{L}\p{N}_$\s]/gu) ?? []

/**
 * Which words differ between two versions of a line, and how alike the two are (0 to 1). Null when a line is too long
 * to compare word by word.
 */
export function changedWords(a: string, b: string): { a: Span[]; b: Span[]; alike: number } | null {
  const x = words(a)
  const y = words(b)
  if (x.length > 300 || y.length > 300) return null
  // Longest common run of words, the usual table.
  const t = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i]![j] = x[i] === y[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!)
  const sa: Span[] = []
  const sb: Span[] = []
  const add = (out: Span[], from: number, len: number, all: string): void => {
    const last = out.at(-1)
    // Changed words with only spaces between them read as one change.
    if (last && !all.slice(last[1], from).trim()) last[1] = from + len
    else out.push([from, from + len])
  }
  let i = 0
  let j = 0
  let pa = 0
  let pb = 0
  let same = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      if (x[i]!.trim()) same += x[i]!.length
      pa += x[i++]!.length
      pb += y[j++]!.length
    } else if (j >= y.length || (i < x.length && t[i + 1]![j]! >= t[i]![j + 1]!)) {
      if (x[i]!.trim()) add(sa, pa, x[i]!.length, a)
      pa += x[i++]!.length
    } else {
      if (y[j]!.trim()) add(sb, pb, y[j]!.length, b)
      pb += y[j++]!.length
    }
  }
  const size = (s: string): number => s.replace(/\s+/g, '').length
  return { a: sa, b: sb, alike: (2 * same) / Math.max(1, size(a) + size(b)) }
}
