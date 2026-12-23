import { describe, expect, it } from 'vitest'
import { providerVerdict } from '../src/doctor.js'
import { checkModel } from '../src/llm/discovery.js'

const ep = { type: 'openai' as const, baseUrl: 'https://llm.example/v1', apiKey: 'k' }
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('doctor asks the provider instead of trusting that a key exists', () => {
  it('reports a key the provider refuses as a failure, with the way out', async () => {
    const r = await checkModel(ep, 'm', reply(403, { message: 'The bearer token included in the request is invalid.' }))
    const v = providerVerdict('ktai · m (key: vault)', r)
    expect(v.ok).toBe(false)
    expect(v.optional).toBeUndefined()
    expect(v.detail).toMatch(/vara setup/)
  })

  it('says ok only after the model answered', async () => {
    const r = await checkModel(ep, 'm', reply(200, { choices: [{ message: { content: 'ok' } }] }))
    const v = providerVerdict('p · m (key: env)', r)
    expect(v).toMatchObject({ ok: true })
    expect(v.detail).toMatch(/answered in \d+ms/)
  })

  it('treats a busy provider as a warning, not a broken install', async () => {
    const r = await checkModel(ep, 'm', reply(429, { error: { message: 'rate limited' } }))
    expect(providerVerdict('p · m', r)).toMatchObject({ ok: false, optional: true })
  })

  it('does not blame the key when the provider only says nothing', async () => {
    const silent = (async () => { throw Object.assign(new Error('aborted'), { name: 'TimeoutError' }) }) as unknown as typeof fetch
    const v = providerVerdict('p · m', await checkModel(ep, 'm', silent))
    expect(v).toMatchObject({ ok: false, optional: true })
    expect(v.detail).toMatch(/no answer within \d+ seconds/)
    expect(v.detail).not.toMatch(/key/)
  })
})
