import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, open, readFile, rename, rm, stat, writeFile, readdir } from 'node:fs/promises'
import { readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { VARA_HOME, sessionDir } from '../config/paths.js'

/**
 * Attachments: images the model can look at, text / PDF files it can read, and
 * any other file (video, zip, binary…) stored for the agent's tools.
 *
 * Storage is private to the session: `~/.vara/sessions/<id>/attachments/<id>.<ext>`.
 * A file first lands in a staging folder (the session may not exist yet) and is
 * moved into the session when the message that carries it is sent. The model
 * context refers to an image only by `<image id="…" name="…"/>` and to a stored
 * file only by `<attachment id="…" …/>`; ids must match a fixed pattern and are
 * resolved INSIDE the session's own folder, so text a user (or guest) types can
 * never make the host read another path or session. A stored file is NOT sent
 * to the model as media: resolveImages turns its marker into the real path in
 * this session's attachments folder, which the file/shell tools may read (only
 * that folder, only for this session — see tools/fs-tools.ts, security/shell-reach.ts).
 * Limits: 500 MB a file (50 for a guest), 20 files a message. A file over 8 MB is never held in memory: it goes to disk
 * as it arrives and only its first bytes are looked at. An image over 5 MB is kept as a file, not shown to the model.
 */

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024
/** Guests fill somebody else's disk. */
export const MAX_GUEST_UPLOAD_BYTES = 50 * 1024 * 1024
/** Up to here a file is read whole, to show it to the model or to take its text. */
export const MAX_READ_WHOLE = 8 * 1024 * 1024
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_TEXT_CHARS = 120_000
export const MAX_ATTACHMENTS = 20

export const stagingDir: string = join(VARA_HOME, 'uploads')
const IMAGE_ID = /^[a-f0-9]{16}\.(png|jpg|gif|webp)$/
const IMAGE_REF = /<image id="([a-f0-9]{16}\.(?:png|jpg|gif|webp))"(?: name="([^"<>]{0,120})")?\/>/g
/** A stored (binary) attachment id: random hex plus a short, plain extension. Never a path. */
const FILE_ID = /^[a-f0-9]{16}\.[a-z0-9]{1,10}$/
const FILE_REF = /<attachment id="([a-f0-9]{16}\.[a-z0-9]{1,10})"(?: name="([^"<>]{0,120})")?(?: mime="([^"<>]{0,80})")?(?: size="(\d{1,10})")?\/>/g
export const isAttachmentId = (id: string): boolean => FILE_ID.test(id)

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
const EXT_OF: Record<ImageMime, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const MIME_OF: Record<string, ImageMime> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

/** The real type of an image from its first bytes — the client's claim is never trusted. SVG is refused (it can carry script). */
export function sniffImage(b: Uint8Array): ImageMime | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif'
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  return null
}

const isPdf = (b: Uint8Array): boolean => b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46

export type Prepared =
  | { kind: 'image'; name: string; mime: ImageMime; bytes: Buffer }
  | { kind: 'text'; name: string; text: string; note?: string }
  | { kind: 'binary'; name: string; mime: string; ext: string; bytes: Buffer; note: string }
  | { kind: 'rejected'; name: string; reason: string }

/** The real type of a stored file from its first bytes where that is knowable; the client's claim is never trusted. */
export function sniffBinary(b: Uint8Array): string {
  const at = (off: number, txt: string): boolean => txt.split('').every((c, i) => b[off + i] === c.charCodeAt(0))
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5 || b[2] === 7)) return 'application/zip'
  if (isPdf(b)) return 'application/pdf'
  if (b.length >= 12 && at(4, 'ftyp')) return at(8, 'qt  ') ? 'video/quicktime' : 'video/mp4'
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm'
  if (b.length >= 12 && at(0, 'RIFF') && at(8, 'AVI ')) return 'video/x-msvideo'
  if (b.length >= 12 && at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav'
  if (b.length >= 4 && at(0, 'OggS')) return 'audio/ogg'
  if (b.length >= 3 && at(0, 'ID3')) return 'audio/mpeg'
  if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return 'application/gzip'
  if (b.length >= 6 && (at(0, 'Rar!') || at(0, '7z\xbc\xaf\x27\x1c'))) return 'application/octet-stream'
  return 'application/octet-stream'
}

