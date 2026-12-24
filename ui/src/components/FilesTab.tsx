import { useEffect, useState } from 'react'
import { api, auth } from '../api'
import { useT } from '../i18n'
import type { Changes } from '../types'
import { Code } from './ChangesTab'
import { Button, Icon } from './ui'

/** One file or folder in a session's working folder (src/server/file-tree.ts). */
export interface TreeEntry { path: string; name: string; dir: boolean; size: number; modified: string; items: number }
type Read = { text: string; truncated: boolean; size: number } | { binary: true; size: number }
type Shown = { kind: 'text'; text: string; truncated: boolean } | { kind: 'image'; url: string } | { kind: 'none' } | { kind: 'loading' } | { kind: 'error'; message: string }

const IMAGE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }
const BINARY = new Set(['pdf', 'zip', 'gz', 'tgz', 'xz', '7z', 'rar', 'apk', 'jar', 'so', 'exe', 'bin', 'class', 'woff', 'woff2', 'ttf', 'otf', 'ico', 'sqlite', 'db', 'mp4', 'webm', 'mkv', 'mov', 'mp3', 'm4a', 'ogg', 'wav', 'flac'])
const ext = (name: string): string => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '')

interface Kept { id: string; name: string; mime: string; size: number; path?: string; there: boolean }

/** 812 B, 2.1 KB, 5.4 MB: Western digits, the same in both languages. */
export function fileSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}

const parentOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const url = (id: string, what: string, path: string): string => `/api/sessions/${encodeURIComponent(id)}/${what}?path=${encodeURIComponent(path)}`

