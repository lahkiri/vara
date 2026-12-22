import { describe, expect, it } from 'vitest'
import { onThisMachine } from '../ui/src/components/Preview'

describe('the running page, seen from another device', () => {
  it('is framed only by a browser on the computer that runs VARA', () => {
    for (const h of ['localhost', '127.0.0.1', '127.0.1.1', '::1', '[::1]']) expect(onThisMachine(h), h).toBe(true)
    for (const h of ['192.168.1.20', 'vara.example.com', 'localhost.example.com', '127.0.0.1.example.com', '10.0.0.5']) expect(onThisMachine(h), h).toBe(false)
  })
})
