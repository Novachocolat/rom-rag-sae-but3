import { beforeEach, describe, expect, it, vi } from 'vitest'
import { redis } from '../lib/redis.js'
import {
  clearRateLimit,
  getRateLimitTtl,
  hitRateLimit,
} from './rate-limit.storage.js'

vi.mock('../lib/redis.js', () => ({
  redis: { incr: vi.fn(), expire: vi.fn(), ttl: vi.fn(), del: vi.fn() },
}))

// Tests for the fixed-window counters behind the rate limiter
describe('rate-limit storage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('counts a hit and opens the window only if none is open', async () => {
    vi.mocked(redis.incr).mockResolvedValue(3)

    const count = await hitRateLimit('login-ip:1.2.3.4', 900)

    expect(count).toBe(3)
    expect(redis.incr).toHaveBeenCalledWith('ratelimit:login-ip:1.2.3.4')
    expect(redis.expire).toHaveBeenCalledWith(
      'ratelimit:login-ip:1.2.3.4',
      900,
      'NX',
    )
  })

  it('returns the seconds left in the window', async () => {
    vi.mocked(redis.ttl).mockResolvedValue(120)

    expect(await getRateLimitTtl('signup:1.2.3.4')).toBe(120)
  })

  it('returns 0 for a key without window (TTL -1 or -2)', async () => {
    vi.mocked(redis.ttl).mockResolvedValue(-2)

    expect(await getRateLimitTtl('signup:1.2.3.4')).toBe(0)
  })

  it('deletes the counter of a key', async () => {
    await clearRateLimit('login-account:1.2.3.4:a@b.c')

    expect(redis.del).toHaveBeenCalledWith(
      'ratelimit:login-account:1.2.3.4:a@b.c',
    )
  })
})
