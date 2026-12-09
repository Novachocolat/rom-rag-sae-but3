import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { AppError } from '../lib/error.js'
import { getRateLimitTtl, hitRateLimit } from '../storage/rate-limit.storage.js'

interface RateLimitOptions {
  limit: number
  windowSeconds: number
  // Counter the request is charged to, e.g. `login-ip:<ip>`
  key: (req: Request, res: Response) => string
}

const FIFTEEN_MINUTES = 15 * 60
const ONE_HOUR = 60 * 60

// Rejects with 429 and a Retry-After header once `limit` requests share a key within the window
export function rateLimit(options: RateLimitOptions): RequestHandler {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const key = options.key(req, res)
      const count = await hitRateLimit(key, options.windowSeconds)
      if (count <= options.limit) {
        next()
        return
      }

      const retryAfterSeconds =
        (await getRateLimitTtl(key)) || options.windowSeconds
      res.setHeader('Retry-After', String(retryAfterSeconds))
      next(
        AppError.tooManyRequests('RATE_LIMITED', 'Too many requests', {
          retryAfterSeconds,
        }),
      )
    } catch (err) {
      next(err)
    }
  }
}

function clientIp(req: Request): string {
  return req.ip ?? 'unknown'
}

// Login attempts of one account from one address; requires the validated body
export function loginAccountKey(req: Request): string {
  const { email } = req.body as { email: string }
  return `login-account:${clientIp(req)}:${email}`
}

// Every login attempt from one address, whatever the account. Loose: behind the
// Vite proxy every user of the UI shares one address, the account limit below
// is the real brute-force guard
export const loginIpRateLimit: RequestHandler = rateLimit({
  limit: 50,
  windowSeconds: FIFTEEN_MINUTES,
  key: (req) => `login-ip:${clientIp(req)}`,
})

// Guessing the password of one account, cleared by a successful login
export const loginAccountRateLimit: RequestHandler = rateLimit({
  limit: 5,
  windowSeconds: FIFTEEN_MINUTES,
  key: loginAccountKey,
})

// Loose for the same reason: a demo creates several accounts from one machine
export const signupRateLimit: RequestHandler = rateLimit({
  limit: 20,
  windowSeconds: ONE_HOUR,
  key: (req) => `signup:${clientIp(req)}`,
})

// Requests that start Ollama work for a user; mount after requireAuth
export const aiJobRateLimit: RequestHandler = rateLimit({
  limit: 10,
  windowSeconds: 60,
  key: (_req, res) => `ai-job:${res.locals.userId as string}`,
})
