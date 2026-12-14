import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { insertAuditLog } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const ConsentSchema = z.object({
  consentTriageAi: z.boolean(),
  consentSmsReminders: z.boolean(),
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
      { ok: false, error: "Only patients can update their PDPA preferences." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = ConsentSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid PDPA consent request." },
        { status: 400 }
      )
    }

    const now = new Date().toISOString()
    const { consentTriageAi, consentSmsReminders } = parsed.data

    const { error } = await sb
      .from("patients")
      .update({
        consent_triage_ai: consentTriageAi,
        consent_sms_reminders: consentSmsReminders,
        pdpa_consent_at: now,
      })
      .eq("patient_id", session.patientId)

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "PATIENT",
      branch_id: session.branchId,
      action: "UPDATE_PDPA_CONSENT",
      target_entity: "PATIENTS",
      target_id: session.patientId,
      details: `PDPA 2010 consent updated (Pre-Triage: ${consentTriageAi ? "Opt-In" : "Declined"}, Reminders: ${consentSmsReminders ? "Opt-In" : "Declined"}).`,
      created_at: now,
    })

    return NextResponse.json({ ok: true, pdpaConsentAt: now, audit })
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Consent save failed",
      },
      { status: 500 }
    )
  }
}
