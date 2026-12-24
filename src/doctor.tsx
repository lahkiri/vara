import React from 'react'
import { render } from 'ink'
import { PassThrough } from 'node:stream'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { VERSION } from './version.js'
import { configFile, hostDir, VARA_HOME } from './config/paths.js'
import { realProbes, serverChecks } from './server/doctor-server.js'
import { uiAssets } from './server/ui-assets.js'
import { loadConfig } from './config/config.js'
import { keySource, resolveApiKey } from './runtime.js'
import { checkModel, type CheckResult } from './llm/discovery.js'
import { activeProviderName, ensureProviders } from './config/providers.js'
import { HomeScreen } from './tui/home.js'

interface Check {
  name: string
  ok: boolean
  /** A failure that does not stop VARA from working (e.g. no ripgrep). */
  optional?: boolean
  detail: string
}

/** Render the start screen into memory: proves Ink, Yoga and React work in THIS build on THIS machine. */
async function uiRenders(): Promise<{ ok: boolean; detail: string }> {
  const out = new PassThrough() as PassThrough & { columns: number; rows: number; isTTY: boolean }
  out.columns = 100
  out.rows = 30
  out.isTTY = false
  let text = ''
  out.on('data', (c: Buffer) => (text += c.toString('utf8')))
  const app = render(
    <HomeScreen input="" kind="auto" mode="build" permissions="Ask when risky" model="self-test" cwd={process.cwd()} recent={[]} selected={-1} columns={100} version={VERSION} />,
    { stdout: out as never, stdin: new PassThrough() as never, patchConsole: false, exitOnCtrlC: false, debug: true },
  )
  await new Promise((r) => setTimeout(r, 150))
  app.unmount()
  const ok = text.includes('Describe a task')
  return { ok, detail: ok ? 'start screen rendered' : 'the interface did not render' }
}

/** What `doctor` says about the provider once it has asked the model for a few words. A key that exists can still be refused,
 *  expired or out of credit, and only the provider can say so: a refusal is a failure, a busy provider is not. */
export function providerVerdict(label: string, r: CheckResult): { ok: boolean; optional?: boolean; detail: string } {
  if (r.status === 'ok') return { ok: true, detail: `${label}, answered in ${r.latencyMs}ms` }
  if (r.status === 'unknown') return { ok: false, optional: true, detail: `${label}, not sure (${r.detail}); try again in a minute` }
  return { ok: false, detail: `${label}: ${r.detail}. Check the key or pick another model: vara setup` }
}

function has(cmd: string, args: string[]): string | null {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' && !cmd.endsWith('.exe') })
    return r.status === 0 ? (r.stdout || r.stderr).trim().split('\n')[0] ?? 'ok' : null
  } catch {
    return null
  }
}

/** `vara doctor`: what works, what is missing, and how to fix it. Exit code 1 if something required fails. */
export async function doctorCommand(args: string[] = []): Promise<void> {
  const checks: Check[] = []
  checks.push({ name: 'VARA', ok: true, detail: `v${VERSION} on ${process.platform}/${process.arch}, Node ${process.versions.node}` })
  const nodeMajor = Number(process.versions.node.split('.')[0])
  checks.push({ name: 'Node.js', ok: nodeMajor >= 20, detail: nodeMajor >= 20 ? `v${process.versions.node}` : `v${process.versions.node} is too old (need 20+)` })

  const ui = await uiRenders().catch((e: Error) => ({ ok: false, detail: e.message }))
  checks.push({ name: 'Interface', ok: ui.ok, detail: ui.detail })

  checks.push({ name: 'Data folder', ok: true, detail: `${VARA_HOME}${existsSync(configFile) ? '' : ' (created on first run)'}` })
  try {
    const config = ensureProviders(await loadConfig())
    const name = activeProviderName(config)
    const key = name ? await keySource(config.provider) : 'none'
    const label = `${name} · ${config.provider.model} (key: ${key})`
    if (key === 'none') {
      // A missing key is the normal state of a fresh install, not a broken one.
      checks.push({ name: 'Provider', ok: false, optional: true, detail: name ? `${name}: no API key — run: vara setup` : 'none yet — run: vara setup' })
    } else if (args.includes('--offline')) {
      checks.push({ name: 'Provider', ok: true, detail: `${label}, not contacted (--offline)` })
    } else {
      // One tiny real request: the only way to know the provider accepts this key for this model today.
      const baseUrl = config.provider.baseUrl || (config.provider.id === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1')
      const apiKey = key === 'not needed' ? '' : await resolveApiKey(config.provider)
      const r = await checkModel({ type: config.provider.id, baseUrl, apiKey }, config.provider.model)
      checks.push({ name: 'Provider', ...providerVerdict(label, r) })
    }
  } catch (err) {
    checks.push({ name: 'Provider', ok: false, detail: (err as Error).message.split('\n')[0] ?? 'config unreadable' })
  }

  const git = has('git', ['--version'])
  checks.push({ name: 'git', ok: !!git, optional: true, detail: git ?? 'not found — VARA cannot show diffs or commit' })
  const rg = has('rg', ['--version'])
  checks.push({ name: 'ripgrep', ok: !!rg, optional: true, detail: rg ?? 'not found — search falls back to a slower built-in engine' })

  // `--server`: can this machine run VARA unattended (port, token, exposure, proxy, provider key)?
  if (args.includes('--server')) {
    const probes = realProbes(VARA_HOME, hostDir, {
      uiBuilt: () => !!uiAssets.html,
      providerKey: async () => {
        try {
          const config = ensureProviders(await loadConfig())
          if (!activeProviderName(config)) return { ok: false, detail: 'no model provider yet. Run: vara setup' }
          const key = await keySource(config.provider)
          return key === 'none' ? { ok: false, detail: `${activeProviderName(config)}: no API key. Set ${config.provider.apiKeyEnv || 'the provider key variable'} or run: vara secret set ${config.provider.apiKeySecret || 'NAME'}` } : { ok: true, detail: `${activeProviderName(config)} · ${config.provider.model} (key: ${key})` }
        } catch (err) {
          return { ok: false, detail: (err as Error).message.split(/\r?\n/)[0] ?? 'config unreadable' }
        }
      },
    })
    // `Provider` above already covers the key for the interactive case; the server section re-checks it with the server wording.
    checks.push(...(await serverChecks(args, process.env, probes)).map((c) => ({ ...c, name: `server: ${c.name}` })))
  }

  let broken = false
  for (const c of checks) {
    const mark = c.ok ? 'ok  ' : c.optional ? 'todo' : 'FAIL'
    if (!c.ok && !c.optional) broken = true
    console.log(`${mark}  ${c.name.padEnd(c.name.startsWith('server:') ? 22 : 12)} ${c.detail}`)
  }
  if (broken) process.exitCode = 1
  else if (checks.some((c) => !c.ok)) console.log('\nThe install works. Items marked "todo" are optional or one-time setup (start with: vara setup).')
}
