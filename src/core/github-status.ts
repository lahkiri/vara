/** The owner's GitHub as every interface sees it (`GET /api/github`, github/account.ts). Types only: the browser reads them too. */
export interface GithubStatus {
  /** `choose`: signed in, and no repository was opened to VARA yet. */
  state: 'off' | 'waiting' | 'choose' | 'connected'
  login?: string
  /** This VARA can sign in with a code; otherwise a key made on GitHub is asked for. */
  signIn: boolean
  /** While waiting: the code to type, and where. */
  code?: string
  url?: string
  expiresAt?: string
  /** Why the last sign-in ended without a yes. */
  failed?: 'denied' | 'expired' | 'refused'
  installUrl?: string
  /** GitHub's form for a key, filled in for chosen repositories only. */
  keyUrl: string
}

export interface GithubRepo {
  /** owner/name */
  name: string
  private: boolean
  pushedAt?: string
  about?: string
  /** This account may read it, not push to it. */
  readOnly?: true
}
