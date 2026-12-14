import "server-only"

import { createHash, randomBytes } from "crypto"
import { cookies } from "next/headers"
import type { NextResponse } from "next/server"
import type { SupabaseClient } from "@supabase/supabase-js"

import { generateClinicalId } from "@/lib/format"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import type {
  AuthenticatedUser,
  SignedInAccountSummary,
  UserRole,
} from "@/types/domain"

export const SESSION_COOKIE_NAME = "hp_session"
export const SESSION_VAULT_COOKIE_NAME = "hp_session_vault"
export const SESSION_TTL_SECONDS = 60 * 60 * 24 // 24 hours
export const MAX_VAULT_ACCOUNTS = 6

export interface ServerSession extends AuthenticatedUser {
  sessionId: string
  expiresAt: string
}

export interface VaultSessionEntry {
  rawToken: string
  session: ServerSession
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex")
}

function shouldUseSecureCookie(req?: Request): boolean {
  if (process.env.VERCEL === "1") return true
  if (!req) return false
  try {
    const proto =
      req.headers.get("x-forwarded-proto") || new URL(req.url).protocol
    return proto.startsWith("https")
  } catch {
    return false
  }
}

function parseVaultCookieValue(raw?: string): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const cleaned = parsed
      .filter((t): t is string => typeof t === "string" && t.trim().length >= 16)
      .map((t) => t.trim())
    return Array.from(new Set(cleaned)).slice(0, MAX_VAULT_ACCOUNTS)
  } catch {
    return []
  }
}

export async function readBrowserSessionTokens(): Promise<{
  currentToken: string | null
  vaultTokens: string[]
}> {
  const cookieStore = await cookies()
  const currentToken =
    cookieStore.get(SESSION_COOKIE_NAME)?.value?.trim() || null
  const vaultRaw = cookieStore.get(SESSION_VAULT_COOKIE_NAME)?.value
  const parsedVault = parseVaultCookieValue(vaultRaw)
  const merged = currentToken
    ? Array.from(new Set([currentToken, ...parsedVault])).slice(
        0,
        MAX_VAULT_ACCOUNTS
      )
    : parsedVault
  return { currentToken, vaultTokens: merged }
}

export function attachSessionCookie(
  res: NextResponse,
  rawToken: string,
  req?: Request
): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: rawToken,
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(req),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  })
}

export function attachVaultCookies(
  res: NextResponse,
  activeToken: string,
  allTokens: string[],
  req?: Request
): void {
  const secure = shouldUseSecureCookie(req)
  const deduped = Array.from(
    new Set([activeToken, ...allTokens.filter((t) => t && t.length >= 16)])
  ).slice(0, MAX_VAULT_ACCOUNTS)

  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: activeToken,
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  })
  res.cookies.set({
    name: SESSION_VAULT_COOKIE_NAME,
    value: JSON.stringify(deduped),
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  })
}

export function clearSessionCookie(res: NextResponse, req?: Request): void {
  const secure = shouldUseSecureCookie(req)
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  })
  res.cookies.set({
    name: SESSION_VAULT_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  })
}