/** The file's bytes, fetched with the owner's token (a plain link would carry no token). */
async function bytes(sessionId: string, path: string): Promise<Blob> {
  const r = await fetch(url(sessionId, 'tree-file/raw', path), { headers: { authorization: `Bearer ${auth.get() ?? ''}` } })
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${r.status}`)
  return r.blob()
}

async function download(sessionId: string, e: TreeEntry): Promise<void> {
  const b = await bytes(sessionId, e.path)
  // Saved as a file, never opened on this origin.
  const link = URL.createObjectURL(new Blob([b], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = link
  a.download = e.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(link), 10_000)
}

/** The session's folder as a tree that opens in place, and the chosen file beside it, with changed lines marked. Owner only. */
export function FilesTab({ sessionId, changes }: { sessionId: string; changes: Changes | null }) {
  const t = useT()
  const [dirs, setDirs] = useState<Record<string, TreeEntry[] | null>>({})
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set(['']))
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<TreeEntry[] | null>(null)
  const [open, setOpen] = useState<TreeEntry | null>(null)
  const [shown, setShown] = useState<Shown | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [kept, setKept] = useState<Kept[]>([])
  const reload = (): void => void api<Kept[]>('GET', `/api/sessions/${encodeURIComponent(sessionId)}/attachments`).then(setKept).catch(() => setKept([]))
  useEffect(reload, [sessionId])
  const changed = new Map((changes?.files ?? []).map((f) => [f.path, f]))

  const load = (dir: string): void => {
    api<{ entries: TreeEntry[] }>('GET', url(sessionId, 'tree', dir))
      .then((r) => (setDirs((d) => ({ ...d, [dir]: r.entries })), setError(null)))
      .catch((e: Error) => (setDirs((d) => ({ ...d, [dir]: [] })), setError(e.message)))
  }
  // New work may have made or removed files: the open folders are read again.
  useEffect(() => {
    for (const d of openDirs) load(d)
  }, [sessionId, changes]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const q = query.trim()
    if (!q) return setResults(null)
    let alive = true
    const timer = setTimeout(() => {
      api<{ entries: TreeEntry[] }>('GET', `/api/sessions/${encodeURIComponent(sessionId)}/tree?q=${encodeURIComponent(q)}`).then((r) => alive && setResults(r.entries)).catch(() => alive && setResults([]))
    }, 200)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [sessionId, query])

  useEffect(() => {
    if (!open) return setShown(null)
    let alive = true
    let made: string | null = null
    const e = ext(open.name)
    setShown({ kind: 'loading' })
    const fail = (err: Error): void => void (alive && setShown({ kind: 'error', message: err.message }))
    if (IMAGE[e]) {
      bytes(sessionId, open.path).then((b) => {
        // Only raster types we name ourselves (never SVG or HTML): a picture, nothing that can run.
        made = URL.createObjectURL(new Blob([b], { type: IMAGE[e]! }))
        if (alive) setShown({ kind: 'image', url: made })
      }).catch(fail)
    } else if (BINARY.has(e)) setShown({ kind: 'none' })
    else api<Read>('GET', url(sessionId, 'tree-file', open.path)).then((r) => alive && setShown('binary' in r ? { kind: 'none' } : { kind: 'text', text: r.text, truncated: r.truncated })).catch(fail)
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [sessionId, open])

  const toggle = (d: string): void => {
    if (!openDirs.has(d)) load(d)
    setOpenDirs((s) => {
      const n = new Set(s)
      if (!n.delete(d)) n.add(d)
      return n
    })
  }
  const row = (e: TreeEntry, depth: number, where?: string): JSX.Element => {
    const f = changed.get(e.path)
    return (
      <div key={e.path}>
        <button className={`fl${open?.path === e.path ? ' on' : ''}`} style={{ paddingInlineStart: 8 + depth * 14 }} onClick={() => (e.dir ? toggle(e.path) : setOpen(e))} {...(e.dir ? { 'aria-expanded': openDirs.has(e.path) } : {})}>
          <span className="t3"><Icon name={e.dir ? 'folder' : 'file'} size={14} /></span>
          <bdi className="clip">{e.name}</bdi>
          {where ? <bdi className="t3 clip small">{where}</bdi> : null}
          <span className="sp" />
          {f ? <span className="t3">{f.status === 'added' ? 'A' : 'M'}</span> : null}
        </button>
        {e.dir && openDirs.has(e.path) && !results ? (dirs[e.path] ?? []).map((x) => row(x, depth + 1)) : null}
      </div>
    )
  }
  const top = results ?? dirs['']
  const marks = new Set(open ? (changed.get(open.path)?.hunks ?? []).flatMap((h) => h.lines).filter((l) => l.t === '+').map((l) => l.b) : [])
  const save = (e: TreeEntry): void => void download(sessionId, e).catch((err: Error) => setError(err.message))
  return (
    <div className={`rev files-tab${open ? ' has-open' : ''}`}>
      <nav className="tree" aria-label={t('fb_title')}>
        <label className="find"><Icon name="search" size={14} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('fb_search')} aria-label={t('fb_search')} /></label>
        {error ? <p className="bad small pad">{/home or system folder/.test(error) ? t('fb_tooWide') : error}</p> : null}
        {!top ? <p className="t3 pad">{t('loading')}</p> : top.length ? top.map((e) => row(e, 0, results ? parentOf(e.path) : undefined)) : <p className="t3 pad">{results ? t('fb_noMatch') : t('fb_none')}</p>}
        {kept.length && !results ? (
          <section aria-label={t('fb_attached')}>
            <p className="t3 small pad">{t('fb_attached')}</p>
            {kept.map((f) => (
              <div key={f.id} className="fl">
                <span className="t3"><Icon name={f.mime.startsWith('image/') ? 'eye' : 'file'} size={14} /></span>
                <bdi className="clip" title={f.path ?? f.name}>{f.name}</bdi>
                <span className="t3 num small">{fileSize(f.size)}</span>
                <span className="sp" />
                <button className="icon-btn" aria-label={t('fb_removeAttached', { name: f.name })} title={t('fb_removeAttached', { name: f.name })} onClick={() => void api('DELETE', `/api/sessions/${encodeURIComponent(sessionId)}/attachments/${f.id}`).then(reload).catch((e: Error) => setError(e.message))}><Icon name="x" size={12} /></button>
              </div>
            ))}
          </section>
        ) : null}
      </nav>
      {open ? (
        <div className="diff" dir="ltr">
          <header className="dh">
            <button className="icon-btn only-narrow" onClick={() => setOpen(null)} aria-label={t('back')}><Icon name="chevron" className="flip" /></button>
            <b>{open.name}</b><span className="t3 clip">{parentOf(open.path)}</span><span className="sp" /><span className="t3 num small">{fileSize(open.size)}</span>
            <button className="icon-btn" onClick={() => save(open)} aria-label={t('fb_download')} title={t('fb_download')}><Icon name="download" /></button>
          </header>
          {shown?.kind === 'text' ? (
            <div className="diff-body">
              {shown.text.split('\n').map((l, i) => <div key={i} className={`dl${marks.has(i + 1) ? ' changed' : ''}`}><i>{i + 1}</i><u /><span><Code text={l || ' '} path={open.path} /></span></div>)}
              {shown.truncated ? <p className="t3 diff-note">{t('fb_truncated')}</p> : null}
            </div>
          ) : shown?.kind === 'image' ? <div className="file-image"><img src={shown.url} alt={open.name} /></div>
          : shown?.kind === 'none' ? <div className="nothing"><p className="t2">{t('fb_noPreview')}</p><Button icon="download" onClick={() => save(open)}>{t('fb_download')}</Button></div>
          : shown?.kind === 'error' ? <p className="bad pad">{shown.message}</p> : <p className="t3 pad">{t('loading')}</p>}
        </div>
      ) : <div className="nothing"><p className="t3">{t('fb_pick')}</p></div>}
    </div>
  )
}
