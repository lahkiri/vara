/**
 * The README pictures of the terminal interface: the real one (demo-tui.tsx) in a real terminal (tmux), its cells drawn
 * as HTML in IBM Plex Mono and photographed.
 *
 *   npx tsx scripts/capture-terminal.ts         → docs/img/term-*.png      (needs tmux)
 *   OUT=<folder> SCALE=4 npx tsx scripts/capture-terminal.ts   → the same, larger, for a video
 *   npx tsx scripts/capture-terminal.ts --gif   → docs/img/tui.gif         (needs tmux and ffmpeg)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openBrowser, sleep } from './demo-browser.js'
import { TAX } from './demo-story.js'

const FG = '#ECEDEE'
const BG = '#0E0F10'
const gif = process.argv.includes('--gif')
const out = process.env['OUT'] ?? join('docs', 'img')
const dir = mkdtempSync(join(tmpdir(), 'vara-term-'))
const tmux = (...args: string[]): string => execFileSync('tmux', ['-L', 'vara-shots', ...args], { encoding: 'utf8' })
const screen = (): string => tmux('capture-pane', '-e', '-p', '-N', '-t', 'v').replace(/\n$/, '')
const plain = (): string => tmux('capture-pane', '-p', '-t', 'v')
const type = (text: string): void => void tmux('send-keys', '-t', 'v', '-l', text)
const key = (...keys: string[]): void => keys.forEach((k) => tmux('send-keys', '-t', 'v', k))

/** ANSI cells as HTML: 24-bit colours, weight, inverse. The interface uses nothing else. */
export function toHtml(ansi: string): string {
  let fg: string | null = null
  let bg: string | null = null
  let bold = false
  let inverse = false
  const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return ansi.split('\n').map((line) => {
    let row = ''
    for (const part of line.split(/(\x1b\[[0-9;]*m)/)) {
      const sgr = /^\x1b\[([0-9;]*)m$/.exec(part)
      if (!sgr) {
        if (!part) continue
        const [f, b] = inverse ? [bg ?? BG, fg ?? FG] : [fg ?? FG, bg]
        // A full block is a cell of its colour, so columns of a chart have no gaps between rows.
        row += `<span style="color:${f};${/^█+$/.test(part) ? `background:${f};` : b ? `background:${b};` : ''}${bold ? 'font-weight:500;' : ''}">${esc(part)}</span>`
        continue
      }
      const c = sgr[1]!.split(';').map(Number)
      for (let i = 0; i < c.length; i++) {
        const v = c[i]!
        if (v === 0) ((fg = bg = null), (bold = inverse = false))
        else if (v === 1) bold = true
        else if (v === 22) bold = false
        else if (v === 7) inverse = true
        else if (v === 27) inverse = false
        else if (v === 39) fg = null
        else if (v === 49) bg = null
        else if ((v === 38 || v === 48) && c[i + 1] === 2) {
          const rgb = `rgb(${c.slice(i + 2, i + 5).join(',')})`
          if (v === 38) fg = rgb
          else bg = rgb
          i += 4
        }
      }
    }
    return `<div>${row || '&nbsp;'}</div>`
  }).join('')
}

const font = (w: number): string => pathToFileURL(resolve(`ui/fonts/plex-mono-${w}.woff2`)).href
const page = join(dir, 'term.html')
const COLS = Number(process.env['COLS'] ?? 112)
const ROWS = Number(process.env['ROWS'] ?? (gif ? 34 : 36))
const width = COLS * 8.4 + 28
writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:M;src:url(${font(400)});font-weight:400}@font-face{font-family:M;src:url(${font(500)});font-weight:500}
html,body{margin:0;background:${BG};overflow:hidden}#t{padding:14px}#t div{font:14px/20px M;white-space:pre;height:20px}#t span{display:inline-block;height:20px;vertical-align:top}</style><div id="t"></div>`)

const b = await openBrowser()
const draw = (ansi: string) => b.evaluate(`document.getElementById('t').innerHTML = ${JSON.stringify(toHtml(ansi))}`)
const until = async (text: string, each?: () => Promise<void>, ms = 90_000): Promise<void> => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (plain().includes(text)) return
    if (each) await each()
    else await sleep(200)
  }
  throw new Error(`"${text}" never came:\n${plain()}`)
}
try {
  const env = `env -u ANTHROPIC_API_KEY TERM=xterm-256color COLORTERM=truecolor FORCE_COLOR=3 PORT=7794 PACE=${gif ? 1100 : 0}`
  tmux('-f', '/dev/null', 'new-session', '-d', '-s', 'v', '-x', String(COLS), '-y', String(ROWS), `${env} npx tsx scripts/demo-tui.tsx 2>${join(dir, 'err.txt')}`)
  tmux('set', '-g', 'status', 'off')
  tmux('set', '-ga', 'terminal-overrides', ',*:Tc')
  await b.viewport(Math.ceil(width), ROWS * 20 + 28, gif ? 1 : Number(process.env['SCALE'] ?? 2))
  await b.go(pathToFileURL(page).href, 600)
  const shot = async (name: string): Promise<void> => {
    await sleep(700)
    await draw(screen())
    await b.save(join(out, name))
  }
  await until('? for the keys')
  if (gif) {
    let n = 0
    const grab = async (times = 1): Promise<void> => {
      for (let i = 0; i < times; i++) {
        const t = Date.now()
        await draw(screen())
        writeFileSync(join(dir, `f${String(n++).padStart(4, '0')}.png`), await b.png())
        await sleep(Math.max(0, 150 - (Date.now() - t)))
      }
    }
    await grab(6)
    for (const part of TAX.ask.match(/.{1,6}/g)!) (type(part), await grab())
    await grab(3)
    key('Enter')
    await until('allow once', () => grab())
    await grab(16)
    type('y')
    await grab(5)
    key('Enter')
    await until('points are proven', () => grab())
    await grab(6)
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '7', '-i', join(dir, 'f%04d.png'), '-vf', 'tpad=stop_mode=clone:stop_duration=4,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', join('docs', 'img', 'tui.gif')], { stdio: 'inherit' })
    console.log('saved docs/img/tui.gif from', n, 'frames')
  } else {
    await shot('term-home.png')
    type(TAX.ask)
    await sleep(600)
    key('Enter')
    await until('allow once')
    await shot('term-approval.png')
    type('y')
    await sleep(300)
    key('Enter')
    await until('points are proven')
    await shot('term-proof.png')
    type('/diff')
    await sleep(300)
    key('Enter')
    await shot('term-diff.png')
    key('Escape')
    await sleep(500)
    key('C-o')
    await sleep(500)
    key('Tab', 'Up')
    await shot('term-settings.png')
  }
} catch (e) {
  console.error((e as Error).message, readFileSync(join(dir, 'err.txt'), 'utf8').slice(-2000))
  process.exitCode = 1
} finally {
  try { tmux('kill-server') } catch { /* it ended by itself */ }
  await b.close()
  rmSync(dir, { recursive: true, force: true })
}
