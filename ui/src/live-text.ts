/**
 * The words the model is writing now, on top of the last snapshot of the session. Snapshots and events travel on two
 * roads and arrive in any order; the number of the last event a snapshot holds settles what is already in it. So a
 * page that joins in the middle of a sentence has its beginning, and nothing shows twice or disappears.
 */
export interface LiveText {
  /** The last event the snapshot on screen holds. */
  seq: number
  /** The unfinished message as the snapshot had it. */
  draft: string
  /** Text that came after it. */
  pieces: Array<{ seq: number; text: string }>
}

export const EMPTY_TEXT: LiveText = { seq: 0, draft: '', pieces: [] }

/** A snapshot arrived. Null when it is older than the one on screen: the caller keeps what it has. */
export function withSnapshot(s: LiveText, seq: number, draft = ''): LiveText | null {
  if (seq < s.seq) return null
  return { seq, draft, pieces: s.pieces.filter((p) => p.seq > seq) }
}

/** The model wrote more. */
export function withText(s: LiveText, seq: number, text: string): LiveText {
  if (seq <= s.seq || (s.pieces.at(-1)?.seq ?? 0) >= seq) return s
  return { ...s, pieces: [...s.pieces, { seq, text }] }
}

/** A message was finished: what comes next is another one. The words stay until a snapshot that holds them. */
export function withBreak(s: LiveText, seq: number): LiveText {
  const last = s.pieces.at(-1)
  if (seq <= s.seq || !(last ? last.text : s.draft) || last?.text === '\n\n') return s
  return { ...s, pieces: [...s.pieces, { seq, text: '\n\n' }] }
}

export const liveWords = (s: LiveText): string => (s.draft + s.pieces.map((p) => p.text).join('')).trimEnd()
