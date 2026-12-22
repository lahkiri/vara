import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { changedWords, highlight, type Span } from '../highlight'
import { useT, type Key } from '../i18n'
import { usePrefs } from '../prefs'
import type { ChangedFile, Changes, DiffLine } from '../types'
import { useAct } from './toast'
import { Count } from './Thread'
import { Button, Icon } from './ui'

const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const nameOf = (p: string): string => p.split('/').pop() ?? p
const LETTER: Record<ChangedFile['status'], string> = { added: 'A', modified: 'M', deleted: 'D' }

/** Marks inside a line: which characters changed, when the line has a partner of nearly the same text. */
function spans(lines: DiffLine[]): Map<number, Span[]> {
  const out = new Map<number, Span[]>()
  for (let i = 0; i < lines.length; ) {
    if (lines[i]!.t !== '-') {
      i++
      continue
    }
    let d = i
    while (lines[d]?.t === '-') d++
    let a = d
    while (lines[a]?.t === '+') a++
    // Each removed line is compared with the added line most like it; a pair with little in common changed as a whole.
    const free = new Set(Array.from({ length: a - d }, (_, k) => d + k))
    if ((d - i) * (a - d) <= 400) for (let k = i; k < d; k++) {
      let best: { at: number; w: NonNullable<ReturnType<typeof changedWords>> } | null = null
      for (const at of free) {
        const w = changedWords(lines[k]!.s, lines[at]!.s)
        if (w && w.alike >= 0.4 && w.alike > (best?.w.alike ?? 0)) best = { at, w }
      }
      if (best) (free.delete(best.at), out.set(k, best.w.a), out.set(best.at, best.w.b))
    }
    i = a
  }
  return out
}

export function Code({ text, path, mark }: { text: string; path: string; mark?: Span[] }) {
  const parts = useMemo(() => {
    let at = 0
    return highlight(text, path).flatMap((tok, i) => {
      const from = at
      at += tok.s.length
      const cls = tok.t ? `sy-${tok.t}` : undefined
      const cuts = (mark ?? []).map(([a, b]): Span => [Math.max(a, from) - from, Math.min(b, at) - from]).filter(([a, b]) => b > a)
      if (!cuts.length) return [<span key={i} className={cls}>{tok.s}</span>]
      const out: JSX.Element[] = []
      let p = 0
      for (const [a, b] of cuts) {
        if (a > p) out.push(<span key={`${i}.${p}`} className={cls}>{tok.s.slice(p, a)}</span>)
        out.push(<em key={`${i}.${a}m`} className={cls}>{tok.s.slice(a, b)}</em>)
        p = b
      }
      if (p < tok.s.length) out.push(<span key={`${i}.${p}`} className={cls}>{tok.s.slice(p)}</span>)
      return out
    })
  }, [text, path, mark])
  return <>{parts}</>
}

function Hunk({ lines, path }: { lines: DiffLine[]; path: string }) {
  const marks = useMemo(() => spans(lines), [lines])
  return (
    <>
      {lines.map((l, i) => (
        <div key={i} className={`dl${l.t === '+' ? ' a' : l.t === '-' ? ' d' : ''}`}>
          <i>{l.t === '-' ? l.a : l.b}</i>
          <u>{l.t === '-' ? '−' : l.t === '+' ? '+' : ''}</u>
          <span><Code text={l.s || ' '} path={path} {...(marks.get(i) ? { mark: marks.get(i)! } : {})} /></span>
        </div>
      ))}
    </>
  )
}

