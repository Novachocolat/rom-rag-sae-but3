import { redis } from '../lib/redis.js'

export interface RateLimitHit {
  // Requests counted in the current window, this one included
  count: number
  // Seconds before the window resets
  resetSeconds: number
}

function rateLimitKey(bucket: string): string {
  return `ratelimit:${bucket}`
}

/**
 * Counts one request in a fixed window kept in Redis (INCR + EXPIRE NX).
 * The expiry is only set by the first request of a window, so a client that
 * keeps retrying cannot extend its own lockout.
 */
export async function hitRateLimit(
  bucket: string,
  windowSeconds: number,
): Promise<RateLimitHit> {
  const key = rateLimitKey(bucket)
  const results = await redis
    .multi()
    .incr(key)
    .expire(key, windowSeconds, 'NX')
    .ttl(key)
    .exec()

  // `exec` answers null when the transaction was aborted, and one [error, value] pair per command
  if (!results) throw new Error('Rate limit transaction aborted')
  const [incr, , ttl] = results
  if (incr?.[0]) throw incr[0]
  if (ttl?.[0]) throw ttl[0]

  const count = Number(incr?.[1])
  const remaining = Number(ttl?.[1])
  return {
    count,
    // A negative TTL means the key has no expiry yet: the full window is left
    resetSeconds: remaining > 0 ? remaining : windowSeconds,
  }
}
