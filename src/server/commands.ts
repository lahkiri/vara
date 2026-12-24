import { PairedDevices } from './paired.js'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig, persistConfig, type VaraConfig } from '../config/config.js'
import { ensureProviders } from '../config/providers.js'
import { hostDir, VARA_HOME } from '../config/paths.js'
import { REPO_URL, VERSION } from '../version.js'
import { isLoopback, makeLogger, makeShutdown, parseServeSettings, resolveOwnerAuth, type Env } from './daemon.js'
import { ensureStore } from '../core/store.js'
import { OwnerDesk } from '../core/owner-desk.js'
import { buildProvider, keySource, resolveApiKey } from '../runtime.js'
import { SelfUpdate, startAgain, takeRestarted, type Restarted } from '../update/self-update.js'
import { checkModel, discoverModels, mapLimit } from '../llm/discovery.js'
import { deleteSecret, listSecrets, setSecret } from '../security/vault.js'
import { registerSecret } from '../security/redact.js'
import type { Provider } from '../llm/provider.js'
import { sweepStaging } from '../core/attachments.js'
import { checkForUpdate, runUpdate, type UpdateNotice } from '../update/updater.js'
import { Manager } from './manage.js'
import type { HostStatus } from '../core/systeminfo.js'
import { McpHub } from '../mcp/hub.js'
import { AccessStore, presetGrant, type Grant, type GrantPreset } from './access.js'
import { VaraHost } from './host.js'
import { ownFolderOn, separateFolders } from '../core/own-folders.js'
import { newOwnerToken, parseFrameAncestors, startServer } from './http.js'
import { github } from '../github/index.js'
import { audit } from '../security/audit.js'
import { Connections } from './connections.js'
import { lanAddresses, Reach, type ReachWiring } from './reach.js'
import { DEFAULT_SHARE_MINUTES, Sharing } from './share.js'
import { availableProviders, PROVIDERS, reaches } from './tunnel.js'
import { hostGateway } from '../gateway/run.js'
import { CLOUDFLARED_MB, cloudflaredFile, fetchCloudflared } from './cloudflared.js'
import { askExposure, exposureArgs, exposureDecided, publicIp } from './expose.js'
import { hostedLock } from '../config/hosted.js'
import { DeviceStore, rememberDays } from './devices.js'
import { createHash } from 'node:crypto'
import { disabledFeatures } from './features.js'
import { runJob, tick } from '../schedule/run.js'

/** Stands in until the owner adds a provider in the browser; every request says what to do. */
function noProvider(): Provider {
  return {
    id: 'openai',
    // eslint-disable-next-line require-yield
    async *chat() {
      yield { type: 'error', message: 'No model provider is set up yet. Open Settings → Models, add one and pick a model.' }
    },
  } as Provider
}

const DEFAULT_PORT = 7777

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

/** Private IPv4 addresses of this machine — what other devices on the LAN type. */
interface HostInfo {
  pid: number
  port: number
  /** Base URL guests should use (LAN address or the tunnel host). */
  baseUrl: string
  /** An address a phone on the same network can reach (absent when the host listens on loopback only). */
  lanUrl?: string
  /** The public link, while one is open. */
  remoteUrl?: string
}

const hostInfoFile = (): string => join(hostDir, 'running.json')

export function readHostInfo(): HostInfo | null {
  try {
    const info = JSON.parse(readFileSync(hostInfoFile(), 'utf8')) as HostInfo
    // A stale file from a host that died must not hand out dead links.
    process.kill(info.pid, 0)
    return info
  } catch {
    return null
  }
}

function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url.replace(/&/g, '^&')]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  try {
    spawn(cmd as string, args as string[], { stdio: 'ignore', detached: true, windowsHide: true }).unref()
  } catch {
    /* the URL is printed anyway */
  }
}

export interface ServeHooks {
  /** Environment to read VARA_* settings from (default: process.env). */
  env?: Env
  /** Where log lines go (default: stdout). */
  write?: (line: string) => void
  /** Called once the server is listening. */
  onReady?: (info: { port: number; baseUrl: string; ownerUrl?: string; oneTimeToken?: string }) => void
  /** Stop the host (what SIGTERM does). Mostly for tests and embedding. */
  abort?: AbortSignal
}

