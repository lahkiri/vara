/** Pure helpers behind the Picker menu (kept apart from React so they can be tested). */

import type { ModelsInfo } from './types'

export interface PickerOption {
  value: string
  label: string
  /** A heading the option sits under (models: the vendor before the "/"). */
  group?: string
  /** A short second line (what the choice means). */
  hint?: string
  tone?: 'warn' | 'danger'
}

/** Model ids as picker options, grouped by the vendor before the "/" ("deepseek/deepseek-v4" → deepseek). */
export function modelOptions(ids: string[], provider?: string): PickerOption[] {
  const opts = ids.map((id) => {
    const i = id.indexOf('/')
    return i > 0 ? { value: id, label: id.slice(i + 1), group: id.slice(0, i) } : { value: id, label: id, group: provider ?? '' }
  })
  return opts.sort((a, b) => (a.group === b.group ? a.label.localeCompare(b.label) : a.group.localeCompare(b.group)))
}

/** One value for a model AND the provider it is asked from: two providers may have the same model. */
export const modelValue = (provider: string, model: string): string => `${provider}|${model}`
export function modelOf(value: string): { provider: string; model: string } {
  const i = value.indexOf('|')
  return { provider: value.slice(0, i), model: value.slice(i + 1) }
}

/** What a chat may choose from: every provider that can answer here, the default one first, each under its name. */
export function modelChoices(m: Pick<ModelsInfo, 'provider' | 'allowed' | 'providers'> | null, defaultWord: string): PickerOption[] {
  if (!m) return []
  const all = m.providers ?? (m.allowed === 'any' ? [] : [{ name: m.provider, label: m.provider, models: m.allowed }])
  if (all.length < 2) return modelOptions(all[0]?.models ?? [], all[0]?.label).map((o) => ({ ...o, value: modelValue(m.provider, o.value) }))
  return all.flatMap((p) => {
    const group = p.name === m.provider ? `${p.label} (${defaultWord})` : p.label
    return [...p.models].sort((a, b) => a.localeCompare(b)).map((id) => ({ value: modelValue(p.name, id), label: id, group }))
  })
}

/** What the button shows for a model: the name without the vendor, never cut to three letters. */
export function modelDisplay(id: string): string {
  const i = id.indexOf('/')
  return i > 0 ? id.slice(i + 1) : id
}

/** What the search box keeps: the name, its group (the vendor) or the full id, case-insensitive. */
export function filterOptions(options: PickerOption[], query: string): PickerOption[] {
  const s = query.trim().toLowerCase()
  return s ? options.filter((o) => `${o.label} ${o.group ?? ''} ${o.value}`.toLowerCase().includes(s)) : options
}
