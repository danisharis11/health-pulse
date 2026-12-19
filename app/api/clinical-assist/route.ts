import { NextRequest, NextResponse } from "next/server"

import { parseJsonBody } from "@/lib/api/http"
import { ageToBand, FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { roundPercentagesTo100 } from "@/lib/format"
import { DEFAULT_GROQ_MODEL } from "@/lib/groq/client"
import {
  clinicalAssistApiInputSchema,
  clinicalAssistRequestSchema,
  type ClinicalAssistRequest,
} from "@/lib/groq/clinical-assist-schemas"
import { executeClinicalAssist } from "@/lib/groq/clinical-assist-service"
import { fetchClinicSettings, insertAuditLog } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"
import type { AllergyEntry, AuditLog, VitalsSnapshot } from "@/types/domain"

export const dynamic = "force-dynamic"
export const maxDuration = 30

function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-MY", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    })
  } catch {
    return iso.slice(0, 10)
  }
}

export async function POST(request: NextRequest) {
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { error: "Database connection not configured." },
      { status: 503 }
    )
  }

  const session = await getServerSession(sb)
  if (!session) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    )
  }

  const bodyRes = await parseJsonBody(request)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const rawBody: unknown = bodyRes.data
    const parsedInput = clinicalAssistApiInputSchema.safeParse(rawBody)

    if (!parsedInput.success) {
      return NextResponse.json(
        {
          error: "Invalid clinical assist request payload.",
          details: parsedInput.error.flatten().fieldErrors,
        },
        { status: 400 }
      )
    }

    const input = parsedInput.data

    // Enforce strict server-side RBAC per clinical assist action
    if (
      input.action === "patient-record-explainer" &&
      session.role !== "PATIENT"
    ) {
      return NextResponse.json(
        { error: "Patient role required to explain personal health records." },
        { status: 403 }
      )
    }
    if (
      (input.action === "doctor-visit-summary" ||
        input.action === "doctor-emr-digest" ||
        input.action === "doctor-ambient-soap") &&
      session.role !== "DOCTOR"
    ) {
      return NextResponse.json(
        { error: "Doctor role required for clinical EMR assistance." },
        { status: 403 }
      )
    }
    if (
      (input.action === "pharmacy-counseling" ||
        input.action === "pharmacy-interaction-check") &&
      session.role !== "PHARMACIST"
    ) {
      return NextResponse.json(
        { error: "Pharmacist role required for dispensing safety tools." },
        { status: 403 }
      )
    }
    if (
      (input.action === "admin-executive-brief" ||
        input.action === "admin-anomaly-scan") &&
      session.role !== "ADMIN"
    ) {
      return NextResponse.json(
        { error: "Clinic Admin role required for operations analytics." },
        { status: 403 }
      )
    }

    let resolvedRequest: ClinicalAssistRequest | null = null
    let resolvedFromDb = false
    let pendingEmrAudit: {
      patientId: string
      patientMrn: string
      recordCount: number
    } | null = null

    if (input.action === "doctor-visit-summary") {
      resolvedRequest = input
    } else if (input.action === "doctor-emr-digest" && input.patientId) {
      const [ptRes, recRes, branchRes] = await Promise.all([
        sb
          .from("patients")
          .select("patient_id, mrn, age, allergies, primary_branch_id")
          .eq("patient_id", input.patientId)
          .maybeSingle(),
        sb
          .from("medical_records")
          .select(
            "record_id, branch_id, created_at, icd10_code, diagnosis_title, vitals, clinical_notes"
          )
          .eq("patient_id", input.patientId)
          .order("created_at", { ascending: false })
          .limit(15),
        sb.from("branches").select("branch_id, code"),
      ])

      if (ptRes.error || recRes.error || branchRes.error) {
        return NextResponse.json(
          { error: "Unable to read patient EMR records from Supabase." },
          { status: 500 }
        )
      }
      if (!ptRes.data) {
        return NextResponse.json(
          { error: "Patient record not found." },
          { status: 404 }
        )
      }

      const branchCodeById = new Map<string, string>()
      for (const b of branchRes.data ?? []) {
        branchCodeById.set(String(b.branch_id), String(b.code))
      }

      const allergies = (
        Array.isArray(ptRes.data.allergies)
          ? (ptRes.data.allergies as AllergyEntry[])
          : []
      ).map((a) => ({
        allergen: a.allergen,
        severity: a.severity,
      }))

      const dbRecords = (recRes.data ?? []).map((r) => {
        const vitals = r.vitals as VitalsSnapshot | null
        return {
          branchCode: branchCodeById.get(String(r.branch_id)) ?? "BP",
          dateLabel: formatDateShort(String(r.created_at)),
          icd10Code: String(r.icd10_code),
          diagnosisTitle: String(r.diagnosis_title),
          bloodPressure: vitals?.bloodPressure || undefined,
          clinicalNotes: String(r.clinical_notes),
        }
      })

      if (dbRecords.length === 0) {
        return NextResponse.json(
          { error: "No cross-branch medical records found for this patient yet." },
          { status: 404 }
        )
      }

      resolvedRequest = {
        action: "doctor-emr-digest",
        ageBand: ageToBand(Number(ptRes.data.age)),
        allergies,
        records: dbRecords,
      }
      resolvedFromDb = true
      pendingEmrAudit = {
        patientId: String(ptRes.data.patient_id),
        patientMrn: String(ptRes.data.mrn),
        recordCount: dbRecords.length,
      }
    } else if (input.action === "pharmacy-counseling" && input.prescriptionId) {
      const [rxRes, itemsRes] = await Promise.all([
        sb
          .from("prescriptions")
          .select("prescription_id, patient_id")
          .eq("prescription_id", input.prescriptionId)
          .maybeSingle(),
        sb
          .from("prescription_items")
          .select(
            "medication_name, generic_class, dosage, frequency, duration_days, instructions"
          )
          .eq("prescription_id", input.prescriptionId)
          .order("item_id", { ascending: true }),
      ])

      if (rxRes.error || itemsRes.error) {
        return NextResponse.json(
          { error: "Unable to read prescription items from Supabase." },
          { status: 500 }
        )
      }

      if (!rxRes.data || (itemsRes.data ?? []).length === 0) {
        return NextResponse.json(
          { error: "Prescription or medication items not found." },
          { status: 404 }
        )
      }

      const { data: ptData } = await sb
        .from("patients")
        .select("allergies")
        .eq("patient_id", rxRes.data.patient_id)
        .maybeSingle()

      const allergies = Array.isArray(ptData?.allergies)
        ? (ptData.allergies as AllergyEntry[])
        : []

      resolvedRequest = {
        action: "pharmacy-counseling",
        items: (itemsRes.data ?? []).map((item) => ({
          medicationName: String(item.medication_name),
          genericClass: String(item.generic_class),
          dosage: String(item.dosage),
          frequency: String(item.frequency),
          durationDays: Number(item.duration_days),
          instructions: String(item.instructions),
        })),
        allergyClasses: allergies.map((a) => a.allergen),
      }
      resolvedFromDb = true
    } else if (input.action === "admin-executive-brief" && input.branchId) {
      const [branchesRes, apptsRes, rxRes, triageRes, patientsRes, auditsRes] =
        await Promise.all([
          sb
            .from("branches")
            .select("branch_id, code, name")
            .order("is_pilot", { ascending: false }),
          sb.from("appointments").select("branch_id, mode, status"),
          sb.from("prescriptions").select("branch_id, status"),
          sb.from("triage_assessments").select("patient_id, urgency_level"),
          sb.from("patients").select("patient_id, primary_branch_id"),
          sb.from("audit_logs").select("branch_id"),
        ])

      if (
        branchesRes.error ||
        apptsRes.error ||
        rxRes.error ||
        triageRes.error ||
        patientsRes.error ||
        auditsRes.error
      ) {
        return NextResponse.json(
          { error: "Unable to aggregate live branch KPIs from Supabase." },
          { status: 500 }
        )
      }

      const branches = (branchesRes.data ?? []) as Array<{
        branch_id: string
        code: string
        name: string
      }>
      const scopeAll = input.branchId === "ALL"
      const scopedBranches = scopeAll
        ? branches
        : branches.filter((b) => b.branch_id === input.branchId)

      if (scopedBranches.length === 0) {
        return NextResponse.json(
          { error: "Selected branch not found." },
          { status: 404 }
        )
      }

      const branchByPatient = new Map<string, string>()
      for (const p of patientsRes.data ?? []) {
        branchByPatient.set(String(p.patient_id), String(p.primary_branch_id))
      }

      const activeAppts = (apptsRes.data ?? []).filter(
        (a) =>
          a.status !== "CANCELLED" &&
          (scopeAll || a.branch_id === input.branchId)
      )
      const teleAppts = activeAppts.filter((a) => a.mode === "TELEMEDICINE")
      const teleconsultSharePct =
        activeAppts.length > 0
          ? Math.round((teleAppts.length / activeAppts.length) * 100)
          : 0

      const scopedRx = (rxRes.data ?? []).filter(
        (r) => scopeAll || r.branch_id === input.branchId
      )
      const dispensedCount = scopedRx.filter(
        (r) => r.status === "DISPENSED"
      ).length
      const pendingCount = scopedRx.filter(
        (r) => r.status === "PENDING" || r.status === "VERIFIED"
      ).length

      const scopedTriages = (triageRes.data ?? []).filter(
        (t) =>
          scopeAll ||
          branchByPatient.get(String(t.patient_id)) === input.branchId
      )
      const lowCount = scopedTriages.filter(
        (t) => t.urgency_level === "LOW"
      ).length
      const modCount = scopedTriages.filter(
        (t) => t.urgency_level === "MODERATE"
      ).length
      const highCount = scopedTriages.filter(
        (t) => t.urgency_level === "HIGH"
      ).length
      const emgCount = scopedTriages.filter(
        (t) => t.urgency_level === "EMERGENCY"
      ).length
      const [lowPct, modPct, highPct, emgPct] = roundPercentagesTo100([
        lowCount,
        modCount,
        highCount,
        emgCount,
      ])

      const scopedAudits = (auditsRes.data ?? []).filter(
        (l) => scopeAll || l.branch_id === input.branchId
      )

      const clinicSettings = await fetchClinicSettings(sb)
      const branchVolumes = scopedBranches.map((b) => ({
        code: b.code,
        name: b.name,
        dailyConsults: (apptsRes.data ?? []).filter(
          (a) => a.branch_id === b.branch_id && a.status !== "CANCELLED"
        ).length,
      }))

      resolvedRequest = {
        action: "admin-executive-brief",
        branchScopeLabel: scopeAll
          ? `All ${branches.length} ${clinicSettings.network_profile.shortName} ${clinicSettings.network_profile.regionShort} branches`
          : `${scopedBranches[0].code} — ${scopedBranches[0].name}`,
        branchVolumes,
        teleconsultSharePct,
        targetTeleconsultPct:
          input.targetTeleconsultPct ??
          clinicSettings.kpi_targets.targetTeleconsultPct,
        dispensedCount,
        pendingCount,
        triageDistribution: [
          { label: "Routine / Low", pct: lowPct },
          { label: "Moderate", pct: modPct },
          { label: "High priority", pct: highPct },
          {
            label: `Emergency ${clinicSettings.emergency_contact.emergencyNumber}`,
            pct: emgPct,
          },
        ],
        auditEventCount: scopedAudits.length,
      }
      resolvedFromDb = true
    } else if (input.action === "patient-record-explainer") {
      if (!session.patientId) {
        return NextResponse.json(
          { error: "Patient profile not linked to session." },
          { status: 403 }
        )
      }
      const [ptRes, recRes] = await Promise.all([
        sb
          .from("patients")
          .select("consent_triage_ai")
          .eq("patient_id", session.patientId)
          .maybeSingle(),
        sb
          .from("medical_records")
          .select(
            "record_id, consultation_id, icd10_code, diagnosis_title, summary_for_patient, vitals"
          )
          .eq("record_id", input.recordId)
          .eq("patient_id", session.patientId)
          .maybeSingle(),
      ])

      if (!ptRes.data?.consent_triage_ai) {
        return NextResponse.json(
          {
            error:
              "Enable optional AI guidance consent in Privacy & consent to generate plain-language record explanations.",
          },
          { status: 403 }
        )
      }
      if (recRes.error || !recRes.data) {
        return NextResponse.json(
          { error: "Health record not found for your account." },
          { status: 404 }
        )
      }

      let meds: string[] = []
      if (recRes.data.consultation_id) {
        const { data: rx } = await sb
          .from("prescriptions")
          .select("prescription_id")
          .eq("consultation_id", recRes.data.consultation_id)
          .eq("patient_id", session.patientId)
          .maybeSingle()
        if (rx?.prescription_id) {
          const { data: rxItems } = await sb
            .from("prescription_items")
            .select("medication_name, dosage, frequency, duration_days")
            .eq("prescription_id", rx.prescription_id)
          meds = (rxItems ?? []).map(
            (i) =>
              `${i.medication_name} (${i.dosage}, ${i.frequency}, ${i.duration_days} days)`
          )
        }
      }

      const vitals = recRes.data.vitals as VitalsSnapshot | null
      resolvedRequest = {
        action: "patient-record-explainer",
        icd10Code: String(recRes.data.icd10_code),
        diagnosisTitle: String(recRes.data.diagnosis_title),
        summaryForPatient: String(recRes.data.summary_for_patient || ""),
        vitals: vitals
          ? {
              bloodPressure: vitals.bloodPressure,
              heartRateBpm: vitals.heartRateBpm,
              temperatureC: vitals.temperatureC,
              spo2Percent: vitals.spo2Percent,
            }
          : undefined,
        medications: meds,
      }
      resolvedFromDb = true
    } else if (input.action === "doctor-ambient-soap") {
      const [icdRes, ptRes, recRes] = await Promise.all([
        sb.from("icd10_catalog").select("code, title").order("code"),
        input.patientId
          ? sb
              .from("patients")
              .select("allergies")
              .eq("patient_id", input.patientId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        input.patientId
          ? sb
              .from("medical_records")
              .select("vitals")
              .eq("patient_id", input.patientId)
              .order("created_at", { ascending: false })
              .limit(5)
          : Promise.resolve({ data: [] }),
      ])

      const allergies = Array.isArray(ptRes.data?.allergies)
        ? (ptRes.data.allergies as AllergyEntry[]).map(
            (a) => `${a.allergen} (${a.severity})`
          )
        : []
      const priorBpReadings = (recRes.data ?? [])
        .map((r) => (r.vitals as VitalsSnapshot | null)?.bloodPressure)
        .filter((v): v is string => Boolean(v))

      resolvedRequest = {
        action: "doctor-ambient-soap",
        rawShorthand: input.rawShorthand,
        vitals: input.vitals,
        priorBpReadings,
        allergies,
        icd10Catalog: (icdRes.data ?? []).map((c) => ({
          code: String(c.code),
          title: String(c.title),
        })),
      }
      resolvedFromDb = true
    } else if (input.action === "pharmacy-interaction-check") {
      const [rxRes, itemsRes] = await Promise.all([
        sb
          .from("prescriptions")
          .select("prescription_id, patient_id, allergy_override_reason")
          .eq("prescription_id", input.prescriptionId)
          .maybeSingle(),
        sb
          .from("prescription_items")
          .select(
            "medication_name, generic_class, dosage, frequency, duration_days, instructions"
          )
          .eq("prescription_id", input.prescriptionId)
          .order("item_id", { ascending: true }),
      ])

      if (rxRes.error || itemsRes.error || !rxRes.data || (itemsRes.data ?? []).length === 0) {
        return NextResponse.json(
          { error: "Prescription or medication items not found." },
          { status: 404 }
        )
      }

      const { data: ptData } = await sb
        .from("patients")
        .select("allergies")
        .eq("patient_id", rxRes.data.patient_id)
        .maybeSingle()
      const allergies = Array.isArray(ptData?.allergies)
        ? (ptData.allergies as AllergyEntry[]).map((a) => a.allergen)
        : []

      resolvedRequest = {
        action: "pharmacy-interaction-check",
        items: (itemsRes.data ?? []).map((item) => ({
          medicationName: String(item.medication_name),
          genericClass: String(item.generic_class),
          dosage: String(item.dosage),
          frequency: String(item.frequency),
          durationDays: Number(item.duration_days),
          instructions: String(item.instructions),
        })),
        allergyClasses: allergies,
        allergyOverrideReason: rxRes.data.allergy_override_reason
          ? String(rxRes.data.allergy_override_reason)
          : undefined,
      }
      resolvedFromDb = true
    } else if (input.action === "admin-anomaly-scan") {
      const targetBranch = input.branchId || "ALL"
      const [branchesRes, apptsRes, rxRes, triageRes, doctorsRes, auditsRes] =
        await Promise.all([
          sb
            .from("branches")
            .select("branch_id, code, name")
            .order("is_pilot", { ascending: false }),
          sb.from("appointments").select("branch_id, mode, status"),
          sb
            .from("prescriptions")
            .select("branch_id, status, allergy_override_reason"),
          sb.from("triage_assessments").select("urgency_level, red_flag_triggered"),
          sb.from("doctors").select("branch_id, teleconsult_enabled"),
          sb.from("audit_logs").select("branch_id, action"),
        ])

      const allBranches = (branchesRes.data ?? []) as Array<{
        branch_id: string
        code: string
        name: string
      }>
      const scopeAll = targetBranch === "ALL"
      const scopedBranches = scopeAll
        ? allBranches
        : allBranches.filter((b) => b.branch_id === targetBranch)

      if (scopedBranches.length === 0) {
        return NextResponse.json(
          { error: "Selected branch not found." },
          { status: 404 }
        )
      }

      const appts = apptsRes.data ?? []
      const rxs = rxRes.data ?? []
      const doctors = doctorsRes.data ?? []
      const audits = (auditsRes.data ?? []).filter(
        (a) => scopeAll || a.branch_id === targetBranch
      )

      const auditActionCounts: Record<string, number> = {}
      for (const a of audits) {
        const k = String(a.action)
        auditActionCounts[k] = (auditActionCounts[k] ?? 0) + 1
      }

      const clinicSettings = await fetchClinicSettings(sb)
      resolvedRequest = {
        action: "admin-anomaly-scan",
        branchScopeLabel: scopeAll
          ? `All ${allBranches.length} ${clinicSettings.network_profile.regionShort} branches`
          : `${scopedBranches[0].code} — ${scopedBranches[0].name}`,
        targetTeleconsultPct: clinicSettings.kpi_targets.targetTeleconsultPct,
        hospitalShort: clinicSettings.emergency_contact.hospitalShort,
        emergencyNumber: clinicSettings.emergency_contact.emergencyNumber,
        branches: scopedBranches.map((b) => {
          const bActive = appts.filter(
            (a) => a.branch_id === b.branch_id && a.status !== "CANCELLED"
          )
          const bDocs = doctors.filter((d) => d.branch_id === b.branch_id)
          return {
            code: b.code,
            name: b.name,
            activeVisits: bActive.length,
            teleconsultVisits: bActive.filter((a) => a.mode === "TELEMEDICINE")
              .length,
            pendingRx: rxs.filter(
              (r) =>
                r.branch_id === b.branch_id &&
                (r.status === "PENDING" || r.status === "VERIFIED")
            ).length,
            openVideoDoctors: bDocs.filter((d) => d.teleconsult_enabled).length,
            totalDoctors: bDocs.length,
          }
        }),
        emergencyTriageCount: (triageRes.data ?? []).filter(
          (t) => t.urgency_level === "EMERGENCY" || t.red_flag_triggered
        ).length,
        allergyOverrideCount: rxs.filter(
          (r) =>
            (scopeAll || r.branch_id === targetBranch) &&
            Boolean(r.allergy_override_reason)
        ).length,
        cancelledVisitCount: appts.filter(
          (a) =>
            (scopeAll || a.branch_id === targetBranch) &&
            a.status === "CANCELLED"
        ).length,
        auditActionCounts,
      }
      resolvedFromDb = true
    }

    if (!resolvedRequest) {
      const manualParsed = clinicalAssistRequestSchema.safeParse(rawBody)
      if (!manualParsed.success) {
        return NextResponse.json(
          {
            error: "Missing required entity ID or clinical payload.",
            details: manualParsed.error.flatten().fieldErrors,
          },
          { status: 400 }
        )
      }
      resolvedRequest = manualParsed.data
    }

    const sessionApiKey = request.headers.get("x-groq-api-key")?.trim() || ""
    const requestedModel =
      request.headers.get("x-groq-model")?.trim() || DEFAULT_GROQ_MODEL
    const resolvedClinicSettings = await fetchClinicSettings(sb).catch(
      () => FALLBACK_CLINIC_SETTINGS
    )

    const result = await executeClinicalAssist({
      request: resolvedRequest,
      sessionApiKey: sessionApiKey || undefined,
      requestedModel,
      clinicSettings: resolvedClinicSettings,
    })

    let savedAudit: AuditLog | undefined
    if (pendingEmrAudit) {
      const recWord =
        pendingEmrAudit.recordCount === 1 ? "clinical record" : "clinical records"
      savedAudit = await insertAuditLog(sb, {
        actor_user_id: session.userId,
        actor_name: session.fullName,
        actor_role: "DOCTOR",
        branch_id: session.branchId,
        action: "VIEW_EMR",
        target_entity: "MEDICAL_RECORDS",
        target_id: pendingEmrAudit.patientId,
        details: `Generated cross-branch EMR digest for ${pendingEmrAudit.patientMrn} (${pendingEmrAudit.recordCount} ${recWord} reviewed).`,
      })
    }

    return NextResponse.json(
      {
        ...result,
        dataSource: resolvedFromDb ? "SUPABASE_LIVE" : "CLIENT_PAYLOAD",
        ...(savedAudit ? { savedAudit } : {}),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    )
  } catch (err) {
    console.error("[clinical-assist]", err)
    return NextResponse.json(
      { error: "Unable to process clinical assist request." },
      { status: 500 }
    )
  }
}
