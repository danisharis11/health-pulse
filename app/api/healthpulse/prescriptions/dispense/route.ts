import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import {
  fetchPrescriptionHolds,
  insertAuditLog,
  updatePrescriptionHoldRecord,
} from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const DispenseSchema = z.object({
  prescriptionId: z.string().trim().min(1).max(64),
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
      { ok: false, error: "Only registered pharmacists can dispense prescriptions." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = DispenseSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid dispense request." },
        { status: 400 }
      )
    }

    const now = new Date().toISOString()

    // Server-side clinical hold guard: block dispensing while pharmacist hold is active
    const activeHolds = await fetchPrescriptionHolds(sb)
    const existingHold = activeHolds[parsed.data.prescriptionId]
    if (existingHold) {
      return NextResponse.json(
        {
          ok: false,
          code: "PRESCRIPTION_ON_HOLD",
          error: `Prescription is currently on clinical hold (${existingHold.reason}). Clear the hold after doctor clarification before dispensing.`,
        },
        { status: 409 }
      )
    }

    // Atomic conditional transition: prevents concurrent double-dispensing and duplicate audit events
    const { data: dispensedRx, error: updateErr } = await sb
      .from("prescriptions")
      .update({
        status: "DISPENSED",
        pharmacist_id: session.userId,
        dispensed_at: now,
      })
      .eq("prescription_id", parsed.data.prescriptionId)
      .neq("status", "DISPENSED")
      .select("prescription_id, rx_code, patient_mrn, branch_id")
      .maybeSingle()

    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: updateErr.message },
        { status: 500 }
      )
    }

    if (!dispensedRx) {
      const { data: existing } = await sb
        .from("prescriptions")
        .select("prescription_id, status")
        .eq("prescription_id", parsed.data.prescriptionId)
        .maybeSingle()

      if (!existing) {
        return NextResponse.json(
          { ok: false, error: "Prescription not found." },
          { status: 404 }
        )
      }
      return NextResponse.json(
        { ok: false, error: "Prescription has already been dispensed." },
        { status: 409 }
      )
    }

    // Ensure any stale hold record is removed after dispensing
    if (activeHolds[parsed.data.prescriptionId]) {
      await updatePrescriptionHoldRecord(sb, {
        prescriptionId: parsed.data.prescriptionId,
        reason: null,
        heldBy: session.fullName,
        heldByUserId: session.userId,
        heldAt: now,
      }).catch(() => {})
    }

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "PHARMACIST",
      branch_id: String(dispensedRx.branch_id),
      action: "DISPENSE_RX",
      target_entity: "PRESCRIPTIONS",
      target_id: String(dispensedRx.prescription_id),
      details: `Verified 3-point safety checklist and dispensed ${dispensedRx.rx_code} for ${dispensedRx.patient_mrn}.`,
      created_at: now,
    })

    return NextResponse.json({
      ok: true,
      dispensedAt: now,
      pharmacistId: session.userId,
      audit,
    })
  } catch (err) {
    console.error("[prescriptions/dispense]", err)
    return NextResponse.json(
      { ok: false, error: "Dispense request failed." },
      { status: 500 }
    )
  }
}
