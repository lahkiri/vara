import { createPublicKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { authPayload, fingerprintOf, pairPayload, pairingLink, verifySignature } from '../src/server/paired.js'

// The same file is checked by the Android app (android/app/src/test/.../ProtocolVectorsTest.kt):
// if the host's strings or fingerprints change, both test suites fail instead of a phone failing to pair.
const v = JSON.parse(readFileSync(new URL('../protocol/vectors.json', import.meta.url), 'utf8')) as Record<string, any>

describe('protocol vectors shared with the Android app', () => {
  it('fingerprints, signed strings and the pairing link are exactly what the app expects', () => {
    expect(fingerprintOf(v.hostKey)).toBe(v.hostFingerprint)
    expect(fingerprintOf(v.deviceKey)).toBe(v.deviceFingerprint)
    expect(pairPayload(v.nonce, v.code, v.deviceKey)).toBe(v.pairPayload)
    expect(pairPayload(v.nonce, v.code.toLowerCase(), v.deviceKey)).toBe(v.pairPayload)
    expect(authPayload(v.deviceId, v.challenge)).toBe(v.authPayload)
    expect(pairingLink(v.linkParts.u, v.code, v.hostFingerprint, v.linkParts.t)).toBe(v.link)
  })

  it('the fixed signatures verify (host: P-256 over the pairing string; device: over the sign-in string)', () => {
    const host = createPublicKey({ key: Buffer.from(v.hostKey, 'base64'), format: 'der', type: 'spki' })
    expect(verify('sha256', Buffer.from(v.pairPayload), host, Buffer.from(v.hostSignature, 'base64'))).toBe(true)
    expect(verifySignature('p256', v.deviceKey, v.authPayload, v.deviceSignature)).toBe(true)
    expect(verifySignature('p256', v.deviceKey, v.authPayload.replace('d_0', 'd_1'), v.deviceSignature)).toBe(false)
  })
})
