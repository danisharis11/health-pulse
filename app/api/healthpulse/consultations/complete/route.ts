import { NextResponse } from "next/server"
import { z } from "zod"

import { generateReferenceCode, parseJsonBody } from "@/lib/api/http"
import { generateClinicalId } from "@/lib/format"
import { insertAuditLog } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"

const CompleteConsultationSchema = z.object({
  appointmentId: z.string().trim().min(1).max(64),
  icd10Code: z.string().trim().min(2).max(16),
  diagnosisTitle: z.string().trim().min(2).max(160),
  summaryForPatient: z.string().trim().min(5).max(800),
  clinicalNotes: z.string().trim().min(5).max(3000),
  vitals: z.object({
    bloodPressure: z.string().trim().min(3).max(32).optional(),
    heartRateBpm: z.number().min(30).max(240).optional(),
    temperatureC: z.number().min(33).max(43).optional(),
    spo2Percent: z.number().min(50).max(100).optional(),
    recordedAt: z.string(),
  }),
  items: z
    .array(
      z.object({
        medicationName: z.string().trim().min(2).max(160),
        genericClass: z.string().trim().min(2).max(120),
        dosage: z.string().trim().min(1).max(64),
        frequency: z.string().trim().min(1).max(80),
        durationDays: z.number().int().min(1).max(365),
        quantity: z.number().int().min(1).max(1000),
        instructions: z.string().trim().min(2).max(300),
      })
    )
    .max(15),
  allergyOverrideReason: z.string().trim().max(500).nullable().default(null),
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
  if (session.role !== "DOCTOR" || !session.doctorId) {
    return NextResponse.json(
      { ok: false, error: "Only licensed clinic doctors can sign EMR records." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  let lockedAppointmentId: string | null = null
  let previousAppointmentStatus: string = "BOOKED"
  let insertedConsultationId: string | null = null
  let insertedRecordId: string | null = null
  let insertedRxId: string | null = null

  const rollbackPartialWrites = async () => {
    if (insertedRxId) {
      await sb.from("prescription_items").delete().eq("prescription_id", insertedRxId)
      await sb.from("prescriptions").delete().eq("prescription_id", insertedRxId)
    }
    if (insertedRecordId) {
      await sb.from("medical_records").delete().eq("record_id", insertedRecordId)
    }
    if (insertedConsultationId) {
      await sb
        .from("consultations")
        .delete()
        .eq("consultation_id", insertedConsultationId)
    }
    if (lockedAppointmentId) {
      await sb
        .from("appointments")
        .update({ status: previousAppointmentStatus })
        .eq("appointment_id", lockedAppointmentId)
    }
  }

  try {
    const parsed = CompleteConsultationSchema.safeParse(bodyRes.data)
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message || "Invalid consultation payload",
        },
        { status: 400 }
      )
    }

    const input = parsed.data

    // Check existing appointment first so we can distinguish 404 vs 409 cleanly
    const { data: existingAppt, error: lookupErr } = await sb
      .from("appointments")
      .select("appointment_id, patient_id, branch_id, status")
      .eq("appointment_id", input.appointmentId)
      .maybeSingle()

    if (lookupErr) {
      return NextResponse.json(
        { ok: false, error: lookupErr.message },
        { status: 500 }
      )
    }
    if (!existingAppt) {
      return NextResponse.json(
        { ok: false, error: "Appointment not found." },
        { status: 404 }
      )
    }
    if (existingAppt.status === "COMPLETED") {
      return NextResponse.json(
        { ok: false, error: "This consultation has already been signed and locked." },
        { status: 409 }
      )
    }
    if (existingAppt.status === "CANCELLED") {
      return NextResponse.json(
        { ok: false, error: "Cancelled appointments cannot be signed." },
        { status: 409 }
      )
    }

    previousAppointmentStatus = String(existingAppt.status)

    // Atomic conditional lock prevents two parallel sign requests from both succeeding
    const { data: lockedAppt, error: lockErr } = await sb
      .from("appointments")
      .update({ status: "COMPLETED" })
      .eq("appointment_id", input.appointmentId)
      .in("status", ["BOOKED", "IN_PROGRESS"])
      .select("appointment_id, patient_id, branch_id")
      .maybeSingle()

    if (lockErr) {
      return NextResponse.json(
        { ok: false, error: lockErr.message },
        { status: 500 }
      )
    }
    if (!lockedAppt) {
      return NextResponse.json(
        { ok: false, error: "This consultation was already signed by another request." },
        { status: 409 }
      )
    }
    lockedAppointmentId = String(lockedAppt.appointment_id)

    const { data: patient } = await sb
      .from("patients")
      .select("patient_id, full_name, mrn")
      .eq("patient_id", lockedAppt.patient_id)
      .maybeSingle()

    const now = new Date().toISOString()
    const consultationId = generateClinicalId("con")
    const recordId = generateClinicalId("rec")
    const branchId = String(lockedAppt.branch_id)
    const patientId = String(lockedAppt.patient_id)

    const consultation = {
      consultation_id: consultationId,
      appointment_id: input.appointmentId,
      doctor_id: session.doctorId,
      patient_id: patientId,
      webrtc_room_id: `hp-room-${consultationId}`,
      started_at: now,
      ended_at: now,
      vitals: input.vitals,
      icd10_code: input.icd10Code,
      diagnosis_summary: input.diagnosisTitle,
      clinical_notes: input.clinicalNotes,
    }

    const { error: conErr } = await sb.from("consultations").insert(consultation)
    if (conErr) {
      await rollbackPartialWrites()
      return NextResponse.json(
        { ok: false, error: conErr.message },
        { status: 500 }
      )
    }
    insertedConsultationId = consultationId

    const record = {
      record_id: recordId,
      patient_id: patientId,
      consultation_id: consultationId,
      author_doctor_id: session.doctorId,
      author_doctor_name: session.fullName,
      branch_id: branchId,
      record_type: "DIAGNOSIS" as const,
      icd10_code: input.icd10Code,
      diagnosis_title: input.diagnosisTitle,
      summary_for_patient: input.summaryForPatient,
      clinical_notes: input.clinicalNotes,
      vitals: input.vitals,
      created_at: now,
    }

    const { error: recErr } = await sb.from("medical_records").insert(record)
    if (recErr) {
      await rollbackPartialWrites()
      return NextResponse.json(
        { ok: false, error: recErr.message },
        { status: 500 }
      )
    }
    insertedRecordId = recordId

    let prescriptionWithItems = null
    if (input.items.length > 0) {
      const rxId = generateClinicalId("rx")
      const rxYear = new Date().getFullYear()
      let savedRxRow: {
        prescription_id: string
        consultation_id: string
        doctor_id: string
        doctor_name: string
        patient_id: string
        patient_name: string
        patient_mrn: string
        pharmacist_id: null
        branch_id: string
        rx_code: string
        status: "PENDING"
        allergy_checked: boolean
        allergy_override_reason: string | null
        issued_at: string
        dispensed_at: null
      } | null = null
      let lastRxErr: string | null = null

      for (let attempt = 0; attempt < 5; attempt++) {
        const candidateRow = {
          prescription_id: rxId,
          consultation_id: consultationId,
          doctor_id: session.doctorId,
          doctor_name: session.fullName,
          patient_id: patientId,
          patient_name: String(patient?.full_name || "Patient"),
          patient_mrn: String(patient?.mrn || "HC-PT-0000"),
          pharmacist_id: null,
          branch_id: branchId,
          rx_code: generateReferenceCode(`RX-${rxYear}`),
          status: "PENDING" as const,
          allergy_checked: true,
          allergy_override_reason: input.allergyOverrideReason,
          issued_at: now,
          dispensed_at: null,
        }
        const { error: rxErr } = await sb
          .from("prescriptions")
          .insert(candidateRow)
        if (!rxErr) {
          savedRxRow = candidateRow
          insertedRxId = rxId
          break
        }
        lastRxErr = rxErr.message
        if (rxErr.code !== "23505") break
      }

      if (!savedRxRow) {
        await rollbackPartialWrites()
        return NextResponse.json(
          { ok: false, error: lastRxErr || "Could not create e-prescription." },
          { status: 500 }
        )
      }

      const rxItems = input.items.map((item, idx) => ({
        item_id: `${rxId}-i${idx + 1}`,
        prescription_id: rxId,
        medication_name: item.medicationName,
        generic_class: item.genericClass,
        dosage: item.dosage,
        frequency: item.frequency,
        duration_days: item.durationDays,
        quantity: item.quantity,
        instructions: item.instructions,
      }))

      const { error: itemErr } = await sb
        .from("prescription_items")
        .insert(rxItems)
      if (itemErr) {
        await rollbackPartialWrites()
        return NextResponse.json(
          { ok: false, error: itemErr.message },
          { status: 500 }
        )
      }

      prescriptionWithItems = { ...savedRxRow, items: rxItems }
    }

    const audits = []
    audits.push(
      await insertAuditLog(sb, {
        actor_user_id: session.userId,
        actor_name: session.fullName,
        actor_role: "DOCTOR",
        branch_id: branchId,
        action: "UPDATE_EMR",
        target_entity: "MEDICAL_RECORDS",
        target_id: recordId,
        details: `Logged ICD-10 ${input.icd10Code} (${input.diagnosisTitle}) for ${patient?.mrn || patientId}.`,
        created_at: now,
      })
    )

    if (prescriptionWithItems) {
      const overrideSuffix = input.allergyOverrideReason
        ? ` [ALLERGY OVERRIDE: ${input.allergyOverrideReason}]`
        : ""
      audits.unshift(
        await insertAuditLog(sb, {
          actor_user_id: session.userId,
          actor_name: session.fullName,
          actor_role: "DOCTOR",
          branch_id: branchId,
          action: "CREATE_RX",
          target_entity: "PRESCRIPTIONS",
          target_id: prescriptionWithItems.prescription_id,
          details: `Dispatched ${prescriptionWithItems.rx_code} (${prescriptionWithItems.items.length} items) to live Pharmacy Queue.${overrideSuffix}`,
          created_at: now,
        })
      )
    }

    return NextResponse.json(
      {
        ok: true,
        consultation,
        record,
        prescription: prescriptionWithItems,
        audits,
      },
      { status: 201 }
    )
  } catch (err) {
    await rollbackPartialWrites()
    console.error("[consultations/complete]", err)
    return NextResponse.json(
      { ok: false, error: "Failed to complete consultation." },
      { status: 500 }
    )
  }
}
