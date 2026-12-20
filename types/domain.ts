/**
 * HealthPulse Domain Types — 1:1 Aligned with Normalized 18-Table Database ERD (Migrations 001 to 005)
 * VitaSync Consultancy (Group 22) | Harmoni Care Polyclinic Network
 */

export type UserRole = "PATIENT" | "DOCTOR" | "PHARMACIST" | "ADMIN"

export type ConsultationMode = "TELEMEDICINE" | "IN_CLINIC"

export type AppointmentStatus =
  | "BOOKED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"

export type TriageUrgency = "LOW" | "MODERATE" | "HIGH" | "EMERGENCY"

export type TriageInferenceMode =
  | "GROQ_LIVE"
  | "LOCAL_FALLBACK"
  | "RED_FLAG_GUARD"

export type PrescriptionStatus = "PENDING" | "VERIFIED" | "DISPENSED"

export type MedicalRecordType = "DIAGNOSIS" | "LAB_ATTACHMENT" | "FOLLOW_UP"

export type AuditAction =
  | "VIEW_EMR"
  | "UPDATE_EMR"
  | "CREATE_RX"
  | "DISPENSE_RX"
  | "BOOK_APPT"
  | "CANCEL_APPT"
  | "RUN_TRIAGE"
  | "UPDATE_PDPA_CONSENT"
  | "EXPORT_REPORT"
  | "TOGGLE_SCHEDULE"

export interface AllergyEntry {
  allergen: string
  reaction: string
  severity: "MILD" | "MODERATE" | "SEVERE"
  verifiedDate: string
  source: "CLINICIAN_CONFIRMED" | "PATIENT_REPORTED"
}

export interface VitalsSnapshot {
  bloodPressure?: string
  heartRateBpm?: number
  temperatureC?: number
  spo2Percent?: number
  recordedAt: string
}

/** Table 1: BRANCHES */
export interface Branch {
  branch_id: string
  code: string
  name: string
  address: string
  phone: string
  operating_hours: string
  is_pilot: boolean
}

export type DataSourceMode = "SUPABASE_LIVE" | "OFFLINE_FALLBACK"

export interface Icd10Entry {
  code: string
  title: string
  plain_label?: string | null
}

export interface MedicationFormularyItem {
  medication_id?: string
  name: string
  genericClass: string
  defaultDosage: string
  defaultFrequency: string
  defaultDuration: number
  defaultQty: number
  defaultInstructions: string
}

export interface SymptomCatalogItem {
  symptom_id: string
  group_key: "common" | "chronic" | "urgent"
  group_title: string
  label: string
  is_urgent: boolean
  sort_order: number
}

export interface ClinicSettings {
  emergency_contact: {
    hospitalName: string
    hospitalShort: string
    phone: string
    emergencyNumber: string
    region: string
  }
  pdpa_policy: {
    version: string
    retentionYears: number
    consentNotice: string
  }
  operating_hours: {
    defaultHours: string
    timezone: string
  }
  kpi_targets: {
    targetTeleconsultPct: number
  }
  network_profile: {
    name: string
    shortName: string
    regionShort: string
    pharmacyName: string
  }
  billing_policy: {
    platformFeeRm: number
    cancelFeeRm: number
    rescheduleFeeRm: number
  }
}

/** Table 2: USERS */
export interface User {
  user_id: string
  branch_id: string
  email: string
  full_name: string
  role: UserRole
  phone: string
  mfa_required?: boolean
  is_active: boolean
  created_at: string
}

/** Table 3: PATIENTS */
export interface Patient {
  patient_id: string
  user_id: string
  mrn: string
  full_name: string
  ic_masked: string
  date_of_birth: string
  age: number
  gender: "Male" | "Female"
  blood_type: string
  primary_branch_id: string
  allergies: AllergyEntry[]
  pdpa_consent_at: string | null
  pdpa_consent_version: string
  consent_triage_ai: boolean
  consent_sms_reminders: boolean
}

/** Table 4: DOCTORS */
export interface Doctor {
  doctor_id: string
  user_id: string
  branch_id: string
  full_name: string
  mmc_reg_no: string
  specialty: string
  consult_fee_rm: number
  teleconsult_enabled: boolean
  available_slots: string[]
  next_available_label: string
}

/** Table 5: APPOINTMENTS */
export interface Appointment {
  appointment_id: string
  patient_id: string
  doctor_id: string
  branch_id: string
  triage_id: string | null
  mode: ConsultationMode
  scheduled_date: string
  scheduled_time: string
  fee_rm: number
  status: AppointmentStatus
  reason: string
  cancelled_at: string | null
  created_at: string
}

export interface RedactedPiiSpan {
  category: string
  replacement: string
  maskedPreview: string
}

/** Table 6: TRIAGE_ASSESSMENTS */
export interface TriageAssessment {
  triage_id: string
  patient_id: string
  sanitized_symptoms: string
  symptom_chips: string[]
  duration_label: string
  age_band: string
  urgency_level: TriageUrgency
  red_flag_triggered: boolean
  red_flag_reasons: string[]
  recommended_specialty: string
  clinical_summary: string
  patient_guidance: string
  disclaimer: string
  inference_mode: TriageInferenceMode
  model_used: string
  latency_ms: number
  pii_fields_scrubbed: number
  scrubbed_categories: string[]
  redacted_spans?: RedactedPiiSpan[]
  clarifying_questions?: string[]
  key_slot_used?: string
  pool_size?: number
  failover_attempts?: number
  imported_to_emr: boolean
  emergency_dismissed_at?: string | null
  created_at: string
}