/**
 * `vara serve` (headless daemon: settings from flags and VARA_* variables, an owner token that survives restarts,
 * log lines for journald/containers, a clean stop on SIGTERM) and `vara ui` (opens a browser, fresh token per run).
 */
export async function serveCommand(args: string[], open: boolean, hooks: ServeHooks = {}): Promise<void> {
  const env = hooks.env ?? process.env
  // This process may be the new version of a host that restarted itself (Settings → Updates): pages are open already.
  const again = hooks.env ? null : takeRestarted()
  // At a terminal with nothing said about exposure: ask, instead of silently listening where a VPS cannot be reached.
  if (!again && !hooks.env && process.stdin.isTTY && process.stdout.isTTY && !exposureDecided(args, env)) args = [...args, ...exposureArgs(await askExposure())]
  const settings = parseServeSettings(args, env, { daemon: !open })
  const { port, publicHost, cwd, daemon } = settings
  const lan = !isLoopback(settings.bind)
  const logger = makeLogger(daemon ? settings.log : 'text', hooks.write)
  // `vara ui` talks to a person at a terminal, the daemon to a log: same facts, different voice.
  const say = (line: string): void => (daemon ? logger.info(line) : (hooks.write ?? console.log)(line))

  await ensureStore()
  void sweepStaging() // uploads nobody sent with a message
  let config: VaraConfig = ensureProviders(await loadConfig())
  let provider: Provider
  /** Whether a real provider was built: `vara ui` still opens without one, but the banner says what to do. */
  let providerReady = true
  try {
    provider = (await buildProvider(config)).provider
  } catch (err) {
    providerReady = false
    const key = config.provider.apiKeyEnv
    // A person at `vara ui` with no provider yet can still open the page and add one there (Settings → Models).
    // A hosted service starts the host before its owner has a key: VARA_ALLOW_NO_PROVIDER=1 gives the daemon the same behaviour.
    if (!daemon || process.env['VARA_ALLOW_NO_PROVIDER'] === '1') {
      say('No model provider is set up yet: open the page and add one in Settings (the agent cannot answer until you do).')
      provider = noProvider()
    } else {
      throw new Error(
        `${(err as Error).message}\n` +
          `Give the host a model key before it starts${key ? '' : ' (OPENAI_API_KEY, ANTHROPIC_API_KEY or the like is enough)'}: export ${key || 'the provider key variable'} (or run \`vara secret set ${config.provider.apiKeySecret || 'NAME'}\` / \`vara setup\` once with the same VARA_HOME).`,
      )
    }
  }
  let providerVersion = 0
  const hub = new McpHub()
  void hub.sync(config.mcp.servers as never)
  mkdirSync(hostDir, { recursive: true })
  const access = new AccessStore()
  // Build the provider FIRST: a change that cannot work (no key, bad URL) is refused before it is saved.
  // A hosted plan (VARA_DISABLE=expert): the operator's settings win over any change, from any path.
  config = hostedLock(config, config)
  const applyConfig = async (wanted: VaraConfig): Promise<VaraConfig> => {
    const next = hostedLock(config, wanted)
    let built: Provider
    try {
      built = (await buildProvider(next)).provider
      providerReady = true
    } catch (err) {
      // A host that started with no model takes the steps that lead to one (add a provider, its key, choose it)
      // even while the active one still cannot be built. Once a model works, a change that breaks it is refused.
      if (providerReady) throw err
      built = noProvider()
    }
    config = next
    provider = built
    providerVersion++
    await persistConfig(next)
    void hub.sync(next.mcp.servers as never)
    return next
  }
  // The update watcher: one quiet request per interval (Settings → About and updates), in the
  // background — the host never waits for it, and each new release is announced once, not every check.
  let updateNotice: UpdateNotice | null = null
  const pollUpdates = (): void => {
    void checkForUpdate({
      enabled: config.updates.check,
      intervalMs: config.updates.intervalMinutes * 60_000,
      deps: { channel: config.updates.channel },
    }).then((n) => {
      if (n && n.latest !== updateNotice?.latest)
        say(daemon ? `a new VARA is available: ${n.latest} (this is ${n.current}); update in Settings → About and updates, or with: vara update` : `\nA new VARA is available: ${n.latest} (you have ${n.current}). Update in Settings → About and updates, or with: vara update`)
      updateNotice = n
    })
    // Re-read the interval each round, so a change in Settings applies without a restart.
    setTimeout(pollUpdates, Math.max(5, config.updates.intervalMinutes) * 60_000).unref()
  }
  pollUpdates()
  if (ownFolderOn(config)) {
    // Once, before anything runs: chats from before had one folder together (core/own-folders.ts).
    const split = await separateFolders(cwd).catch((e: Error) => (say(`The chats' folders were left as they are: ${e.message}`), null))
    if (split) say(`Every chat has a folder of its own now: ${split.chats} moved${split.left.length ? `, ${split.left.length} files that belong to none stay in ${cwd}` : ''}.`)
  }
  const host = new VaraHost({ config: () => config, provider: () => provider, hub, access, cwd, update: () => updateNotice ?? undefined, providerVersion: () => providerVersion, applyConfig, hostStatus: () => hostStatus(), desk: new OwnerDesk() })
  // What the owner's agent may learn about this host: how exposed it is and how many guests — never a token or a link.
  const hostStatus = (): HostStatus => {
    const s = sharing?.current()
    const guests = access.listGuests()
    return {
      exposure: publicHost ? 'public host' : lan || reach?.status().lan.state === 'on' ? 'local network' : 'local only',
      ...(publicHost ? { publicHost } : {}),
      shareActive: !!s,
      ...(s?.expiresAt ? { shareExpiresAt: s.expiresAt } : {}),
      guests: { active: guests.filter((g) => !g.revoked).length, revoked: guests.filter((g) => g.revoked).length },
      openInvites: access.listInvites().filter((i) => !i.revoked && Date.parse(i.expiresAt) > Date.now() && i.uses < i.maxUses).length,
    }
  }
  const gateway = hostGateway(host, () => config, (l) => say(l))
  let leave: ((r: Restarted) => void) | null = null
  const selfUpdate = new SelfUpdate({
    channel: () => config.updates.channel,
    managed: () => disabledFeatures(env).has('expert'),
    busy: () => ({ chats: host.working(), publicLink: !!sharing?.current() }),
    newer: () => updateNotice,
    look: async () => {
      const r = await runUpdate({ apply: false }, { channel: config.updates.channel })
      updateNotice = r.status === 'available' ? { current: r.current, latest: r.latest, url: `${REPO_URL}/releases/tag/v${r.latest}` } : null
    },
    restart: () => leave?.({ port: server.port, ...(reach?.status().lan.state === 'on' && !lan ? { lan: true } : {}) }),
    log: say,
  })
  const manager = new Manager({
    selfUpdate,
    gateway,
    // The app's Scheduling screen runs a job with the config and provider this host has right now.
    scheduleRun: (job) => runJob(job, config, provider),
    config: () => config,
    apply: applyConfig,
    hub,
    cwd,
    discover: (ep) => discoverModels(ep),
    check: (ep, model) => checkModel(ep, model),
    endpoint: async (entry) => ({ type: entry.type, baseUrl: entry.baseUrl, apiKey: await resolveApiKey(entry), ...(entry.flavor ? { flavor: entry.flavor } : {}) }),
    saveKey: async (name, value) => {
      await setSecret(name, value)
      registerSecret(value, name)
    },
    deleteKey: (name) => deleteSecret(name),
    secretNames: async () => (await listSecrets()).map((s) => s.name),
    keyState: (entry) => keySource(entry),
    mapLimit,
  })

  const connections = new Connections({
    github,
    hub,
    servers: () => config.mcp.servers,
    removeServer: async (id) => {
      const servers = { ...config.mcp.servers }
      delete servers[id]
      await applyConfig({ ...config, mcp: { ...config.mcp, servers } })
    },
  })

  // The owner's credential: a daemon keeps only a digest (and shows a new token once); `vara ui` makes a fresh one per run.
  const auth = daemon ? resolveOwnerAuth(settings, hostDir) : null
  const ownerToken = daemon ? undefined : newOwnerToken()
  for (const w of [...settings.warnings, ...(auth?.warnings ?? [])]) (daemon ? logger.warn(w) : say(`Warning: ${w}`))

  const wantShare = args.includes('--share')
  const allowedHosts: string[] = publicHost ? [publicHost] : []
  const publicHosts: string[] = []
  // A browser trades the owner's link for a token of its own, so it stays signed in (VARA_REMEMBER_DAYS; Settings → Devices
  // signs one out). `vara ui` makes a new owner token on every start, which must not sign the person's own browser out.
  const remember = rememberDays()
  const devices = remember ? new DeviceStore(hostDir, auth ? auth.digest : createHash('sha256').update('vara ui').digest(), remember) : undefined
  const disabled = disabledFeatures()
  if (disabled.size) say(`Turned off on this host: ${[...disabled].join(', ')}`)
  let sharing: Sharing | null = null
  let reach: Reach | null = null
  let server!: Awaited<ReturnType<typeof startServer>>
  // `vara ui` is a local convenience: if 7777 is taken (a second window, another checkout), move to the
  // next free port instead of refusing to start. An explicit --port / VARA_PORT is obeyed exactly.
  const portPinned = args.includes('--port') || Boolean(env['VARA_PORT']?.trim())
  let listeningPort = again?.port ?? port
  for (let attempt = 0; ; attempt++) {
    try {
      server = await startServer({
        host,
        manager,
        ...(auth ? { ownerTokenDigest: auth.digest } : { ownerToken: ownerToken! }),
        ...(devices ? { devices } : {}),
        // The phone app pairs with a key of its own (paired.ts); the QR carries the address it can reach.
        paired: new PairedDevices(hostDir),
        // The address on this network and the public one are given apart.
        pairAddresses: () => ({ ...(reach?.base('lan') ? { local: reach.base('lan')! } : {}), ...(sharing?.current()?.url ? { remote: sharing.current()!.url } : {}) }),
        trustProxy: settings.trustProxy,
        connections,
        publicUrl: () => reach?.base(),
        reach: () => reach ?? undefined,
        bind: settings.bind,
        port: listeningPort,
        allowedHosts,
        publicHosts,
        disabled,
        frameAncestors: parseFrameAncestors(env['VARA_FRAME_ANCESTORS']),
        share: () => {
          const s = sharing?.current()
          return s ? { url: s.url, ...(s.expiresAt ? { expiresAt: s.expiresAt } : {}) } : undefined
        },
        // Internal errors are for the operator's log, never for the client; messages only, so no request data lands in the journal.
        onError: (e) => (daemon ? logger.error('internal error', { message: e instanceof Error ? e.message : String(e) }) : console.error('[vara] internal error:', e instanceof Error ? e.message : e)),
      })
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err
      if (!open || portPinned || listeningPort === 0 || attempt >= 9) {
        throw new Error(`port ${listeningPort} on ${settings.bind} is already in use (another VARA host? \`vara doctor --server\` shows who). Use --port or VARA_PORT.`)
      }
      if (attempt === 0) say(`Port ${listeningPort} is already in use - using the next free one.`)
      listeningPort += 1
    }
  }

  const wantPublic = args.includes('--public')
  const outside = wantPublic ? await publicIp() : null
  const lanUrls = lan ? [...(outside ? [outside] : []), ...lanAddresses()].map((ip) => `http://${ip}:${server.port}`) : []
  const localUrl = `http://${settings.bind === '0.0.0.0' || settings.bind === '::' ? '127.0.0.1' : settings.bind}:${server.port}`
  const baseUrl = publicHost ? `https://${publicHost}` : (lanUrls[0] ?? localUrl)
  // Invites carry the address a guest can actually reach; it changes while the host runs (the public link, the Team screen).
  const tell = (): void => {
    const local = reach?.base('lan')
    const share = sharing?.current()?.url
    writeFileSync(hostInfoFile(), JSON.stringify({ pid: process.pid, port: server.port, baseUrl: reach?.base() ?? baseUrl, ...(local ? { lanUrl: local } : {}), ...(share ? { remoteUrl: share } : {}) } satisfies HostInfo))
  }
  sharing = new Sharing({
    port: server.port,
    allowedHosts,
    publicHosts,
    check: (url) => reaches(url),
    setGuestBase: () => tell(),
    onEnd: (why) => say(`${daemon ? '' : '\n'}[vara] Public link closed: ${why}. Guests can no longer reach this host from outside; the host keeps running locally.`),
    // A quick tunnel comes back under a new address, so the old links stop working: say so plainly.
    onRestart: (info, why) => say(`${daemon ? '' : '\n'}[vara] Public link dropped (${why}) and was reopened: ${info.url}\n       The old address no longer works. Guests need a new invite made on this address.`),
  })
  // Asked once: whether Cloudflare's program is on this machine (the Team screen says so before a link is opened).
  let missing = !disabled.has('tunnel') && cloudflaredFile() !== null && !(await availableProviders()).some((p) => p.id === 'cloudflared')
  const prepare: NonNullable<ReachWiring['prepare']> = async (o) => {
    if (!missing) return
    try {
      await fetchCloudflared(o)
      missing = false
    } catch (e) {
      if (!o.signal.aborted) say(`could not get cloudflared: ${(e as Error).message}; trying another tool`)
    }
  }
  reach = new Reach({
    prepare,
    missingMb: () => (missing ? CLOUDFLARED_MB : 0),
    sharing,
    port: server.port,
    ...(lanUrls[0] ? { fixedLan: lanUrls[0] } : {}),
    ...(publicHost ? { fixedPublic: baseUrl } : {}),
    noTunnel: disabled.has('tunnel'),
    listen: (address) => server.listen(address),
    unlisten: () => server.unlisten(),
    onChange: tell,
  })
  tell()

  let ownerUrl: string | undefined
  if (daemon) {
    logger.info(`VARA ${VERSION} host listening on ${settings.bind}:${server.port}`, { folder: cwd, ...(publicHost ? { publicHost } : {}), pid: process.pid, home: VARA_HOME, log: settings.log })
    if (auth?.oneTimeToken) {
      ownerUrl = `${baseUrl}/#token=${auth.oneTimeToken}`
      logger.raw('Owner login — shown ONCE. Open it (or keep the token in a password manager): only its hash is stored, so it cannot be shown again.')
      logger.raw(`  ${ownerUrl}`)
      logger.raw('If you lose it: restart with --rotate-token (the old token stops working).')
    } else if (auth) {
      logger.info(auth.source === 'persisted' ? `owner token: the one saved earlier (${auth.where}); start with --rotate-token to replace it` : `owner token: provided (${auth.where})`)
    }
    if (wantPublic) {
      logger.raw(`This address answers only while VARA runs with this choice. If it does not load for someone else: open port ${server.port} (ufw allow ${server.port}/tcp) and your provider's firewall. Some networks and cloud browsers refuse an IP address or a port like this one: give them a link (--share) or a domain (docs/DEPLOYMENT.md).`)
    }
    logger.info(`health check: ${localUrl}/api/health`)
  } else {
    // Where the owner opens it: a remote server's own 127.0.0.1 is no use to someone browsing from home.
    const reach = wantPublic && lanUrls[0] ? lanUrls[0] : `http://127.0.0.1:${server.port}`
    ownerUrl = `${reach}/#token=${ownerToken}`
    console.log(`\nVARA ${VERSION} is running${server.port === port ? '' : ` (port ${port} was busy, so this is ${server.port})`}`)
    console.log(`  Folder   ${cwd}`)
    console.log(`  Open     ${ownerUrl}`)
    if (lan) for (const u of lanUrls) console.log(`  Network  ${u}   (guests join with an invite: vara invite --preset collaborator)`)
    if (publicHost) console.log(`  Public   https://${publicHost}   (through your tunnel)`)
    if (wantPublic) {
      if (!outside) console.log('           (could not learn this server\'s public IP — use the IP your provider shows)')
      console.log(`  If it does not load: open port ${server.port} (ufw allow ${server.port}/tcp, and your provider's firewall / security group). It is plain HTTP: put TLS in front for anything beyond a trial.`)
    }
    if (!lan && !publicHost) console.log('  Network  not exposed (add --lan to reach it from your other devices)')
    console.log('\nThat link contains your owner token - keep it to yourself.')
    console.log('Keep this window open. Ctrl+C stops the host and every guest session.')
    if (!providerReady) console.log('\nNo model provider yet: add one in Settings → Models on that page (or run `vara setup` once), then send a message.')
    if (lan) console.log('\nOnly invite people you trust: a guest with "build" power can change files and run commands on THIS machine.')
  }
  if (wantShare && !disabled.has('tunnel')) await startShare(sharing, args, access, prepare, missing)
  else if (wantShare) say('Public links are turned off on this host: --share was ignored.')
  if (open && ownerUrl && !again) openBrowser(ownerUrl)
  if (again?.lan && !lan) await reach.openLan().catch((e: Error) => say(`could not open the local network again: ${e.message}`))
  hooks.onReady?.({ port: server.port, baseUrl, ...(ownerUrl ? { ownerUrl } : {}), ...(auth?.oneTimeToken ? { oneTimeToken: auth.oneTimeToken } : {}) })

  // Telegram: starts now if it is switched on and has a token; the settings screens can change that while running.
  if (!disabled.has('gateways')) await gateway.reconcile().catch((e: Error) => say(`gateway: ${e.message}`))

  // Scheduled jobs run while this host runs (the app's Scheduling screen and `vara schedule` share the
  // same job list): check every 30 seconds, one pass at a time. A job that came due while the host was
  // stopped runs once when it returns, never once per missed time. Without a working model the due
  // jobs wait instead of failing and moving their next time.
  let scheduleTicking = false
  const scheduleTick = (): void => {
    if (scheduleTicking || disabled.has('schedule') || !config.schedule.enabled || !providerReady) return
    scheduleTicking = true
    void tick(config, async () => provider)
      .then((ran) => {
        for (const r of ran) say(`schedule: ${r.job}: ${r.ok ? 'ok' : 'failed'} — ${r.note}`)
      })
      .catch((e: Error) => say(`schedule: ${e.message}`))
      .finally(() => {
        scheduleTicking = false
      })
  }
  const scheduleTimer = setInterval(scheduleTick, 30_000)
  scheduleTimer.unref()
  scheduleTick()

  const shutdown = makeShutdown({
    log: logger,
    steps: [
      {
        name: 'forget this host',
        run: () => {
          try {
            unlinkSync(hostInfoFile())
          } catch {
            /* already gone */
          }
        },
      },
      { name: 'stop sessions', run: () => host.closeAll() },
      { name: 'close the public link', run: () => sharing?.stop() },
      { name: 'stop accepting connections', run: () => server.close() },
      { name: 'stop the messaging gateways', run: () => gateway.stop() },
      { name: 'stop the scheduler', run: () => clearInterval(scheduleTimer) },
      { name: 'close MCP servers', run: () => hub.closeAll() },
    ],
  })

  let signals = 0
  const onInt = (): void => stop('SIGINT')
  const onTerm = (): void => stop('SIGTERM')
  const stop = (reason: string): void => {
    signals++
    // A second Ctrl+C / SIGTERM while stopping means "now": do not leave a stuck process behind.
    if (signals > 1) {
      logger.warn('second stop request: exiting now')
      process.exit(1)
    }
    void shutdown(reason).then(finish)
  }
  let finish: (r: { clean: boolean }) => void = () => {}
  let next: Restarted | null = null
  const result = await new Promise<{ clean: boolean }>((done) => {
    finish = done
    leave = (r) => ((next = r), void shutdown('restarting as the new version').then(done))
    process.once('SIGINT', onInt)
    process.once('SIGTERM', onTerm)
    hooks.abort?.addEventListener('abort', () => void shutdown('requested').then(done), { once: true })
    if (hooks.abort?.aborted) void shutdown('requested').then(done)
    if (daemon) {
      process.on('unhandledRejection', (e) => logger.error('unhandled rejection', { message: e instanceof Error ? e.message : String(e) }))
    }
  })
  process.off('SIGINT', onInt)
  process.off('SIGTERM', onTerm)
  if (next) {
    // The same words that started this one; a new owner token was already given out, so it is not made again.
    startAgain([open ? 'ui' : 'serve', ...args.filter((a) => a !== '--rotate-token')], host.workingFolder, next)
    return process.exit(0)
  }
  if (daemon) process.exitCode = result.clean ? 0 : 1
}

