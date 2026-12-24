/**
 * Keys typed into a message. Found before the message reaches a session, the log or a model: from there it could not be
 * taken back. Only shapes that are plainly a key count, and values that are named as one.
 */
const SHAPES: Array<[RegExp, string]> = [
  [/\bgithub_pat_[A-Za-z0-9_]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,}/g, 'GITHUB_TOKEN'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/g, 'ANTHROPIC_KEY'],
  [/\bsk-or-[A-Za-z0-9_-]{20,}/g, 'OPENROUTER_KEY'],
  [/\bsk_(?:live|test)_[A-Za-z0-9]{16,}/g, 'STRIPE_KEY'],
  [/\bsk-[A-Za-z0-9_-]{20,}/g, 'API_KEY'],
  [/\bAKIA[0-9A-Z]{16}\b/g, 'AWS_KEY_ID'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, 'SLACK_TOKEN'],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, 'GOOGLE_KEY'],
  [/\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g, 'BOT_TOKEN'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, 'TOKEN'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/g, 'PRIVATE_KEY'],
]
/** `password: hunter2!x`, `كلمة السر هي …`: a name for a secret, and a value that has digits or signs in it. */
const NAMED = /(?:\b(?:password|passwd|passphrase|api[_ -]?key|secret|access[_ -]?token)\b|كلمة (?:السر|المرور)|الرقم السري|باسوورد)\s*(?:is|=|:|هي|هو)\s*["'`]?([^\s"'`,،]{8,})/giu
/** What people write in examples and code: nothing secret in it. */
const EXAMPLE = /^(?:\$|\{|<|process\.|env\.|your|my|example|changeme|xxx|\*+|\.{3}|test|password|secret|null|undefined|true|false)|[(){}<>$]/i

export interface TypedSecret {
  /** A name for the vault: GITHUB_TOKEN, API_KEY, PASSWORD… */
  name: string
  value: string
}

export function typedSecrets(text: string): TypedSecret[] {
  const out: TypedSecret[] = []
  const add = (name: string, value: string): void => {
    if (!out.some((s) => s.value === value || s.value.includes(value))) out.push({ name, value })
  }
  for (const [re, name] of SHAPES) for (const m of text.matchAll(re)) add(name, m[0])
  for (const m of text.matchAll(NAMED)) {
    const v = m[1]!.replace(/[.!?؟]+$/, '')
    if (v.length >= 8 && !EXAMPLE.test(v) && /\d/.test(v) && /[^\d.,:/-]/.test(v)) add('PASSWORD', v)
  }
  return out
}
