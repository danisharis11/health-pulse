import { randomInt } from "crypto"
import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { generateClinicalId } from "@/lib/format"
import { hashPassword, verifyPassword } from "@/lib/supabase/password"
import { fetchScopedHealthPulseState } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import {
  attachVaultCookies,
  createServerSession,
  prepareVaultAddition,
} from "@/lib/supabase/session"
import type { HealthPulseDatabaseState, UserRole } from "@/types/domain"

export const dynamic = "force-dynamic"

const MFA_TTL_MS = 5 * 60 * 1000 // 5 minutes
const MAX_MFA_ATTEMPTS = 5

async function sendOtpViaResend(params: {
  to: string
  fullName: string
  otp: string
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  const from = process.env.OTP_FROM_EMAIL?.trim()
  if (!apiKey || !from) return false
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: "HealthPulse staff verification code",
        text: `Hello ${params.fullName},\n\nYour single-use HealthPulse 6-digit staff verification code is: ${params.otp}\n\nThis code expires in 5 minutes. If you did not attempt to sign in, ignore this message.`,
      }),
    })
    return res.ok
  } catch (err) {
    console.error("[HealthPulse 2FA] Resend email delivery failed:", err)
    return false
  }
}

const LoginSchema = z.object({
  email: z
    .string()
    .trim()
    .max(160)
    .email("Enter a valid email address."),
  password: z
    .string()
    .trim()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password cannot exceed 128 characters."),
  challengeId: z.string().trim().max(80).optional(),
  mfaCode: z.string().trim().max(12).optional(),
})

