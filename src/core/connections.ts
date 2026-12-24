/** One thing VARA is connected to, as every interface sees it (`GET /api/connections`, server/connections.ts). Types only. */
export type ConnectionAnswer = 'allow' | 'ask' | 'never'
export interface ConnectionView {
  id: string
  name: string
  account?: string
  /** Where it connects to. */
  host: string
  /** `ended`: the sign-in is over, or its rights changed. `choose`: nothing was opened to it yet. */
  state: 'on' | 'off' | 'starting' | 'choose' | 'ended' | 'error'
  error?: string
  /** What it is about: work, mail, calendar, health… */
  matter: string
  rules: Record<'read' | 'change' | 'remove', ConnectionAnswer>
  /** The rules follow from `places` and are not set one by one. */
  fixed?: true
  /** Its tools, by what they do. */
  can?: Record<'read' | 'change' | 'remove', string[]>
  /** What was opened to VARA, where the service lets one choose. */
  places?: Array<{ name: string; access: 'read' | 'write' }>
  /** Folders VARA copied from it. */
  copies?: Array<{ folder: string; repo: string }>
  lastUsed?: string
  endsAt?: string
}
