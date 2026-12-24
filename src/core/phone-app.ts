/**
 * The Android app around this VARA, when it runs in the app's own Linux: what the app says of itself, and its harmless
 * settings (language, look, notifications…). They are reached through the door that also lends the browser
 * (android BrowserDoor.kt): this phone only, with a secret in the address. The card is shown by this VARA, in the chat.
 */
const door = (): string | undefined => process.env['VARA_BROWSER_DOOR'] || undefined

export interface PhonePlan {
  key: string
  now: string
  next: string
  title: string
  detail: string
}
export interface PhoneApp {
  app: Record<string, unknown>
  settings: Record<string, { now: string; means: string }>
  byHand: Record<string, string>
}

async function knock<T>(what: string, q: Record<string, string> = {}): Promise<T> {
  const at = door()
  if (!at) throw new Error('This VARA does not run inside the Android app, so it cannot see or change the settings of the app. The person changes them in the app: Settings.')
  const r = await fetch(`${at}/${what}?${new URLSearchParams(q)}`, { method: 'POST', signal: AbortSignal.timeout(8_000) }).catch(() => null)
  if (!r) throw new Error('The app did not answer just now.')
  const body = (await r.json().catch(() => ({}))) as { error?: string }
  if (!r.ok) throw new Error(r.status === 404 ? 'This version of the app does not offer its settings here: update the app.' : (body.error ?? `the app answered ${r.status}`))
  return body as T
}

/** Null: there is no app around it. A string: there is one, and it said this instead. */
export async function phoneApp(): Promise<PhoneApp | string | null> {
  if (!door()) return null
  return knock<PhoneApp>('app').catch((err: Error) => err.message)
}
export const phonePlan = (key: string, value: string): Promise<PhonePlan> => knock('plan', { key, value })
export const phoneSet = (key: string, value: string): Promise<{ key: string; now: string }> => knock('set', { key, value })