export async function createServerSession(
  sb: SupabaseClient,
  user: {
    user_id: string
    branch_id: string
    email: string
    full_name: string
    role: UserRole
    phone: string
  },
  req?: Request
): Promise<{ rawToken: string; session: ServerSession }> {
  const rawToken = randomBytes(32).toString("base64url")
  const tokenHash = hashSessionToken(rawToken)
  const sessionId = generateClinicalId("ses")
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_SECONDS * 1000
  ).toISOString()
  const userAgent = req?.headers.get("user-agent")?.slice(0, 200) || null

  const { error } = await sb.from("user_sessions").insert({
    session_id: sessionId,
    user_id: user.user_id,
    token_hash: tokenHash,
    role: user.role,
    user_agent: userAgent,
    expires_at: expiresAt,
  })

  if (error) {
    throw new Error(`Unable to establish user session: ${error.message}`)
  }

  let patientId: string | null = null
  let doctorId: string | null = null

  if (user.role === "PATIENT") {
    const { data: pt } = await sb
      .from("patients")
      .select("patient_id")
      .eq("user_id", user.user_id)
      .maybeSingle()
    patientId = (pt?.patient_id as string | undefined) ?? null
  } else if (user.role === "DOCTOR") {
    const { data: dr } = await sb
      .from("doctors")
      .select("doctor_id")
      .eq("user_id", user.user_id)
      .maybeSingle()
    doctorId = (dr?.doctor_id as string | undefined) ?? null
  }

  return {
    rawToken,
    session: {
      sessionId,
      userId: user.user_id,
      branchId: user.branch_id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      phone: user.phone,
      patientId,
      doctorId,
      expiresAt,
    },
  }
}

export async function resolveVaultSessions(
  providedSb?: SupabaseClient | null,
  overrideTokens?: { currentToken: string | null; vaultTokens: string[] }
): Promise<{
  currentToken: string | null
  entries: VaultSessionEntry[]
}> {
  const sb = providedSb ?? getSupabaseAdmin()
  if (!sb) return { currentToken: null, entries: [] }

  const { currentToken, vaultTokens } =
    overrideTokens ?? (await readBrowserSessionTokens())
  if (vaultTokens.length === 0) {
    return { currentToken, entries: [] }
  }

  const hashToRaw = new Map<string, string>()
  for (const raw of vaultTokens) {
    hashToRaw.set(hashSessionToken(raw), raw)
  }
  const hashes = Array.from(hashToRaw.keys())

  const { data: sessionRows, error: sesErr } = await sb
    .from("user_sessions")
    .select("session_id, user_id, token_hash, role, expires_at, revoked_at")
    .in("token_hash", hashes)
    .is("revoked_at", null)

  if (sesErr || !sessionRows || sessionRows.length === 0) {
    return { currentToken, entries: [] }
  }

  const nowMs = Date.now()
  const validRows = sessionRows.filter(
    (row) => new Date(String(row.expires_at)).getTime() > nowMs
  )
  if (validRows.length === 0) {
    return { currentToken, entries: [] }
  }

  const userIds = Array.from(new Set(validRows.map((r) => String(r.user_id))))
  const { data: userRows, error: usrErr } = await sb
    .from("users")
    .select("user_id, branch_id, email, full_name, role, phone, is_active")
    .in("user_id", userIds)
    .eq("is_active", true)

  if (usrErr || !userRows || userRows.length === 0) {
    return { currentToken, entries: [] }
  }

  const userMap = new Map(userRows.map((u) => [String(u.user_id), u]))

  const patientUserIds = userRows
    .filter((u) => u.role === "PATIENT")
    .map((u) => String(u.user_id))
  const doctorUserIds = userRows
    .filter((u) => u.role === "DOCTOR")
    .map((u) => String(u.user_id))

  const [patientsRes, doctorsRes] = await Promise.all([
    patientUserIds.length > 0
      ? sb
          .from("patients")
          .select("patient_id, user_id")
          .in("user_id", patientUserIds)
      : Promise.resolve({ data: [] as Array<{ patient_id: string; user_id: string }> }),
    doctorUserIds.length > 0
      ? sb
          .from("doctors")
          .select("doctor_id, user_id")
          .in("user_id", doctorUserIds)
      : Promise.resolve({ data: [] as Array<{ doctor_id: string; user_id: string }> }),
  ])

  const patientByUserId = new Map(
    (patientsRes.data ?? []).map((p) => [String(p.user_id), String(p.patient_id)])
  )
  const doctorByUserId = new Map(
    (doctorsRes.data ?? []).map((d) => [String(d.user_id), String(d.doctor_id)])
  )

  // Deduplicate by user_id, preferring currentToken or latest expiry
  const byUserId = new Map<string, VaultSessionEntry>()
  for (const row of validRows) {
    const rawToken = hashToRaw.get(String(row.token_hash))
    const usr = userMap.get(String(row.user_id))
    if (!rawToken || !usr) continue

    const role = usr.role as UserRole
    const entry: VaultSessionEntry = {
      rawToken,
      session: {
        sessionId: String(row.session_id),
        userId: String(usr.user_id),
        branchId: String(usr.branch_id),
        email: String(usr.email),
        fullName: String(usr.full_name),
        role,
        phone: String(usr.phone),
        patientId:
          role === "PATIENT" ? (patientByUserId.get(String(usr.user_id)) ?? null) : null,
        doctorId:
          role === "DOCTOR" ? (doctorByUserId.get(String(usr.user_id)) ?? null) : null,
        expiresAt: String(row.expires_at),
      },
    }

    const existing = byUserId.get(entry.session.userId)
    if (!existing) {
      byUserId.set(entry.session.userId, entry)
    } else if (rawToken === currentToken) {
      byUserId.set(entry.session.userId, entry)
    } else if (
      existing.rawToken !== currentToken &&
      new Date(entry.session.expiresAt).getTime() >
        new Date(existing.session.expiresAt).getTime()
    ) {
      byUserId.set(entry.session.userId, entry)
    }
  }

  // Stable role ordering for calm, predictable UI switcher: PATIENT -> DOCTOR -> PHARMACIST -> ADMIN
  const roleOrder: Record<UserRole, number> = {
    PATIENT: 0,
    DOCTOR: 1,
    PHARMACIST: 2,
    ADMIN: 3,
  }
  const entries = Array.from(byUserId.values()).sort((a, b) => {
    const rDiff = roleOrder[a.session.role] - roleOrder[b.session.role]
    if (rDiff !== 0) return rDiff
    return a.session.fullName.localeCompare(b.session.fullName)
  })

  return { currentToken, entries }
}

