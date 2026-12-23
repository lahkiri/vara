#!/usr/bin/env node
/**
 * The title and the text of a release page, made from the changelog, so every page reads the same way
 * (tested in tests/release-notes.test.ts):
 *
 *   node scripts/release-notes.mjs title v0.8.2-beta.55             → VARA 0.8.2 beta 55: <in short>
 *   node scripts/release-notes.mjs notes v0.8.2-beta.55 <packages>  → the page
 *   node scripts/release-notes.mjs short v0.8.2-beta.55             → what the app shows before an update
 *
 * It reads the newest section of CHANGELOG.md (or the section that names the version): the line `**In short:** …`
 * under its heading, the bold start of each entry, and the list under `### Known problems` when there is one.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'https://github.com/lahkiri/vara'
const RAW = 'https://raw.githubusercontent.com/lahkiri/vara/main/install'
const MOST = 9
const FILES = [
  ['Windows (x64)', /^vara-win-x64\.zip$/],
  ['macOS (Apple silicon)', /^vara-macos-arm64\.tar\.gz$/],
  ['Linux (x64)', /^vara-linux-x64\.tar\.gz$/],
  ['Android 8 or newer', /^vara-mobile-.*\.apk$/],
  ['Source of proot, talloc and libandroid-shmem (in the Android app)', /^vara-native-sources\.tar\.gz$/],
]

/** What the changelog says about a version. */
export function readSection(tag, changelog) {
  const parts = changelog.split(/^## /m).slice(1)
  const bare = tag.replace(/^v/, '')
  const text = (tag.includes('-') ? undefined : parts.find((p) => new RegExp(`\\bv${bare.replace(/\./g, '\\.')}\\b`).test(p.split('\n')[0]))) ?? parts[0] ?? ''
  const [main, known = ''] = text.split(/^### Known problems\s*$/m)
  const bullets = (s) => [...s.matchAll(/^- (.+)$/gm)].map((m) => m[1])
  return {
    inShort: /^\*\*In short:\*\* (.+)$/m.exec(main)?.[1].replace(/\.$/, '') ?? '',
    entries: bullets(main).map((b) => /^\*\*(.+?)\*\*/.exec(b)?.[1].replace(/[.,:]$/, '')).filter(Boolean),
    known: bullets(known.split(/^### /m)[0]),
  }
}

export function title(tag, changelog) {
  const { inShort } = readSection(tag, changelog)
  const name = tag.replace(/^v/, '').replace(/-beta\.(\d+)$/, ' beta $1')
  return `VARA ${name}${inShort ? `: ${inShort}` : ''}`
}

export function short(tag, changelog) {
  const { entries } = readSection(tag, changelog)
  return entries.slice(0, MOST).map((e) => `- ${e}`).join('\n')
}

const size = (n) => (n >= 1048576 ? `${Math.round(n / 1048576)} MB` : `${Math.round(n / 1024)} KB`)

/** `files`: name → bytes of what is attached to the release. */
export function notes(tag, changelog, files = {}) {
  const beta = tag.includes('-')
  const { entries, known } = readSection(tag, changelog)
  const rows = FILES.flatMap(([label, re]) => Object.keys(files).filter((f) => re.test(f)).map((f) => `| ${label} | [${f}](${REPO}/releases/download/${tag}/${f}) | ${size(files[f])} |`))
  const more = entries.length - MOST
  const every = `[Every change](${REPO}/blob/${beta ? 'dev' : 'main'}/CHANGELOG.md)`
  const pin = beta ? `VARA_VERSION=${tag} ` : ''
  return [
    ...(beta ? ['> [!IMPORTANT]', '> A test version for people on the beta channel. It has not had its time in daily use yet.', ''] : []),
    '## What is new', '',
    ...entries.slice(0, MOST).map((e) => `- ${e}`),
    ...(more > 0 ? [`- and ${more} more in the [changelog](${REPO}/blob/${beta ? 'dev' : 'main'}/CHANGELOG.md)`] : []), '',
    ...(known.length > 0 ? ['## Known problems', '', ...known.map((k) => `- ${k}`), ''] : []),
    ...(rows.length > 0 ? ['## Download', '', '| System | File | Size |', '| --- | --- | --- |', ...rows, ''] : []),
    '**macOS or Linux**', '```sh', `curl -fsSL ${RAW}.sh | ${pin}sh`, '```',
    '**Windows**', '```powershell', `${beta ? `$env:VARA_VERSION='${tag}'; ` : ''}irm ${RAW}.ps1 | iex`, '```',
    `Already using VARA: \`vara update${beta ? ' --beta' : ''}\`. In the app: Settings → Updates.`, '',
    '---', `${every}. Checksums are in \`SHA256SUMS.txt\`.`, '',
  ].join('\n')
}

/**
 * Betas whose page can go: all but the newest `keep`, and every one that an official version has overtaken. A visitor
 * then sees the official version first. Tags stay, and pages of anything else are never named.
 */
export function oldBetas(tags, keep = 1) {
  const key = (t) => /^v(\d+)\.(\d+)\.(\d+)-beta\.(\d+)$/.exec(t)?.slice(1).map(Number)
  const by = (x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2]
  const official = tags.map((t) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(t)?.slice(1).map(Number)).filter(Boolean).sort(by)[0]
  const betas = tags.filter(key).sort((a, b) => by(key(a), key(b)) || key(b)[3] - key(a)[3])
  const ahead = betas.filter((t) => !official || by(key(t), official) < 0)
  return betas.filter((t) => !ahead.slice(0, keep).includes(t))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, tag, dir] = process.argv.slice(2)
  if (what === 'old-betas') {
    process.stdout.write(oldBetas(readFileSync(0, 'utf8').split(/\s+/).filter(Boolean)).map((t) => t + '\n').join(''))
  } else {
    const log = readFileSync('CHANGELOG.md', 'utf8')
    const files = dir ? Object.fromEntries(readdirSync(dir).map((f) => [f, statSync(join(dir, f)).size])) : {}
    const out = { title: () => title(tag, log), short: () => short(tag, log), notes: () => notes(tag, log, files) }[what]
    if (!out || !tag) { console.error('usage: release-notes.mjs title|short|notes <tag> [folder] · old-betas < tags'); process.exit(1) }
    console.log(out())
  }
}
