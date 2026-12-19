#!/usr/bin/env node
/**
 * Release numbers and the update manifest, shared by the Release and Beta workflows (and tested in
 * tests/release-meta.test.ts).
 *
 *   node scripts/release-meta.mjs version-code 0.8.0          → 8009999
 *   node scripts/release-meta.mjs beta-tag 0.8.0 57           → v0.8.1-beta.57
 *   node scripts/release-meta.mjs manifest v0.8.0 dist-release → writes dist-release/update.json
 *
 * Android only installs an update whose versionCode is higher than the installed one, so the code must grow with
 * every build a phone can be offered, stable or beta: major·10⁸ + minor·10⁶ + patch·10⁴ + n, where n is 9999 for a
 * stable release and the beta number (capped at 9998) for a beta. A beta of the next patch sits above the stable
 * release it follows and below the stable release that replaces it. 0.7.0 used an older, smaller formula (70099);
 * every code from this one is larger.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

export function versionCode(version) {
  const m = SEMVER.exec(String(version).trim())
  if (!m) throw new Error(`not a version: ${version}`)
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (a > 20 || b > 99 || c > 99) throw new Error(`version out of range for an Android versionCode: ${version}`)
  const n = m[4] ? Math.min(Number((/(\d+)$/.exec(m[4]) ?? [0, 0])[1]), 9998) : 9999
  return a * 1e8 + b * 1e6 + c * 1e4 + n
}

/** The tag of an automatic beta built from dev: the next patch after the version dev carries, numbered by the run. */
export function betaTag(pkgVersion, run) {
  const m = SEMVER.exec(String(pkgVersion).trim())
  if (!m) throw new Error(`not a version: ${pkgVersion}`)
  const n = Number(run)
  if (!Number.isInteger(n) || n < 1) throw new Error(`not a run number: ${run}`)
  // dev may already carry a pre-release version (0.9.0-beta.1): its betas stay on that version.
  const base = m[4] ? `${m[1]}.${m[2]}.${m[3]}` : `${m[1]}.${m[2]}.${Number(m[3]) + 1}`
  return `v${base}-beta.${n}`
}

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/**
 * update.json: what an app or a phone needs to update itself, with the SHA-256 of each file. The app checks the
 * APK's hash before handing it to Android's installer (which also checks the signature), and the core's hash
 * before it replaces the VARA that runs in its Linux environment.
 */
export function manifest(tag, dir, notes = '') {
  const version = tag.replace(/^v/, '')
  const names = readdirSync(dir)
  const entry = (name) => (name ? { name, sha256: sha256(join(dir, name)), size: statSync(join(dir, name)).size } : null)
  return {
    app: 'vara',
    tag,
    version,
    prerelease: version.includes('-'),
    versionCode: versionCode(version),
    apk: entry(names.find((n) => /^vara-mobile-.*\.apk$/.test(n))),
    core: entry(names.find((n) => n === 'vara.mjs')),
    notes: String(notes).slice(0, 4000),
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, a, b] = process.argv.slice(2)
  if (cmd === 'version-code') console.log(versionCode(a))
  else if (cmd === 'beta-tag') console.log(betaTag(a, b))
  else if (cmd === 'manifest') {
    const m = manifest(a, b, process.env.NOTES ?? '')
    writeFileSync(join(b, 'update.json'), JSON.stringify(m, null, 2) + '\n')
    console.log(JSON.stringify(m, null, 2))
  } else {
    console.error('usage: release-meta.mjs version-code <v> | beta-tag <pkgVersion> <run> | manifest <tag> <dir>')
    process.exit(2)
  }
}
