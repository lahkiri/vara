import { useEffect, useState } from 'react'
import { api, auth } from '../api'
import { useT } from '../i18n'
import { Icon } from './ui'

/** One file or folder in a session's working folder (src/server/file-tree.ts). */
export interface TreeEntry {
  path: string
  name: string
  dir: boolean
  size: number
  modified: string
  items: number
}
type Read = { text: string; truncated: boolean; size: number } | { binary: true; size: number }
type Preview = { kind: 'text'; text: string; truncated: boolean } | { kind: 'image'; url: string } | { kind: 'none' } | { kind: 'loading' } | { kind: 'error'; message: string }

const IMAGE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }
const BINARY = new Set(['pdf', 'zip', 'gz', 'tgz', 'xz', '7z', 'rar', 'apk', 'jar', 'so', 'exe', 'bin', 'class', 'woff', 'woff2', 'ttf', 'otf', 'ico', 'sqlite', 'db', 'mp4', 'webm', 'mkv', 'mov', 'mp3', 'm4a', 'ogg', 'wav', 'flac'])
const ext = (name: string): string => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '')

/** 812 B, 2.1 KB, 5.4 MB: Western digits, the same in both languages. */
export function fileSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}

const parentOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

/** The file's bytes, fetched with the owner's token (a plain link would carry no token). */
async function bytes(sessionId: string, path: string): Promise<Blob> {
  const r = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/tree-file/raw?path=${encodeURIComponent(path)}`, { headers: { authorization: `Bearer ${auth.get() ?? ''}` } })
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${r.status}`)
  return r.blob()
}

