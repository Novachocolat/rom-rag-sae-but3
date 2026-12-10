import { loginSchema, signupSchema } from '@repo/shared/schemas'
import { Router } from 'express'
import type { CookieOptions, Response } from 'express'
import { env } from '../env.js'
import { AppError } from '../lib/error.js'
import { validate } from '../middleware/validate.middleware.js'
import { byIp, rateLimit } from '../middleware/rate-limit.middleware.js'
import { requireAuth } from '../middleware/require-auth.middleware.js'
import {
  createSessionToken,
  hashPassword,
  toPublicUser,
  verifyPasswordOrDummy,
} from '../service/auth.service.js'
import {
  createUser,
  findUserByEmail,
  findUserById,
} from '../storage/user.storage.js'
import { deleteSession, saveSession } from '../storage/session.storage.js'

export const authRouter = Router()

const FIFTEEN_MINUTES = 15 * 60

// Brute force from one machine: 20 attempts per IP every 15 minutes
const loginIpRateLimit = rateLimit({
  name: 'auth-login-ip',
  limit: 20,
  windowSeconds: FIFTEEN_MINUTES,
  key: byIp,
})

// Brute force on one account from many machines: 10 attempts per email every
// 15 minutes. Runs after validate, so the email is already lowercased
const loginEmailRateLimit = rateLimit({
  name: 'auth-login-email',
  limit: 10,
  windowSeconds: FIFTEEN_MINUTES,
  key: (req) => (req.body as { email?: string }).email,
})

// Every signup hashes a password: 10 accounts per IP and per hour
const signupIpRateLimit = rateLimit({
  name: 'auth-signup-ip',
  limit: 10,
  windowSeconds: 60 * 60,
  key: byIp,
})

// secure: false because this is a local-only app with no TLS in front of it.
const SESSION_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: false,
}

// Issues a fresh session for `userId` and attaches it to the response as a
// cookie. Shared by signup and login so both start from the exact same state.
async function startSession(res: Response, userId: string): Promise<void> {
  const token = createSessionToken()
  await saveSession(token, userId, env.SESSION_TTL_SECONDS)

  res.cookie(env.SESSION_COOKIE_NAME, token, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: env.SESSION_TTL_SECONDS * 1000,
  })
}

/**
 * @openapi
 * /auth/signup:
 *   post:
 *     tags: [Auth]
 *     summary: Creates an account and opens its session
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/SignupRequest' }
 *     responses:
 *       201:
 *         description: Account created, session cookie set
 *         headers:
 *           Set-Cookie: { schema: { type: string } }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PublicUser' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       409:
 *         description: The email is already used (EMAIL_ALREADY_EXISTS)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ApiError' }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 */
// POST /api/auth/signup: creates the user and logs them in
authRouter.post(
  '/auth/signup',
  signupIpRateLimit,
  validate({ body: signupSchema }),
  async (req, res, next) => {
    try {
      const { email, password, displayName } = req.body

      // Check-then-insert: a small race window exists, acceptable at this
      // project's scale.
      const existing = await findUserByEmail(email)
      if (existing) {
        next(AppError.conflict('EMAIL_ALREADY_EXISTS', 'Email already in use'))
        return
      }

      const passwordHash = await hashPassword(password)
      const user = await createUser({ email, passwordHash, displayName })

      await startSession(res, user.id)

      res.status(201).json(toPublicUser(user))
    } catch (err) {
      next(err)
    }
  },
)

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Opens a session
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LoginRequest' }
 *     responses:
 *       200:
 *         description: Logged in, session cookie set
 *         headers:
 *           Set-Cookie: { schema: { type: string } }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PublicUser' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401:
 *         description: Wrong email or password, never told apart (INVALID_CREDENTIALS)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ApiError' }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 */
// POST /api/auth/login: checks the credentials and opens a fresh session
authRouter.post(
  '/auth/login',
  loginIpRateLimit,
  validate({ body: loginSchema }),
  loginEmailRateLimit,
  async (req, res, next) => {
    try {
      const { email, password } = req.body

      // Same error for a wrong email or a wrong password: never reveal which.
      const invalidCredentials = AppError.unauthorized(
        'INVALID_CREDENTIALS',
        'Invalid credentials',
      )

      // An unknown email still costs one Argon2 verification: the response
      // time must not tell which accounts exist either
      const user = await findUserByEmail(email)
      const valid = await verifyPasswordOrDummy(
        user?.passwordHash ?? null,
        password,
      )
      if (!user || !valid) {
        next(invalidCredentials)
        return
      }

      await startSession(res, user.id)

      res.status(200).json(toPublicUser(user))
    } catch (err) {
      next(err)
    }
  },
)

/**
 * @openapi
 * /auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Closes the current session (idempotent)
 *     responses:
 *       204: { description: Session deleted and cookie cleared }
 */
// POST /api/auth/logout: deletes the session, even an already missing one
authRouter.post('/auth/logout', async (req, res, next) => {
  try {
    const token: unknown = req.cookies[env.SESSION_COOKIE_NAME]

    // Idempotent: a missing or already-gone session is not an error.
    if (typeof token === 'string' && token.length > 0) {
      await deleteSession(token)
    }

    res.clearCookie(env.SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS)
    res.status(204).send()
  } catch (err) {
    next(err)
  }
})

/**
 * @openapi
 * /auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: The user of the current session
 *     security: [{ sessionCookie: [] }]
 *     responses:
 *       200:
 *         description: The logged-in user
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PublicUser' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 */
// GET /api/auth/me: the user behind the session cookie
authRouter.get('/auth/me', requireAuth, async (_req, res, next) => {
  try {
    const user = await findUserById(res.locals.userId as string)

    // Session valid, but the account behind it is gone: treat as logged out.
    if (!user) {
      next(AppError.unauthorized('UNAUTHENTICATED', 'Authentication required'))
      return
    }

    res.status(200).json(toPublicUser(user))
  } catch (err) {
    next(err)
  }
})