/** `--share`: open the public link, print one safe (read-only) invite on it, and say plainly what is exposed. */
async function startShare(sharing: Sharing, args: string[], access: AccessStore, prepare: NonNullable<ReachWiring['prepare']>, missing: boolean): Promise<void> {
  const via = flag(args, '--share-via') ?? 'auto'
  const minutes = flag(args, '--share-minutes') === undefined ? DEFAULT_SHARE_MINUTES : Number(flag(args, '--share-minutes'))
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error('--share-minutes must be 0 (until you stop) or a number of minutes')
  const preset = (flag(args, '--share-preset') ?? 'participant') as GrantPreset
  if (!['viewer', 'participant', 'collaborator'].includes(preset)) throw new Error('--share-preset must be viewer, participant or collaborator')
  const sshHost = flag(args, '--share-ssh-host')
  if (via === 'auto' && missing) {
    console.log(`\nGetting cloudflared, Cloudflare's tunnel program, from its official releases (about ${CLOUDFLARED_MB} MB, once, into VARA's own folder).`)
    console.log('To use ssh and localhost.run instead: --share-via ssh (no download, but a page takes minutes to load).')
    await prepare({ signal: new AbortController().signal, onProgress: () => undefined })
  }
  console.log(`\nOpening a public link (${via === 'auto' ? PROVIDERS.map((p) => p.id).join(' / ') : via})…`)
  let info
  try {
    info = await sharing.start(via, { minutes, ...(sshHost ? { sshHost } : {}) })
  } catch (err) {
    console.log(`Could not open a public link: ${(err as Error).message}\nThe host keeps running locally (add --lan for your network).`)
    return
  }
  const grant = presetGrant(preset)
  const inv = access.createInvite(grant, { label: 'public share', ttlMs: (minutes > 0 ? minutes : 24 * 60) * 60_000, maxUses: 1 })
  console.log(`  Public:   ${info.url}  (via ${info.provider}${info.expiresAt ? `, closes ${info.expiresAt}` : ', until you stop the host'})`)
  console.log(`  Invite:   ${info.url}/join/${inv.token}   (${preset}, read-only agent, one use)`)
  console.log(info.reached ? '  Checked:  VARA answered through this link from the internet.' : '  Not confirmed yet: the address is new. Give it a minute before you send it.')
  if (info.provider === 'ssh') console.log('  Slow:     localhost.run slows free links: a page can take minutes to load. Install cloudflared for a fast one.')
  console.log('\n  !! This host is now reachable from the internet by anyone who has an invite link.')
  console.log('  !! The tunnel provider relays the traffic. Your owner token does NOT work through it: open the invite, or use choice 3 for yourself.')
  console.log('  !! A guest with "build" power runs commands and edits files on THIS machine — keep guests on')
  console.log('     plan (read-only) unless you trust them completely, and revoke with: vara guests revoke <id>')
}

