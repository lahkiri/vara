#!/usr/bin/env node
import { browserFromTerminal } from './browser/engine.js'
import React from 'react'
import { render } from 'ink'
import { App } from './tui/App.js'
import { loadConfig, saveConfig, DEFAULT_CONFIG, NO_PROVIDER, persistConfig, type VaraConfig } from './config/config.js'
import { activate, activeProviderName, defaultModelFor, setModelContext, thinkingFor } from './config/providers.js'
import { keySource } from './runtime.js'
import { SetupApp } from './tui/setup.js'
import { applyTheme } from './tui/theme.js'
import { VERSION } from './version.js'
import { doctorCommand } from './doctor.js'
import { updateCommand } from './update/command.js'
import { openCode } from './opencode/server.js'
import { serveCommand, inviteCommand, guestsCommand } from './server/commands.js'
import { evalCommand } from './eval/command.js'
import { memoryCommand, skillsCommand } from './owner-commands.js'
import { scheduleCommand } from './schedule/command.js'
import { connectorsCommand } from './mcp/connectors-cli.js'
import { ensureStore, listSessions, loadSession, saveSession } from './core/store.js'
import { driveHeadless, exitCodeFor } from './headless.js'
import { createSession, CreateSessionInput } from './core/session.js'
import { buildProvider } from './runtime.js'
import { McpHub } from './mcp/hub.js'
import { setSecret, listSecrets, deleteSecret } from './security/vault.js'
import { getMasterKey } from './security/vault.js'
import { formatUsd } from './llm/cost.js'
import type { Session } from './core/types.js'
import { PERMISSION_MODES } from './core/types.js'
import { parsePermissionMode } from './core/modes.js'
import { cliCommandHelp, cliUsage, helpAfterCommand, unknownCommandMessage } from './cli-help.js'
import { trustProject } from './security/project-trust.js'


