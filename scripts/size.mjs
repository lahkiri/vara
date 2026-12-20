// Recounts the size tables in README.md / docs/ARCHITECTURE.md §1.1 (files and lines per directory). Run: node scripts/size.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
const walk = (d, ok) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p, ok) : ok(p) ? [p] : [] })
const ts = (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith('ui-assets.ts')
const count = (files) => [files.length, files.reduce((n, f) => n + readFileSync(f, 'utf8').split('\n').length, 0)]
const out = {}
out.src = count(walk('src', ts))
out.ui = count(walk('ui/src', (p) => /\.(ts|tsx|css)$/.test(p)))
out.comps = walk('ui/src/components', (p) => p.endsWith('.tsx')).length
out.testFiles = walk('tests', (p) => /\.test\.tsx?$/.test(p)).length
out.tests = count(walk('tests', ts))
out.android = count(walk('android/app/src/main', (p) => p.endsWith('.kt')))
out.androidTests = count(walk('android/app/src', (p) => p.endsWith('.kt') && !p.includes('/main/')))
const subs = readdirSync('src').filter((d) => statSync(join('src', d)).isDirectory())
for (const d of subs) out[d] = count(walk(join('src', d), ts))
console.log(JSON.stringify(out))
