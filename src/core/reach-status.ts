import type { ProblemCode } from './problem.js'

/** How people reach a host now (`GET /api/admin/reach`, server/reach.ts). Types only: the browser reads them too. */
export interface ReachStatus {
  /** `fixed`: the host was started this way, so it cannot be closed from here. */
  lan: { state: 'on' | 'off' | 'unavailable'; url?: string; fixed?: true }
  public: {
    state: 'on' | 'opening' | 'off' | 'failed' | 'unavailable'
    url?: string
    expiresAt?: string
    /** VARA answered through it from the internet. */
    checked?: true
    /** The relay slows free links: a page takes minutes to load. */
    slow?: true
    /** While it opens: Cloudflare's program is being fetched, in bytes. */
    download?: { done: number; total: number }
    /** Before it opens: about how many MB are fetched first, because Cloudflare's program is not here. */
    needsMb?: number
    fixed?: true
    error?: string
    code?: ProblemCode
  }
}
