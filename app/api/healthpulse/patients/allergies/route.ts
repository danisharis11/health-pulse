import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { insertAuditLog } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"
import type { AllergyEntry } from "@/types/domain"

const AllergyItemSchema = z.object({
  allergen: z
    .string()
    .trim()
    .min(2, "Enter a medication or substance name.")
    .max(80),
  reaction: z.string().trim().min(2, "Describe the allergic reaction.").max(120),
  severity: z.enum(["MILD", "MODERATE", "SEVERE"]),
  verifiedDate: z.string().trim().max(32).optional(),
  source: z.enum(["CLINICIAN_CONFIRMED", "PATIENT_REPORTED"]).optional(),
})

const UpdateAllergiesSchema = z.object({
  allergies: z.array(AllergyItemSchema).max(10),
})

export async function PATCH(req: Request) {
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Database connection not configured." },
      { status: 503 }
    )
  }

  const session = await getServerSession(sb)
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    )
  }
  if (session.role !== "PATIENT" || !session.patientId) {
    return NextResponse.json(
      { ok: false, error: "Only patients can update their allergy profile." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = UpdateAllergiesSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message || "Invalid allergy details.",
        },
        { status: 400 }
      )
    }

    const { data: existingRow } = await sb
      .from("patients")
      .select("allergies")
      .eq("patient_id", session.patientId)
      .maybeSingle()

    const existingByKey = new Map<string, AllergyEntry>()
    if (Array.isArray(existingRow?.allergies)) {
      for (const prev of existingRow.allergies as AllergyEntry[]) {
        if (prev?.allergen) {
          existingByKey.set(prev.allergen.toLowerCase(), prev)
        }
      }
    }

    const todayIso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuala_Lumpur",
    }).format(new Date())

    const seen = new Set<string>()
    const deduped: AllergyEntry[] = []
    for (const item of parsed.data.allergies) {
      const key = item.allergen.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const prev = existingByKey.get(key)
      deduped.push({
        allergen: item.allergen,
        reaction: item.reaction,
        severity: item.severity,
        verifiedDate: prev?.verifiedDate ?? todayIso,
        source:
          prev &&
          prev.reaction === item.reaction &&
          prev.severity === item.severity
            ? prev.source
            : "PATIENT_REPORTED",
      })
    }

    const { error } = await sb
      .from("patients")
      .update({ allergies: deduped })
      .eq("patient_id", session.patientId)

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }

    const now = new Date().toISOString()
    const summary =
      deduped.length > 0
        ? deduped.map((a) => `${a.allergen} (${a.severity})`).join(", ")
        : "No known drug allergies"

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "PATIENT",
      branch_id: session.branchId,
      action: "UPDATE_EMR",
      target_entity: "PATIENTS",
      target_id: session.patientId,
      details: `Patient updated recorded drug allergies: ${summary}.`,
      created_at: now,
    })

    return NextResponse.json({ ok: true, allergies: deduped, audit })
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Unable to update allergies.",
      },
      { status: 500 }
    )
  }
}
