import type { NextFunction, Request, Response } from 'express'
import { AppError } from '../lib/error.js'
import { logger } from '../lib/logger.js'
import {
  hitRateLimit,
  type RateLimitHit,
} from '../storage/rate-limit.storage.js'

export interface RateLimitOptions {
  // Prefix of the Redis bucket, so two limiters never share a counter
  name: string
  // Requests allowed per window and per subject
  limit: number
  windowSeconds: number
  // Who is counted (an IP, a user id, an email); undefined skips the limiter
  key: (req: Request, res: Response) => string | undefined
}

// The client address seen by Express: no proxy sits in front of the backend (see SECURITY.md)
export function byIp(req: Request): string | undefined {
  return req.ip ?? req.socket.remoteAddress
}

// The authenticated user, so it must run after requireAuth
export function byUser(_req: Request, res: Response): string | undefined {
  return res.locals.userId as string | undefined
}

/**
 * Builds a fixed-window rate limiter backed by Redis, answering 429 RATE_LIMITED
 * with a Retry-After header once `limit` is exceeded. It bounds the cadence of
 * a route, which a concurrency guard alone does not. A Redis failure lets the
 * request through: losing the limiter must not take the whole API down.
 */
export function rateLimit(options: RateLimitOptions) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const subject = options.key(req, res)
    if (!subject) {
      next()
      return
    }

    let hit: RateLimitHit
    try {
      hit = await hitRateLimit(
        `${options.name}:${subject}`,
        options.windowSeconds,
      )
    } catch (err) {
      logger.warn('Rate limiter unavailable: request let through', {
        limiter: options.name,
        message: err instanceof Error ? err.message : String(err),
      })
      next()
      return
    }

    res.setHeader('RateLimit-Limit', String(options.limit))
    res.setHeader(
      'RateLimit-Remaining',
      String(Math.max(0, options.limit - hit.count)),
    )
    res.setHeader('RateLimit-Reset', String(hit.resetSeconds))

    if (hit.count > options.limit) {
      res.setHeader('Retry-After', String(hit.resetSeconds))
      next(
        AppError.tooManyRequests(
          'RATE_LIMITED',
          'Too many requests, please retry later',
          { retryAfterSeconds: hit.resetSeconds },
        ),
      )
      return
    }

    next()
  }
}
