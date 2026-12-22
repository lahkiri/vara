import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PRESETS } from '../src/llm/presets.js'

/** The phone's own sessions offer the same providers as the computer: a new preset must reach both. */
describe('provider presets in the Android app', () => {
  const kotlin = readFileSync('android/app/src/main/java/io/github/lahkiri/vara/mobile/PhoneModels.kt', 'utf8')
  const app = [...kotlin.matchAll(/^ +Preset\("([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)"/gm)].map((m) => ({ name: m[1], label: m[2], type: m[3], baseUrl: m[4] }))

  it('has every provider that is reached over the internet, at the same address', () => {
    const host = PRESETS.filter((p) => !p.keyless).map(({ name, label, type, baseUrl }) => ({ name, label, type, baseUrl }))
    const by = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
    expect(app.sort(by)).toEqual(host.sort(by))
  })
})
