import { redis } from '../lib/redis.js'

function rateLimitKey(key: string): string {
  return `ratelimit:${key}`
}

/**
 * Counts one more hit of `key` in its fixed window (INCR + EXPIRE), the first
 * hit opening a window of `windowSeconds`.
 * @returns The number of hits in the current window, this one included
 */
export async function hitRateLimit(
  key: string,
  windowSeconds: number,
): Promise<number> {
  const count = await redis.incr(rateLimitKey(key))
  // NX: set on every hit so a crash after INCR cannot leave a key that never
  // expires, but only the first hit of a window actually sets it
  await redis.expire(rateLimitKey(key), windowSeconds, 'NX')
  return count
}

/** @returns Seconds left in the window of `key`, 0 if it has none */
export async function getRateLimitTtl(key: string): Promise<number> {
  return Math.max(0, await redis.ttl(rateLimitKey(key)))
}

/** Forgets the hits of `key`, e.g. the failed logins of an account once it logs in. */
export async function clearRateLimit(key: string): Promise<void> {
  await redis.del(rateLimitKey(key))
}
