import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getRateLimitTtl, hitRateLimit } from '../storage/rate-limit.storage.js'
import { loginAccountKey, rateLimit } from './rate-limit.middleware.js'

vi.mock('../storage/rate-limit.storage.js', () => ({
  hitRateLimit: vi.fn(),
  getRateLimitTtl: vi.fn(),
}))

function makeRes(): Response {
  return { locals: {}, setHeader: vi.fn() } as unknown as Response
}

const limiter = rateLimit({
  limit: 2,
  windowSeconds: 60,
  key: (req) => `test:${req.ip}`,
})

// Tests for the middleware that answers 429 past a number of requests per key
describe('rateLimit', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('lets a request under the limit through', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue(2)
    const next = vi.fn()

    await limiter({ ip: '1.2.3.4' } as Request, makeRes(), next)

    expect(hitRateLimit).toHaveBeenCalledWith('test:1.2.3.4', 60)
    expect(next).toHaveBeenCalledWith()
  })

  it('rejects with 429 and Retry-After past the limit', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue(3)
    vi.mocked(getRateLimitTtl).mockResolvedValue(15)
    const res = makeRes()
    const next = vi.fn()

    await limiter({ ip: '1.2.3.4' } as Request, res, next)

    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '15')
    const err = next.mock.calls[0]![0]
    expect(err.statusCode).toBe(429)
    expect(err.code).toBe('RATE_LIMITED')
  })

  it('falls back to the whole window when the TTL is unknown', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue(3)
    vi.mocked(getRateLimitTtl).mockResolvedValue(0)
    const res = makeRes()

    await limiter({ ip: '1.2.3.4' } as Request, res, vi.fn())

    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '60')
  })

  it('forwards a Redis failure to the error middleware', async () => {
    const failure = new Error('redis down')
    vi.mocked(hitRateLimit).mockRejectedValue(failure)
    const next = vi.fn()

    await limiter({ ip: '1.2.3.4' } as Request, makeRes(), next)

    expect(next).toHaveBeenCalledWith(failure)
  })

  it('keys login attempts by address and email', () => {
    const req = { ip: '1.2.3.4', body: { email: 'a@b.c' } } as Request

    expect(loginAccountKey(req)).toBe('login-account:1.2.3.4:a@b.c')
  })
})
