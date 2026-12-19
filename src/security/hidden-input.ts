import type { Readable, Writable } from 'node:stream'

type Input = Readable & { isTTY?: boolean; setRawMode?: (on: boolean) => unknown }

/**
 * Ask for a secret without showing it. At a terminal the keys are read in raw mode and
 * nothing is echoed (Backspace works, Ctrl-C cancels); piped input (`echo … | vara secret set X`)
 * is read up to the first line break. Rejects with `cancelled` on Ctrl-C.
 */
export function readHidden(question: string, input: Input = process.stdin, output: Writable = process.stdout): Promise<string> {
  output.write(question)
  return new Promise((resolve, reject) => {
    let value = ''
    const tty = input.isTTY === true && typeof input.setRawMode === 'function'
    if (tty) input.setRawMode!(true)
    const finish = (v: string | null): void => {
      input.off('data', onData)
      input.off('end', onEnd)
      if (tty) input.setRawMode!(false)
      input.pause()
      output.write('\n')
      if (v === null) reject(new Error('cancelled'))
      else resolve(v)
    }
    const onData = (chunk: string | Buffer): void => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return finish(value)
        if (ch === '\u0003') return finish(null)
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1)
        else value += ch
      }
    }
    const onEnd = (): void => finish(value)
    input.on('data', onData)
    input.on('end', onEnd)
    input.resume()
  })
}