/** `vara invite`: create an invite link for the running (or next) host. */
export async function inviteCommand(args: string[]): Promise<void> {
  const preset = (flag(args, '--preset') ?? 'participant') as GrantPreset
  if (!['viewer', 'participant', 'collaborator'].includes(preset)) throw new Error('--preset must be viewer, participant or collaborator')
  const overrides: Partial<Grant> = {}
  const mode = flag(args, '--mode')
  if (mode === 'plan' || mode === 'build') overrides.mode = mode
  if (args.includes('--can-switch-mode')) overrides.canChangeMode = true
  if (args.includes('--can-interrupt')) overrides.canInterrupt = true
  const models = flag(args, '--models')
  if (models) {
    overrides.modelPolicy = 'list'
    overrides.allowedModels = models.split(',').map((m) => m.trim()).filter(Boolean)
  }
  if (args.includes('--any-model')) overrides.modelPolicy = 'any'
  const calls = Number(flag(args, '--max-calls'))
  if (calls > 0) overrides.maxModelCalls = Math.floor(calls)
  const cost = Number(flag(args, '--max-cost'))
  if (cost > 0) overrides.maxCostUsd = cost
  const hours = Number(flag(args, '--hours') ?? 24)
  const uses = Number(flag(args, '--uses') ?? 1)

  mkdirSync(hostDir, { recursive: true })
  const grant = presetGrant(preset, overrides)
  const inv = new AccessStore().createInvite(grant, { label: flag(args, '--label') ?? '', ttlMs: Math.max(1, hours) * 3_600_000, maxUses: Math.max(1, uses) })
  const info = readHostInfo()
  const base = info?.baseUrl ?? `http://<host-address>:${DEFAULT_PORT}`
  console.log(`Invite ${inv.id} - ${preset}${grant.preset === 'custom' ? ' (customised)' : ''}, valid until ${inv.expiresAt}, ${uses} use(s)`)
  console.log(`\n  ${base}/join/${inv.token}\n`)
  if (!info) console.log('No host is running. Start one with: vara ui --lan   (then send the link with the host address filled in)')
  console.log(`Guest can: ${describe(grant)}`)
  if (grant.mode === 'build') console.log('\nWARNING: "build" lets this guest agent change files and run commands on YOUR machine. Invite only people you trust.')
  console.log('The link is shown once and cannot be recovered; revoke access with: vara guests')
}