const BIG_IMAGE_NOTE = `an image over ${MAX_IMAGE_BYTES / 1024 / 1024} MB: kept as a file, not shown to the model; the agent tools can make it smaller and look at it`
const BINARY_NOTE = 'stored as a file for the agent tools; it is not shown to the model as media'

function binaryOf(name: string, bytes: Buffer, note = BINARY_NOTE): Prepared {
  const rawExt = extname(name).slice(1).toLowerCase()
  const ext = /^[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : 'bin'
  return { kind: 'binary', name, mime: sniffImage(bytes) ?? sniffBinary(bytes), ext, bytes, note }
}

/** Decide what a file is and whether it may be attached. Pure: no disk access. */
export function prepareAttachment(name: string, bytes: Buffer): Prepared {
  const clean = safeName(name)
  if (bytes.length === 0) return { kind: 'rejected', name: clean, reason: 'the file is empty' }
  if (bytes.length > MAX_UPLOAD_BYTES) return { kind: 'rejected', name: clean, reason: `larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` }
  const mime = sniffImage(bytes)
  if (mime) {
    if (bytes.length > MAX_IMAGE_BYTES) return binaryOf(clean, bytes, BIG_IMAGE_NOTE)
    return { kind: 'image', name: clean, mime, bytes }
  }
  if (isPdf(bytes)) {
    const text = extractPdfText(bytes)
    if (text.trim().length >= 20) return clip(clean, text, 'text extracted from the PDF (layout and images are not included)')
    // Scanned/encrypted: keep the file itself; the agent's tools can try, the model is not shown it.
    return binaryOf(clean, bytes, 'no readable text could be extracted from this PDF (scanned or encrypted); stored as a file for the agent tools, not shown to the model')
  }
  // A known binary signature (zip, video, audio, gzip) is stored even if this sample has no NUL byte.
  if (sniffBinary(bytes) !== 'application/octet-stream') return binaryOf(clean, bytes)
  if (bytes.includes(0)) return binaryOf(clean, bytes)
  if (/^<svg|^<\?xml/i.test(bytes.subarray(0, 64).toString('utf8').trimStart())) {
    // Never inlined or rendered (it can carry script); stored as a plain file the tools can read as text.
    return binaryOf(clean, bytes, 'SVG is stored as a file, never rendered or inlined; the agent tools can read its text')
  }
  return clip(clean, bytes.toString('utf8'))
}

function clip(name: string, text: string, note?: string): Prepared {
  if (text.length <= MAX_TEXT_CHARS) return { kind: 'text', name, text, ...(note ? { note } : {}) }
  const cut = `first ${MAX_TEXT_CHARS} of ${text.length} characters${note ? `; ${note}` : ''}`
  return { kind: 'text', name, text: text.slice(0, MAX_TEXT_CHARS), note: cut }
}

export function safeName(name: string): string {
  const base = basename(name.replace(/\\/g, '/')).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 80)
  return base || 'file'
}

/** `<file>` block for text-like attachments. The body cannot close the tag early. */
export function fileBlock(name: string, text: string, note?: string, saved?: string): string {
  const body = text.replace(/<\/file>/gi, '<\\/file>')
  return `<file name="${safeName(name)}"${saved ? ` saved="${saved}"` : ''}${note ? ` note="${note.replace(/"/g, "'")}"` : ''}>\n${body}\n</file>`
}

/** What a user types must not be able to forge an attachment reference. */
export function neutralize(text: string): string {
  return text.replace(/<image id=/gi, '<image_ id=').replace(/<attachment id=/gi, '<attachment_ id=').replace(/(<file\b[^>]*?) saved=/gi, '$1 saved_=')
}

