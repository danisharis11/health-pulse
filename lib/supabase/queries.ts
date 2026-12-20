import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { generateClinicalId } from "@/lib/format"
import type { ServerSession } from "@/lib/supabase/session"
import type {
  Appointment,
  AuditLog,
  BookedSlotSummary,
  Branch,
  ClinicSettings,
  Consultation,
  Doctor,
  HealthPulseDatabaseState,
  HeldPrescriptionRecord,
  Icd10Entry,
  MedicalRecord,
  MedicationFormularyItem,
  Message,
  Patient,
  Prescription,
  PrescriptionItem,
  SymptomCatalogItem,
  TriageAssessment,
  User,
} from "@/types/domain"

interface DbMedicationRow {
  medication_id: string
  name: string
  generic_class: string
  default_dosage: string
  default_frequency: string
  default_duration: number
  default_qty: number
  default_instructions: string
}

interface DbClinicSettingRow {
  key: string
  value_json: Record<string, unknown>
}

export function parseClinicSettingsRows(
  rows: DbClinicSettingRow[] | null | undefined
): ClinicSettings {
  const byKey = new Map<string, Record<string, unknown>>()
  for (const r of rows ?? []) {
    if (r && typeof r.key === "string" && r.value_json) {
      byKey.set(r.key, r.value_json)
    }
  }

  const emergency = byKey.get("emergency_contact")
  const pdpa = byKey.get("pdpa_policy")
  const hours = byKey.get("operating_hours")
  const kpi = byKey.get("kpi_targets")
  const network = byKey.get("network_profile")
  const billing = byKey.get("billing_policy")

  return {
    emergency_contact: {
      hospitalName:
        typeof emergency?.hospitalName === "string"
          ? emergency.hospitalName
          : FALLBACK_CLINIC_SETTINGS.emergency_contact.hospitalName,
      hospitalShort:
        typeof emergency?.hospitalShort === "string"
          ? emergency.hospitalShort
          : FALLBACK_CLINIC_SETTINGS.emergency_contact.hospitalShort,
      phone:
        typeof emergency?.phone === "string"
          ? emergency.phone
          : FALLBACK_CLINIC_SETTINGS.emergency_contact.phone,
      emergencyNumber:
        typeof emergency?.emergencyNumber === "string"
          ? emergency.emergencyNumber
          : FALLBACK_CLINIC_SETTINGS.emergency_contact.emergencyNumber,
      region:
        typeof emergency?.region === "string"
          ? emergency.region
          : FALLBACK_CLINIC_SETTINGS.emergency_contact.region,
    },
    pdpa_policy: {
      version:
        typeof pdpa?.version === "string"
          ? pdpa.version
          : FALLBACK_CLINIC_SETTINGS.pdpa_policy.version,
      retentionYears:
        typeof pdpa?.retentionYears === "number"
          ? pdpa.retentionYears
          : FALLBACK_CLINIC_SETTINGS.pdpa_policy.retentionYears,
      consentNotice:
        typeof pdpa?.consentNotice === "string"
          ? pdpa.consentNotice
          : FALLBACK_CLINIC_SETTINGS.pdpa_policy.consentNotice,
    },
    operating_hours: {
      defaultHours:
        typeof hours?.defaultHours === "string"
          ? hours.defaultHours
          : FALLBACK_CLINIC_SETTINGS.operating_hours.defaultHours,
      timezone:
        typeof hours?.timezone === "string"
          ? hours.timezone
          : FALLBACK_CLINIC_SETTINGS.operating_hours.timezone,
    },
    kpi_targets: {
      targetTeleconsultPct:
        typeof kpi?.targetTeleconsultPct === "number"
          ? kpi.targetTeleconsultPct
          : FALLBACK_CLINIC_SETTINGS.kpi_targets.targetTeleconsultPct,
    },
    network_profile: {
      name:
        typeof network?.name === "string"
          ? network.name
          : FALLBACK_CLINIC_SETTINGS.network_profile.name,
      shortName:
        typeof network?.shortName === "string"
          ? network.shortName
          : FALLBACK_CLINIC_SETTINGS.network_profile.shortName,
      regionShort:
        typeof network?.regionShort === "string"
          ? network.regionShort
          : FALLBACK_CLINIC_SETTINGS.network_profile.regionShort,
      pharmacyName:
        typeof network?.pharmacyName === "string"
          ? network.pharmacyName
          : FALLBACK_CLINIC_SETTINGS.network_profile.pharmacyName,
    },
    billing_policy: {
      platformFeeRm:
        typeof billing?.platformFeeRm === "number"
          ? billing.platformFeeRm
          : FALLBACK_CLINIC_SETTINGS.billing_policy.platformFeeRm,
      cancelFeeRm:
        typeof billing?.cancelFeeRm === "number"
          ? billing.cancelFeeRm
          : FALLBACK_CLINIC_SETTINGS.billing_policy.cancelFeeRm,
      rescheduleFeeRm:
        typeof billing?.rescheduleFeeRm === "number"
          ? billing.rescheduleFeeRm
          : FALLBACK_CLINIC_SETTINGS.billing_policy.rescheduleFeeRm,
    },
  }
}