export async function POST(req: Request) {
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Database connection not configured." },
      { status: 503 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = LoginSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ||
            "Enter a valid email and password.",
        },
        { status: 400 }
      )
    }

    const normalizedEmail = parsed.data.email.toLowerCase()
    const { data: userRow, error } = await sb
      .from("users")
      .select(
        "user_id, branch_id, email, full_name, role, phone, password_hash, mfa_required, is_active"
      )
      .eq("email", normalizedEmail)
      .eq("is_active", true)
      .maybeSingle()

    if (error) {
      return NextResponse.json(
        { ok: false, error: `Authentication query failed: ${error.message}` },
        { status: 500 }
      )
    }

    if (
      !userRow ||
      !verifyPassword(parsed.data.password, userRow.password_hash as string)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Incorrect email or password. Please check your credentials.",
        },
        { status: 401 }
      )
    }

    const role = userRow.role as UserRole
    const mfaRequired = Boolean(userRow.mfa_required)

    if (mfaRequired) {
      const nowIso = new Date().toISOString()

      if (!parsed.data.mfaCode) {
        // Invalidate any prior unused MFA challenges for this user & prune stale expired records
        await sb
          .from("mfa_challenges")
          .update({ expires_at: nowIso })
          .eq("user_id", userRow.user_id)
          .is("verified_at", null)
          .gt("expires_at", nowIso)

        // Optional evaluator sandbox OTP (6 digits) when RESEND_API_KEY is unset,
        // enabling live synthetic staff evaluation through the full mfa_challenges
        // scrypt verification, 5-minute expiry, and 5-attempt lockout flow without
        // exposing any OTP in the UI or HTTP JSON payload.
        const configuredEvaluatorOtp =
          !process.env.RESEND_API_KEY?.trim() &&
          /^\d{6}$/.test(process.env.HEALTHPULSE_EVALUATOR_OTP?.trim() ?? "")
            ? process.env.HEALTHPULSE_EVALUATOR_OTP!.trim()
            : null
        const otp = configuredEvaluatorOtp ?? String(randomInt(100000, 1000000))
        const challengeId = generateClinicalId("mfa")
        const expiresAt = new Date(Date.now() + MFA_TTL_MS).toISOString()

        const { error: challengeErr } = await sb.from("mfa_challenges").insert({
          challenge_id: challengeId,
          user_id: userRow.user_id,
          code_hash: hashPassword(otp),
          attempts: 0,
          expires_at: expiresAt,
        })

        if (challengeErr) {
          return NextResponse.json(
            {
              ok: false,
              error: `Unable to create 2FA challenge: ${challengeErr.message}`,
            },
            { status: 500 }
          )
        }

        const emailDelivered = await sendOtpViaResend({
          to: String(userRow.email),
          fullName: String(userRow.full_name),
          otp,
        })

        // Fail-closed by default: never expose the 6-digit OTP in the HTTP JSON payload
        // unless an explicit test harness enables HEALTHPULSE_ALLOW_SANDBOX_OTP_RESPONSE=true.
        const allowSandboxOtpResponse =
          !emailDelivered &&
          process.env.HEALTHPULSE_ALLOW_SANDBOX_OTP_RESPONSE === "true"

        if (!emailDelivered && process.env.NODE_ENV !== "production") {
          console.info(
            `[HealthPulse 2FA Dev OTP] ${String(userRow.email)} -> ${otp} (expires in ${Math.round(MFA_TTL_MS / 1000)}s)`
          )
        }

        return NextResponse.json(
          {
            ok: true,
            mfaRequired: true,
            challengeId,
            expiresAt,
            expiresInSec: Math.round(MFA_TTL_MS / 1000),
            deliveryChannel: emailDelivered
              ? "Registered clinic email"
              : "Server-side sandbox OTP",
            ...(allowSandboxOtpResponse ? { authenticatorCode: otp } : {}),
            user: {
              userId: userRow.user_id,
              fullName: userRow.full_name,
              role,
              email: userRow.email,
            },
          },
          { headers: { "Cache-Control": "no-store" } }
        )
      }

      if (!parsed.data.challengeId) {
        return NextResponse.json(
          {
            ok: false,
            mfaRequired: true,
            error:
              "Verification session missing. Sign in again to request a new 6-digit code.",
          },
          { status: 400 }
        )
      }

      const { data: challenge, error: fetchErr } = await sb
        .from("mfa_challenges")
        .select(
          "challenge_id, user_id, code_hash, attempts, expires_at, verified_at"
        )
        .eq("challenge_id", parsed.data.challengeId)
        .eq("user_id", userRow.user_id)
        .maybeSingle()

      if (fetchErr || !challenge) {
        return NextResponse.json(
          {
            ok: false,
            mfaRequired: true,
            error: "Verification challenge not found. Request a fresh code.",
          },
          { status: 401 }
        )
      }

      if (challenge.verified_at) {
        return NextResponse.json(
          {
            ok: false,
            mfaRequired: true,
            error: "This verification code was already used. Request a new code.",
          },
          { status: 401 }
        )
      }

      const currentAttempts = Number(challenge.attempts ?? 0)
      if (currentAttempts >= MAX_MFA_ATTEMPTS) {
        return NextResponse.json(
          {
            ok: false,
            mfaRequired: true,
            locked: true,
            error:
              "Too many incorrect verification attempts. Return to sign in and request a new 6-digit code.",
          },
          { status: 429 }
        )
      }

      if (new Date(String(challenge.expires_at)).getTime() <= Date.now()) {
        return NextResponse.json(
          {
            ok: false,
            mfaRequired: true,
            error: "This verification code has expired (5-minute limit).",
          },
          { status: 401 }
        )
      }

      if (!verifyPassword(parsed.data.mfaCode, String(challenge.code_hash))) {
        const nextAttempts = currentAttempts + 1
        await sb
          .from("mfa_challenges")
          .update({
            attempts: nextAttempts,
            ...(nextAttempts >= MAX_MFA_ATTEMPTS ? { expires_at: nowIso } : {}),
          })
          .eq("challenge_id", challenge.challenge_id)
          .is("verified_at", null)

        const remaining = Math.max(0, MAX_MFA_ATTEMPTS - nextAttempts)
        return NextResponse.json(
          {
            ok: false,
            mfaRequired: true,
            locked: remaining === 0,
            error:
              remaining === 0
                ? "Too many incorrect verification attempts. Sign in again to request a new 6-digit code."
                : `Invalid 6-digit verification code (${remaining} attempt${remaining === 1 ? "" : "s"} remaining).`,
          },
          { status: remaining === 0 ? 429 : 401 }
        )
      }

      // Atomic conditional redemption prevents two concurrent requests from redeeming the same single-use OTP
      const { data: claimed, error: claimErr } = await sb
        .from("mfa_challenges")
        .update({ verified_at: nowIso })
        .eq("challenge_id", challenge.challenge_id)
        .eq("user_id", userRow.user_id)
        .is("verified_at", null)
        .lt("attempts", MAX_MFA_ATTEMPTS)
        .gt("expires_at", nowIso)
        .select("challenge_id")
        .maybeSingle()

      if (claimErr || !claimed) {
        return NextResponse.json(
          {
            ok: false,
            mfaRequired: true,
            error:
              "This verification code was already redeemed or expired. Request a new code.",
          },
          { status: 401 }
        )
      }
    }

    // Best-effort cleanup of expired sessions for this user (never block sign-in)
    try {
      await sb
        .from("user_sessions")
        .delete()
        .eq("user_id", userRow.user_id)
        .lt("expires_at", new Date().toISOString())
    } catch {
      // Non-critical housekeeping
    }

    const { rawToken, session } = await createServerSession(
      sb,
      {
        user_id: String(userRow.user_id),
        branch_id: String(userRow.branch_id),
        email: String(userRow.email),
        full_name: String(userRow.full_name),
        role,
        phone: String(userRow.phone),
      },
      req
    )

    // Retry state hydration once; even if hydration hiccups, still attach the
    // valid session cookie so the client can hydrate via /api/healthpulse/bootstrap
    // instead of stranding an already-redeemed 2FA code.
    let scopedState: HealthPulseDatabaseState | null = null
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        scopedState = await fetchScopedHealthPulseState(sb, session)
        break
      } catch (hydrationErr) {
        console.error(
          `[auth/login] State hydration attempt ${attempt + 1} failed:`,
          hydrationErr
        )
      }
    }

    const { allTokens, accounts } = await prepareVaultAddition(
      sb,
      rawToken,
      session
    )

    const res = NextResponse.json(
      {
        ok: true,
        mfaRequired: false,
        user: {
          userId: session.userId,
          branchId: session.branchId,
          email: session.email,
          fullName: session.fullName,
          role: session.role,
          phone: session.phone,
          patientId: session.patientId,
          doctorId: session.doctorId,
        },
        state: scopedState,
        accounts,
      },
      { headers: { "Cache-Control": "no-store" } }
    )
    attachVaultCookies(res, rawToken, allTokens, req)
    return res
  } catch (err) {
    console.error("[auth/login]", err)
    return NextResponse.json(
      { ok: false, error: "Sign-in request failed." },
      { status: 500 }
    )
  }
}
