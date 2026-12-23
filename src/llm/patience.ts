import type { ProviderConfig, ProviderEvent, ProviderRequest } from './provider.js'

/**
 * How long a provider may say nothing. Without a limit of our own a dead request holds the work for five minutes and
 * more, and nobody can tell thinking from broken. Bytes of any kind count as life: providers that think for long send
 * empty lines meanwhile. Some answer only when the thinking is over, so the limit is generous, and the person sees the
 * time run and can stop it.
 */
export const SILENCE_MS = 180_000

/** Said in these words everywhere: core/problem.ts reads them as `provider_silent`. */
export const silence = (ms: number): string => `No answer for ${Math.max(1, Math.round(ms / 1000))} seconds: the provider took the request and stayed silent.`

export interface Patience {
  signal: AbortSignal
  /** Something arrived, or a new try begins: count from here. */
  heard(): void
  /** Nothing is expected for now (waiting before another try). */
  rest(): void
  /** Set when it was this limit that ended the request, not the person or the network. */
  ranOut(): string | null
}

/** Run one model call under that limit. Whatever way it ends, no timer stays behind. */
export async function* withPatience(req: ProviderRequest, config: ProviderConfig, run: (p: Patience) => AsyncIterable<ProviderEvent>): AsyncGenerator<ProviderEvent> {
  const ms = config.silenceMs ?? SILENCE_MS
  const ctl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let over: string | null = null
  const rest = (): void => clearTimeout(timer)
  const heard = (): void => {
    rest()
    timer = setTimeout(() => {
      over = silence(ms)
      ctl.abort()
    }, ms)
  }
  try {
    yield* run({ signal: req.signal ? AbortSignal.any([req.signal, ctl.signal]) : ctl.signal, heard, rest, ranOut: () => over })
  } catch (err) {
    if (!over || req.signal?.aborted) throw err
    yield { type: 'error', message: over }
  } finally {
    rest()
  }
}

/** Another try is coming: why, which one, and when. */
export const again = (reason: string, attempt: number, of: number, inMs: number): ProviderEvent => ({ type: 'retry', reason, attempt, of, inMs })