function FileDiff({ f, onUndo, busy }: { f: ChangedFile; onUndo?: () => void; busy: boolean }) {
  const t = useT()
  const [sure, setSure] = useState(false)
  return (
    <section id={`diff-${f.path}`} aria-label={f.path}>
      <header className="dh">
        <b><bdi dir="ltr">{nameOf(f.path)}</bdi></b>
        <bdi dir="ltr" className="t3 clip">{dirOf(f.path)}</bdi>
        <span className="sp" />
        <Count adds={f.adds} dels={f.dels} />
        {onUndo ? (
          sure ? (
            <>
              <Button small kind="danger" disabled={busy} onClick={() => (setSure(false), onUndo())}>{t('ch_undoSure')}</Button>
              <Button small kind="ghost" onClick={() => setSure(false)}>{t('cancel')}</Button>
            </>
          ) : (
            <button className="icon-btn" disabled={busy} onClick={() => setSure(true)} aria-label={`${t('ch_undoFile')}: ${f.path}`} title={t('ch_undoFile')}><Icon name="undo" /></button>
          )
        ) : null}
      </header>
      {f.note && f.note !== 'large' ? <p className="t3 diff-note">{t(`ch_note_${f.note}` as Key)}</p> : null}
      <div className="diff-body">
        {f.hunks.map((h, i) => (
          <div key={i}>
            {h.skipped ? <div className="fold" dir="auto">{t('ch_same', { n: h.skipped })}</div> : null}
            <Hunk lines={h.lines} path={f.path} />
          </div>
        ))}
        {f.tail ? <div className="fold" dir="auto">{t('ch_same', { n: f.tail })}</div> : null}
      </div>
      {f.note === 'large' ? <p className="t3 diff-note">{t('ch_note_large')}</p> : null}
    </section>
  )
}

/** Every file this session changed, against how it was before the session: a list of files, and all of it to read. */
export function ChangesTab({ sessionId, changes, reload, canUndo, focus }: { sessionId: string; changes: Changes | null; reload: () => void; canUndo: boolean; focus?: { path: string; n: number } }) {
  const t = useT()
  const { prefs, setPrefs } = usePrefs()
  const { act, busy } = useAct()
  const [on, setOn] = useState<string | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const files = changes?.files ?? []
  const go = (path: string): void => {
    setOn(path)
    const el = document.getElementById(`diff-${path}`)
    if (el && scroll.current) scroll.current.scrollTo({ top: el.offsetTop })
  }
  // A step in the thread points here: the path may be absolute or start with ./
  useEffect(() => {
    if (!focus || !files.length) return
    const want = focus.path.replace(/^\.\//, '')
    const hit = files.find((f) => f.path === want) ?? files.find((f) => want.endsWith(`/${f.path}`)) ?? files.find((f) => f.path.endsWith(`/${want}`))
    if (hit) go(hit.path)
  }, [focus?.n, files.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const undo = async (path: string): Promise<void> => {
    const r = await act(`undo:${path}`, () => api<{ failed: Array<{ why: string }> }>('POST', `/api/sessions/${encodeURIComponent(sessionId)}/undo`, { path }), t('ch_undoneFile', { f: nameOf(path) }))
    if (r) reload()
  }
  if (!changes) return <p className="t3 pad">{t('loading')}</p>
  if (!files.length) return <div className="nothing"><h2>{t('ch_none')}</h2><p className="t2">{t('ch_noneHelp')}</p></div>
  const dirs = [...new Set(files.map((f) => dirOf(f.path)))]
  return (
    <div className="rev">
      <nav className="tree" aria-label={t('tab_changes')}>
        <div className="tree-sum"><Count adds={changes.adds} dels={changes.dels} /></div>
        {dirs.map((d) => (
          <div key={d || '.'}>
            {d ? <div className="fl t2"><Icon name="folder" size={14} /><bdi dir="ltr" className="clip">{d}</bdi></div> : null}
            {files.filter((f) => dirOf(f.path) === d).map((f) => (
              <button key={f.path} className={`fl${d ? ' in' : ''}${(on ?? files[0]!.path) === f.path ? ' on' : ''}`} onClick={() => go(f.path)}>
                <bdi dir="ltr" className="clip">{nameOf(f.path)}</bdi>
                <span className="sp" />
                <span className="t3" title={t(`chs_${f.status}` as Key)}>{LETTER[f.status]}</span>
              </button>
            ))}
          </div>
        ))}
        <p className="t3 small tree-note">{t('ch_onlyTools')}</p>
        <label className="gate-check small t2"><input type="checkbox" checked={prefs.wrap} onChange={(e) => setPrefs({ wrap: e.target.checked })} /> {t('l_wrap')}</label>
      </nav>
      <div className={`diff${prefs.wrap ? ' wrap' : ''}`} ref={scroll} tabIndex={0} dir="ltr">
        {files.map((f) => <FileDiff key={f.path} f={f} busy={!!busy} {...(canUndo && f.note !== 'unsaved' ? { onUndo: () => void undo(f.path) } : {})} />)}
      </div>
    </div>
  )
}
