import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DeviceStore, rememberDays } from '../src/server/devices.js'

const digest = (s: string): Buffer => createHash('sha256').update(s).digest()
const DAY = 24 * 60 * 60_000

describe('remembered devices', () => {
  it('issues a token that signs in, is stored only as a hash, and can be signed out', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vara-dev-'))
    const s = new DeviceStore(dir, digest('owner'), 30)
    const { token, expiresAt } = s.issue()
    expect(token.startsWith('vd_')).toBe(true)
    expect(expiresAt).toBeGreaterThan(Date.now())
    expect(s.authenticate(token)).toBe(true)
    expect(s.authenticate('vd_wrong')).toBe(false)
    expect(s.authenticate('owner')).toBe(false)
    const raw = readFileSync(join(dir, 'devices.json'), 'utf8')
    expect(raw).not.toContain(token)
    if (process.platform !== 'win32') expect(statSync(join(dir, 'devices.json')).mode & 0o077).toBe(0)
    expect(s.revoke(token)).toBe(true)
    expect(s.authenticate(token)).toBe(false)
  })

  it('expires after the days without use, and each use moves the expiry forward', () => {
    let now = 1_000_000_000_000
    const dir = mkdtempSync(join(tmpdir(), 'vara-dev-'))
    const s = new DeviceStore(dir, digest('owner'), 30, () => now)
    const { token } = s.issue()
    now += 29 * DAY
    expect(s.authenticate(token)).toBe(true)
    now += 29 * DAY
    expect(s.authenticate(token)).toBe(true)
    now += 31 * DAY
    expect(s.authenticate(token)).toBe(false)
  })

  it('a new owner token signs every device out, and devices survive a restart otherwise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vara-dev-'))
    const { token } = new DeviceStore(dir, digest('owner'), 30).issue()
    expect(new DeviceStore(dir, digest('owner'), 30).authenticate(token)).toBe(true)
    expect(new DeviceStore(dir, digest('new-owner'), 30).authenticate(token)).toBe(false)
    expect(new DeviceStore(dir, digest('owner'), 30).authenticate(token)).toBe(false)
  })

  it('reads VARA_REMEMBER_DAYS strictly', () => {
    expect(rememberDays({})).toBe(90)
    expect(rememberDays({ VARA_BRAND: 'Acme' })).toBe(0)
    expect(rememberDays({ VARA_REMEMBER_DAYS: '30' })).toBe(30)
    expect(rememberDays({ VARA_REMEMBER_DAYS: '0' })).toBe(0)
    expect(rememberDays({ VARA_REMEMBER_DAYS: '9999' })).toBe(0)
    expect(rememberDays({ VARA_REMEMBER_DAYS: 'x' })).toBe(0)
  })
})
