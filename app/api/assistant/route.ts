import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { formatRM } from "@/lib/format"
import {
  evaluateAssistantInputPolicy,
  ROLE_ASSISTANT_META,
} from "@/lib/groq/assistant-policy"
import { executeRoleAssistant } from "@/lib/groq/assistant-service"
import { scrubClinicalPii } from "@/lib/groq/pii-scrubber"
import { fetchClinicSettings } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"
import type { AllergyEntry, VitalsSnapshot } from "@/types/domain"

export const dynamic = "force-dynamic"
export const maxDuration = 30

const AssistantRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Enter a message first.")
    .max(800, "Message cannot exceed 800 characters."),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(600),
      })
    )
    .max(8)
    .default([]),
  contextIds: z
    .object({
      patientId: z.string().trim().max(64).optional(),
      prescriptionId: z.string().trim().max(64).optional(),
      branchId: z.string().trim().max(64).optional(),
    })
    .optional(),
})

export async function POST(req: Request) {
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Database connection not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    )
  }

  const session = await getServerSession(sb)
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  const parsed = AssistantRequestSchema.safeParse(bodyRes.data)
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error:
          parsed.error.issues[0]?.message ||
          "Please enter a valid message for the assistant.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    )
  }

  const role = session.role
  const meta = ROLE_ASSISTANT_META[role]

  // Patient PDPA 2010 opt-in enforcement strictly checked on server
  if (role === "PATIENT" && session.patientId) {
    const { data: ptConsent } = await sb
      .from("patients")
      .select("consent_triage_ai")
      .eq("patient_id", session.patientId)
      .maybeSingle()

    if (!ptConsent?.consent_triage_ai) {
      return NextResponse.json(
        {
          ok: false,
          consentRequired: true,
          error:
            "Care Guide requires optional AI screening consent under Malaysia PDPA 2010. Enable it anytime in Privacy & consent, or book a doctor directly.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      )
    }
  }

  const [clinicSettings, rosterNamesRes] = await Promise.all([
    fetchClinicSettings(sb),
    role === "PATIENT" || role === "ADMIN"
      ? sb.from("patients").select("patient_id, full_name")
      : Promise.resolve({ data: [] as Array<{ patient_id: string; full_name: string }> }),
  ])

  const restrictedPatientNames = (rosterNamesRes.data ?? [])
    .filter((p) => role === "ADMIN" || p.patient_id !== session.patientId)
    .map((p) => p.full_name)
    .filter(Boolean)

  const policy = evaluateAssistantInputPolicy(
    role,
    parsed.data.message,
    clinicSettings.emergency_contact,
    {
      restrictedPatientNames,
      networkShortName: clinicSettings.network_profile.shortName,
    }
  )

  if (policy.decision === "EMERGENCY_OVERRIDE") {
    return NextResponse.json(
      {
        ok: true,
        status: "EMERGENCY",
        reply: policy.reply,
        highlights: [
          { label: "Emergency", value: clinicSettings.emergency_contact.emergencyNumber },
          {
            label: clinicSettings.emergency_contact.hospitalShort,
            value: clinicSettings.emergency_contact.phone,
          },
        ],
        filterCategory: policy.filterCategory,
        matchedFlags: policy.matchedFlags,
        safetyNotice: meta.safetyNotice,
        contextUsed: `${clinicSettings.emergency_contact.emergencyNumber} Emergency Red-Flag Guard`,
        suggestedFollowUps: policy.suggestedFollowUps,
        piiScrubbedCount: policy.piiScrubbedCount,
        inferenceMode: "RED_FLAG_GUARD",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    )
  }

  if (policy.decision === "BLOCKED") {
    return NextResponse.json(
      {
        ok: true,
        status: "FILTERED",
        reply: policy.reply,
        highlights: [],
        filterCategory: policy.filterCategory,
        safetyNotice: meta.safetyNotice,
        contextUsed: `Role content filter (${role})`,
        suggestedFollowUps: policy.suggestedFollowUps,
        piiScrubbedCount: policy.piiScrubbedCount,
        inferenceMode: "POLICY_FILTER",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    )
  }

  // Gather rich, strictly role-scoped live context from Supabase (zero cross-user PHI)
  let verifiedContext: Record<string, unknown> = {}
  let contextUsed = meta.privacyBadge

  try {
    if (role === "PATIENT" && session.patientId) {
      const [ptRes, recRes, rxRes, apptRes, branchRes, docRes] =
        await Promise.all([
          sb
            .from("patients")
            .select("age, gender, blood_type, allergies, primary_branch_id")
            .eq("patient_id", session.patientId)
            .maybeSingle(),
          sb
            .from("medical_records")
            .select(
              "icd10_code, diagnosis_title, summary_for_patient, vitals, created_at"
            )
            .eq("patient_id", session.patientId)
            .order("created_at", { ascending: false })
            .limit(4),
          sb
            .from("prescriptions")
            .select("prescription_id, rx_code, status, issued_at")
            .eq("patient_id", session.patientId)
            .order("issued_at", { ascending: false })
            .limit(4),
          sb
            .from("appointments")
            .select(
              "doctor_id, branch_id, mode, scheduled_date, scheduled_time, fee_rm, status"
            )
            .eq("patient_id", session.patientId)
            .eq("status", "BOOKED")
            .order("scheduled_date", { ascending: true })
            .limit(3),
          sb
            .from("branches")
            .select("branch_id, code, name, address, operating_hours, phone")
            .order("is_pilot", { ascending: false }),
          sb
            .from("doctors")
            .select(
              "doctor_id, branch_id, full_name, specialty, consult_fee_rm, teleconsult_enabled, available_slots"
            )
            .order("doctor_id", { ascending: true }),
        ])

      const branchCodeById = new Map<string, string>()
      for (const b of branchRes.data ?? []) {
        branchCodeById.set(String(b.branch_id), String(b.code))
      }
      const docNameById = new Map<string, string>()
      for (const d of docRes.data ?? []) {
        docNameById.set(String(d.doctor_id), String(d.full_name))
      }

      const rxIds = (rxRes.data ?? []).map((r) => String(r.prescription_id))
      const itemsRes =
        rxIds.length > 0
          ? await sb
              .from("prescription_items")
              .select(
                "prescription_id, medication_name, dosage, frequency, duration_days, instructions"
              )
              .in("prescription_id", rxIds)
          : { data: [] }

      const fees = (docRes.data ?? [])
        .map((d) => Number(d.consult_fee_rm))
        .filter((n) => Number.isFinite(n) && n > 0)
      const feeRangeLabel =
        fees.length > 0
          ? `${formatRM(Math.min(...fees))}–${formatRM(Math.max(...fees))}`
          : "upfront RM fees"

      const allergies = Array.isArray(ptRes.data?.allergies)
        ? (ptRes.data.allergies as AllergyEntry[]).map(
            (a) => `${a.allergen} (${a.severity})`
          )
        : []

      verifiedContext = {
        myProfile: {
          ageBand:
            Number(ptRes.data?.age ?? 40) >= 60
              ? "60+"
              : Number(ptRes.data?.age ?? 40) >= 45
                ? "45-59"
                : "Adult",
          bloodType: ptRes.data?.blood_type ?? "Unknown",
          recordedAllergies: allergies,
          primaryBranchCode:
            branchCodeById.get(String(ptRes.data?.primary_branch_id)) ?? "BP-HQ",
        },
        myUpcomingAppointments: (apptRes.data ?? []).map((a) => ({
          doctor:
            docNameById.get(String(a.doctor_id)) ??
            `${clinicSettings.network_profile.shortName} Doctor`,
          branchCode: branchCodeById.get(String(a.branch_id)) ?? "BP",
          mode: a.mode,
          date: a.scheduled_date,
          time: a.scheduled_time,
          fee: formatRM(Number(a.fee_rm)),
        })),
        recentVisits: (recRes.data ?? []).map((r) => ({
          date: String(r.created_at).slice(0, 10),
          icd10Code: r.icd10_code,
          diagnosisTitle: r.diagnosis_title,
          summary: scrubClinicalPii(
            String(r.summary_for_patient || "")
          ).sanitizedText,
          bp: (r.vitals as VitalsSnapshot | null)?.bloodPressure || undefined,
        })),
        recentPrescriptions: (rxRes.data ?? []).map((rx) => ({
          rxCode: rx.rx_code,
          status: rx.status,
          medications: (itemsRes.data ?? [])
            .filter((i) => i.prescription_id === rx.prescription_id)
            .map(
              (i) =>
                `${i.medication_name} ${i.dosage} (${i.frequency}, ${i.duration_days}d: ${i.instructions})`
            )
            .join("; "),
        })),
        doctors: (docRes.data ?? []).map((d) => ({
          name: d.full_name,
          specialty: d.specialty,
          branchCode: branchCodeById.get(String(d.branch_id)) ?? "BP",
          feeRm: formatRM(Number(d.consult_fee_rm)),
          videoAvailable: Boolean(d.teleconsult_enabled),
          slots: d.available_slots,
        })),
        branches: (branchRes.data ?? []).map((b) => ({
          code: b.code,
          name: b.name,
          address: b.address,
          phone: b.phone,
          hours: b.operating_hours,
        })),
        feeRangeLabel,
        cancellationPolicy: `Free 1-click cancellation (${formatRM(clinicSettings.billing_policy.cancelFeeRm)}) before visit`,
        emergencyContact: clinicSettings.emergency_contact,
      }
      contextUsed = "Your visits, prescriptions & clinic network"
    } else if (role === "DOCTOR") {
      const targetPtId = parsed.data.contextIds?.patientId
      const [ptRes, recRes, formRes, icdRes, myQueueRes, branchRes] =
        await Promise.all([
          targetPtId
            ? sb
                .from("patients")
                .select("age, gender, allergies")
                .eq("patient_id", targetPtId)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          targetPtId
            ? sb
                .from("medical_records")
                .select(
                  "icd10_code, diagnosis_title, vitals, clinical_notes, created_at"
                )
                .eq("patient_id", targetPtId)
                .order("created_at", { ascending: false })
                .limit(6)
            : Promise.resolve({ data: [] }),
          sb
            .from("medication_formulary")
            .select(
              "name, generic_class, default_dosage, default_frequency, default_duration, default_instructions"
            ),
          sb.from("icd10_catalog").select("code, title"),
          session.doctorId
            ? sb
                .from("appointments")
                .select("scheduled_date, scheduled_time, mode, status")
                .eq("doctor_id", session.doctorId)
                .in("status", ["BOOKED", "IN_PROGRESS"])
            : Promise.resolve({ data: [] }),
          sb.from("branches").select("code, name, phone, operating_hours"),
        ])

      const allergies = Array.isArray(ptRes.data?.allergies)
        ? (ptRes.data.allergies as AllergyEntry[]).map(
            (a) => `${a.allergen} (${a.severity} - ${a.reaction})`
          )
        : []
      const records = (recRes.data ?? []) as Array<{
        icd10_code: string
        diagnosis_title: string
        vitals: VitalsSnapshot | null
        clinical_notes: string
        created_at: string
      }>

      verifiedContext = {
        myActiveQueueCount: (myQueueRes.data ?? []).length,
        myUpcomingSlots: (myQueueRes.data ?? []).map((a) => ({
          date: a.scheduled_date,
          time: a.scheduled_time,
          mode: a.mode,
        })),
        activePatientAgeBand: ptRes.data
          ? `${Math.floor(Number(ptRes.data.age) / 10) * 10}s ${ptRes.data.gender}`
          : "No specific patient selected",
        activePatientAllergies: allergies,
        // Chronological oldest-to-newest BP trajectory for accurate clinical trend reading
        bpTrend: [...records]
          .reverse()
          .map((r) =>
            r.vitals?.bloodPressure
              ? `${String(r.created_at).slice(0, 10)}: ${r.vitals.bloodPressure}`
              : null
          )
          .filter((v): v is string => Boolean(v)),
        recentCrossBranchVisits: records.map((r) => ({
          date: String(r.created_at).slice(0, 10),
          icd10: r.icd10_code,
          diagnosis: r.diagnosis_title,
          bp: r.vitals?.bloodPressure,
          notes: scrubClinicalPii(
            String(r.clinical_notes || "")
          ).sanitizedText.slice(0, 260),
        })),
        formulary: (formRes.data ?? []).map((m) => ({
          name: m.name,
          genericClass: m.generic_class,
          defaultDosage: m.default_dosage,
          defaultFrequency: m.default_frequency,
          instructions: m.default_instructions,
        })),
        icd10Catalog: icdRes.data ?? [],
        branches: branchRes.data ?? [],
      }
      contextUsed = targetPtId
        ? "Anonymized patient EMR & clinic formulary"
        : "Your schedule, formulary & ICD-10 catalog"
    } else if (role === "PHARMACIST") {
      const targetRxId = parsed.data.contextIds?.prescriptionId
      const [allRxRes, formRes, branchRes] = await Promise.all([
        sb
          .from("prescriptions")
          .select(
            "prescription_id, patient_id, branch_id, rx_code, status, allergy_override_reason, issued_at"
          )
          .order("issued_at", { ascending: false })
          .limit(20),
        sb
          .from("medication_formulary")
          .select(
            "name, generic_class, default_dosage, default_frequency, default_instructions"
          ),
        sb.from("branches").select("branch_id, code, name, phone, operating_hours"),
      ])

      const branchCodeById = new Map<string, string>()
      for (const b of branchRes.data ?? []) {
        branchCodeById.set(String(b.branch_id), String(b.code))
      }

      const allRx = allRxRes.data ?? []
      const resolvedRx =
        (targetRxId
          ? allRx.find((r) => r.prescription_id === targetRxId)
          : null) ??
        allRx.find((r) => r.status === "PENDING") ??
        allRx[0] ??
        null

      let rxItems: Array<Record<string, unknown>> = []
      let allergyClasses: string[] = []
      if (resolvedRx?.prescription_id) {
        const [itemsRes, ptRes] = await Promise.all([
          sb
            .from("prescription_items")
            .select(
              "medication_name, generic_class, dosage, frequency, duration_days, instructions"
            )
            .eq("prescription_id", resolvedRx.prescription_id),
          sb
            .from("patients")
            .select("allergies")
            .eq("patient_id", resolvedRx.patient_id)
            .maybeSingle(),
        ])
        rxItems = (itemsRes.data ?? []) as Array<Record<string, unknown>>
        allergyClasses = Array.isArray(ptRes.data?.allergies)
          ? (ptRes.data.allergies as AllergyEntry[]).map(
              (a) => `${a.allergen} (${a.severity})`
            )
          : []
      }

      verifiedContext = {
        queueSummary: {
          totalLoaded: allRx.length,
          pendingCount: allRx.filter((r) => r.status === "PENDING").length,
          dispensedCount: allRx.filter((r) => r.status === "DISPENSED").length,
          pendingByBranch: (branchRes.data ?? []).map((b) => ({
            branchCode: b.code,
            pending: allRx.filter(
              (r) => r.branch_id === b.branch_id && r.status === "PENDING"
            ).length,
          })),
        },
        activePrescription: resolvedRx
          ? {
              rxCode: resolvedRx.rx_code,
              branchCode:
                branchCodeById.get(String(resolvedRx.branch_id)) ?? "BP",
              status: resolvedRx.status,
              allergyOverrideNote: resolvedRx.allergy_override_reason || null,
              allergyClasses: allergyClasses.join(", ") || "None recorded",
              medications: rxItems
                .map(
                  (i) =>
                    `${i.medication_name} [${i.generic_class}] ${i.dosage} ${i.frequency} x${i.duration_days}d (${i.instructions})`
                )
                .join("; "),
            }
          : null,
        formularyGuidance: formRes.data ?? [],
        branches: (branchRes.data ?? []).map((b) => ({
          code: b.code,
          name: b.name,
          phone: b.phone,
          hours: b.operating_hours,
        })),
      }
      contextUsed = resolvedRx
        ? `Zero-PII Rx ${resolvedRx.rx_code} & pharmacy queue`
        : "Pharmacy queue & formulary"
    } else {
      // ADMIN — rich staff, branch & aggregate KPI context (strictly ZERO patient PHI)
      const [
        branchesRes,
        staffUsersRes,
        patientsRes,
        apptsRes,
        rxRes,
        triageRes,
        doctorsRes,
        auditsRes,
      ] = await Promise.all([
        sb
          .from("branches")
          .select("branch_id, code, name, address, phone, operating_hours, is_pilot")
          .order("is_pilot", { ascending: false }),
        sb
          .from("users")
          .select("full_name, role, branch_id, is_active")
          .neq("role", "PATIENT")
          .eq("is_active", true)
          .order("role", { ascending: true }),
        sb.from("patients").select("primary_branch_id"),
        sb.from("appointments").select("branch_id, mode, status"),
        sb
          .from("prescriptions")
          .select("branch_id, status, allergy_override_reason"),
        sb
          .from("triage_assessments")
          .select("urgency_level, red_flag_triggered"),
        sb
          .from("doctors")
          .select(
            "branch_id, full_name, specialty, consult_fee_rm, teleconsult_enabled"
          )
          .order("doctor_id", { ascending: true }),
        sb
          .from("audit_logs")
          .select("action, actor_role, branch_id")
          .order("created_at", { ascending: false })
          .limit(150),
      ])

      const branches = branchesRes.data ?? []
      const branchCodeById = new Map<string, string>()
      for (const b of branches) {
        branchCodeById.set(String(b.branch_id), String(b.code))
      }

      const staffRows = staffUsersRes.data ?? []
      const staffByRole: Record<string, number> = {}
      for (const s of staffRows) {
        const r = String(s.role)
        staffByRole[r] = (staffByRole[r] ?? 0) + 1
      }

      const activeAppts = (apptsRes.data ?? []).filter(
        (a) => a.status !== "CANCELLED"
      )
      const teleAppts = activeAppts.filter((a) => a.mode === "TELEMEDICINE")
      const teleconsultPct =
        activeAppts.length > 0
          ? Math.round((teleAppts.length / activeAppts.length) * 100)
          : 0

      const actionCounts: Record<string, number> = {}
      for (const a of auditsRes.data ?? []) {
        const key = String(a.action)
        actionCounts[key] = (actionCounts[key] ?? 0) + 1
      }

      verifiedContext = {
        staffSummary: {
          totalActiveStaff: staffRows.length,
          byRole: staffByRole,
          staffList: staffRows.map((s) => ({
            name: s.full_name,
            role: s.role,
            branchCode: branchCodeById.get(String(s.branch_id)) ?? "BP",
          })),
          doctorsDetail: (doctorsRes.data ?? []).map((d) => ({
            name: d.full_name,
            specialty: d.specialty,
            branchCode: branchCodeById.get(String(d.branch_id)) ?? "BP",
            fee: formatRM(Number(d.consult_fee_rm)),
            videoConsultOpen: Boolean(d.teleconsult_enabled),
          })),
        },
        networkMetrics: {
          registeredPatientsCount: (patientsRes.data ?? []).length,
          branches: branches.map((b) => ({
            code: b.code,
            name: b.name,
            phone: b.phone,
            hours: b.operating_hours,
            staffCount: staffRows.filter((s) => s.branch_id === b.branch_id)
              .length,
            registeredPatients: (patientsRes.data ?? []).filter(
              (p) => p.primary_branch_id === b.branch_id
            ).length,
            activeVisits: activeAppts.filter((a) => a.branch_id === b.branch_id)
              .length,
            teleconsultVisits: teleAppts.filter(
              (a) => a.branch_id === b.branch_id
            ).length,
            pendingRx: (rxRes.data ?? []).filter(
              (r) => r.branch_id === b.branch_id && r.status === "PENDING"
            ).length,
            videoDoctorsOpen: (doctorsRes.data ?? []).filter(
              (d) => d.branch_id === b.branch_id && d.teleconsult_enabled
            ).length,
          })),
          activeVisits: activeAppts.length,
          cancelledVisits: (apptsRes.data ?? []).filter(
            (a) => a.status === "CANCELLED"
          ).length,
          teleconsultPct,
          targetTeleconsultPct: clinicSettings.kpi_targets.targetTeleconsultPct,
          pendingRx: (rxRes.data ?? []).filter((r) => r.status === "PENDING")
            .length,
          dispensedRx: (rxRes.data ?? []).filter((r) => r.status === "DISPENSED")
            .length,
          allergyOverrideCount: (rxRes.data ?? []).filter((r) =>
            Boolean(r.allergy_override_reason)
          ).length,
          triageTotal: (triageRes.data ?? []).length,
          emergencyTriageCount: (triageRes.data ?? []).filter(
            (t) => t.urgency_level === "EMERGENCY" || t.red_flag_triggered
          ).length,
          auditCount: (auditsRes.data ?? []).length,
          auditActionCounts: actionCounts,
        },
      }
      contextUsed = "Staff roster & aggregated 3-branch KPIs (zero PHI)"
    }

    const sanitizedHistory = parsed.data.history.map((h) => ({
      role: h.role,
      content: scrubClinicalPii(h.content).sanitizedText,
    }))

    // Allowlist public clinic desk & HSNI hospital phone numbers in assistant output
    const allowedPublicPhones: string[] = [clinicSettings.emergency_contact.phone]
    const ctxBranches = Array.isArray(verifiedContext.branches)
      ? (verifiedContext.branches as Array<{ phone?: string }>)
      : Array.isArray(
            (verifiedContext.networkMetrics as { branches?: Array<{ phone?: string }> } | undefined)
              ?.branches
          )
        ? ((verifiedContext.networkMetrics as { branches: Array<{ phone?: string }> })
            .branches)
        : []
    for (const b of ctxBranches) {
      if (typeof b.phone === "string" && b.phone.trim()) {
        allowedPublicPhones.push(b.phone.trim())
      }
    }

    const branchSummary = ctxBranches
      .map((b) =>
        "name" in b && typeof (b as { name?: string }).name === "string"
          ? (b as { name: string }).name
          : ""
      )
      .filter(Boolean)
      .join(", ")

    const result = await executeRoleAssistant({
      role,
      sanitizedMessage: policy.sanitizedMessage,
      history: sanitizedHistory,
      context: verifiedContext,
      allowedPublicPhones,
      clinicSettings,
      branchSummary,
    })

    return NextResponse.json(
      {
        ok: true,
        status: "OK",
        reply: result.reply,
        highlights: result.highlights,
        safetyNotice: meta.safetyNotice,
        contextUsed,
        suggestedFollowUps: result.suggestedFollowUps,
        piiScrubbedCount: policy.piiScrubbedCount,
        inferenceMode: result.inferenceMode,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    )
  } catch (err) {
    console.error("[api/assistant]", err)
    return NextResponse.json(
      {
        ok: false,
        error: "Assistant is temporarily unavailable. Please try again shortly.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  }
}
