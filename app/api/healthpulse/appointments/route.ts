import { NextResponse } from "next/server"
import { z } from "zod"

import { isDateNotInPastMY, parseJsonBody } from "@/lib/api/http"
import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { formatRM, generateClinicalId } from "@/lib/format"
import { fetchClinicSettings, insertAuditLog } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const BookApptSchema = z.object({
  appointment: z.object({
    appointment_id: z.string().trim().min(1).max(64).optional(),
    doctor_id: z.string().trim().min(1).max(64),
    triage_id: z.string().trim().max(64).nullable().default(null),
    mode: z.enum(["TELEMEDICINE", "IN_CLINIC"]),
    scheduled_date: z
      .string()
      .trim()
      .refine(
        (v) => isDateNotInPastMY(v),
        "Choose a valid appointment date starting today (Asia/Kuala_Lumpur)."
      ),
    scheduled_time: z.string().trim().min(1).max(32),
    reason: z.string().trim().min(2).max(400),
  }),
})

const PatchApptSchema = z.object({
  appointmentId: z.string().trim().min(1).max(64),
  status: z.enum(["CANCELLED", "IN_PROGRESS"]).default("CANCELLED"),
})

const RescheduleApptSchema = z.object({
  oldAppointmentId: z.string().trim().min(1).max(64),
  appointment: z.object({
    doctor_id: z.string().trim().min(1).max(64),
    triage_id: z.string().trim().max(64).nullable().default(null),
    mode: z.enum(["TELEMEDICINE", "IN_CLINIC"]),
    scheduled_date: z
      .string()
      .trim()
      .refine(
        (v) => isDateNotInPastMY(v),
        "Choose a valid appointment date starting today (Asia/Kuala_Lumpur)."
      ),
    scheduled_time: z.string().trim().min(1).max(32),
    reason: z.string().trim().min(2).max(400),
  }),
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
      { ok: false, error: "Please sign in to book an appointment." },
      { status: 401 }
    )
  }
  if (session.role !== "PATIENT" || !session.patientId) {
    return NextResponse.json(
      { ok: false, error: "Only patients can book new appointments." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = BookApptSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues[0]?.message || "Invalid booking details.",
        },
        { status: 400 }
      )
    }

    const input = parsed.data.appointment

    // Server-side 999 Emergency Red-Flag booking guard
    const { data: activeEmergency } = await sb
      .from("triage_assessments")
      .select("triage_id")
      .eq("patient_id", session.patientId)
      .eq("red_flag_triggered", true)
      .is("emergency_dismissed_at", null)
      .limit(1)
      .maybeSingle()

    if (activeEmergency) {
      const clinicSettings = await fetchClinicSettings(sb).catch(
        () => FALLBACK_CLINIC_SETTINGS
      )
      const emergencyNumber = clinicSettings.emergency_contact.emergencyNumber
      return NextResponse.json(
        {
          ok: false,
          code: "EMERGENCY_RED_FLAG_ACTIVE",
          error: `Online booking is paused due to an active ${emergencyNumber} emergency alert. Call ${emergencyNumber} immediately or dismiss the alert after seeking care.`,
        },
        { status: 409 }
      )
    }

    // Verify optional triage_id exists AND belongs to this authenticated patient
    let verifiedTriageId: string | null = null
    if (input.triage_id) {
      const { data: trRow } = await sb
        .from("triage_assessments")
        .select("triage_id, patient_id")
        .eq("triage_id", input.triage_id)
        .maybeSingle()

      if (!trRow) {
        return NextResponse.json(
          { ok: false, error: "Referenced pre-triage record was not found." },
          { status: 404 }
        )
      }
      if (trRow.patient_id !== session.patientId) {
        return NextResponse.json(
          { ok: false, error: "Referenced pre-triage record belongs to another patient." },
          { status: 403 }
        )
      }
      verifiedTriageId = String(trRow.triage_id)
    }

    // Server-side truth: doctor's actual fee, branch, available slots, and teleconsult availability
    const { data: doctor, error: drErr } = await sb
      .from("doctors")
      .select(
        "doctor_id, full_name, branch_id, consult_fee_rm, teleconsult_enabled, available_slots"
      )
      .eq("doctor_id", input.doctor_id)
      .maybeSingle()

    if (drErr || !doctor) {
      return NextResponse.json(
        { ok: false, error: "Selected clinician was not found." },
        { status: 404 }
      )
    }

    const doctorSlots = Array.isArray(doctor.available_slots)
      ? (doctor.available_slots as string[])
      : []
    if (!doctorSlots.includes(input.scheduled_time)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Selected time slot is not on this clinician's published schedule.",
        },
        { status: 400 }
      )
    }

    if (input.mode === "TELEMEDICINE" && !doctor.teleconsult_enabled) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Telemedicine video slots are currently paused for this doctor. Please select an in-clinic visit.",
        },
        { status: 400 }
      )
    }

    const now = new Date().toISOString()
    const appointmentRow = {
      appointment_id: input.appointment_id || generateClinicalId("apt"),
      patient_id: session.patientId,
      doctor_id: String(doctor.doctor_id),
      branch_id: String(doctor.branch_id),
      triage_id: verifiedTriageId,
      mode: input.mode,
      scheduled_date: input.scheduled_date,
      scheduled_time: input.scheduled_time,
      fee_rm: Number(doctor.consult_fee_rm),
      status: "BOOKED" as const,
      reason: input.reason,
      cancelled_at: null,
      created_at: now,
    }

    const { error } = await sb.from("appointments").insert(appointmentRow)
    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          {
            ok: false,
            conflict: true,
            error: "Selected appointment slot is no longer available.",
          },
          { status: 409 }
        )
      }
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "PATIENT",
      branch_id: String(doctor.branch_id),
      action: "BOOK_APPT",
      target_entity: "APPOINTMENTS",
      target_id: appointmentRow.appointment_id,
      details: `Booked ${appointmentRow.mode} slot (${appointmentRow.scheduled_date} · ${appointmentRow.scheduled_time}, RM ${appointmentRow.fee_rm.toFixed(2)}) with ${doctor.full_name}.`,
      created_at: now,
    })

    return NextResponse.json(
      { ok: true, appointment: appointmentRow, audit },
      { status: 201 }
    )
  } catch (err) {
    console.error("[appointments/POST]", err)
    return NextResponse.json(
      { ok: false, error: "Booking failed." },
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

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = PatchApptSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid appointment update request." },
        { status: 400 }
      )
    }

    const { data: target, error: findErr } = await sb
      .from("appointments")
      .select(
        "appointment_id, patient_id, doctor_id, branch_id, scheduled_time, status"
      )
      .eq("appointment_id", parsed.data.appointmentId)
      .maybeSingle()

    if (findErr || !target) {
      return NextResponse.json(
        { ok: false, error: "Appointment not found." },
        { status: 404 }
      )
    }

    if (parsed.data.status === "IN_PROGRESS") {
      if (session.role !== "DOCTOR" || !session.doctorId) {
        return NextResponse.json(
          {
            ok: false,
            error: "Only licensed clinic doctors can start a consultation.",
          },
          { status: 403 }
        )
      }
      if (target.status === "IN_PROGRESS") {
        return NextResponse.json({ ok: true, status: "IN_PROGRESS" })
      }
      if (target.status !== "BOOKED") {
        return NextResponse.json(
          {
            ok: false,
            error: "Only booked appointments can be moved to in progress.",
          },
          { status: 409 }
        )
      }
      const { error: startErr } = await sb
        .from("appointments")
        .update({ status: "IN_PROGRESS" })
        .eq("appointment_id", target.appointment_id)
        .eq("status", "BOOKED")

      if (startErr) {
        return NextResponse.json(
          { ok: false, error: startErr.message },
          { status: 500 }
        )
      }
      return NextResponse.json({ ok: true, status: "IN_PROGRESS" })
    }

    const isOwner =
      session.role === "PATIENT" && session.patientId === target.patient_id
    const isAdmin = session.role === "ADMIN"
    if (!isOwner && !isAdmin) {
      return NextResponse.json(
        { ok: false, error: "You are not authorized to cancel this appointment." },
        { status: 403 }
      )
    }

    if (target.status === "COMPLETED") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Completed consultations cannot be cancelled because the EMR has already been signed.",
        },
        { status: 409 }
      )
    }

    if (target.status === "CANCELLED") {
      return NextResponse.json({ ok: true })
    }

    const now = new Date().toISOString()
    const clinicSettings = await fetchClinicSettings(sb).catch(
      () => FALLBACK_CLINIC_SETTINGS
    )
    const { data: cancelled, error } = await sb
      .from("appointments")
      .update({ status: "CANCELLED", cancelled_at: now })
      .eq("appointment_id", target.appointment_id)
      .in("status", ["BOOKED", "IN_PROGRESS"])
      .select("appointment_id")
      .maybeSingle()

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      )
    }
    if (!cancelled) {
      return NextResponse.json(
        { ok: false, error: "Appointment status changed and can no longer be cancelled." },
        { status: 409 }
      )
    }

    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: session.role,
      branch_id: String(target.branch_id),
      action: "CANCEL_APPT",
      target_entity: "APPOINTMENTS",
      target_id: String(target.appointment_id),
      details: `One-click transparent cancellation for ${target.scheduled_time} slot. Slot released immediately with ${formatRM(clinicSettings.billing_policy.cancelFeeRm)} penalty.`,
      created_at: now,
    })

    return NextResponse.json({ ok: true, cancelledAt: now, audit })
  } catch (err) {
    console.error("[appointments/PATCH]", err)
    return NextResponse.json(
      { ok: false, error: "Cancellation failed." },
      { status: 500 }
    )
  }
}