async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const cmd = args[0]

  // `vara <command> --help` explains and never runs the command (before anything is created or changed).
  const help = helpAfterCommand(args)
  if (help !== null) {
    console.log(help)
    return
  }

  await ensureStore()

  if (!cmd || cmd === 'tui' || cmd === '-c' || cmd === '--continue') {
    await startTui(cmd === '-c' || cmd === '--continue' ? 'latest' : args[1])
    return
  }
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
    console.log(VERSION)
    return
  }
  if (cmd === 'doctor') {
    await doctorCommand(args.slice(1))
    return
  }
  if (cmd === 'eval') {
    await evalCommand(args.slice(1))
    return
  }
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    const about = args[1]
    if (!about) console.log(cliUsage(process.stdout.columns ?? 80))
    else console.log(cliCommandHelp(about) ?? unknownCommandMessage(about))
    return
  }
  if (cmd === 'settings') {
    await startTui(undefined, { openSettings: true })
    return
  }
  if (cmd === 'sessions') {
    const all = await listSessions()
    const allFlag = args.includes('--all')
    const here = normalizeDir(process.cwd())
    const sessions = allFlag ? all : all.filter((s) => normalizeDir(s.cwd) === here)
    if (!sessions.length) {
      console.log(
        allFlag || !all.length
          ? 'No sessions yet.'
          : `No sessions for this directory (${process.cwd()}). ${all.length} other session(s) exist — see: vara sessions --all`,
      )
      return
    }
    if (!allFlag) console.log(`Sessions in ${process.cwd()} (use --all for every directory):\n`)
    for (const s of sessions) {
      console.log(`${s.id}  [${s.kind}/${s.state}]  ${s.objective}`)
      const cost = s.costUsd === null ? 'unknown' : `${formatUsd(s.costUsd)}${s.unpricedCalls > 0 ? '+' : ''}`
      console.log(`           ${s.cwd}  ·  ${s.updatedAt}  ·  cost ${cost}`)
    }
    return
  }
  if (cmd === 'resume') {
    const id = args[1]
    if (!id) return fail('Usage: vara resume <session-id> [--headless ["<message>"]]')
    if (args.includes('--headless')) return headlessResume(id, args.slice(2).find((a) => !a.startsWith('--')))
    await startTui(id)
    return
  }
  if (cmd === 'send') {
    await headlessResume(args[1], args.slice(2).find((a) => !a.startsWith('--')))
    return
  }
  if (cmd === 'run') {
    await headlessRun(args.slice(1))
    return
  }
  if (cmd === 'update') {
    await updateCommand(args.slice(1))
    return
  }
  if (cmd === 'serve' || cmd === 'ui') {
    await serveCommand(args.slice(1), cmd === 'ui')
    return
  }
  if (cmd === 'invite') {
    await inviteCommand(args.slice(1))
    return
  }
  if (cmd === 'guests') {
    await guestsCommand(args.slice(1))
    return
  }
  if (cmd === 'acp') {
    // The same words with `--setup` (the protocol's way to sign in at a terminal) set VARA up and end.
    if (args.includes('--setup')) {
      // The program reads the end of this as "signed in" or not, so leaving without a working model is a failure.
      await buildProvider(await runSetup(await loadConfig()))
      return
    }
    const { acpCommand } = await import('./acp/command.js')
    await acpCommand()
    return
  }
  if (cmd === 'mcp-serve') {
    const { mcpServeCommand } = await import('./mcp/serve-command.js')
    await mcpServeCommand()
    return
  }
  if (cmd === 'github') {
    const { githubCommand } = await import('./github/cli.js')
    await githubCommand(args.slice(1))
    return
  }
  if (cmd === 'devices') {
    const { devicesCommand } = await import('./server/devices-cli.js')
    await devicesCommand(args.slice(1))
    return
  }
  if (cmd === 'connectors') {
    await connectorsCommand(args.slice(1))
    return
  }
  if (cmd === 'outside') {
    const { outsideCommand } = await import('./outside/cli.js')
    await outsideCommand(args.slice(1)).catch((e: Error) => fail(e.message))
    return
  }
  if (cmd === 'memory') {
    await memoryCommand(args.slice(1))
    return
  }
  if (cmd === 'skills') {
    await skillsCommand(args.slice(1))
    return
  }
  if (cmd === 'gateway') {
    const { gatewayCommand } = await import('./gateway/run.js')
    await gatewayCommand(args.slice(1))
    return
  }
  if (cmd === 'schedule') {
    await scheduleCommand(args.slice(1))
    return
  }
  if (cmd === 'setup') {
    // At a terminal: the browser page or the terminal screen? (`--ui` / `--tui` skip the question.)
    const want = args.includes('--ui') ? 'ui' : args.includes('--tui') ? 'tui' : process.stdin.isTTY && process.stdout.isTTY ? await askInterface() : 'tui'
    if (want === 'ui') {
      await serveCommand(['--local', ...args.slice(1).filter((a) => a !== '--ui')], true)
      return
    }
    await runSetup(await loadConfig())
    return
  }
  if (cmd === 'providers') {
    if (args[1] === 'price') {
      await priceCommand(args.slice(2))
      return
    }
    await listProviders(await loadConfig())
    return
  }
  if (cmd === 'secret') {
    await secretCommand(args.slice(1))
    return
  }
  if (cmd === 'config') {
    await configCommand(args.slice(1))
    return
  }
  fail(unknownCommandMessage(cmd))
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

/** `vara providers price <model> <in> <out>`: what a model costs, when nobody published it. */
async function priceCommand(a: string[]): Promise<void> {
  const [model = '', ...rest] = a
  const config = await loadConfig()
  const [input, output] = rest.map(Number)
  const good = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n >= 0 && n <= 100_000
  const off = rest[0] === 'off'
  if (!model || (!off && (!good(input) || !good(output)))) fail('Usage: vara providers price <model> <in> <out>   (dollars per million tokens; "off" forgets it)')
  const active = activeProviderName(config)
  const at = config.providers[active]?.models[model] ? active : Object.keys(config.providers).find((n) => config.providers[n]!.models[model])
  if (!at) fail(`No provider here has a model called "${model}". See: vara providers`)
  await saveConfig(setModelContext(config, at, model, { price: off ? null : { input: input!, output: output! } }))
  console.log(off ? `The price of ${model} is unknown again.` : `${model} (${at}): $${input} in, $${output} out, per million tokens. New calls are counted with it.`)
}

