import { mkdir, mkdtemp, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import type { OutsideAgent } from './agents.js'
import { AcpClient, AcpError, plain, type AuthMethod } from './client.js'
import { removeCopy } from './copy.js'
import { outsideHome, startAgent, WORK } from './launch.js'
import { cannotStart } from './run.js'

/** What starting it once told: that it speaks the protocol, who it says it is, and whether it wants a sign-in. */
export interface Checked {
  state: 'ready' | 'sign_in' | 'error'
  /** Its own words about itself. */
  name?: string
  version?: string
  /** Why, for `error`; for `sign_in` what it answered. */
  message?: string
  methods: AuthMethod[]
}

const START_MS = 300_000
const LOGIN_MS = 10 * 60_000

/** Start it in an empty folder, ask it to open a session, and end it. With `method`: have it sign in first. */
export async function checkAgent(name: string, agent: OutsideAgent, o: { method?: string; signal?: AbortSignal; startMs?: number; onSaid?: (text: string) => void } = {}): Promise<Checked> {
  const cannot = await cannotStart(name, agent)
  if (cannot) return { state: 'error', message: cannot, methods: [] }
  await mkdir(join(outsideHome(), 'runs'), { recursive: true, mode: 0o700 })
  const dir = await realpath(await mkdtemp(join(outsideHome(), 'runs', 'check-')))
  const box = agent.isolation === 'container'
  const started = startAgent({ name, agent, cwd: dir })
  const client = new AcpClient(started.child, { root: dir, cwd: box ? WORK : dir, fs: !box, terminalSignIn: true, onLife: () => o.onSaid?.(client.log) })
  const stop = (): void => void started.end()
  o.signal?.addEventListener('abort', stop)
  const ms = o.startMs ?? START_MS
  const out: Checked = { state: 'error', methods: [] }
  try {
    const hello = await client.initialize(ms)
    Object.assign(out, { methods: hello.auth, ...(hello.name ? { name: hello.name } : {}), ...(hello.version ? { version: hello.version } : {}) })
    if (o.method) {
      const m = hello.auth.find((x) => x.id === o.method)
      if (!m) throw new AcpError('it does not offer that way to sign in')
      if (m.type === 'terminal') throw new AcpError(`that way needs a terminal on this computer: vara outside login ${name}`)
      await client.authenticate(m.id, LOGIN_MS)
    } else if (hello.canStatus && (await client.authStatus(30_000).catch(() => 'unknown')) === 'no') return { ...out, state: 'sign_in', message: 'It says it is not signed in.' }
    await client.newSession(ms)
    return { ...out, state: 'ready' }
  } catch (e) {
    return { ...out, state: e instanceof AcpError && e.signIn ? 'sign_in' : 'error', message: plain((e as Error).message, 500) }
  } finally {
    o.signal?.removeEventListener('abort', stop)
    await started.end()
    await removeCopy(dir)
  }
}

/** What an agent asks to be started with for a terminal sign-in may not change which program runs or whom it trusts. */
export { envProblem } from './agents.js'
