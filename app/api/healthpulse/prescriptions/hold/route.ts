import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import {
  fetchPrescriptionHolds,
  insertAuditLog,
  savePrescriptionHolds,
} from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const HoldSchema = z.object({
  prescriptionId: z.string().trim().min(1).max(64),
  reason: z.string().trim().min(5).max(400).nullable(),
})

export async function POST(req: Request) {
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
  if (session.role !== "PHARMACIST") {
    return NextResponse.json(
      {
        ok: false,
        error: "Only registered pharmacists can place or clear clinical holds.",
      },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = HoldSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ||
            "Provide a clear clinical clarification note (minimum 5 characters).",
        },
        { status: 400 }
      )
    }

    const { prescriptionId, reason } = parsed.data

    const { data: existing, error: findErr } = await sb
      .from("prescriptions")
      .select("prescription_id, rx_code, status, branch_id, patient_mrn")
      .eq("prescription_id", prescriptionId)
      .maybeSingle()

    if (findErr || !existing) {
      return NextResponse.json(
        { ok: false, error: "Prescription not found." },
        { status: 404 }
      )
    }

    if (existing.status === "DISPENSED") {
      return NextResponse.json(
        {
          ok: false,
          error: "Dispensed prescriptions cannot be placed on clinical hold.",
        },
        { status: 409 }
      )
    }

    const holds = await fetchPrescriptionHolds(sb)
    const nextHolds = { ...holds }
    const now = new Date().toISOString()

    if (reason === null) {
      delete nextHolds[prescriptionId]
    } else {
      nextHolds[prescriptionId] = {
        reason,
        heldAt: now,
        heldBy: session.fullName,
        heldByUserId: session.userId,
      }
    }

    await savePrescriptionHolds(sb, nextHolds)

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "PHARMACIST",
      branch_id: existing.branch_id || session.branchId,
      action: "DISPENSE_RX",
      target_entity: "PRESCRIPTIONS",
      target_id: prescriptionId,
      details:
        reason === null
          ? `Clinical hold cleared on ${existing.rx_code} (${existing.patient_mrn}); returned to dispensing verification queue.`
          : `Clinical hold placed on ${existing.rx_code} (${existing.patient_mrn}) awaiting prescriber clarification: ${reason}`,
      created_at: now,
    })

    return NextResponse.json({
      ok: true,
      heldPrescriptions: nextHolds,
      audit,
    })
  } catch (err) {
    console.error("[prescriptions/hold]", err)
    return NextResponse.json(
      { ok: false, error: "Could not update clinical hold state." },
      { status: 500 }
    )
  }
}