/** Case-insensitive, trailing-slash-free directory comparison (Windows-safe). */
function normalizeDir(dir: string): string {
  const resolved = dir.replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/* ---------------- TUI ---------------- */

async function startTui(sessionId?: string, opts: { openSettings?: boolean } = {}): Promise<void> {
  let config = await loadConfig()

  let session: Session | null = null
  if (sessionId === 'latest') {
    const here = normalizeDir(process.cwd())
    const latest = (await listSessions()).find((s) => normalizeDir(s.cwd) === here)
    if (latest) session = await loadSession(latest.id)
  } else if (sessionId) {
    session = await loadSession(sessionId)
    if (!session) fail(`No session with id ${sessionId}`)
  }

  let built: Awaited<ReturnType<typeof buildProvider>> | null = null
  try {
    built = await buildProvider(config)
  } catch (err) {
    // First run (or a removed key): open the setup screen instead of dying
    // with a message — then continue straight into the TUI.
    if (!process.stdin.isTTY) throw err
    console.log(`${(err as Error).message}
Opening setup…
`)
    config = await runSetup(config)
    built = await buildProvider(config)
  }
  const provider = built.provider
  // A session saved as "running" means the process died mid-run: no engine is
  // alive behind it. Report the truth instead of an eternal spinner — the user
  // resumes by sending a message.
  if (session && session.state === 'running') {
    session.state = 'interrupted'
    session.stateReason = 'Reopened after an abrupt exit — send a message to resume.'
  }
  // exitOnCtrlC: false — ink's default exits the process BEFORE our handler
  // runs, which silently skipped the session save on every Ctrl+C quit.
  applyTheme(config.ui.theme)
  const restoreScreen = enterFullscreen(config.ui.fullscreen, config.ui.mouse)
  try {
    browserFromTerminal()
    const app = render(
      <App session={session} provider={provider} config={config} autoStart={session?.state === 'idle'} openSettings={opts.openSettings} />,
      { exitOnCtrlC: false },
    )
    await app.waitUntilExit()
  } finally {
    restoreScreen()
  }
}

/**
 * Own screen buffer + mouse wheel reporting. The UI then stays put (no ghost
 * frames when scrolling the terminal) and the shell's scrollback is untouched
 * on exit. Always restored — also on crashes and signals.
 */
/**
 * Each frame ink draws is erase-then-rewrite; a terminal that paints in between shows a flash (Windows Terminal
 * does, noticeably, while the agent streams). Synchronized output (DEC mode 2026) tells it to hold the screen until
 * the whole frame has arrived; terminals that do not know the mode ignore it. Frames only: ink writes one string each.
 */
const SYNC_ON = String.fromCharCode(27) + '[?2026h'
const SYNC_OFF = String.fromCharCode(27) + '[?2026l'

export function syncedFrames(out: NodeJS.WriteStream): () => void {
  const original = out.write.bind(out) as (chunk: unknown, ...rest: unknown[]) => boolean
  const patched = ((chunk: unknown, ...rest: unknown[]): boolean => {
    if (typeof chunk !== 'string' || chunk.length === 0) return original(chunk, ...rest)
    return original(SYNC_ON + chunk + SYNC_OFF, ...rest)
  }) as typeof out.write
  out.write = patched
  return () => {
    out.write = original as typeof out.write
  }
}

function enterFullscreen(fullscreen: boolean, mouse: boolean): () => void {
  if (!fullscreen || !process.stdout.isTTY) return () => {}
  const on = '\u001b[?1049h' + (mouse ? '\u001b[?1000h\u001b[?1006h' : '')
  const off = (mouse ? '\u001b[?1006l\u001b[?1000l' : '') + '\u001b[?1049l'
  let restored = false
  const restore = (): void => {
    if (restored) return
    restored = true
    unsync()
    process.stdout.write(off)
  }
  process.stdout.write(on)
  const unsync = syncedFrames(process.stdout)
  process.on('exit', restore)
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => { restore(); process.exit(0) })
  return restore
}

/* ---------------- headless ---------------- */

