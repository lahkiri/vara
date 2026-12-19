import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { parseServeSettings } from '../src/server/daemon.js'
import { readHidden } from '../src/security/hidden-input.js'

// Audit 2026-12-19: `serve --local` did nothing against VARA_BIND, and `secret set` echoed the secret.
describe('serve --local', () => {
  it('listens on this machine only even when VARA_BIND says otherwise', () => {
    const s = parseServeSettings(['--local'], { VARA_BIND: '0.0.0.0' })
    expect(s.bind).toBe('127.0.0.1')
    expect(s.warnings.join('\n')).toContain('ignoring VARA_BIND=0.0.0.0')
  })
  it('refuses to be combined with a wider listener', () => {
    expect(() => parseServeSettings(['--local', '--lan'], {})).toThrow(/either --local/)
    expect(() => parseServeSettings(['--local', '--bind', '0.0.0.0'], {})).toThrow(/either --local/)
  })
  it('VARA_BIND still applies without --local', () => {
    expect(parseServeSettings([], { VARA_BIND: '0.0.0.0' }).bind).toBe('0.0.0.0')
  })
})

function fakeTty(): PassThrough & { isTTY: boolean; raw: boolean[]; setRawMode: (on: boolean) => void } {
  const s = new PassThrough() as PassThrough & { isTTY: boolean; raw: boolean[]; setRawMode: (on: boolean) => void }
  s.isTTY = true
  s.raw = []
  s.setRawMode = (on) => void s.raw.push(on)
  return s
}

describe('secret input', () => {
  it('never shows what is typed at a terminal', async () => {
    const input = fakeTty()
    const output = new PassThrough()
    let shown = ''
    output.on('data', (d) => (shown += String(d)))
    const p = readHidden('Value for KEY (hidden): ', input, output)
    input.write('sk-sec')
    input.write('retX\u007f-123\r')
    expect(await p).toBe('sk-secret-123')
    expect(shown).toContain('Value for KEY')
    expect(shown).not.toContain('sk-')
    expect(input.raw).toEqual([true, false])
  })
  it('Ctrl-C cancels', async () => {
    const input = fakeTty()
    const p = readHidden('? ', input, new PassThrough())
    input.write('abc\u0003')
    await expect(p).rejects.toThrow('cancelled')
  })
  it('reads piped input up to the line break', async () => {
    const input = new PassThrough()
    const p = readHidden('? ', input, new PassThrough())
    input.end('piped-value\nnext')
    expect(await p).toBe('piped-value')
  })
})
