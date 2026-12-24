import { closeAllBrowsers } from '../tools/browser-tool.js'
import { stopAllBackground } from '../tools/process-registry.js'
import { previews } from '../preview/manager.js'
import { readHostInfo } from '../server/commands.js'
import { takeStdout } from '../embed/stdio.js'
import { AcpAgent } from './server.js'

/** `vara acp`: VARA as an agent for any program that speaks the Agent Client Protocol. */
export async function acpCommand(): Promise<void> {
  const write = takeStdout()
  const agent = new AcpAgent(process.stdin, write, { log: (l) => void process.stderr.write(`[vara] ${l}\n`), where: () => readHostInfo()?.baseUrl ?? null })
  await until(agent.run())
}

/** Run until the client is gone or the system says stop, then leave nothing behind. */
export async function until(done: Promise<void>): Promise<void> {
  const signal = new Promise<void>((r) => {
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => (process.stdin.destroy(), r()))
  })
  await Promise.race([done, signal])
  // A session that does not stop in time must not keep the process alive.
  setTimeout(() => process.exit(0), 5_000).unref()
  await done
  stopAllBackground()
  await previews.stopAll()
  await closeAllBrowsers()
  process.exit(0)
}
