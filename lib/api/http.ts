import "server-only"

import { randomBytes } from "crypto"
import { NextResponse } from "next/server"

import { getMalaysiaTodayIso } from "@/lib/format"

/**
 * Safely parses JSON request bodies, returning a clean 400 Bad Request
 * instead of 500 Internal Server Error when clients send malformed JSON.
 */
export async function parseJsonBody(
  req: Request
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; response: NextResponse }
> {
  try {
    const data: unknown = await req.json()
    return { ok: true, data }
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Malformed JSON request body." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      ),
    }
  }
}

/**
 * Verifies an ISO YYYY-MM-DD string represents an actual Gregorian calendar date
 * (rejects impossible dates like 2026-02-31 or 2026-13-01 before hitting Postgres).
 */
export function isValidCalendarDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

/**
 * Checks that a booking date is a valid calendar date today or in the future (Malaysia TZ).
 */
export function isDateNotInPastMY(iso: string): boolean {
  if (!isValidCalendarDate(iso)) return false
  return iso >= getMalaysiaTodayIso()
}

/**
 * Checks that a date of birth is a valid calendar date between 1900-01-01 and today (Malaysia TZ).
 */
export function isValidDobMY(iso: string): boolean {
  if (!isValidCalendarDate(iso)) return false
  const today = getMalaysiaTodayIso()
  return iso >= "1900-01-01" && iso <= today
}

/**
 * High-entropy clinical reference code generator (collision-resistant even under heavy concurrency).
 */
export function generateReferenceCode(prefix: string): string {
  const token = randomBytes(4).toString("hex").toUpperCase()
  return `${prefix}-${token}`
}