export function toAccountSummaries(
  entries: VaultSessionEntry[],
  activeUserId: string
): SignedInAccountSummary[] {
  return entries.map(({ session }) => ({
    userId: session.userId,
    branchId: session.branchId,
    email: session.email,
    fullName: session.fullName,
    role: session.role,
    isCurrent: session.userId === activeUserId,
  }))
}

export async function getSignedInAccounts(
  providedSb?: SupabaseClient | null,
  activeUserId?: string
): Promise<SignedInAccountSummary[]> {
  const { currentToken, entries } = await resolveVaultSessions(providedSb)
  const resolvedActiveUserId =
    activeUserId ??
    entries.find((e) => e.rawToken === currentToken)?.session.userId ??
    ""
  return toAccountSummaries(entries, resolvedActiveUserId)
}

export async function prepareVaultAddition(
  sb: SupabaseClient,
  newRawToken: string,
  newSession: ServerSession
): Promise<{
  allTokens: string[]
  accounts: SignedInAccountSummary[]
}> {
  const { entries: existing } = await resolveVaultSessions(sb)
  const retained = existing.filter(
    (entry) => entry.session.userId !== newSession.userId
  )
  const mergedEntries: VaultSessionEntry[] = [
    ...retained,
    { rawToken: newRawToken, session: newSession },
  ].slice(-MAX_VAULT_ACCOUNTS)

  const roleOrder: Record<UserRole, number> = {
    PATIENT: 0,
    DOCTOR: 1,
    PHARMACIST: 2,
    ADMIN: 3,
  }
  const sorted = [...mergedEntries].sort((a, b) => {
    const rDiff = roleOrder[a.session.role] - roleOrder[b.session.role]
    if (rDiff !== 0) return rDiff
    return a.session.fullName.localeCompare(b.session.fullName)
  })
  return {
    allTokens: sorted.map((e) => e.rawToken),
    accounts: toAccountSummaries(sorted, newSession.userId),
  }
}

