import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PRESETS } from '../src/llm/presets.js'
import { FEW, isChatModel, keyOwner } from '../src/llm/prove.js'

/** The phone's own sessions offer the same providers as the computer: a new preset must reach both. */
describe('provider presets in the Android app', () => {
  const kotlin = readFileSync('android/app/src/main/java/io/github/lahkiri/vara/mobile/PhoneModels.kt', 'utf8')
  const app = [...kotlin.matchAll(/^ +Preset\("([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)"/gm)].map((m) => ({ name: m[1], label: m[2], type: m[3], baseUrl: m[4] }))

  it('has every provider that is reached over the internet, at the same address', () => {
    // A plan one signs in to on the computer is no web address with a key: the phone reaches it through that computer.
    const host = PRESETS.filter((p) => !p.keyless && p.baseUrl.startsWith('https:')).map(({ name, label, type, baseUrl }) => ({ name, label, type, baseUrl }))
    const by = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
    expect(app.sort(by)).toEqual(host.sort(by))
  })

  it('reads keys and model names by the same rules as the host', () => {
    const names = readFileSync('android/app/src/main/java/io/github/lahkiri/vara/mobile/engine/ModelNames.kt', 'utf8')
    const prove = readFileSync('src/llm/prove.ts', 'utf8')
    const theirs = /NOT_CHAT = """(.*)"""/.exec(names)![1]!
    expect(theirs).toBe(/NOT_CHAT = \/(.*)\/i\n/.exec(prove)![1]!.replaceAll('\\/', '/').replaceAll('[/\\-', '[/\\-'))
    expect(new RegExp(theirs, 'i').test('text-embedding-3-large')).toBe(!isChatModel('text-embedding-3-large'))
    const owners = [...names.matchAll(/"(\^[^"]+)" to "(\w+)"/g)].map((m) => [m[1], m[2]])
    expect(owners).toEqual([...prove.matchAll(/\[\/(\^[^/]+)\/, '(\w+)'\]/g)].map((m) => [m[1], m[2]]))
    expect(keyOwner('sk-or-v1-x')).toBe('openrouter')
    expect(kotlin).toContain(`const val FEW = ${FEW}\n`)
  })
})
