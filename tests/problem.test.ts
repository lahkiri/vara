import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PROBLEMS, problemCode, providerProblem, sessionProblem, toolProblem } from '../src/core/problem.js'
import { hasText, translate, type Key } from '../ui/src/i18n'
import { secretIn } from '../ui/src/components/Misc'

describe('what went wrong, as a kind every interface has words for', () => {
  it('names a provider failure by what the person can do about it', () => {
    expect(providerProblem('402 Insufficient credits')).toBe('no_credit')
    expect(providerProblem('Incorrect API key provided')).toBe('key_refused')
    expect(providerProblem('429 rate_limit_error')).toBe('provider_busy')
    expect(providerProblem('The model `x` does not exist')).toBe('model_gone')
    expect(providerProblem("This model's maximum context length is 8192 tokens")).toBe('context_full')
    // z.ai, a gateway that passes it on, and a few more ways to say it.
    for (const m of ['Model error 400 (upstream_error): Prompt exceeds max length', 'Input length exceeds the limit', 'The input token count (200000) exceeds the maximum number of tokens allowed (131072)', 'prompt is too long: 210000 tokens > 200000 maximum', 'context_length_exceeded'])
      expect(providerProblem(m), m).toBe('context_full')
    expect(providerProblem('402 usage exceeds your balance')).toBe('no_credit')
    expect(providerProblem('fetch failed')).toBe('provider_down')
    expect(providerProblem('something new')).toBe('unknown')
  })

  it('names a refusal of the host from its words, else from its status', () => {
    expect(problemCode('no such session', 404)).toBe('session_gone')
    expect(problemCode('this server does not offer automatic app registration. Create an OAuth app …', 502)).toBe('oauth_app')
    expect(problemCode('the agent is working: stop it first, then /undo', 409)).toBe('working')
    expect(problemCode('Name: give the workspace a name.', 400)).toBe('invalid')
    expect(problemCode('unauthorized', 401)).toBe('signed_out')
    expect(problemCode('boom', 500)).toBe('unknown')
    expect(toolProblem('spawn npx ENOENT')).toBe('program_missing')
    expect(toolProblem('connect ECONNREFUSED')).toBe('tool_down')
  })

  it('says why a session stopped, and nothing while it is fine', () => {
    expect(sessionProblem('completed', 'Done')).toBeNull()
    expect(sessionProblem('paused', 'Paused by you. State saved; send a message to resume.')).toEqual({ code: 'you_paused' })
    expect(sessionProblem('paused', 'Model error: 402 credit')).toEqual({ code: 'no_credit', detail: '402 credit' })
    expect(sessionProblem('paused', 'Run interrupted: terminated')).toEqual({ code: 'provider_down', detail: 'terminated' })
  })

  it('every kind has words in both languages, in the browser and in the app', () => {
    const app = ['values', 'values-ar'].map((d) => readFileSync(`android/app/src/main/res/${d}/strings.xml`, 'utf8'))
    for (const code of [...PROBLEMS, 'offline']) {
      const key = `pb_${code}`
      expect(hasText(key), key).toBe(true)
      expect(translate('ar', key as Key), key).not.toBe(translate('en', key as Key))
      for (const xml of app) expect(xml.includes(`name="${key}"`), `strings.xml ${key}`).toBe(true)
    }
  })
})

describe('the secret link a person pastes', () => {
  const token = 'gxZ1-TI_oLH3cKHnyzSwH5B3O9P3ok1SYHRDFmpbADE'
  it('is found in the whole link, in the part after #, or alone; anything else is not one', () => {
    for (const s of [`http://10.0.0.2:7777/#token=${token}`, ` #token=${token} `, `token=${token}`, token]) expect(secretIn(s)).toBe(token)
    for (const s of ['', 'hello', 'http://10.0.0.2:7777/#/s/e6aa142d']) expect(secretIn(s)).toBeNull()
  })
})