export const imageMarker = (id: string, name: string): string => `<image id="${id}" name="${safeName(name).replace(/"/g, '')}"/>`

export function imageRefs(text: string): Array<{ id: string; name: string }> {
  const out: Array<{ id: string; name: string }> = []
  for (const m of text.matchAll(IMAGE_REF)) out.push({ id: m[1]!, name: m[2] ?? 'image' })
  return out
}

export const attachmentMarker = (id: string, name: string, mime: string, size: number): string =>
  `<attachment id="${id}" name="${safeName(name).replace(/"/g, '')}" mime="${mime.replace(/[^\w.+/-]/g, '')}" size="${size}"/>`

export function attachmentRefs(text: string): Array<{ id: string; name: string; mime: string; size: number }> {
  const out: Array<{ id: string; name: string; mime: string; size: number }> = []
  for (const m of text.matchAll(FILE_REF)) out.push({ id: m[1]!, name: m[2] ?? 'file', mime: m[3] ?? 'application/octet-stream', size: Number(m[4] ?? 0) })
  return out
}

/* ---------- staging and session storage ---------- */

export interface Staged {
  /** Marker (`<image …/>` / `<attachment …/>`) or file block to append to the message. */
  block: string
  kind: 'image' | 'text' | 'binary'
  name: string
  size: number
  /** Staged file id (images and stored files). */
  id?: string
  mime?: string
  note?: string
}

/** Put a prepared attachment where it can wait for its message. Images and stored files go to staging; text is inlined. */
export async function stage(p: Prepared, dir: string = stagingDir, original?: Buffer): Promise<Staged> {
  if (p.kind === 'rejected') throw new Error(`${p.name}: ${p.reason}`)
  if (p.kind === 'text' && original) {
    // Its text goes into the message; the file itself is kept too, so that the agent can work on it and the person finds it.
    await mkdir(dir, { recursive: true })
    const ext = extname(p.name).slice(1).toLowerCase()
    const id = `${randomBytes(8).toString('hex')}.${/^[a-z0-9]{1,10}$/.test(ext) ? ext : 'txt'}`
    await writeFile(join(dir, id), original, { mode: 0o600 })
    return { block: fileBlock(p.name, p.text, p.note, id), kind: 'text', name: p.name, size: original.length, id, ...(p.note ? { note: p.note } : {}) }
  }
  if (p.kind === 'text') return { block: fileBlock(p.name, p.text, p.note), kind: 'text', name: p.name, size: p.text.length, ...(p.note ? { note: p.note } : {}) }
  await mkdir(dir, { recursive: true })
  const ext = p.kind === 'image' ? EXT_OF[p.mime] : p.ext
  const id = `${randomBytes(8).toString('hex')}.${ext}`
  await writeFile(join(dir, id), p.bytes, { mode: 0o600 })
  if (p.kind === 'image') return { block: imageMarker(id, p.name), kind: 'image', name: p.name, size: p.bytes.length, id, mime: p.mime }
  return { block: attachmentMarker(id, p.name, p.mime, p.bytes.length), kind: 'binary', name: p.name, size: p.bytes.length, id, mime: p.mime, note: p.note }
}

/**
 * A file that is already on disk. A small one is judged like any other; a large one stays where it is and is moved (or,
 * with `keep`, copied) into staging, after a look at its first bytes only.
 */
