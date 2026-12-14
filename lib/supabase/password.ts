import "server-only"

import { randomBytes, scryptSync, timingSafeEqual } from "crypto"

const SCRYPT_KEY_LENGTH = 32

/**
 * Hash a plaintext password with a random 16-byte salt using Node crypto.scryptSync.
 * Format: scrypt$<salt>$<hexDerivedKey>
 */
export function hashPassword(plainPassword: string): string {
  const salt = randomBytes(16).toString("hex")
  const derived = scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH).toString(
    "hex"
  )
  return `scrypt$${salt}$${derived}`
}

/**
 * Constant-time verification against a stored scrypt$<salt>$<hash> digest.
 */
export function verifyPassword(
  plainPassword: string,
  storedHash: string
): boolean {
  const parts = storedHash.split("$")
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false
  }
  const [, salt, expectedHex] = parts
  if (!salt || !expectedHex) return false

  try {
    const derived = scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH)
    const expected = Buffer.from(expectedHex, "hex")
    if (derived.length !== expected.length) return false
    return timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}
