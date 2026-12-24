import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { VaraConfig } from '../config/config.js'
import { hostDir } from '../config/paths.js'
import { github } from '../github/index.js'
import { listJobs } from '../schedule/store.js'
import { readNotes } from './memory.js'
import { discoverAllSkills } from './skills.js'
import type { HostStatus } from './systeminfo.js'
import type { Session } from './types.js'
import { listWorkspaces } from './workspaces.js'

const n = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`

/** Phones paired with this VARA: the file is read, so the answer is the same in a terminal and on the host. */
function pairedPhones(): Array<{ name: string; level?: string }> | null {
  const file = join(hostDir, 'paired.json')
  if (!existsSync(file)) return []
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { devices?: Array<{ name: string; level?: string }> } | Array<{ name: string; level?: string }>
    return Array.isArray(raw) ? raw : (raw.devices ?? [])
  } catch {
    return null
  }
}

/**
 * How things stand right now, by feature, where the settings alone do not say it: who is in the team, which phones are
 * paired, what is scheduled, whether GitHub is signed in. Counted from where each is kept, on every call. What cannot be
 * read says so: unknown is not none. Names only, never a key.
 */
export async function liveState(o: { cfg: VaraConfig; session: Session; servers: Array<{ name: string; status: string }>; host?: HostStatus; newer?: string }): Promise<Record<string, string>> {
  const { cfg, session: s } = o
  const cwd = s.config.cwd
  const safe = async (f: () => Promise<string> | string): Promise<string> => {
    try {
      return await f()
    } catch {
      return 'could not be read just now: say that, not "none"'
    }
  }
  const disabled = [...new Set([...cfg.skills.disabled, ...(s.config.disabledSkills ?? [])])]
  return {
    memory: await safe(() => (cfg.memory.enabled ? `on: ${n(readNotes('user', cwd).length, 'note')} about the person, ${readNotes('project', cwd).length} about this project, ${readNotes('session', cwd, s.id).length} in this chat (agent writes: ${cfg.memory.agentWrites})` : 'off')),
    skills: await safe(async () => {
      const all = await discoverAllSkills(cwd, [])
      return `${n(all.length, 'skill')}: ${all.filter((x) => x.source === 'builtin').length} built in, ${all.filter((x) => x.source !== 'builtin').length} of the person's; ${disabled.length ? `off: ${disabled.join(', ')}` : 'none turned off'}; proposals ${cfg.skills.propose ? 'on' : 'off'}`
    }),
    mcp: o.servers.length ? `${n(o.servers.length, 'server')}: ${o.servers.map((x) => `${x.name} (${x.status})`).join(', ')}` : 'none set up',
    GitHub: await safe(async () => {
      const g = await github.status()
      if (g.state === 'waiting') return 'a sign-in is waiting for the person on GitHub'
      if (g.state === 'off') return 'not signed in'
      return `signed in${g.login ? ` as ${g.login}` : ''}; ${g.open?.length ? `open to VARA: ${g.open.map((r) => `${r.name} (${r.access === 'write' ? 'read and push' : 'read only'})`).join(', ')}` : 'no repository opened yet'}`
    }),
    schedules: await safe(() => {
      const jobs = listJobs()
      return `${cfg.schedule.enabled ? 'on' : 'off'}; ${jobs.length ? `${n(jobs.length, 'job')}: ${jobs.map((j) => `"${j.name}" (${j.spec}${j.paused ? ', paused' : `, next ${j.nextAt}`}${j.lastStatus ? `, last ${j.lastStatus}` : ''})`).join('; ')}` : 'no jobs'}`
    }),
    team: o.host ? `${n(o.host.guests.active, 'guest')} now, ${n(o.host.openInvites, 'open invite')}; reachable: ${o.host.exposure}${o.host.shareActive ? `, public link open${o.host.shareExpiresAt ? ` until ${o.host.shareExpiresAt}` : ''}` : ', no public link'}` : 'no host runs in this session (a terminal): nobody can join',
    workspaces: await safe(async () => {
      const all = await listWorkspaces()
      return all.length ? `${n(all.length, 'workspace')}: ${all.map((w) => w.name).join(', ')}${s.workspaceId ? `; this chat is in "${all.find((w) => w.id === s.workspaceId)?.name ?? '?'}"` : ''}` : 'none yet'
    }),
    phone: await safe(() => {
      const p = pairedPhones()
      if (!p) throw new Error('unreadable')
      return p.length ? `${n(p.length, 'phone')} paired: ${p.map((d) => `${d.name}${d.level && d.level !== 'full' ? ` (${d.level === 'watch' ? 'may only look' : 'may read, write and answer'})` : ''}`).join(', ')}` : 'no phone is paired'
    }),
    updates: `${o.newer ? `version ${o.newer} is out` : cfg.updates.check ? 'no newer version seen' : 'not looking for one'}; channel ${cfg.updates.channel}${cfg.updates.check ? `, looks every ${cfg.updates.intervalMinutes} min` : ''}`,
  }
}