/** Table 7: CONSULTATIONS */
export interface Consultation {
  consultation_id: string
  appointment_id: string
  doctor_id: string
  patient_id: string
  webrtc_room_id: string
  started_at: string
  ended_at: string | null
  vitals: VitalsSnapshot
  icd10_code: string
  diagnosis_summary: string
  clinical_notes: string
}

/** Table 8: MEDICAL_RECORDS */
export interface MedicalRecord {
  record_id: string
  patient_id: string
  consultation_id: string | null
  author_doctor_id: string
  author_doctor_name: string
  branch_id: string
  record_type: MedicalRecordType
  icd10_code: string
  diagnosis_title: string
  summary_for_patient: string
  clinical_notes: string
  vitals?: VitalsSnapshot
  created_at: string
}

/** Table 9: MESSAGES */
export interface Message {
  message_id: string
  consultation_id: string | null
  patient_id: string
  doctor_id: string
  sender_user_id: string
  sender_name: string
  sender_role: UserRole
  body: string
  is_read: boolean
  sent_at: string
}

/** Table 11: PRESCRIPTION_ITEMS */
export interface PrescriptionItem {
  item_id: string
  prescription_id: string
  medication_name: string
  generic_class: string
  dosage: string
  frequency: string
  duration_days: number
  quantity: number
  instructions: string
}

/** Table 10: PRESCRIPTIONS */
export interface Prescription {
  prescription_id: string
  consultation_id: string | null
  doctor_id: string
  doctor_name: string
  patient_id: string
  patient_name: string
  patient_mrn: string
  pharmacist_id: string | null
  branch_id: string
  rx_code: string
  status: PrescriptionStatus
  allergy_checked: boolean
  allergy_override_reason: string | null
  hold_reason?: string | null
  held_by?: string | null
  held_at?: string | null
  items: PrescriptionItem[]
  issued_at: string
  dispensed_at: string | null
}

/** Table 12: AUDIT_LOGS */
export interface AuditLog {
  audit_id: string
  actor_user_id: string
  actor_name: string
  actor_role: UserRole
  branch_id: string
  action: AuditAction
  target_entity: string
  target_id: string
  details: string
  created_at: string
}

export interface AuthenticatedUser {
  userId: string
  branchId: string
  email: string
  fullName: string
  role: UserRole
  phone: string
  patientId: string | null
  doctorId: string | null
}

export interface SignedInAccountSummary {
  userId: string
  branchId: string
  email: string
  fullName: string
  role: UserRole
  isCurrent: boolean
}

export interface BookedSlotSummary {
  doctor_id: string
  scheduled_date: string
  scheduled_time: string
}

export interface HeldPrescriptionRecord {
  reason: string
  heldAt: string
  heldBy: string
  heldByUserId?: string
}

export interface HealthPulseDatabaseState {
  version: number
  branches: Branch[]
  users: User[]
  patients: Patient[]
  doctors: Doctor[]
  appointments: Appointment[]
  bookedSlots?: BookedSlotSummary[]
  triageAssessments: TriageAssessment[]
  consultations: Consultation[]
  medicalRecords: MedicalRecord[]
  messages: Message[]
  prescriptions: Prescription[]
  heldPrescriptions?: Record<string, HeldPrescriptionRecord>
  auditLogs: AuditLog[]
  icd10Catalog?: Icd10Entry[]
  medicationFormulary?: MedicationFormularyItem[]
  symptomCatalog?: SymptomCatalogItem[]
  clinicSettings?: ClinicSettings
}

export interface TriageApiRequest {
  symptoms: string
  symptomChips: string[]
  durationLabel: string
  ageBand: string
  gender: "Male" | "Female" | "Prefer not to say"
  patientId?: string
}

export interface TriageApiResponse {
  sanitizedSymptoms: string
  urgencyLevel: TriageUrgency
  redFlagTriggered: boolean
  redFlagReasons: string[]
  recommendedSpecialty: string
  clinicalSummaryForDoctor: string
  patientGuidance: string
  disclaimer: string
  inferenceMode: TriageInferenceMode
  modelUsed: string
  latencyMs: number
  piiFieldsScrubbed: number
  scrubbedCategories: string[]
  redactedSpans?: RedactedPiiSpan[]
  clarifyingQuestions?: string[]
  keySlotUsed?: string
  poolSize?: number
  failoverAttempts?: number
  savedAssessment?: TriageAssessment
  savedAudit?: AuditLog
  persistedToSupabase?: boolean
}

export interface GroqKeySlotStatus {
  slot: string
  status: "READY" | "COOLDOWN"
  cooldownRemainingSec: number
}

export interface GroqPoolHealthResponse {
  poolSize: number
  readyCount: number
  activeSlots: GroqKeySlotStatus[]
  defaultModel: string
}
