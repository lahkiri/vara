import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import qrcode from 'qrcode-generator'
import { hostDir } from '../config/paths.js'
import { PairedDevices, pairingLink } from './paired.js'

/**
 * A QR code for a terminal, two rows per line with half blocks. Light squares are drawn, dark ones left blank,
 * so it reads correctly on a dark terminal (on a light one it is inverted; the VARA app reads both).
 */
export function terminalQr(text: string): string {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  const n = q.getModuleCount()
  const margin = 2
  const dark = (r: number, c: number): boolean => r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c)
  const lines: string[] = []
  for (let r = -margin; r < n + margin; r += 2) {
    let line = ''
    for (let c = -margin; c < n + margin; c++) {
      const top = !dark(r, c)
      const bottom = !dark(r + 1, c)
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' '
    }
    lines.push(line)
  }
  return lines.join('\n')
}

interface RunningHost {
  pid: number
  port: number
  baseUrl: string
  lanUrl?: string
  remoteUrl?: string
}

function runningHost(): RunningHost | null {
  try {
    const info = JSON.parse(readFileSync(join(hostDir, 'running.json'), 'utf8')) as RunningHost
    process.kill(info.pid, 0)
    return info
  } catch {
    return null
  }
}

const when = (ms: number): string => new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'

/** `vara devices [list] | revoke <id> | pair` — phones and tablets paired with this host. */
export async function devicesCommand(args: string[], io: { out?: (s: string) => void; ask?: (q: string) => Promise<string> } = {}): Promise<void> {
  const out = io.out ?? ((s: string) => console.log(s))
  mkdirSync(hostDir, { recursive: true })
  const store = new PairedDevices(hostDir)
  const sub = args[0] ?? 'list'

  if (sub === 'list') {
    const list = store.list()
    out(`This host's key fingerprint: ${store.fingerprint()}`)
    if (!list.length) out('No paired devices. Pair a phone: vara devices pair')
    for (const d of list) out(`* ${d.id}  ${d.name.padEnd(20)} ${d.alg.padEnd(8)} paired ${when(d.createdAt)}  last seen ${when(d.lastSeen)}`)
    return
  }

  if (sub === 'revoke') {
    const id = args[1]
    if (!id) throw new Error('Usage: vara devices revoke <id>   (ids: vara devices)')
    out(store.revoke(id) ? `Revoked ${id}. A running host refuses its token now and cuts its open streams within seconds.` : `No paired device ${id}`)
    return
  }

  if (sub === 'pair') {
    const host = runningHost()
    if (!host) throw new Error('No host is running. Start one where your phone can reach it first: vara ui --lan   (or vara serve --lan)')
    const address = host.lanUrl
    if (!address) throw new Error('The running host only listens on this computer, so a phone cannot reach it. Restart it with --lan (same Wi-Fi), then pair; after that the public link works too.')
    const { code, expiresAt, fingerprint } = store.startPairing()
    const link = pairingLink(address, code, fingerprint, host.remoteUrl)
    out('Scan this with the VARA app (Pair a computer → Scan):\n')
    out(terminalQr(link))
    out(`\nOr type it in the app:  address ${address}   code ${code}   fingerprint ${fingerprint}`)
    out(`The code works once, until ${when(expiresAt)}. The phone must be on the same network for this first step.`)
    out('Waiting for the phone… (Ctrl-C to stop)')
    const ask = io.ask ?? (async (q: string) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      try {
        return await rl.question(q)
      } finally {
        rl.close()
      }
    })
    const seen = new Set<string>()
    for (;;) {
      if (Date.now() > expiresAt + 5 * 60_000) {
        out('The code expired with nobody waiting. Run vara devices pair again.')
        return
      }
      const req = store.waiting().find((r) => !seen.has(r.id))
      if (!req) {
        await new Promise((r) => setTimeout(r, 1000))
        continue
      }
      seen.add(req.id)
      out(`\n"${req.name}" asks to pair. Its key: ${req.keyFingerprint}`)
      out('Check that the phone shows the same key fingerprint. Accept only a device you hold.')
      const answer = (await ask('Accept? [y/N] ')).trim().toLowerCase()
      const accept = answer === 'y' || answer === 'yes' || answer === 'نعم'
      const r = store.decide(req.id, accept)
      if (!r.ok) out(`Could not ${accept ? 'accept' : 'reject'}: ${r.error}`)
      else if (accept) out(`Paired: ${r.device!.name} (${r.device!.id}). Revoke it any time: vara devices revoke ${r.device!.id}`)
      else out('Rejected.')
      return
    }
  }

  throw new Error('Usage: vara devices [list] | vara devices pair | vara devices revoke <id>')
}