const PUBLIC_CLINIC_SETTING_KEYS = [
  "emergency_contact",
  "pdpa_policy",
  "operating_hours",
  "kpi_targets",
  "network_profile",
  "billing_policy",
] as const

const PRESCRIPTION_HOLDS_KEY = "prescription_holds"

export async function fetchClinicSettings(
  sb: SupabaseClient
): Promise<ClinicSettings> {
  const { data } = await sb
    .from("clinic_settings")
    .select("key, value_json")
    .in("key", [...PUBLIC_CLINIC_SETTING_KEYS])
  return parseClinicSettingsRows(data as DbClinicSettingRow[] | null)
}

function isMissingHoldColumnsError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false
  if (err.code === "42703" || err.code === "PGRST204") return true
  const msg = (err.message ?? "").toLowerCase()
  return (
    msg.includes("hold_reason") ||
    msg.includes("held_by") ||
    msg.includes("held_at")
  )
}

async function fetchLegacySettingsHolds(
  sb: SupabaseClient
): Promise<Record<string, HeldPrescriptionRecord>> {
  const { data, error } = await sb
    .from("clinic_settings")
    .select("value_json")
    .eq("key", PRESCRIPTION_HOLDS_KEY)
    .maybeSingle()

  if (error || !data || !data.value_json || typeof data.value_json !== "object") {
    return {}
  }

  const out: Record<string, HeldPrescriptionRecord> = {}
  for (const [rxId, raw] of Object.entries(
    data.value_json as Record<string, unknown>
  )) {
    if (!raw || typeof raw !== "object") continue
    const rec = raw as Record<string, unknown>
    if (
      typeof rec.reason === "string" &&
      typeof rec.heldAt === "string" &&
      typeof rec.heldBy === "string"
    ) {
      out[rxId] = {
        reason: rec.reason,
        heldAt: rec.heldAt,
        heldBy: rec.heldBy,
        ...(typeof rec.heldByUserId === "string"
          ? { heldByUserId: rec.heldByUserId }
          : {}),
      }
    }
  }
  return out
}

/**
 * Primary hold reader backed by Migration 005 columns on `public.prescriptions`
 * (`hold_reason`, `held_by`, `held_at`). Gracefully falls back to legacy
 * `clinic_settings` JSON storage if Migration 005 has not been applied yet.
 */
export async function fetchPrescriptionHolds(
  sb: SupabaseClient
): Promise<Record<string, HeldPrescriptionRecord>> {
  const { data, error } = await sb
    .from("prescriptions")
    .select("prescription_id, hold_reason, held_by, held_at")
    .not("hold_reason", "is", null)

  if (error) {
    if (isMissingHoldColumnsError(error)) {
      return fetchLegacySettingsHolds(sb)
    }
    return {}
  }

  const out: Record<string, HeldPrescriptionRecord> = {}
  for (const row of (data ?? []) as Array<{
    prescription_id: string
    hold_reason: string | null
    held_by: string | null
    held_at: string | null
  }>) {
    if (row.hold_reason && row.prescription_id) {
      out[row.prescription_id] = {
        reason: row.hold_reason,
        heldBy: row.held_by || "Clinic Pharmacist",
        heldAt: row.held_at || new Date().toISOString(),
      }
    }
  }
  return out
}

