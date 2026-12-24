import { until } from '../acp/command.js'
import { takeStdout } from '../embed/stdio.js'
import { readHostInfo } from '../server/commands.js'
import { VaraMcpServer } from './serve.js'

/** `vara mcp-serve`: VARA as tools for a program that speaks only the Model Context Protocol. */
export async function mcpServeCommand(): Promise<void> {
  const write = takeStdout()
  const server = new VaraMcpServer(process.stdin, write, { log: (l) => void process.stderr.write(`[vara] ${l}\n`), where: () => readHostInfo()?.baseUrl ?? null })
  await until(server.run())
}
