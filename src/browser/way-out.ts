import { lookup as dnsLookup } from 'node:dns/promises'
import { createServer, request, type IncomingMessage, type Server } from 'node:http'
import { connect, isIP, type AddressInfo, type Socket } from 'node:net'
import { isLoopback, isPrivateHost } from './policy.js'

/**
 * The browser's only way out: a small proxy inside VARA. The gate in tab.ts sees every page, picture, script and request,
 * but Chrome does not show it WebSockets, and it judges names, not where they lead. Here every connection passes, so:
 *  - a name that leads to this machine or the network around it is refused, whatever it is called (DNS rebinding);
 *  - a WebSocket to this machine is for pages of this machine (a dev server's live reload), never for a page of the web.
 */
export interface WayOut {
  port: number
  close(): void
}

/** Is this address on this machine or the private network around it? */
export const innerAddress = (ip: string): boolean => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip
  return isLoopback(v4) || isPrivateHost(v4) || v4 === '::' || /^(22[4-9]|23\d|24\d|25[0-5])\./.test(v4) || /^ff/i.test(v4)
}

export async function openWayOut(o: {
  /** A page of this machine is open in this browser: then its encrypted connections to this machine may pass. */
  localPage: () => boolean
  lookup?: (host: string) => Promise<string>
  env?: NodeJS.ProcessEnv
}): Promise<WayOut> {
  const resolve = o.lookup ?? (async (h: string) => (await dnsLookup(h)).address)
  const up = upstream(o.env ?? process.env)
  const open = new Set<Socket>()
  const keep = (s: Socket): Socket => {
    open.add(s)
    s.once('close', () => open.delete(s))
    s.on('error', () => s.destroy())
    return s
  }
  /** Where a host is reached, or null when a web page may not go there. `inner`: this machine under its own name. */
  const find = async (host: string): Promise<{ ip: string; inner: boolean } | null> => {
    const h = host.toLowerCase().replace(/^\[|\]$/g, '')
    if (isLoopback(h)) return { ip: h === '::1' || isIP(h) ? h : '127.0.0.1', inner: true }
    const ip = isIP(h) ? h : await resolve(h).catch(() => '')
    if (!ip) return null
    return o.lookup ? { ip, inner: false } : innerAddress(ip) ? null : { ip, inner: false }
  }

  const server: Server = createServer((req, res) => {
    let url: URL
    try {
      url = new URL(req.url ?? '')
    } catch {
      return void res.writeHead(400).end()
    }
    if (url.protocol !== 'http:') return void res.writeHead(400).end()
    void find(url.hostname).then((to) => {
      if (!to) return void res.writeHead(502).end()
      const headers = { ...req.headers }
      delete headers['proxy-connection']
      const via = !to.inner && up(url.hostname, false)
      const out = request(
        via ? { host: via.hostname, port: via.port || 80, method: req.method, path: req.url, headers: { ...headers, ...via.auth } } : { host: to.ip, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers },
        (r) => {
          res.writeHead(r.statusCode ?? 502, r.statusMessage, r.rawHeaders.length ? pairs(r) : {})
          r.pipe(res)
        },
      )
      out.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()))
      res.on('close', () => out.destroy())
      req.pipe(out)
    })
  })

  server.on('connect', (req: IncomingMessage, socket: Socket, head: Buffer) => {
    const from = keep(socket)
    const m = /^(.*):(\d+)$/.exec(req.url ?? '')
    const no = (): void => void from.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    if (!m) return no()
    const [host, port] = [m[1]!, Number(m[2])]
    void find(host).then((to) => {
      if (!to) return no()
      const go = (first: Buffer): void => {
        const via = !to.inner && up(host, true)
        const out = keep(via ? connect(Number(via.port) || 80, via.hostname) : connect(port, to.ip))
        out.once('connect', () => {
          if (!via) {
            out.write(first)
            from.pipe(out).pipe(from)
            return
          }
          out.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${Object.entries(via.auth).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`)
          let got = ''
          const answer = (d: Buffer): void => {
            got += d.toString('latin1')
            const end = got.indexOf('\r\n\r\n')
            if (end < 0) return
            out.off('data', answer)
            if (!/^HTTP\/1\.\d 200/.test(got)) return void from.destroy()
            from.write(Buffer.from(got.slice(end + 4), 'latin1'))
            out.write(first)
            from.pipe(out).pipe(from)
          }
          out.on('data', answer)
        })
        out.once('error', () => from.destroy())
        out.once('close', () => from.destroy())
        from.once('close', () => out.destroy())
      }
      from.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (!to.inner) return go(head)
      // To this machine: the browser itself says which page asks (`Origin`), and a page cannot change what it says.
      let first = head
      const judge = (d?: Buffer): void => {
        if (d) first = Buffer.concat([first, d])
        if (!first.length) return
        const tls = first[0] === 0x16
        const text = tls ? '' : first.toString('latin1')
        if (!tls && !text.includes('\r\n\r\n') && first.length < 65_536) return
        from.off('data', judge)
        from.pause()
        const origin = /\r\norigin: *([^\r\n]*)/i.exec(text)?.[1]
        const mine = tls ? o.localPage() : !!origin && isLoopback(hostnameOf(origin))
        if (mine) go(first)
        else from.destroy()
      }
      from.on('data', judge)
      judge()
    })
  })
  server.on('connection', keep)
  await new Promise<void>((r, no) => {
    server.once('error', no)
    server.listen(0, '127.0.0.1', r)
  })
  server.unref()
  return {
    port: (server.address() as AddressInfo).port,
    close: () => {
      server.close()
      for (const s of open) s.destroy()
    },
  }
}

const hostnameOf = (origin: string): string => {
  try {
    return new URL(origin).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return ''
  }
}

/** Header names as they came, several cookies included. */
function pairs(r: IncomingMessage): Record<string, string | string[]> {
  const h: Record<string, string | string[]> = {}
  for (const [k, v] of Object.entries(r.headers)) if (v !== undefined && k !== 'connection' && k !== 'keep-alive' && k !== 'transfer-encoding') h[k] = v
  return h
}

/** Behind a company's own proxy (HTTPS_PROXY and friends), the way out leads through it. */
function upstream(env: NodeJS.ProcessEnv): (host: string, tunnel: boolean) => { hostname: string; port: string; auth: Record<string, string> } | false {
  const get = (n: string): string | undefined => env[n.toLowerCase()] || env[n.toUpperCase()]
  const skip = (get('no_proxy') ?? '').split(',').map((s) => s.trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean)
  return (host, tunnel) => {
    const at = (tunnel ? get('https_proxy') : get('http_proxy')) ?? get('all_proxy')
    if (!at || skip.some((s) => s === '*' || host === s || host.endsWith(`.${s}`))) return false
    try {
      const u = new URL(at.includes('://') ? at : `http://${at}`)
      if (u.protocol !== 'http:') return false
      const auth: Record<string, string> = u.username ? { 'proxy-authorization': `Basic ${Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64')}` } : {}
      return { hostname: u.hostname, port: u.port, auth }
    } catch {
      return false
    }
  }
}