function describe(g: Grant): string {
  const parts: string[] = []
  if (g.watch) parts.push('watch your shared session')
  if (g.sendShared) parts.push('talk in it')
  if (g.ownSession) parts.push(`run their own ${g.mode === 'plan' ? 'read-only' : 'build'} session`)
  parts.push(g.modelPolicy === 'locked' ? 'model locked' : g.modelPolicy === 'list' ? `models: ${g.allowedModels.join(', ')}` : 'any model')
  if (g.maxModelCalls) parts.push(`max ${g.maxModelCalls} model calls`)
  if (g.maxCostUsd) parts.push(`max $${g.maxCostUsd}`)
  return parts.join(' / ')
}

/** `vara guests [revoke <id>]`. */
export async function guestsCommand(args: string[]): Promise<void> {
  mkdirSync(hostDir, { recursive: true })
  const store = new AccessStore()
  if (args[0] === 'revoke') {
    const id = args[1]
    if (!id) throw new Error('Usage: vara guests revoke <id>')
    console.log(store.revokeGuest(id) ? `Revoked ${id}. A running host stops their agents within seconds.` : `No guest ${id}`)
    return
  }
  const guests = store.listGuests()
  if (!guests.length) console.log('No guests yet. Invite someone: vara invite --preset collaborator')
  for (const g of guests) {
    console.log(`${g.revoked ? 'x' : '*'} ${g.id}  ${g.name.padEnd(16)} ${g.grant.preset.padEnd(12)} last seen ${g.lastSeenAt}${g.revoked ? '  (revoked)' : ''}`)
    console.log(`           ${describe(g.grant)}`)
  }
  const invites = store.listInvites().filter((i) => !i.revoked && Date.parse(i.expiresAt) > Date.now() && i.uses < i.maxUses)
  if (invites.length) {
    console.log('\nOpen invites:')
    for (const i of invites) console.log(`  ${i.id}  ${i.grant.preset}  ${i.uses}/${i.maxUses} used  until ${i.expiresAt}${i.label ? `  (${i.label})` : ''}`)
  }
}
