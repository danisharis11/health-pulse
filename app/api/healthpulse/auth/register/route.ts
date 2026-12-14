import { NextResponse } from "next/server"
import { z } from "zod"

import {
  generateReferenceCode,
  isValidDobMY,
  parseJsonBody,
} from "@/lib/api/http"
import {
  buildMaskedIcFromDob,
  computeAgeFromDob,
  generateClinicalId,
} from "@/lib/format"
import { hashPassword } from "@/lib/supabase/password"
import {
  fetchClinicSettings,
  fetchScopedHealthPulseState,
  insertAuditLog,
} from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import {
  attachVaultCookies,
  createServerSession,
  prepareVaultAddition,
} from "@/lib/supabase/session"
import type { AllergyEntry, Patient } from "@/types/domain"

const RegisterSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(3, "Full name must be at least 3 characters")
    .max(120, "Full name cannot exceed 120 characters"),
  email: z.string().trim().max(160).email("Enter a valid email address"),
  phone: z.string().trim().max(32).optional().default(""),
  password: z
    .string()
    .trim()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password cannot exceed 128 characters"),
  branchId: z.string().trim().max(64).optional(),
  dateOfBirth: z
    .string()
    .trim()
    .refine(
      (v) => isValidDobMY(v),
      "Enter a valid calendar date of birth not in the future (YYYY-MM-DD)."
    ),
  gender: z.enum(["Male", "Female"]),
  bloodType: z
    .enum(["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-", "Unknown"])
    .optional()
    .default("Unknown"),
  knownAllergy: z.string().trim().max(120).optional().default(""),
  consentTriageAi: z.boolean(),
  consentSmsReminders: z.boolean(),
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
    const parsed = RegisterSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ||
            "Invalid registration information.",
        },
        { status: 400 }
      )
    }

    const input = parsed.data
    const normalizedEmail = input.email.toLowerCase()

    const [existingRes, branchesRes, clinicSettings] = await Promise.all([
      sb
        .from("users")
        .select("user_id")
        .eq("email", normalizedEmail)
        .maybeSingle(),
      sb
        .from("branches")
        .select("branch_id, is_pilot")
        .order("is_pilot", { ascending: false }),
      fetchClinicSettings(sb).catch(() => null),
    ])

    if (existingRes.data) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "An account with this email already exists. Switch to Sign in instead.",
        },
        { status: 409 }
      )
    }

    const allBranches = (branchesRes.data ?? []) as Array<{
      branch_id: string
      is_pilot: boolean
    }>
    const matchedBranch = input.branchId
      ? allBranches.find((b) => b.branch_id === input.branchId)
      : undefined
    const resolvedBranchId =
      matchedBranch?.branch_id ??
      allBranches.find((b) => b.is_pilot)?.branch_id ??
      allBranches[0]?.branch_id

    if (!resolvedBranchId) {
      return NextResponse.json(
        { ok: false, error: "No active clinic branches configured." },
        { status: 500 }
      )
    }

    const dob = input.dateOfBirth
    const age = computeAgeFromDob(dob)
    const icMasked = buildMaskedIcFromDob(dob)
    const pdpaVersion = clinicSettings?.pdpa_policy.version ?? "PDPA-2026.1"

    const now = new Date().toISOString()
    const userId = generateClinicalId("usr-pt")
    const patientId = generateClinicalId("pt")
    const passwordHash = hashPassword(input.password)

    const allergies: AllergyEntry[] = input.knownAllergy
      ? [
          {
            allergen: input.knownAllergy,
            reaction: "Patient-reported during registration",
            severity: "MODERATE",
            verifiedDate: now.slice(0, 10),
            source: "PATIENT_REPORTED",
          },
        ]
      : []

    const newUserRow = {
      user_id: userId,
      branch_id: resolvedBranchId,
      email: normalizedEmail,
      full_name: input.fullName,
      role: "PATIENT" as const,
      phone: input.phone || "Not provided",
      password_hash: passwordHash,
      mfa_required: false,
      is_active: true,
      created_at: now,
    }

    const { error: userErr } = await sb.from("users").insert(newUserRow)
    if (userErr) {
      if (userErr.code === "23505") {
        return NextResponse.json(
          {
            ok: false,
            error:
              "An account with this email already exists. Switch to Sign in instead.",
          },
          { status: 409 }
        )
      }
      return NextResponse.json(
        { ok: false, error: `Could not create user account: ${userErr.message}` },
        { status: 500 }
      )
    }

    // Insert patient with collision-resistant MRN retry & compensating rollback of user row on failure
    let createdPatient: Patient | null = null
    let lastPtError: string | null = null

    for (let attempt = 0; attempt < 5; attempt++) {
      const candidateMrn = generateReferenceCode("HC-PT")
      const candidatePatient: Patient = {
        patient_id: patientId,
        user_id: userId,
        mrn: candidateMrn,
        full_name: input.fullName,
        ic_masked: icMasked,
        date_of_birth: dob,
        age,
        gender: input.gender,
        blood_type: input.bloodType,
        primary_branch_id: resolvedBranchId,
        allergies,
        pdpa_consent_at: now,
        pdpa_consent_version: pdpaVersion,
        consent_triage_ai: input.consentTriageAi,
        consent_sms_reminders: input.consentSmsReminders,
      }

      const { error: ptErr } = await sb.from("patients").insert(candidatePatient)
      if (!ptErr) {
        createdPatient = candidatePatient
        break
      }
      lastPtError = ptErr.message
      if (ptErr.code !== "23505") break
    }

    if (!createdPatient) {
      // Compensating cleanup so zero orphaned user accounts remain
      await sb.from("users").delete().eq("user_id", userId)
      return NextResponse.json(
        {
          ok: false,
          error: `Could not create patient profile: ${lastPtError || "unknown error"}`,
        },
        { status: 500 }
      )
    }

    await insertAuditLog(sb, {
      actor_user_id: userId,
      actor_name: input.fullName,
      actor_role: "PATIENT",
      branch_id: resolvedBranchId,
      action: "UPDATE_PDPA_CONSENT",
      target_entity: "PATIENTS",
      target_id: patientId,
      details: `Registered new patient account ${createdPatient.mrn} with explicit PDPA 2010 consent (${pdpaVersion}; Pre-Triage: ${input.consentTriageAi ? "Opt-In" : "Declined"}, Reminders: ${input.consentSmsReminders ? "Opt-In" : "Declined"}).`,
    })

    const { rawToken, session } = await createServerSession(sb, newUserRow, req)
    let scopedState = null
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        scopedState = await fetchScopedHealthPulseState(sb, session)
        break
      } catch (hydrationErr) {
        console.error(
          `[auth/register] State hydration attempt ${attempt + 1} failed:`,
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
        patient: createdPatient,
        state: scopedState,
        accounts,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    )
    attachVaultCookies(res, rawToken, allTokens, req)
    return res
  } catch (err) {
    console.error("[auth/register]", err)
    return NextResponse.json(
      { ok: false, error: "Registration request failed." },
      { status: 500 }
    )
  }
}
