import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** A relative path that leaves its base. `relative()` returns an absolute path
 *  when the two paths have no common root — the Windows case where the target is
 *  on another drive — so an absolute result is an escape too. */
function escapes(rel: string): boolean {
  return rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)
}

function realOrNull(p: string): string | null {
  try {
    return realpathSync.native(p)
  } catch {
    return null
  }
}

/** Resolves `abs` through every link on the way, including the part that does
 *  not exist yet: the nearest existing ancestor is resolved and the missing
 *  names are re-appended to it. Returns null when a component exists but cannot
 *  be resolved — a link whose target is gone, or a file used as a directory —
 *  because writing there could land wherever the link points. */
function resolveThroughLinks(abs: string): string | null {
  const missing: string[] = []
  let current = abs
  for (;;) {
    const real = realOrNull(current)
    if (real !== null) return missing.length ? join(real, ...missing.reverse()) : real
    // A name that is simply not there yet is allowed: the caller may be about to
    // create it. Any other failure (EACCES, ENOTDIR, ELOOP) is not verifiable.
    try {
      lstatSync(current)
      return null
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return null
    }
    const parent = dirname(current)
    if (parent === current) return null
    missing.push(basename(current))
    current = parent
  }
}

/** True only when `abs` is inside `root`, as text AND after following every link
 *  on the way. Text alone is not enough: `relative('C:\\work', 'D:\\secret')`
 *  returns `D:\secret`, which does not start with `..`, and a symlink or
 *  junction inside the project can point outside while its path still reads as
 *  local. `root` itself must exist. */
export function staysInside(root: string, abs: string): boolean {
  const rootAbs = resolve(root)
  const target = resolve(abs)
  if (escapes(relative(rootAbs, target))) return false
  const realRoot = realOrNull(rootAbs)
  if (realRoot === null) return false
  const realTarget = resolveThroughLinks(target)
  if (realTarget === null) return false
  return !escapes(relative(realRoot, realTarget))
}