export async function savePrescriptionHolds(
  sb: SupabaseClient,
  holds: Record<string, HeldPrescriptionRecord>
): Promise<void> {
  const { error } = await sb.from("clinic_settings").upsert(
    {
      key: PRESCRIPTION_HOLDS_KEY,
      value_json: holds,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  )
  if (error) {
    throw new Error(`Failed to persist prescription hold state: ${error.message}`)
  }
}

/**
 * Persists or clears a pharmacist clinical hold directly on `public.prescriptions`
 * (`hold_reason`, `held_by`, `held_at` from Migration 005), returning the updated
 * active holds map. Falls back to `clinic_settings` only if Migration 005 columns
 * are absent in an unmigrated database.
 */
export async function updatePrescriptionHoldRecord(
  sb: SupabaseClient,
  params: {
    prescriptionId: string
    reason: string | null
    heldBy: string
    heldByUserId: string
    heldAt: string
  }
): Promise<Record<string, HeldPrescriptionRecord>> {
  const payload =
    params.reason === null
      ? { hold_reason: null, held_by: null, held_at: null }
      : {
          hold_reason: params.reason,
          held_by: params.heldBy,
          held_at: params.heldAt,
        }

  const { error } = await sb
    .from("prescriptions")
    .update(payload)
    .eq("prescription_id", params.prescriptionId)

  if (!error) {
    return fetchPrescriptionHolds(sb)
  }

  if (isMissingHoldColumnsError(error)) {
    const legacy = await fetchLegacySettingsHolds(sb)
    const nextHolds = { ...legacy }
    if (params.reason === null) {
      delete nextHolds[params.prescriptionId]
    } else {
      nextHolds[params.prescriptionId] = {
        reason: params.reason,
        heldAt: params.heldAt,
        heldBy: params.heldBy,
        heldByUserId: params.heldByUserId,
      }
    }
    await savePrescriptionHolds(sb, nextHolds)
    return nextHolds
  }

  throw new Error(`Failed to update prescription hold state: ${error.message}`)
}

/**
 * Unauthenticated safe metadata for the public Sign In / Register screen:
 * returns ONLY public branch directory & clinic contact settings (ZERO patient/staff PII).
 */
export async function fetchPublicClinicMetadata(sb: SupabaseClient): Promise<{
  branches: Branch[]
  clinicSettings: ClinicSettings
}> {
  const [branchesRes, settingsRes] = await Promise.all([
    sb.from("branches").select("*").order("is_pilot", { ascending: false }),
    sb
      .from("clinic_settings")
      .select("key, value_json")
      .in("key", [...PUBLIC_CLINIC_SETTING_KEYS]),
  ])
  if (branchesRes.error) {
    throw new Error(`Failed to load clinic branches: ${branchesRes.error.message}`)
  }
  return {
    branches: (branchesRes.data ?? []) as Branch[],
    clinicSettings: parseClinicSettingsRows(
      settingsRes.data as DbClinicSettingRow[] | null
    ),
  }
}

function hydrateDoctors(rows: unknown[] | null): Doctor[] {
  return ((rows ?? []) as Doctor[]).map((d) => ({
    ...d,
    consult_fee_rm: Number(d.consult_fee_rm),
    available_slots: Array.isArray(d.available_slots) ? d.available_slots : [],
  }))
}

function hydrateAppointments(rows: unknown[] | null): Appointment[] {
  return ((rows ?? []) as Appointment[]).map((a) => ({
    ...a,
    fee_rm: Number(a.fee_rm),
  }))
}

function hydratePatients(rows: unknown[] | null): Patient[] {
  return ((rows ?? []) as Patient[]).map((pt) => ({
    ...pt,
    age: Number(pt.age),
    allergies: Array.isArray(pt.allergies) ? pt.allergies : [],
  }))
}

function hydrateTriages(rows: unknown[] | null): TriageAssessment[] {
  return ((rows ?? []) as TriageAssessment[]).map((tr) => ({
    ...tr,
    latency_ms: Number(tr.latency_ms),
    pii_fields_scrubbed: Number(tr.pii_fields_scrubbed),
    symptom_chips: Array.isArray(tr.symptom_chips) ? tr.symptom_chips : [],
    red_flag_reasons: Array.isArray(tr.red_flag_reasons)
      ? tr.red_flag_reasons
      : [],
    scrubbed_categories: Array.isArray(tr.scrubbed_categories)
      ? tr.scrubbed_categories
      : [],
  }))
}

function hydratePrescriptions(
  rxRows: unknown[] | null,
  itemRows: unknown[] | null
): Prescription[] {
  const itemsByRx = new Map<string, PrescriptionItem[]>()
  for (const rawItem of (itemRows ?? []) as PrescriptionItem[]) {
    const list = itemsByRx.get(rawItem.prescription_id) ?? []
    list.push({
      ...rawItem,
      duration_days: Number(rawItem.duration_days),
      quantity: Number(rawItem.quantity),
    })
    itemsByRx.set(rawItem.prescription_id, list)
  }

  return ((rxRows ?? []) as Omit<Prescription, "items">[]).map((rx) => ({
    ...rx,
    items: itemsByRx.get(rx.prescription_id) ?? [],
  }))
}

function hydrateFormulary(rows: unknown[] | null): MedicationFormularyItem[] {
  return ((rows ?? []) as DbMedicationRow[]).map((row) => ({
    medication_id: row.medication_id,
    name: row.name,
    genericClass: row.generic_class,
    defaultDosage: row.default_dosage,
    defaultFrequency: row.default_frequency,
    defaultDuration: Number(row.default_duration),
    defaultQty: Number(row.default_qty),
    defaultInstructions: row.default_instructions,
  }))
}

/**
 * Strictly RBAC-scoped database hydration per authenticated session (PDPA 2010 data minimization):
 * - PATIENT: receives ONLY their own clinical record, appointments, messages, prescriptions,
 *            plus anonymized occupied slot times for booking conflict checks.
 * - DOCTOR: receives cross-branch care records & their own clinical message threads.
 * - PHARMACIST: receives prescription queue, allergy verification profiles, and formulary.
 * - ADMIN: receives branch operational KPIs, schedules, and append-only PDPA audit ledger.
 */
export async function fetchScopedHealthPulseState(
  sb: SupabaseClient,
  session: ServerSession
): Promise<HealthPulseDatabaseState> {
  // Always load shared non-PHI clinic catalogs
  const [branchesRes, doctorsRes, settingsRes, icd10Res, formularyRes, symptomsRes] =
    await Promise.all([
      sb.from("branches").select("*").order("is_pilot", { ascending: false }),
      sb.from("doctors").select("*").order("doctor_id", { ascending: true }),
      sb
        .from("clinic_settings")
        .select("key, value_json")
        .in("key", [...PUBLIC_CLINIC_SETTING_KEYS]),
      sb.from("icd10_catalog").select("code, title, plain_label").order("code"),
      sb.from("medication_formulary").select("*").order("medication_id"),
      sb
        .from("symptom_catalog")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("symptom_id", { ascending: true }),
    ])

  for (const r of [
    branchesRes,
    doctorsRes,
    settingsRes,
    icd10Res,
    formularyRes,
    symptomsRes,
  ]) {
    if (r.error) throw new Error(`Supabase query failed: ${r.error.message}`)
  }

  const baseCatalogs = {
    version: 4,
    branches: (branchesRes.data ?? []) as Branch[],
    doctors: hydrateDoctors(doctorsRes.data),
    icd10Catalog: (icd10Res.data ?? []) as Icd10Entry[],
    medicationFormulary: hydrateFormulary(formularyRes.data),
    symptomCatalog: ((symptomsRes.data ?? []) as SymptomCatalogItem[]).map(
      (row) => ({
        ...row,
        is_urgent: Boolean(row.is_urgent),
        sort_order: Number(row.sort_order),
      })
    ),
    clinicSettings: parseClinicSettingsRows(
      settingsRes.data as DbClinicSettingRow[] | null
    ),
  }

  if (session.role === "PATIENT" && session.patientId) {
    const ptId = session.patientId
    const [
      userRes,
      ptRes,
      apptsRes,
      bookedSlotsRes,
      triageRes,
      consultRes,
      recRes,
      msgRes,
      rxRes,
    ] = await Promise.all([
      sb
        .from("users")
        .select(
          "user_id, branch_id, email, full_name, role, phone, mfa_required, is_active, created_at"
        )
        .eq("user_id", session.userId),
      sb.from("patients").select("*").eq("patient_id", ptId),
      sb
        .from("appointments")
        .select("*")
        .eq("patient_id", ptId)
        .order("created_at", { ascending: false }),
      sb
        .from("appointments")
        .select("doctor_id, scheduled_date, scheduled_time")
        .eq("status", "BOOKED"),
      sb
        .from("triage_assessments")
        .select("*")
        .eq("patient_id", ptId)
        .order("created_at", { ascending: false }),
      sb
        .from("consultations")
        .select("*")
        .eq("patient_id", ptId)
        .order("started_at", { ascending: false }),
      sb
        .from("medical_records")
        .select("*")
        .eq("patient_id", ptId)
        .order("created_at", { ascending: false }),
      sb
        .from("messages")
        .select("*")
        .eq("patient_id", ptId)
        .order("sent_at", { ascending: true }),
      sb
        .from("prescriptions")
        .select("*")
        .eq("patient_id", ptId)
        .order("issued_at", { ascending: false }),
    ])

    for (const r of [
      userRes,
      ptRes,
      apptsRes,
      bookedSlotsRes,
      triageRes,
      consultRes,
      recRes,
      msgRes,
      rxRes,
    ]) {
      if (r.error) throw new Error(`Supabase query failed: ${r.error.message}`)
    }

    const rxIds = ((rxRes.data ?? []) as Array<{ prescription_id: string }>).map(
      (r) => r.prescription_id
    )
    const [rxItemsRes, allHolds] = await Promise.all([
      rxIds.length > 0
        ? sb
            .from("prescription_items")
            .select("*")
            .in("prescription_id", rxIds)
            .order("item_id", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      rxIds.length > 0
        ? fetchPrescriptionHolds(sb)
        : Promise.resolve({} as Record<string, HeldPrescriptionRecord>),
    ])
    if (rxItemsRes.error) {
      throw new Error(`Supabase query failed: ${rxItemsRes.error.message}`)
    }
    const ownRxIdSet = new Set(rxIds)
    const scopedHolds: Record<string, HeldPrescriptionRecord> = {}
    for (const [id, rec] of Object.entries(allHolds)) {
      if (ownRxIdSet.has(id)) scopedHolds[id] = rec
    }

    return {
      ...baseCatalogs,
      users: (userRes.data ?? []) as User[],
      patients: hydratePatients(ptRes.data),
      appointments: hydrateAppointments(apptsRes.data),
      bookedSlots: (bookedSlotsRes.data ?? []) as BookedSlotSummary[],
      triageAssessments: hydrateTriages(triageRes.data),
      consultations: (consultRes.data ?? []) as Consultation[],
      medicalRecords: (recRes.data ?? []) as MedicalRecord[],
      messages: (msgRes.data ?? []) as Message[],
      prescriptions: hydratePrescriptions(rxRes.data, rxItemsRes.data),
      heldPrescriptions: scopedHolds,
      auditLogs: [],
    }
  }

  if (session.role === "DOCTOR") {
    const [
      userRes,
      patientsRes,
      apptsRes,
      triageRes,
      consultsRes,
      recordsRes,
      messagesRes,
      rxRes,
      rxItemsRes,
      heldPrescriptions,
    ] = await Promise.all([
      sb
        .from("users")
        .select(
          "user_id, branch_id, email, full_name, role, phone, mfa_required, is_active, created_at"
        )
        .eq("user_id", session.userId),
      sb.from("patients").select("*").order("patient_id", { ascending: true }),
      sb
        .from("appointments")
        .select("*")
        .order("created_at", { ascending: false }),
      sb
        .from("triage_assessments")
        .select("*")
        .order("created_at", { ascending: false }),
      sb
        .from("consultations")
        .select("*")
        .order("started_at", { ascending: false }),
      sb
        .from("medical_records")
        .select("*")
        .order("created_at", { ascending: false }),
      session.doctorId
        ? sb
            .from("messages")
            .select("*")
            .eq("doctor_id", session.doctorId)
            .order("sent_at", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      sb
        .from("prescriptions")
        .select("*")
        .order("issued_at", { ascending: false }),
      sb
        .from("prescription_items")
        .select("*")
        .order("item_id", { ascending: true }),
      fetchPrescriptionHolds(sb),
    ])

    for (const r of [
      userRes,
      patientsRes,
      apptsRes,
      triageRes,
      consultsRes,
      recordsRes,
      messagesRes,
      rxRes,
      rxItemsRes,
    ]) {
      if (r.error) throw new Error(`Supabase query failed: ${r.error.message}`)
    }

    const appointments = hydrateAppointments(apptsRes.data)
    return {
      ...baseCatalogs,
      users: (userRes.data ?? []) as User[],
      patients: hydratePatients(patientsRes.data),
      appointments,
      bookedSlots: appointments
        .filter((a) => a.status === "BOOKED")
        .map((a) => ({
          doctor_id: a.doctor_id,
          scheduled_date: a.scheduled_date,
          scheduled_time: a.scheduled_time,
        })),
      triageAssessments: hydrateTriages(triageRes.data),
      consultations: (consultsRes.data ?? []) as Consultation[],
      medicalRecords: (recordsRes.data ?? []) as MedicalRecord[],
      messages: (messagesRes.data ?? []) as Message[],
      prescriptions: hydratePrescriptions(rxRes.data, rxItemsRes.data),
      heldPrescriptions,
      auditLogs: [],
    }
  }

  if (session.role === "PHARMACIST") {
    const [userRes, patientsRes, rxRes, rxItemsRes, heldPrescriptions] =
      await Promise.all([
        sb
          .from("users")
          .select(
            "user_id, branch_id, email, full_name, role, phone, mfa_required, is_active, created_at"
          )
          .eq("user_id", session.userId),
        sb.from("patients").select("*").order("patient_id", { ascending: true }),
        sb
          .from("prescriptions")
          .select("*")
          .order("issued_at", { ascending: false }),
        sb
          .from("prescription_items")
          .select("*")
          .order("item_id", { ascending: true }),
        fetchPrescriptionHolds(sb),
      ])

    for (const r of [userRes, patientsRes, rxRes, rxItemsRes]) {
      if (r.error) throw new Error(`Supabase query failed: ${r.error.message}`)
    }

    return {
      ...baseCatalogs,
      users: (userRes.data ?? []) as User[],
      patients: hydratePatients(patientsRes.data),
      appointments: [],
      bookedSlots: [],
      triageAssessments: [],
      consultations: [],
      medicalRecords: [],
      messages: [],
      prescriptions: hydratePrescriptions(rxRes.data, rxItemsRes.data),
      heldPrescriptions,
      auditLogs: [],
    }
  }

  // ADMIN role: full operational analytics, schedules, prescriptions & append-only PDPA audit log (no private messages)
  const [
    usersRes,
    patientsRes,
    apptsRes,
    triageRes,
    rxRes,
    rxItemsRes,
    auditsRes,
    heldPrescriptions,
  ] = await Promise.all([
    sb
      .from("users")
      .select(
        "user_id, branch_id, email, full_name, role, phone, mfa_required, is_active, created_at"
      )
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    sb.from("patients").select("*").order("patient_id", { ascending: true }),
    sb
      .from("appointments")
      .select("*")
      .order("created_at", { ascending: false }),
    sb
      .from("triage_assessments")
      .select("*")
      .order("created_at", { ascending: false }),
    sb
      .from("prescriptions")
      .select("*")
      .order("issued_at", { ascending: false }),
    sb
      .from("prescription_items")
      .select("*")
      .order("item_id", { ascending: true }),
    sb
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200),
    fetchPrescriptionHolds(sb),
  ])

  for (const r of [
    usersRes,
    patientsRes,
    apptsRes,
    triageRes,
    rxRes,
    rxItemsRes,
    auditsRes,
  ]) {
    if (r.error) throw new Error(`Supabase query failed: ${r.error.message}`)
  }

  const appointments = hydrateAppointments(apptsRes.data)
  return {
    ...baseCatalogs,
    users: (usersRes.data ?? []) as User[],
    patients: hydratePatients(patientsRes.data),
    appointments,
    bookedSlots: appointments
      .filter((a) => a.status === "BOOKED")
      .map((a) => ({
        doctor_id: a.doctor_id,
        scheduled_date: a.scheduled_date,
        scheduled_time: a.scheduled_time,
      })),
    triageAssessments: hydrateTriages(triageRes.data),
    consultations: [],
    medicalRecords: [],
    messages: [],
    prescriptions: hydratePrescriptions(rxRes.data, rxItemsRes.data),
    heldPrescriptions,
    auditLogs: (auditsRes.data ?? []) as AuditLog[],
  }
}

export async function insertAuditLog(
  sb: SupabaseClient,
  entry: Omit<AuditLog, "audit_id" | "created_at"> & {
    audit_id?: string
    created_at?: string
  }
): Promise<AuditLog> {
  const row: AuditLog = {
    audit_id: entry.audit_id ?? generateClinicalId("aud"),
    actor_user_id: entry.actor_user_id,
    actor_name: entry.actor_name,
    actor_role: entry.actor_role,
    branch_id: entry.branch_id,
    action: entry.action,
    target_entity: entry.target_entity,
    target_id: entry.target_id,
    details: entry.details,
    created_at: entry.created_at ?? new Date().toISOString(),
  }

  const { error } = await sb.from("audit_logs").insert(row)
  if (error) {
    throw new Error(`Failed to write PDPA audit log: ${error.message}`)
  }
  return row
}
