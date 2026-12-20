import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { filterOptions, modelDisplay, modelOptions } from '../ui/src/picker-model'

describe('web picker — models grouped by provider', () => {
  const ids = ['vip/glm-5.0', 'deepseek/deepseek-v4.1-flash-1214-free', 'plain-model', 'deepseek/deepseek-r2', 'vip/kimi-k3']

  it('groups by the vendor before the slash, sorted, and names un-prefixed models after the provider', () => {
    const o = modelOptions(ids, 'gateway')
    expect(o.map((x) => `${x.group}:${x.label}`)).toEqual(['deepseek:deepseek-r2', 'deepseek:deepseek-v4.1-flash-1214-free', 'gateway:plain-model', 'vip:glm-5.0', 'vip:kimi-k3'])
    // the value sent to the host stays the full id
    expect(o[0]!.value).toBe('deepseek/deepseek-r2')
  })

  it('search matches the name, the vendor or the full id, ignoring case', () => {
    const o = modelOptions(ids, 'gateway')
    expect(filterOptions(o, 'KIMI').map((x) => x.value)).toEqual(['vip/kimi-k3'])
    expect(filterOptions(o, 'vip').map((x) => x.value)).toEqual(['vip/glm-5.0', 'vip/kimi-k3'])
    expect(filterOptions(o, 'deepseek/deepseek-r').map((x) => x.value)).toEqual(['deepseek/deepseek-r2'])
    expect(filterOptions(o, '  ')).toHaveLength(5)
    expect(filterOptions(o, 'nothing-like-this')).toEqual([])
  })

  it('the button shows the name without the vendor, never cut short', () => {
    expect(modelDisplay('deepseek/deepseek-v4.1-flash-1214-free')).toBe('deepseek-v4.1-flash-1214-free')
    expect(modelDisplay('plain')).toBe('plain')
  })
})

describe('web picker — no native <select> left', () => {
  it('every menu in the interface uses the Picker (phones drew <select> as a huge system sheet)', () => {
    const dir = join(__dirname, '..', 'ui', 'src', 'components')
    const offenders = readdirSync(dir)
      .filter((f) => f.endsWith('.tsx'))
      .filter((f) => /<select[\s>]/.test(readFileSync(join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')))
    expect(offenders).toEqual([])
  })
})
