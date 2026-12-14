import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const PatchTriageSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("import"),
    triageId: z.string().trim().min(1).max(64),
  }),
  z.object({
    action: z.literal("clear-emergency"),
  }),
])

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

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = PatchTriageSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid triage update request." },
        { status: 400 }
      )
    }

    if (parsed.data.action === "import") {
      if (session.role !== "DOCTOR") {
        return NextResponse.json(
          {
            ok: false,
            error: "Doctor role required to import pre-triage to EMR.",
          },
          { status: 403 }
        )
      }
      const { data: updated, error } = await sb
        .from("triage_assessments")
        .update({ imported_to_emr: true })
        .eq("triage_id", parsed.data.triageId)
        .select("triage_id")
        .maybeSingle()

      if (error) {
        return NextResponse.json(
          { ok: false, error: error.message },
          { status: 500 }
        )
      }
      if (!updated) {
        return NextResponse.json(
          { ok: false, error: "Triage assessment not found." },
          { status: 404 }
        )
      }
      return NextResponse.json({ ok: true })
    }

    if (session.role !== "PATIENT" || !session.patientId) {
      return NextResponse.json(
        { ok: false, error: "Patient role required to dismiss emergency alert." },
        { status: 403 }
      )
    }

    // Non-destructive dismissal preserves immutable clinical history & audit_logs target links
    const dismissedAt = new Date().toISOString()
    const { error } = await sb
      .from("triage_assessments")
      .update({ emergency_dismissed_at: dismissedAt })
      .eq("patient_id", session.patientId)
      .eq("red_flag_triggered", true)
      .is("emergency_dismissed_at", null)

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }
    return NextResponse.json({ ok: true, dismissedAt })
  } catch (err) {
    console.error("[healthpulse/triage/PATCH]", err)
    return NextResponse.json(
      { ok: false, error: "Triage update failed." },
      { status: 500 }
    )
  }
}
