/**
 * A message sent while the agent works is wrapped in an instruction before the model reads it: it becomes a numbered
 * requirement the completion must account for. The wrapping is for the model only. Everywhere a person reads the
 * conversation (browser, app, terminal, export) they see their own words, so both directions live here.
 */
const HEAD = '[FOLLOW-UP INSTRUCTION — applies from now on; it is now an ACTIVE REQUIREMENT numbered '
const TAIL = '\n\nRe-evaluate the current plan. State in one line what changes, then continue.'

export const wrapFollowUp = (text: string, number: number): string =>
  `${HEAD}${number}]\n${text}${TAIL} When you later claim completion you must list this requirement's number in verifiedRequirements.`

/** What the person wrote, from a user message of the transcript; null for a note the engine wrote itself. */
export function personWords(content: string): string | null {
  if (content.startsWith('[FOLLOW-UP INSTRUCTION')) {
    const from = content.indexOf(']\n')
    const to = content.lastIndexOf(TAIL)
    return from < 0 ? null : content.slice(from + 2, to < from ? undefined : to)
  }
  return /^\[(ENGINE|STATE|SYSTEM|BUDGET)/.test(content) ? null : content
}