async function headlessRun(args: string[]): Promise<void> {
  const objective = args.find((a) => !a.startsWith('--'))
  if (!objective) fail('Usage: vara run "<objective>" [--goal] [--plan] [--cwd <dir>] [--verify <cmd>] [--publish] [--yes] [--trust-project] [--permissions ask|risky|auto|bypass]')

  const flag = (name: string): string | undefined => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }

  let config = await loadConfig()
  const wantProvider = flag('--provider')
  if (wantProvider) {
    const entry = config.providers[wantProvider]
    if (!entry) fail(`Unknown provider "${wantProvider}". Known: ${Object.keys(config.providers).join(', ') || 'none'} — see: vara providers`)
    const chosen = flag('--model') ?? defaultModelFor(entry)
    if (!chosen) fail(`Provider "${wantProvider}" has no models yet — run: vara setup`)
    config = activate(config, wantProvider, chosen)
  }
  const parsed = CreateSessionInput.parse({
    kind: args.includes('--goal') ? 'goal' : 'task',
    mode: args.includes('--plan') ? 'plan' : 'build',
    objective,
    cwd: flag('--cwd') ?? process.cwd(),
    verifyCommand: flag('--verify') ?? config.defaultVerifyCommand ?? undefined,
    allowPublish: args.includes('--publish') || config.allowPublish,
    model: flag('--model') ?? config.provider.model,
  })
  // Nobody answers questions in a headless run: risky commands are refused unless --yes allows every command.
  // A "never" on the Permissions page still stands.
  if (args.includes('--yes')) config = { ...config, agent: { ...config.agent, shellApproval: 'off', kinds: { ...config.agent.kinds, ...(config.agent.kinds.install === 'ask' ? { install: 'allow' as const } : {}) } } }
  if (args.includes('--publish')) config = { ...config, allowPublish: true }
  // --permissions ask|risky|auto|bypass: this run only, the same modes as /permissions and the browser.
  const wantPermissions = flag('--permissions')
  const permissions = wantPermissions === undefined ? undefined : parsePermissionMode(wantPermissions)
  if (permissions === null) fail(`--permissions must be one of: ${PERMISSION_MODES.join(', ')}`)
  // Nobody is asked whether to trust the folder's own instructions, skills and memory: --trust-project says yes
  // for the folder as it is now (remembered, like a yes in the terminal or the browser). Without it they are left out.
  if (args.includes('--trust-project')) trustProject(parsed.cwd)
  const session = createSession(parsed, config)
  if (permissions) session.config.permissions = permissions
  session.config.client = { surface: 'headless' }
  await saveSession(session)

  await runHeadless(session, config)
}

/**
 * Drive a session without the interface and exit with a code that says how it ended
 * (0 done, 1 failed, 3 waiting for you, 4 paused or stopped — see src/headless.ts).
 * `vara run` used to exit 0 whatever happened.
 */
async function runHeadless(session: Session, config: VaraConfig, message?: string): Promise<void> {
  const { provider } = await buildProvider(config)
  // The same assembly as the terminal and the browser (skills, the cost engine, MCP, budgets, routing),
  // so a headless run is the same agent people use — it used to get a bare engine without them.
  const hub = new McpHub()
  await hub.sync(config.mcp.servers as never)
  const ended = await driveHeadless({
    session,
    config,
    provider,
    hub,
    message,
    out: (t) => process.stdout.write(t),
    err: (t) => process.stderr.write(t),
    onRunner: (runner) => process.on('SIGINT', () => runner.pause()),
  }).finally(() => hub.closeAll())
  console.log(`\nSession ${ended.id} → ${ended.state}${ended.stateReason ? ` (${ended.stateReason})` : ''}`)
  process.exitCode = exitCodeFor(ended.state)
}

/** `vara resume <id> --headless ["message"]` and `vara send <id> "message"`: continue a saved session without the interface. */
async function headlessResume(id: string | undefined, message: string | undefined): Promise<void> {
  if (!id) return fail('Usage: vara send <session-id> "<message>"   or   vara resume <session-id> --headless ["<message>"]')
  const session = await loadSession(id)
  if (!session) return fail(`No session ${id} — see: vara sessions --all`)
  const resumable = session.state === 'interrupted' || session.state === 'paused'
  if (!message && !resumable) return fail(`Session ${id} is ${session.state}: say what to do next, e.g. vara send ${id} "continue with the tests"`)
  await runHeadless(session, await loadConfig(), message)
}

