import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { insertAuditLog } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const ToggleScheduleSchema = z.object({
  doctorId: z.string().min(1),
  teleconsultEnabled: z.boolean(),
})

const AdminPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("export-log"),
    branchLabel: z.string().trim().min(2).max(120),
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
  if (session.role !== "ADMIN") {
    return NextResponse.json(
      { ok: false, error: "Clinic Admin role required." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = ToggleScheduleSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid schedule toggle request." },
        { status: 400 }
      )
    }

    const { doctorId, teleconsultEnabled } = parsed.data
    const { data: dr } = await sb
      .from("doctors")
      .select("doctor_id, full_name, branch_id")
      .eq("doctor_id", doctorId)
      .maybeSingle()

    if (!dr) {
      return NextResponse.json(
        { ok: false, error: "Doctor not found." },
        { status: 404 }
      )
    }

    const { error } = await sb
      .from("doctors")
      .update({ teleconsult_enabled: teleconsultEnabled })
      .eq("doctor_id", doctorId)

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "ADMIN",
      branch_id: String(dr.branch_id),
      action: "TOGGLE_SCHEDULE",
      target_entity: "DOCTORS",
      target_id: doctorId,
      details: `Set telemedicine availability for ${dr.full_name} to ${teleconsultEnabled ? "ENABLED" : "PAUSED"}.`,
    })

    return NextResponse.json({ ok: true, audit })
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Schedule toggle failed",
      },
      { status: 500 }
    )
  }
}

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
  if (session.role !== "ADMIN") {
    return NextResponse.json(
      { ok: false, error: "Clinic Admin role required." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = AdminPostSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid admin action." },
        { status: 400 }
      )
    }

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "ADMIN",
      branch_id: session.branchId,
      action: "EXPORT_REPORT",
      target_entity: "ANALYTICS",
      target_id: "csv-export",
      details: `Exported automated monthly clinic CSV report (${parsed.data.branchLabel}).`,
    })
    return NextResponse.json({ ok: true, audit }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Admin action failed",
      },
      { status: 500 }
    )
  }
}