export async function stageFile(name: string, path: string, opts: { dir?: string; keep?: boolean; max?: number; /** False: its text is enough, the file is in the project already. */ copy?: boolean } = {}): Promise<Staged> {
  const dir = opts.dir ?? stagingDir
  const max = opts.max ?? MAX_UPLOAD_BYTES
  const clean = safeName(name)
  const { size } = await stat(path)
  if (size > max) throw new Error(`${clean}: larger than ${max / 1024 / 1024} MB`)
  if (size <= MAX_READ_WHOLE) {
    const bytes = await readFile(path)
    const staged = await stage(prepareAttachment(name, bytes), dir, opts.copy === false ? undefined : bytes)
    if (!opts.keep) await rm(path, { force: true })
    return staged
  }
  const head = Buffer.alloc(64)
  const f = await open(path, 'r')
  try {
    await f.read(head, 0, head.length, 0)
  } finally {
    await f.close()
  }
  const p = binaryOf(clean, head, sniffImage(head) ? BIG_IMAGE_NOTE : 'a large file: stored for the agent tools, not shown to the model')
  if (p.kind !== 'binary') throw new Error(`${clean}: could not be stored`)
  const mime = sniffImage(head) ?? p.mime
  await mkdir(dir, { recursive: true })
  const id = `${randomBytes(8).toString('hex')}.${p.ext}`
  if (opts.keep) await copyFile(path, join(dir, id))
  else await rename(path, join(dir, id))
  return { block: attachmentMarker(id, clean, mime, size), kind: 'binary', name: clean, size, id, mime, note: p.note }
}

export function attachmentsDir(sessionId: string): string {
  return join(sessionDir(sessionId), 'attachments')
}

/** A file a person attached to this chat: what it was called, and where the agent and the person find it. */
export interface KeptFile {
  id: string
  name: string
  mime: string
  size: number
  at: string
  /** Its place in the chat's folder ("uploads/plan.pdf"); absent where the chat works in somebody's project: then it is only in VARA's own store. */
  path?: string
}
const SAVED_REF = /<file name="([^"]{1,200})" saved="([a-f0-9]{16}\.[a-z0-9]{1,10})"/g
const indexFile = (sessionId: string): string => join(attachmentsDir(sessionId), 'index.json')

export function keptFiles(sessionId: string): KeptFile[] {
  try {
    return JSON.parse(readFileSync(indexFile(sessionId), 'utf8')) as KeptFile[]
  } catch {
    return []
  }
}

/** Remove one, from the store and from the chat's folder. False: there is none. */
export async function dropFile(sessionId: string, id: string, folder: string): Promise<boolean> {
  const list = keptFiles(sessionId)
  const f = list.find((x) => x.id === id)
  if (!f) return false
  await rm(join(attachmentsDir(sessionId), id), { force: true })
  if (f.path) await rm(join(folder, f.path), { force: true })
  cache.delete(`${sessionId}/${id}`)
  await writeFile(indexFile(sessionId), JSON.stringify(list.filter((x) => x.id !== id)))
  return true
}

/**
 * Move the staged files a message refers to into the session's own store, and write down what each is. Unknown ids are
 * left alone (they simply will not resolve). With `folder`, a folder VARA made for this chat alone, each is also put into
 * `uploads/` there under its own name.
 */
export async function adoptStaged(sessionId: string, text: string, from: string = stagingDir, folder?: string): Promise<string[]> {
  const moved: string[] = []
  const dest = attachmentsDir(sessionId)
  const refs = [...imageRefs(text), ...attachmentRefs(text), ...[...text.matchAll(SAVED_REF)].map((m) => ({ id: m[2]!, name: m[1]! }))].slice(0, MAX_ATTACHMENTS)
  const index = keptFiles(sessionId)
  for (const { id, name } of refs) {
    if (!FILE_ID.test(id)) continue
    try {
      await mkdir(dest, { recursive: true })
      await rename(join(from, id), join(dest, id))
      moved.push(id)
      const { size } = await stat(join(dest, id))
      const path = folder ? await place(join(dest, id), folder, name).catch(() => undefined) : undefined
      index.push({ id, name: safeName(name), mime: mimeOfId(id) ?? attachmentRefs(text).find((r) => r.id === id)?.mime ?? 'text/plain', size, at: new Date().toISOString(), ...(path ? { path } : {}) })
    } catch {
      /* not staged here (already adopted, or never existed) */
    }
  }
  if (moved.length) await writeFile(indexFile(sessionId), JSON.stringify(index)).catch(() => {})
  return moved
}

