/** Pure helpers behind the Picker menu (kept apart from React so they can be tested). */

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
