import { beforeEach, describe, expect, it, vi } from 'vitest'
import { redis } from '../lib/redis.js'
import { hitRateLimit } from './rate-limit.storage.js'

const pipeline = {
  incr: vi.fn(),
  expire: vi.fn(),
  ttl: vi.fn(),
  exec: vi.fn(),
}

vi.mock('../lib/redis.js', () => ({ redis: { multi: vi.fn() } }))

// Tests for the fixed-window counter: one atomic INCR + EXPIRE NX + TTL per request
describe('rate-limit.storage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    pipeline.incr.mockReturnValue(pipeline)
    pipeline.expire.mockReturnValue(pipeline)
    pipeline.ttl.mockReturnValue(pipeline)
    vi.mocked(redis.multi).mockReturnValue(pipeline as never)
  })

  it('counts the request under ratelimit:<bucket> and only sets the expiry once per window', async () => {
    pipeline.exec.mockResolvedValue([
      [null, 3],
      [null, 0],
      [null, 42],
    ])

    await expect(hitRateLimit('login:ip:1.2.3.4', 900)).resolves.toEqual({
      count: 3,
      resetSeconds: 42,
    })
    expect(pipeline.incr).toHaveBeenCalledWith('ratelimit:login:ip:1.2.3.4')
    expect(pipeline.expire).toHaveBeenCalledWith(
      'ratelimit:login:ip:1.2.3.4',
      900,
      'NX',
    )
  })

  it('reports the full window when the key has no expiry yet', async () => {
    pipeline.exec.mockResolvedValue([
      [null, 1],
      [null, 1],
      [null, -1],
    ])

    await expect(hitRateLimit('bucket', 60)).resolves.toEqual({
      count: 1,
      resetSeconds: 60,
    })
  })

  it('rejects when Redis reports an error on the counter', async () => {
    pipeline.exec.mockResolvedValue([
      [new Error('READONLY'), null],
      [null, 0],
      [null, 10],
    ])

    await expect(hitRateLimit('bucket', 60)).rejects.toThrow('READONLY')
  })

  it('rejects when Redis reports an error on the TTL', async () => {
    pipeline.exec.mockResolvedValue([
      [null, 1],
      [null, 1],
      [new Error('ttl failed'), null],
    ])

    await expect(hitRateLimit('bucket', 60)).rejects.toThrow('ttl failed')
  })

  it('rejects when the transaction is aborted', async () => {
    pipeline.exec.mockResolvedValue(null)

    await expect(hitRateLimit('bucket', 60)).rejects.toThrow('aborted')
  })
})