async function place(file: string, folder: string, name: string): Promise<string> {
  const dir = join(folder, 'uploads')
  await mkdir(dir, { recursive: true })
  const clean = safeName(name).replace(/^\.+/, '') || 'file'
  const ext = extname(clean)
  for (let i = 1; ; i++) {
    const as = i === 1 ? clean : `${clean.slice(0, clean.length - ext.length)} (${i})${ext}`
    try {
      await copyFile(file, join(dir, as), constants.COPYFILE_EXCL)
      return `uploads/${as}`
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || i > 999) throw err
    }
  }
}

/** Staged files older than `maxAgeMs` that no message claimed. */
export async function sweepStaging(maxAgeMs = 24 * 3_600_000, dir: string = stagingDir): Promise<number> {
  let n = 0
  try {
    for (const f of await readdir(dir)) {
      const full = join(dir, f)
      const st = await stat(full).catch(() => null)
      if (st && Date.now() - st.mtimeMs > maxAgeMs) {
        await rm(full, { force: true })
        n++
      }
    }
  } catch {
    /* no staging folder yet */
  }
  return n
}

export interface ImageBlock {
  mime: ImageMime
  /** base64, no prefix. */
  data: string
  name: string
}

const cache = new Map<string, ImageBlock>()

/** Load an image of a session for the model. Only ids inside the session's own attachments folder resolve. */
export function loadImage(sessionId: string, id: string, name = 'image'): ImageBlock | null {
  if (!IMAGE_ID.test(id)) return null
  const key = `${sessionId}/${id}`
  const hit = cache.get(key)
  if (hit) return hit
  let block: ImageBlock | null = null
  try {
    const buf = readFileSync(join(attachmentsDir(sessionId), id))
    const mime = sniffImage(buf)
    if (mime && buf.length <= MAX_IMAGE_BYTES) block = { mime, data: buf.toString('base64'), name }
  } catch {
    block = null
  }
  // Only successes are remembered: a file that is not there yet (still being adopted) must be found next time.
  if (block) {
    if (cache.size > 64) cache.clear()
    cache.set(key, block)
  }
  return block
}

export async function readAttachment(sessionId: string, id: string): Promise<{ mime: string; bytes: Buffer; inline: boolean; /** Set for a large file instead of its bytes. */ path?: string; size: number } | null> {
  if (!FILE_ID.test(id)) return null
  try {
    const path = join(attachmentsDir(sessionId), id)
    const { size } = await stat(path)
    if (size > MAX_READ_WHOLE) return { mime: 'application/octet-stream', bytes: Buffer.alloc(0), inline: false, path, size }
    const bytes = await readFile(path)
    const img = sniffImage(bytes)
    // Only a real image is ever served inline; everything else downloads as bytes, never rendered on this origin.
    if (img && IMAGE_ID.test(id)) return { mime: img, bytes, inline: true, size }
    return { mime: 'application/octet-stream', bytes, inline: false, size }
  } catch {
    return null
  }
}

/** The agent-accessible path of a stored attachment of THIS session, or null for anything else. */
export function attachmentPath(sessionId: string, id: string): string | null {
  return FILE_ID.test(id) ? join(attachmentsDir(sessionId), id) : null
}

export const mimeOfId = (id: string): ImageMime | undefined => MIME_OF[extname(id).slice(1)]

/**
 * The images of a message for a model: with vision they become blocks; without,
 * the marker is replaced by an honest one-line note so the model does not guess.
 */
