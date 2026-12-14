import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { generateClinicalId } from "@/lib/format"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const SendMessageSchema = z.object({
  patientId: z.string().trim().min(1).max(64),
  doctorId: z.string().trim().min(1).max(64),
  body: z.string().trim().min(1).max(2000),
})

const MarkReadSchema = z.object({
  patientId: z.string().trim().min(1).max(64),
  doctorId: z.string().trim().min(1).max(64),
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
  if (session.role !== "PATIENT" && session.role !== "DOCTOR") {
    return NextResponse.json(
      { ok: false, error: "Only patients and doctors can message in care threads." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = SendMessageSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid message payload." },
        { status: 400 }
      )
    }

    if (
      session.role === "PATIENT" &&
      session.patientId !== parsed.data.patientId
    ) {
      return NextResponse.json(
        { ok: false, error: "You can only send messages from your own thread." },
        { status: 403 }
      )
    }
    if (
      session.role === "DOCTOR" &&
      session.doctorId !== parsed.data.doctorId
    ) {
      return NextResponse.json(
        { ok: false, error: "You can only send messages as your signed-in clinician profile." },
        { status: 403 }
      )
    }

    const patientId =
      session.role === "PATIENT" && session.patientId
        ? session.patientId
        : parsed.data.patientId
    const doctorId =
      session.role === "DOCTOR" && session.doctorId
        ? session.doctorId
        : parsed.data.doctorId

    // Verify both endpoints of the care thread exist before insert (404 instead of FK 500)
    const [ptCheck, drCheck, latestConsult] = await Promise.all([
      sb
        .from("patients")
        .select("patient_id")
        .eq("patient_id", patientId)
        .maybeSingle(),
      sb
        .from("doctors")
        .select("doctor_id")
        .eq("doctor_id", doctorId)
        .maybeSingle(),
      sb
        .from("consultations")
        .select("consultation_id")
        .eq("patient_id", patientId)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    if (!ptCheck.data) {
      return NextResponse.json(
        { ok: false, error: "Patient recipient not found." },
        { status: 404 }
      )
    }
    if (!drCheck.data) {
      return NextResponse.json(
        { ok: false, error: "Clinician recipient not found." },
        { status: 404 }
      )
    }

    const msgRow = {
      message_id: generateClinicalId("msg"),
      consultation_id:
        (latestConsult.data?.consultation_id as string | undefined) ?? null,
      patient_id: patientId,
      doctor_id: doctorId,
      sender_user_id: session.userId,
      sender_name: session.fullName,
      sender_role: session.role,
      body: parsed.data.body,
      is_read: false,
      sent_at: new Date().toISOString(),
    }

    const { error } = await sb.from("messages").insert(msgRow)
    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }
    return NextResponse.json({ ok: true, message: msgRow }, { status: 201 })
  } catch (err) {
    console.error("[messages/POST]", err)
    return NextResponse.json(
      { ok: false, error: "Message send failed." },
      { status: 500 }
    )
  }
}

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
  if (session.role !== "PATIENT" && session.role !== "DOCTOR") {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 })
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = MarkReadSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid mark-read request." },
        { status: 400 }
      )
    }

    if (
      session.role === "PATIENT" &&
      session.patientId !== parsed.data.patientId
    ) {
      return NextResponse.json(
        { ok: false, error: "Cannot mark another patient's thread as read." },
        { status: 403 }
      )
    }
    if (
      session.role === "DOCTOR" &&
      session.doctorId !== parsed.data.doctorId
    ) {
      return NextResponse.json(
        { ok: false, error: "Cannot mark another clinician's thread as read." },
        { status: 403 }
      )
    }

    const patientId =
      session.role === "PATIENT" && session.patientId
        ? session.patientId
        : parsed.data.patientId
    const doctorId =
      session.role === "DOCTOR" && session.doctorId
        ? session.doctorId
        : parsed.data.doctorId

    const senderRoleToMark = session.role === "PATIENT" ? "DOCTOR" : "PATIENT"
    const { error } = await sb
      .from("messages")
      .update({ is_read: true })
      .eq("patient_id", patientId)
      .eq("doctor_id", doctorId)
      .eq("sender_role", senderRoleToMark)
      .eq("is_read", false)

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[messages/PATCH]", err)
    return NextResponse.json(
      { ok: false, error: "Mark read failed." },
      { status: 500 }
    )
  }
}
