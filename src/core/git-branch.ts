import { readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const cache = new Map<string, { at: number; branch: string | null }>()

/** The checked-out branch of a folder (or a short commit id when none is), read from .git/HEAD without running git. */
export function gitBranch(cwd: string, now = Date.now()): string | null {
  const hit = cache.get(cwd)
  if (hit && now - hit.at < 3000) return hit.branch
  let branch: string | null = null
  try {
    for (let dir = resolve(cwd), i = 0; i < 12; i++) {
      const dot = join(dir, '.git')
      let git = ''
      try {
        if (statSync(dot).isDirectory()) git = dot
        else {
          // A worktree or a submodule: `.git` is a file that points at the real folder.
          const to = /^gitdir:\s*(.+)$/m.exec(readFileSync(dot, 'utf8'))?.[1]?.trim()
          if (to) git = isAbsolute(to) ? to : join(dir, to)
        }
      } catch {
        /* not here: look one folder up */
      }
      if (git) {
        const head = readFileSync(join(git, 'HEAD'), 'utf8').trim()
        branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? (/^[0-9a-f]{7,}$/.test(head) ? head.slice(0, 7) : null)
        break
      }
      if (dirname(dir) === dir) break
      dir = dirname(dir)
    }
  } catch {
    branch = null
  }
  if (cache.size > 200) cache.clear()
  cache.set(cwd, { at: now, branch })
  return branch
}