export async function attachNewSessionToVault(
  sb: SupabaseClient,
  res: NextResponse,
  newRawToken: string,
  newSession: ServerSession,
  req?: Request
): Promise<SignedInAccountSummary[]> {
  const { allTokens, accounts } = await prepareVaultAddition(
    sb,
    newRawToken,
    newSession
  )
  attachVaultCookies(res, newRawToken, allTokens, req)
  return accounts
}

export async function getServerSession(
  providedSb?: SupabaseClient | null
): Promise<ServerSession | null> {
  const sb = providedSb ?? getSupabaseAdmin()
  if (!sb) return null

  const cookieStore = await cookies()
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value?.trim()
  if (!rawToken) return null

  const tokenHash = hashSessionToken(rawToken)

  const { data: ses, error: sesErr } = await sb
    .from("user_sessions")
    .select("session_id, user_id, role, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .maybeSingle()

  if (sesErr || !ses) return null
  if (new Date(String(ses.expires_at)).getTime() <= Date.now()) {
    return null
  }

  const { data: usr, error: usrErr } = await sb
    .from("users")
    .select("user_id, branch_id, email, full_name, role, phone, is_active")
    .eq("user_id", ses.user_id)
    .eq("is_active", true)
    .maybeSingle()

  if (usrErr || !usr) return null

  const role = usr.role as UserRole
  let patientId: string | null = null
  let doctorId: string | null = null

  if (role === "PATIENT") {
    const { data: pt } = await sb
      .from("patients")
      .select("patient_id")
      .eq("user_id", usr.user_id)
      .maybeSingle()
    patientId = (pt?.patient_id as string | undefined) ?? null
  } else if (role === "DOCTOR") {
    const { data: dr } = await sb
      .from("doctors")
      .select("doctor_id")
      .eq("user_id", usr.user_id)
      .maybeSingle()
    doctorId = (dr?.doctor_id as string | undefined) ?? null
  }

  return {
    sessionId: String(ses.session_id),
    userId: String(usr.user_id),
    branchId: String(usr.branch_id),
    email: String(usr.email),
    fullName: String(usr.full_name),
    role,
    phone: String(usr.phone),
    patientId,
    doctorId,
    expiresAt: String(ses.expires_at),
  }
}

export async function revokeCurrentSession(
  providedSb?: SupabaseClient | null
): Promise<void> {
  const sb = providedSb ?? getSupabaseAdmin()
  if (!sb) return

  const cookieStore = await cookies()
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value?.trim()
  if (!rawToken) return

  const tokenHash = hashSessionToken(rawToken)
  await sb
    .from("user_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
}

export async function revokeVaultSessions(
  sb: SupabaseClient,
  scope: "current" | "all" = "current"
): Promise<{
  nextActive: VaultSessionEntry | null
  remainingEntries: VaultSessionEntry[]
}> {
  const { currentToken, vaultTokens } = await readBrowserSessionTokens()
  const nowIso = new Date().toISOString()

  if (scope === "all") {
    const hashes = vaultTokens.map(hashSessionToken)
    if (hashes.length > 0) {
      await sb
        .from("user_sessions")
        .update({ revoked_at: nowIso })
        .in("token_hash", hashes)
        .is("revoked_at", null)
    }
    return { nextActive: null, remainingEntries: [] }
  }

  if (currentToken) {
    await sb
      .from("user_sessions")
      .update({ revoked_at: nowIso })
      .eq("token_hash", hashSessionToken(currentToken))
      .is("revoked_at", null)
  }

  const remainingTokens = vaultTokens.filter((t) => t !== currentToken)
  if (remainingTokens.length === 0) {
    return { nextActive: null, remainingEntries: [] }
  }

  const { entries } = await resolveVaultSessions(sb, {
    currentToken: remainingTokens[0] ?? null,
    vaultTokens: remainingTokens,
  })
  return {
    nextActive: entries[0] ?? null,
    remainingEntries: entries,
  }
}
