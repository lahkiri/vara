import { randomBytes } from 'node:crypto'
import { scrubAll } from '../security/redact.js'

/** One sign-in the person is in the middle of, as every interface shows it. */
export interface SignInView {
  id: string
  state: 'waiting' | 'done' | 'failed'
  /** To open in the browser. */
  url: string
  /** What the provider wants the person to do there (a code to type, for example). */
  note?: string
  /** What may be pasted when the browser is on another device: the address it ended on, or a code it showed. */
  paste?: 'address' | 'code'
  error?: string
}

export interface Running {
  url: string
  note?: string
  paste?: 'address' | 'code'
  done: Promise<unknown>
  take?: (text: string) => Promise<unknown>
  cancel: () => void
}

/** The ones under way on this host. A finished one is kept for a while, so that the page that asks hears how it went. */
export class SignIns {
  private readonly all = new Map<string, { view: SignInView; run: Running }>()

  /** `kept` runs when the person is signed in: only when it is through is the sign-in done. */
  begin(run: Running, kept: () => Promise<void> = async () => undefined): SignInView {
    // The door on this machine and the person's attention are one: a new sign-in ends the one before it.
    for (const { view, run: old } of this.all.values()) if (view.state === 'waiting') old.cancel()
    const id = randomBytes(12).toString('hex')
    const view: SignInView = { id, state: 'waiting', url: run.url, ...(run.note ? { note: run.note } : {}), ...(run.paste ? { paste: run.paste } : {}) }
    this.all.set(id, { view, run })
    run.done.then(kept).then(
      () => (view.state = 'done'),
      (e: Error) => ((view.state = 'failed'), (view.error = scrubAll(e.message).slice(0, 400))),
    ).finally(() => setTimeout(() => this.all.delete(id), 10 * 60_000).unref())
    return { ...view }
  }

  get(id: string): SignInView | null {
    const v = this.all.get(id)?.view
    return v ? { ...v } : null
  }

  async paste(id: string, text: string): Promise<SignInView | null> {
    const a = this.all.get(id)
    if (!a) return null
    if (a.run.take && a.view.state === 'waiting') await a.run.take(text)
    return { ...a.view }
  }

  cancel(id: string): void {
    this.all.get(id)?.run.cancel()
  }
}