export function resolveImages(sessionId: string, content: string, vision: boolean, who?: { model: string; others: string[] }): { content: string; images: ImageBlock[] } {
  const refs = imageRefs(content)
  const files = attachmentRefs(content)
  const saved = content.includes(' saved="')
  if (!refs.length && !files.length && !saved) return { content, images: [] }
  const images: ImageBlock[] = []
  const index = keptFiles(sessionId)
  /** Where the agent's tools find it, and only there: it is never to be searched for. */
  const where = (id: string): string => index.find((f) => f.id === id)?.path ?? attachmentPath(sessionId, id) ?? ''
  let text = saved ? content.replace(/(<file name="[^"]{1,200}") saved="([a-f0-9]{16}\.[a-z0-9]{1,10})"/g, (_, head: string, id: string) => `${head} path="${where(id)}"`) : content
  for (const f of files.slice(0, MAX_ATTACHMENTS)) {
    const marker = attachmentMarker(f.id, f.name, f.mime, f.size)
    const path = attachmentPath(sessionId, f.id)
    let exists = false
    try { exists = !!path && statSync(path).isFile() && statSync(path).size <= MAX_UPLOAD_BYTES } catch { exists = false }
    text = text.replace(marker, exists && path
      ? `[attached file "${f.name}" (${f.mime}, ${f.size} bytes) saved at ${where(f.id)} — it was not sent to you as media; use your tools on that exact path to inspect it (for a zip, list/extract it with the shell; for a video, probe/extract frames with the shell if the tools exist). Do not claim to have seen or heard it unless a tool actually read it.]`
      : `[attached file "${f.name}" could not be loaded]`)
  }
  for (const r of refs) {
    const marker = imageMarker(r.id, r.name)
    const label = (suffix: string) => `[image "${r.name}" ${suffix}]`
    const block = vision ? loadImage(sessionId, r.id, r.name) : null
    if (block && images.length < MAX_ATTACHMENTS) {
      images.push(block)
      text = text.replace(marker, label(`attached below; the file is ${where(r.id)}`))
    } else {
      const at = where(r.id)
      const there = !!at && index.some((f) => f.id === r.id)
      text = text.replace(marker, label(!there && vision ? 'could not be loaded: say so and ask for it again' : `arrived and is saved at ${at}. ${vision ? 'It could not be shown to you' : `You, the model in use${who ? ` (${who.model})` : ''}, cannot see pictures`}. Do not look for it anywhere else and do not guess what it shows: tell the user in one sentence that this model cannot see pictures${who?.others.length ? `, and that these models they have can: ${who.others.join(', ')} (the model is chosen under the message box)` : ' and that a model that can is chosen under the message box'}. What needs no eyes (size, format, converting, moving it) you can do with your tools`))
    }
  }
  // Markers whose name contained odd characters are left as typed: harmless text.
  return { content: text, images }
}

/* ---------- PDF text (no dependency; best effort) ---------- */

/** Text of the simple, text-based PDFs: Flate or plain content streams with Tj / TJ operators. Scanned or encrypted PDFs yield little or nothing. */
export function extractPdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1')
  if (/\/Encrypt\b/.test(raw)) return ''
  const out: string[] = []
  const re = /stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length
    const end = raw.indexOf('endstream', start)
    if (end < 0) break
    re.lastIndex = end
    const head = raw.slice(Math.max(0, m.index - 300), m.index)
    let body: string
    try {
      const chunk = pdf.subarray(start, end)
      body = /FlateDecode/.test(head) ? inflateSync(chunk).toString('latin1') : chunk.toString('latin1')
    } catch {
      continue
    }
    if (!/\bBT\b/.test(body)) continue
    for (const bt of body.matchAll(/BT([\s\S]*?)ET/g)) {
      let line = ''
      for (const op of bt[1]!.matchAll(/\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'|")|(T\*|Td|TD|T[mM])\b/g)) {
        if (op[3]) {
          if (op[3] !== 'Tm' && op[3] !== 'TM') line += '\n'
          continue
        }
        if (op[1] !== undefined) {
          for (const item of op[1].matchAll(/\(((?:[^()\\]|\\.)*)\)|(-?\d+(?:\.\d+)?)/g)) {
            if (item[1] !== undefined) line += unescapePdf(item[1])
            else if (Number(item[2]) < -200) line += ' '
          }
        } else if (op[2] !== undefined) line += unescapePdf(op[2])
      }
      if (line.trim()) out.push(line.replace(/\n{2,}/g, '\n').trim())
    }
  }
  return out.join('\n')
}

function unescapePdf(s: string): string {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c: string) => {
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8))
    return ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' } as Record<string, string>)[c] ?? c
  })
}
