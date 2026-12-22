import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { findBrowser } from '../browser/chrome.js'

/** Settings → About: what this computer has, in the few things VARA leans on. `key` is worded by the client. */
export interface HealthLine { key: 'node' | 'git' | 'keys' | 'browser' | 'rg'; ok: boolean; value: string }

const run = promisify(execFile)
const version = async (cmd: string): Promise<string | null> => {
  try {
    const { stdout } = await run(cmd, ['--version'], { timeout: 4_000, windowsHide: true })
    return /(\d+(?:\.\d+)+)/.exec(stdout)?.[1] ?? 'ok'
  } catch {
    return null
  }
}

export async function healthView(secretNames: string[]): Promise<HealthLine[]> {
  const [git, rg] = await Promise.all([version('git'), version('rg')])
  return [
    { key: 'node', ok: Number(process.versions.node.split('.')[0]) >= 20, value: process.versions.node },
    { key: 'git', ok: !!git, value: git ?? '' },
    { key: 'rg', ok: !!rg, value: rg ?? '' },
    { key: 'keys', ok: true, value: String(secretNames.length) },
    { key: 'browser', ok: !!findBrowser(), value: '' },
  ]
}

/** Ollama on this computer, asked at its own fixed address and nowhere else. */
export async function findOllama(fetchImpl: typeof fetch = fetch): Promise<{ found: boolean; models: number }> {
  try {
    const r = await fetchImpl('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1_200), redirect: 'error' })
    const body = (await r.json()) as { models?: unknown[] }
    return r.ok && Array.isArray(body.models) ? { found: true, models: body.models.length } : { found: false, models: 0 }
  } catch {
    return { found: false, models: 0 }
  }
}
