import { createHash } from 'node:crypto'
import type { ApprovalAsk, ApprovalFact } from '../core/types.js'

/**
 * What a card must say before anything is done: why, what it touches, where it connects to, what leaves this machine,
 * and whether it can be taken back. Tools fill in what they know; the rest comes from the kind of action, so that no
 * card can be shown with a line missing. `key` lets each interface say it in the person's language.
 */
type Kind = NonNullable<ApprovalAsk['kind']>
type Said = { text: string; key: string }

const NOTHING: Said = { text: 'Nothing leaves this machine', key: 'leavesNothing' }
const NO_NETWORK: Said = { text: 'None', key: 'networkNone' }
const LEAVES: Partial<Record<Kind, Said>> = {
  send: { text: 'What is written on this card', key: 'leavesText' },
  publish: { text: 'The commits or files named here, for everyone who can see that place', key: 'leavesCode' },
  private: { text: 'What the file says goes to your model provider', key: 'leavesModel' },
  install: { text: 'Only the names of the packages', key: 'leavesNames' },
}
const UNDO: Record<Kind, Said> = {
  files: { text: 'Yes: VARA keeps the earlier version (Changes)', key: 'undoFiles' },
  commands: { text: 'Not by VARA: what a command did stays done', key: 'undoCommand' },
  risky: { text: 'No', key: 'undoNo' },
  install: { text: 'Yes, by removing the packages again', key: 'undoInstall' },
  send: { text: 'No: what was sent stays sent', key: 'undoSent' },
  publish: { text: 'No: others may already have it', key: 'undoSent' },
  private: { text: 'No: what was read stays read', key: 'undoRead' },
  self: { text: 'Yes: say "undo that change"', key: 'undoSelf' },
  connect: { text: 'Yes: disconnect at any time in Settings', key: 'undoConnect' },
}
const TOUCHES: Record<Kind, Said> = {
  files: { text: 'Files in the folder of this chat', key: 'touchesFiles' },
  commands: { text: 'This machine, as you', key: 'touchesMachine' },
  risky: { text: 'This machine, as you', key: 'touchesMachine' },
  install: { text: 'The packages of this project', key: 'touchesPackages' },
  send: { text: 'Something outside this machine', key: 'touchesOutside' },
  publish: { text: 'Something others can see', key: 'touchesPublic' },
  private: { text: 'A private file of yours', key: 'touchesPrivate' },
  self: { text: 'How VARA itself is set up', key: 'touchesSelf' },
  connect: { text: 'What you choose on this card', key: 'touchesChosen' },
}

/** The kind of a request, also where an older caller only names its action. */
export function kindOf(r: Pick<ApprovalAsk, 'action' | 'kind' | 'secret' | 'github'>): Kind {
  if (r.kind) return r.kind
  if (r.github || r.secret || /^connector_|^mcp_add/.test(r.action)) return 'connect'
  if (r.action === 'send_out' || r.action.startsWith('browser.') || r.action === 'connector_call') return 'send'
  if (r.action === 'publish') return 'publish'
  if (r.action === 'install') return 'install'
  if (r.action === 'file_change') return 'files'
  if (/private|shell_reach/.test(r.action)) return 'private'
  if (r.action === 'shell') return 'risky'
  return 'self'
}

const ORDER: ApprovalFact['label'][] = ['why', 'touches', 'network', 'leaves', 'undo']

/** Every line of the card, in one order. What a tool said itself always wins over the general sentence. */
export function completeFacts(r: ApprovalAsk, why?: ApprovalFact): ApprovalFact[] {
  const kind = kindOf(r)
  const has = new Map((r.facts ?? []).map((f) => [f.label, f]))
  if (why && !has.has('why')) has.set('why', why)
  if (r.to && !has.has('network')) has.set('network', { label: 'network', text: r.to })
  const fill = (label: ApprovalFact['label'], s: Said): void => void (has.has(label) || has.set(label, { label, ...s }))
  fill('touches', TOUCHES[kind])
  fill('network', NO_NETWORK)
  // A command that reaches the network may carry something out even when nobody can say what.
  fill('leaves', LEAVES[kind] ?? (has.get('network')!.key === 'networkNone' ? NOTHING : LEAVES.send!))
  fill('undo', UNDO[kind])
  return ORDER.flatMap((l) => (has.has(l) ? [has.get(l)!] : []))
}

/**
 * What a yes is a yes to: this action, this exact text, this place, this folder. One character more and it is another
 * number, and so another question.
 */
export const actionDigest = (action: string, text: string, to = '', folder = ''): string => createHash('sha256').update(JSON.stringify([action, text, to, folder])).digest('hex').slice(0, 16)
