import { randomBytes } from 'node:crypto'
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2'
import type { PublicUser } from '@repo/shared/types'

// OWASP's first recommended Argon2id profile (19 MiB, 2 passes, 1 lane): about
// 10 ms per hash here, slow enough to make offline brute force costly and fast
// enough for a login form
const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id: resists both GPU cracking and side-channel attacks
  memoryCost: 19456, // KiB
  timeCost: 2,
  parallelism: 1,
}

// Hash of a random password nobody knows, verified when an email is unknown
let dummyHash: Promise<string> | undefined

interface UserRecord {
  id: string
  email: string
  displayName: string | null
  createdAt: Date
}

// Hashes a plaintext password with Argon2id for storage
export function hashPassword(plain: string): Promise<string> {
  return argon2Hash(plain, ARGON2_OPTIONS)
}

// Verifies a plaintext password against a stored Argon2id hash
export function verifyPassword(
  hashed: string,
  plain: string,
): Promise<boolean> {
  return argon2Verify(hashed, plain, ARGON2_OPTIONS)
}

/**
 * Verifies a login attempt in the same time whether the account exists or not:
 * without a stored hash, a dummy one is verified and the answer is false, so
 * the response time never tells which emails have an account.
 */
export async function verifyPasswordOrDummy(
  hashed: string | null,
  plain: string,
): Promise<boolean> {
  if (hashed !== null) return verifyPassword(hashed, plain)

  dummyHash ??= hashPassword(randomBytes(32).toString('base64url'))
  await verifyPassword(await dummyHash, plain)
  return false
}

// Generates an opaque, unguessable session token (32 random bytes, base64url)
export function createSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

// Projects a user record to the API's public shape : drops `passwordHash`
export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAt: user.createdAt,
  }
}