export async function PUT(req: Request) {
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
      { ok: false, error: "Please sign in to reschedule an appointment." },
      { status: 401 }
    )
  }
  if (session.role !== "PATIENT" || !session.patientId) {
    return NextResponse.json(
      { ok: false, error: "Only patients can reschedule their appointments." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = RescheduleApptSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message || "Invalid reschedule details.",
        },
        { status: 400 }
      )
    }

    const { oldAppointmentId, appointment: input } = parsed.data

    // 1. Server-side 999 emergency booking guard
    const { data: activeEmergency } = await sb
      .from("triage_assessments")
      .select("triage_id")
      .eq("patient_id", session.patientId)
      .eq("red_flag_triggered", true)
      .is("emergency_dismissed_at", null)
      .limit(1)
      .maybeSingle()

    if (activeEmergency) {
      const clinicSettings = await fetchClinicSettings(sb).catch(
        () => FALLBACK_CLINIC_SETTINGS
      )
      const emergencyNumber = clinicSettings.emergency_contact.emergencyNumber
      return NextResponse.json(
        {
          ok: false,
          code: "EMERGENCY_RED_FLAG_ACTIVE",
          error: `Online booking is paused due to an active ${emergencyNumber} emergency alert. Call ${emergencyNumber} immediately or dismiss the alert after seeking care.`,
        },
        { status: 409 }
      )
    }

    // 2. Verify original appointment belongs to patient and can be swapped
    const { data: oldAppt, error: oldErr } = await sb
      .from("appointments")
      .select(
        "appointment_id, patient_id, doctor_id, branch_id, triage_id, scheduled_date, scheduled_time, status"
      )
      .eq("appointment_id", oldAppointmentId)
      .maybeSingle()

    if (oldErr || !oldAppt) {
      return NextResponse.json(
        { ok: false, error: "Original appointment not found." },
        { status: 404 }
      )
    }
    if (oldAppt.patient_id !== session.patientId) {
      return NextResponse.json(
        {
          ok: false,
          error: "You are not authorized to reschedule this appointment.",
        },
        { status: 403 }
      )
    }
    if (oldAppt.status === "COMPLETED") {
      return NextResponse.json(
        {
          ok: false,
          error: "Completed consultations cannot be rescheduled.",
        },
        { status: 409 }
      )
    }

    // 3. Validate target doctor & published schedule
    const { data: doctor, error: drErr } = await sb
      .from("doctors")
      .select(
        "doctor_id, full_name, branch_id, consult_fee_rm, teleconsult_enabled, available_slots"
      )
      .eq("doctor_id", input.doctor_id)
      .maybeSingle()

    if (drErr || !doctor) {
      return NextResponse.json(
        { ok: false, error: "Selected clinician was not found." },
        { status: 404 }
      )
    }

    const doctorSlots = Array.isArray(doctor.available_slots)
      ? (doctor.available_slots as string[])
      : []
    if (!doctorSlots.includes(input.scheduled_time)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Selected time slot is not on this clinician's published schedule.",
        },
        { status: 400 }
      )
    }

    if (input.mode === "TELEMEDICINE" && !doctor.teleconsult_enabled) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Telemedicine video slots are currently paused for this doctor. Please select an in-clinic visit.",
        },
        { status: 400 }
      )
    }

    // 4. Insert the new slot FIRST (preserves old appointment untouched if 23505 conflict happens)
    const now = new Date().toISOString()
    const newAppointmentRow = {
      appointment_id: generateClinicalId("apt"),
      patient_id: session.patientId,
      doctor_id: String(doctor.doctor_id),
      branch_id: String(doctor.branch_id),
      triage_id: input.triage_id ?? (oldAppt.triage_id ? String(oldAppt.triage_id) : null),
      mode: input.mode,
      scheduled_date: input.scheduled_date,
      scheduled_time: input.scheduled_time,
      fee_rm: Number(doctor.consult_fee_rm),
      status: "BOOKED" as const,
      reason: input.reason,
      cancelled_at: null,
      created_at: now,
    }

    const { error: insertErr } = await sb
      .from("appointments")
      .insert(newAppointmentRow)

    if (insertErr) {
      if (insertErr.code === "23505") {
        return NextResponse.json(
          {
            ok: false,
            conflict: true,
            error:
              "Selected appointment slot is no longer available. Your original visit was kept.",
          },
          { status: 409 }
        )
      }
      return NextResponse.json(
        { ok: false, error: insertErr.message },
        { status: 500 }
      )
    }

    // 5. Cancel the old slot atomically; rollback new row if old cancel fails
    if (oldAppt.status !== "CANCELLED") {
      const { error: cancelErr } = await sb
        .from("appointments")
        .update({ status: "CANCELLED", cancelled_at: now })
        .eq("appointment_id", oldAppt.appointment_id)
        .in("status", ["BOOKED", "IN_PROGRESS"])

      if (cancelErr) {
        await sb
          .from("appointments")
          .delete()
          .eq("appointment_id", newAppointmentRow.appointment_id)
        return NextResponse.json(
          {
            ok: false,
            error: "Could not swap original booking. Please try again.",
          },
          { status: 500 }
        )
      }
    }

    const clinicSettings = await fetchClinicSettings(sb).catch(
      () => FALLBACK_CLINIC_SETTINGS
    )
    const audit = await insertAuditLog(sb, {
      actor_user_id: session.userId,
      actor_name: session.fullName,
      actor_role: "PATIENT",
      branch_id: String(doctor.branch_id),
      action: "BOOK_APPT",
      target_entity: "APPOINTMENTS",
      target_id: newAppointmentRow.appointment_id,
      details: `Rescheduled from ${oldAppt.scheduled_date} ${oldAppt.scheduled_time} to ${newAppointmentRow.scheduled_date} ${newAppointmentRow.scheduled_time} (${newAppointmentRow.mode}, ${formatRM(newAppointmentRow.fee_rm)}, ${formatRM(clinicSettings.billing_policy.rescheduleFeeRm)} reschedule fee) with ${doctor.full_name}.`,
      created_at: now,
    })

    return NextResponse.json({
      ok: true,
      appointment: newAppointmentRow,
      cancelledAppointmentId: oldAppt.appointment_id,
      cancelledAt: now,
      audit,
    })
  } catch (err) {
    console.error("[appointments/PUT]", err)
    return NextResponse.json(
      { ok: false, error: "Reschedule request failed." },
      { status: 500 }
    )
  }
}