async function download(sessionId: string, e: TreeEntry): Promise<void> {
  const b = await bytes(sessionId, e.path)
  // Saved as a file, never opened on this origin.
  const url = URL.createObjectURL(new Blob([b], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = e.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * The session's working folder, one folder at a time: a path bar back up, a small search box, folders first with
 * their item count, and a preview (text and pictures here; anything else downloads). Owner only.
 */
export function FileBrowser({ sessionId, changed }: { sessionId: string; changed?: Set<string> }) {
  const t = useT()
  const [dir, setDir] = useState('')
  const [entries, setEntries] = useState<TreeEntry[] | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<TreeEntry[] | null>(null)
  const [open, setOpen] = useState<TreeEntry | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setEntries(null)
    api<{ entries: TreeEntry[] }>('GET', `/api/sessions/${encodeURIComponent(sessionId)}/tree?path=${encodeURIComponent(dir)}`)
      .then((r) => alive && (setEntries(r.entries), setError(null)))
      .catch((e: Error) => alive && (setEntries([]), setError(e.message)))
    return () => {
      alive = false
    }
  }, [sessionId, dir])

  useEffect(() => {
    const q = query.trim()
    if (!q) return setResults(null)
    let alive = true
    const timer = setTimeout(() => {
      api<{ entries: TreeEntry[] }>('GET', `/api/sessions/${encodeURIComponent(sessionId)}/tree?q=${encodeURIComponent(q)}`)
        .then((r) => alive && setResults(r.entries))
        .catch(() => alive && setResults([]))
    }, 200)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [sessionId, query])

  useEffect(() => {
    if (!open) return setPreview(null)
    let alive = true
    let url: string | null = null
    const e = ext(open.name)
    setPreview({ kind: 'loading' })
    if (IMAGE[e]) {
      bytes(sessionId, open.path)
        .then((b) => {
          // Only raster types we name ourselves (never SVG or HTML): a picture, nothing that can run.
          url = URL.createObjectURL(new Blob([b], { type: IMAGE[e] }))
          if (alive) setPreview({ kind: 'image', url })
        })
        .catch((err: Error) => alive && setPreview({ kind: 'error', message: err.message }))
    } else if (BINARY.has(e)) setPreview({ kind: 'none' })
    else
      api<Read>('GET', `/api/sessions/${encodeURIComponent(sessionId)}/tree-file?path=${encodeURIComponent(open.path)}`)
        .then((r) => alive && setPreview('binary' in r ? { kind: 'none' } : { kind: 'text', text: r.text, truncated: r.truncated }))
        .catch((err: Error) => alive && setPreview({ kind: 'error', message: err.message }))
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [sessionId, open])

  const go = (d: string): void => (setQuery(''), setOpen(null), setDir(d))
  const save = (e: TreeEntry): void => void download(sessionId, e).catch((err: Error) => setError(err.message))
  const steps = dir ? dir.split('/') : []
  const rows = results ?? entries

  if (open)
    return (
      <div className="fb">
        <div className="fb-head">
          <button className="icon-btn" onClick={() => setOpen(null)} aria-label={t('back')} title={t('back')}>
            <Icon name="chevron" size={16} className="fb-back" />
          </button>
          <div className="fb-title">
            <bdi className="fb-name">{open.name}</bdi>
            <span className="fb-meta">
              <bdi>{parentOf(open.path) ? `${parentOf(open.path)}/` : ''}</bdi> <bdi dir="ltr">{fileSize(open.size)}</bdi>
            </span>
          </div>
          <button className="icon-btn" onClick={() => save(open)} aria-label={t('fb_download')} title={t('fb_download')}>
            <Icon name="download" size={16} />
          </button>
        </div>
        {preview?.kind === 'text' ? (
          <>
            <pre className="fb-text" dir="ltr">
              {preview.text}
            </pre>
            {preview.truncated ? <p className="muted small">{t('fb_truncated')}</p> : null}
          </>
        ) : preview?.kind === 'image' ? (
          <div className="fb-image">
            <img src={preview.url} alt={open.name} />
          </div>
        ) : preview?.kind === 'none' ? (
          <div className="fb-empty">
            <p>{t('fb_noPreview')}</p>
            <button className="btn" onClick={() => save(open)}>
              <Icon name="download" size={15} /> {t('fb_download')}
            </button>
          </div>
        ) : preview?.kind === 'error' ? (
          <div className="inline-error">{preview.message}</div>
        ) : (
          <p className="muted small">{t('loading')}</p>
        )}
      </div>
    )

  return (
    <div className="fb">
      <label className="fb-search">
        <Icon name="search" size={14} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('fb_search')} aria-label={t('fb_search')} />
        {query ? (
          <button className="icon-btn" onClick={() => setQuery('')} aria-label={t('clear')}>
            <Icon name="x" size={14} />
          </button>
        ) : null}
      </label>
      {results === null ? (
        <nav className="fb-path" aria-label={t('fb_path')}>
          <button className={steps.length ? '' : 'on'} onClick={() => go('')} disabled={!steps.length}>
            {t('fb_root')}
          </button>
          {steps.map((s, i) => {
            const to = steps.slice(0, i + 1).join('/')
            const last = i === steps.length - 1
            return (
              <span key={to} className="fb-step">
                <Icon name="chevron" size={12} className="fb-sep" />
                <button className={last ? 'on' : ''} disabled={last} onClick={() => go(to)}>
                  <bdi>{s}</bdi>
                </button>
              </span>
            )
          })}
        </nav>
      ) : null}
      {error ? <div className="inline-error">{/home or system folder/.test(error) ? t('fb_tooWide') : error}</div> : null}
      {rows === null ? (
        <p className="muted small">{t('loading')}</p>
      ) : rows.length === 0 ? (
        <p className="muted small fb-none">{results ? t('fb_noMatch') : dir ? t('fb_emptyDir') : t('fb_none')}</p>
      ) : (
        <ul className="fb-list">
          {rows.map((e) => (
            <li key={e.path}>
              <button className="fb-row" onClick={() => (e.dir ? go(e.path) : setOpen(e))}>
                <Icon name={e.dir ? 'folder' : 'file'} size={16} className={e.dir ? 'fb-dir' : 'fb-file'} />
                <span className="fb-main">
                  <bdi className="fb-name">{e.name}</bdi>
                  <span className="fb-meta">
                    {results && parentOf(e.path) ? <bdi>{parentOf(e.path)}/ · </bdi> : null}
                    {e.dir ? t('fb_items', { n: Math.max(e.items, 0) }) : <bdi dir="ltr">{fileSize(e.size)}</bdi>}
                  </span>
                </span>
                {changed?.has(e.path) ? <span className="fb-changed" title={t('fb_changed')} /> : null}
                {e.dir ? <Icon name="chevron" size={14} className="fb-go" /> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
