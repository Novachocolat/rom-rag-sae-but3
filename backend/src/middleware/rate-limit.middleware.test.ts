import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '../lib/logger.js'
import { hitRateLimit } from '../storage/rate-limit.storage.js'
import { errorMiddleware } from './error.middleware.js'
import { byIp, byUser, rateLimit } from './rate-limit.middleware.js'

vi.mock('../storage/rate-limit.storage.js', () => ({ hitRateLimit: vi.fn() }))
vi.mock('../lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn() },
}))

function buildApp(key: Parameters<typeof rateLimit>[0]['key'] = () => 'me') {
  const app = express()
  app.get(
    '/limited',
    rateLimit({ name: 'test', limit: 2, windowSeconds: 60, key }),
    (_req, res) => {
      res.status(200).json({ ok: true })
    },
  )
  app.use(errorMiddleware)
  return app
}

// Tests for the Redis-backed fixed-window rate limiter
describe('rateLimit', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('lets a request under the limit through and announces the remaining quota', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({ count: 1, resetSeconds: 60 })

    const res = await request(buildApp()).get('/limited')

    expect(res.status).toBe(200)
    expect(hitRateLimit).toHaveBeenCalledWith('test:me', 60)
    expect(res.headers['ratelimit-limit']).toBe('2')
    expect(res.headers['ratelimit-remaining']).toBe('1')
    expect(res.headers['ratelimit-reset']).toBe('60')
  })

  it('still lets the request that reaches the limit exactly through', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({ count: 2, resetSeconds: 10 })

    const res = await request(buildApp()).get('/limited')

    expect(res.status).toBe(200)
    expect(res.headers['ratelimit-remaining']).toBe('0')
  })

  it('answers 429 RATE_LIMITED with Retry-After once the limit is exceeded', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({ count: 3, resetSeconds: 42 })

    const res = await request(buildApp()).get('/limited')

    expect(res.status).toBe(429)
    expect(res.headers['retry-after']).toBe('42')
    expect(res.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      details: { retryAfterSeconds: 42 },
    })
  })

  it('skips the limiter when the key has no subject', async () => {
    const res = await request(buildApp(() => undefined)).get('/limited')

    expect(res.status).toBe(200)
    expect(hitRateLimit).not.toHaveBeenCalled()
  })

  it('lets the request through and warns when Redis fails', async () => {
    vi.mocked(hitRateLimit).mockRejectedValue(new Error('redis down'))

    const res = await request(buildApp()).get('/limited')

    expect(res.status).toBe(200)
    expect(logger.warn).toHaveBeenCalledWith(
      'Rate limiter unavailable: request let through',
      { limiter: 'test', message: 'redis down' },
    )
  })

  it('keeps a non-Error failure readable in the warning', async () => {
    vi.mocked(hitRateLimit).mockRejectedValue('weird')

    await request(buildApp()).get('/limited')

    expect(logger.warn).toHaveBeenCalledWith(expect.any(String), {
      limiter: 'test',
      message: 'weird',
    })
  })
})

describe('rate limit keys', () => {
  it('byIp counts the client address', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({ count: 1, resetSeconds: 60 })

    await request(buildApp(byIp)).get('/limited')

    expect(hitRateLimit).toHaveBeenCalledWith(
      expect.stringMatching(/^test:.*127\.0\.0\.1|^test:::1$/),
      60,
    )
  })

  it('byUser counts the user set by requireAuth, or nobody', () => {
    const req = {} as express.Request
    expect(byUser(req, { locals: { userId: 'user-1' } } as never)).toBe(
      'user-1',
    )
    expect(byUser(req, { locals: {} } as never)).toBeUndefined()
  })
})
