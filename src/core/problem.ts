/**
 * What went wrong, as one of a few kinds every interface knows. The exact message (often a provider's or a server's
 * own English) still travels with it, but a person reads the kind in their language, with the way out, and opens
 * the message only when they want it. The words live in each interface: `pb_<code>` in ui/src/i18n.ts and in the
 * app's strings.xml; tests/problem.test.ts fails when one of them lacks a kind.
 */
export const PROBLEMS = [
  // the model's provider
  'no_credit', 'key_refused', 'model_gone', 'provider_busy', 'provider_down', 'provider_silent', 'context_full', 'declined',
  // a provider that is being added
  'wrong_provider', 'wrong_address',
  // the run stopped for a reason that is nobody's fault
  'you_paused', 'limit', 'budget',
  // tools and connectors
  'oauth_app', 'signin_again', 'program_missing', 'tool_down',
  // the host's answers
  'signed_out', 'session_gone', 'folder_gone', 'folder_wide', 'gone', 'not_allowed', 'off_here', 'working', 'too_large', 'invalid', 'too_many',
  // invites, and the ways people reach this host
  'secret_in_chat', 'invite_unknown', 'invite_used', 'invite_expired', 'no_network', 'no_link',
  'unknown',
] as const
export type ProblemCode = (typeof PROBLEMS)[number]

/** A request the model cannot take because it is too long, in the words of the providers seen so far. */
export const TOO_LONG =
  /context[_ ](?:length|window|size)|maximum context|too many (?:input )?tokens|reduce the length|n_ctx|(?:prompt|input|request|message|conversation)s?\b.{0,30}\b(?:is|are) too long|(?:prompt|input|context|token|request|message)s?\b.{0,30}\bexceed.{0,40}\b(?:max|maximum|limit|length|window|context)|exceeds? (?:the )?(?:model'?s? )?(?:maximum|max|limit).{0,40}tokens?/i

const PROVIDER: Array<[RegExp, ProblemCode]> = [
  [/^No answer for \d+ s|no answer within/i, 'provider_silent'],
  [/\b402\b|out of credit|insufficient|quota|billing|balance/i, 'no_credit'],
  [TOO_LONG, 'context_full'],
  [/\b401\b|invalid.{0,20}key|unauthori[sz]ed|incorrect api key|authentication/i, 'key_refused'],
  [/\b429\b|rate.?limit|too many requests|overloaded|\b529\b/i, 'provider_busy'],
  [/refus(al|ed to answer)|content.?(policy|filter)|safety/i, 'declined'],
  [/\b404\b|model.{0,40}(not found|does not exist|not exist|retired|unknown)|no such model/i, 'model_gone'],
  [/\b403\b|forbidden/i, 'key_refused'],
  [/\b5\d\d\b|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|time(d)? ?out|fetch failed|socket|network|terminated|no body/i, 'provider_down'],
]

const ANY: Array<[RegExp, ProblemCode]> = [
  [/automatic app registration/i, 'oauth_app'],
  [/sign in again|sign-in (was|expired)|this sign-in/i, 'signin_again'],
  [/ENOENT|is not installed|command not found|spawn .* E/i, 'program_missing'],
  [/^no such session|^No (session|chat) "/i, 'session_gone'],
  [/home or system folder|home, root or system folder/i, 'folder_wide'],
  [/folder does not exist|cannot open that folder|no such folder/i, 'folder_gone'],
  [/turned off on this host|managed by the host/i, 'off_here'],
  [/^That message holds a key or a password/, 'secret_in_chat'],
  [/the agent is working|is working: stop/i, 'working'],
]

/** The kind of a refusal or failure. `status` is the HTTP status when it is an answer of the host. */
export function problemCode(message: string, status?: number): ProblemCode {
  const known = ANY.find(([re]) => re.test(message))?.[1]
  if (known) return known
  switch (status) {
    case undefined:
      return 'unknown'
    case 401:
      return 'signed_out'
    case 403:
      return 'not_allowed'
    case 404:
    case 410:
      return 'gone'
    case 409:
      return 'working'
    case 413:
      return 'too_large'
    case 429:
      return 'too_many'
    case 400:
    case 415:
    case 422:
      return 'invalid'
    default:
      return 'unknown'
  }
}

/** The kind of a model provider's error. */
export const providerProblem = (message: string): ProblemCode => PROVIDER.find(([re]) => re.test(message))?.[1] ?? 'unknown'

/** Why a tool server (MCP) or connector does not work. */
export const toolProblem = (message: string): ProblemCode => ANY.find(([re]) => re.test(message))?.[1] ?? 'tool_down'

/** Why a session stopped before it was done, from the reason the engine keeps. Null while it is fine. */
export function sessionProblem(state: string, reason: string | undefined): { code: ProblemCode; detail?: string } | null {
  if (!reason || (state !== 'paused' && state !== 'failed')) return null
  if (/^Paused by (you|the user)/.test(reason)) return { code: 'you_paused' }
  if (/^Spending limit reached/.test(reason)) return { code: 'limit', detail: reason }
  if (/^Budget exhausted/.test(reason)) return { code: 'budget', detail: reason }
  const model = /^(?:Model error|Run interrupted): ([\s\S]*)$/.exec(reason)?.[1]
  return model === undefined ? { code: 'unknown', detail: reason } : { code: providerProblem(model), detail: model }
}