/* ---------------- setup & providers ---------------- */

async function askInterface(): Promise<'ui' | 'tui'> {
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await rl.question('Set up in: 1) the browser page (recommended)   2) this terminal  [1]: ')).trim()
    return answer === '2' ? 'tui' : 'ui'
  } finally {
    rl.close()
  }
}

/** Run the interactive setup screen; resolves with the saved config. */
async function runSetup(config: VaraConfig): Promise<VaraConfig> {
  let result = config
  applyTheme(config.ui.theme)
  const app = render(<SetupApp config={config} onResult={(c) => (result = c)} />)
  await app.waitUntilExit()
  await persistConfig(result)
  return result
}

async function listProviders(config: VaraConfig): Promise<void> {
  const active = activeProviderName(config)
  const names = Object.keys(config.providers)
  if (!names.length) {
    console.log('No providers configured. Run: vara setup')
    return
  }
  for (const name of names) {
    const e = config.providers[name]!
    const key = await keySource(e)
    const models = Object.entries(e.models)
    const ok = models.filter(([, m]) => m.status === 'ok').length
    const bad = models.filter(([, m]) => m.status === 'fail').length
    console.log(`${name === active ? '*' : ' '} ${name}  [${e.type}]  ${e.baseUrl}  key: ${key}  models: ${models.length} (${ok} ok, ${bad} down)`)
    for (const [id, m] of models.slice(0, 30)) {
      const mark = m.status === 'ok' ? 'OK  ' : m.status === 'fail' ? 'DOWN' : '----'
      const inUse = name === active && id === config.provider.model ? '  <- in use' : ''
      console.log(`      ${mark} ${id}${m.contextWindow ? `  ctx ${m.contextWindow}` : ''}${inUse}`)
    }
    if (models.length > 30) console.log(`      … ${models.length - 30} more (use: vara setup)`)
  }
}

/* ---------------- secrets & config ---------------- */

async function secretCommand(args: string[]): Promise<void> {
  const sub = args[0]
  if (sub === 'set') {
    const name = args[1]
    if (!name) fail('Usage: vara secret set <NAME>')
    // Typed without being shown: the value never lands on the screen, the scrollback or a recording.
    const { readHidden } = await import('./security/hidden-input.js')
    const value = (await readHidden(`Value for ${name} (hidden): `).catch(() => fail('Cancelled.'))).trim()
    if (!value) fail('Empty value.')
    const ref = await setSecret(name, value)
    const { protection } = await getMasterKey()
    console.log(`Stored ${ref.name} (hint ${ref.hint}) — encrypted, protected by: ${protection}`)
    return
  }
  if (sub === 'list') {
    const secrets = await listSecrets()
    if (!secrets.length) {
      console.log('Vault is empty.')
      return
    }
    for (const s of secrets) console.log(`${s.name}  scope=${s.scope}  ${s.hint}`)
    return
  }
  if (sub === 'delete') {
    const name = args[1]
    if (!name) fail('Usage: vara secret delete <NAME>')
    const removed = await deleteSecret(name)
    console.log(removed ? `Deleted ${name}` : `No secret named ${name}`)
    return
  }
  fail('Usage: vara secret <set|list|delete>')
}

async function configCommand(args: string[]): Promise<void> {
  const sub = args[0]
  if (sub === 'init') {
    await saveConfig({ ...DEFAULT_CONFIG, provider: NO_PROVIDER })
    console.log(`Wrote default config. Add a provider with: vara setup`)
    return
  }
  if (sub === 'show') {
    const config = await loadConfig()
    console.log(JSON.stringify(config, null, 2))
    return
  }
  fail('Usage: vara config <init|show>')
}

main()
  .catch((err: unknown) => {
    console.error(`VARA failed: ${(err as Error).message}`)
    process.exit(1)
  })
  // A server of OpenCode that was started for its models: left running it would keep this process alive too.
  .finally(() => openCode.end())
