import { createRequire } from 'node:module'

/** Injected by the release bundler (esbuild --define); absent when running from source. */
declare const __VARA_VERSION__: string | undefined

/** Version: the release bundle carries it; from source/dist it comes from package.json. */
export const VERSION: string = (() => {
  if (typeof __VARA_VERSION__ !== 'undefined') return __VARA_VERSION__
  try {
    return (createRequire(import.meta.url)('../package.json') as { version: string }).version
  } catch {
    return 'dev'
  }
})()

/** The project's source repository (package.json `repository`, so a fork points at its own), shown by hosted interfaces. */
export const REPO_URL: string = (() => {
  const fallback = 'https://github.com/lahkiri/vara'
  try {
    const r = (createRequire(import.meta.url)('../package.json') as { repository?: string | { url?: string } }).repository
    const url = String(typeof r === 'string' ? r : (r?.url ?? '')).replace(/^git\+/, '').replace(/\.git$/, '')
    return /^https:\/\/[^\s"'<>]+$/.test(url) ? url : fallback
  } catch {
    return fallback
  }
})()
