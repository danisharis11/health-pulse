"use client"

import * as React from "react"
import {
  BuildingsIcon,
  CheckCircleIcon,
  MicrophoneIcon,
  MicrophoneSlashIcon,
  ShieldWarningIcon,
  TrashIcon,
  VideoCameraIcon,
  VideoCameraSlashIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import type {
  DoctorAmbientSoapOutput,
  DoctorEmrDigestOutput,
  DoctorVisitSummaryOutput,
} from "@/lib/groq/clinical-assist-schemas"
import type { ClinicalAssistTelemetry } from "@/lib/groq/clinical-assist-service"

import { AllergyBanner } from "@/components/shared/allergy-banner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { useLocalMedia } from "@/hooks/use-local-media"
import { ageToBand } from "@/lib/clinic-defaults"
import {
  checkAllergyConflict,
  findSafeAllergyAlternative,
  formatFrequencyPlain,
  formatShortName,
  formatShortTimestamp,
  getMalaysiaTodayIso,
  getPersonInitials,
} from "@/lib/format"
import type {
  Appointment,
  AuditLog,
  HealthPulseDatabaseState,
  Icd10Entry,
  MedicationFormularyItem,
} from "@/types/domain"

interface DraftRxItem {
  id: string
  medicationName: string
  genericClass: string
  dosage: string
  frequency: string
  durationDays: number
  quantity: number
  instructions: string
}

interface PatientChartPreset {
  bp: string
  hr: string
  temp: string
  spo2: string
  icd10Code: string
  clinicalNotes: string
  summaryForPatient: string
  selectedMedName: string
  draftItems: DraftRxItem[]
}

/**
 * Authentic clinical chart initialization:
 * - For COMPLETED visits: hydrates strictly from the real signed consultation & EMR stored in Supabase.
 * - For active BOOKED visits: starts clean/blank (zero fabricated normal vitals or auto-prescribed drugs);
 *   clinician records real observations or imports the patient's live pre-triage summary.
 */
function buildDynamicChartDefaults(
  appt: Appointment | undefined,
  dbState: HealthPulseDatabaseState,
  icd10Catalog: readonly Icd10Entry[],
  formulary: readonly MedicationFormularyItem[]
): PatientChartPreset {
  if (appt?.status === "COMPLETED") {
    const savedConsult = dbState.consultations.find(
      (c) => c.appointment_id === appt.appointment_id
    )
    const savedRecord = savedConsult
      ? dbState.medicalRecords.find(
          (r) => r.consultation_id === savedConsult.consultation_id
        )
      : undefined
    const savedRx = savedConsult
      ? dbState.prescriptions.find(
          (p) => p.consultation_id === savedConsult.consultation_id
        )
      : undefined

    return {
      bp: savedConsult?.vitals?.bloodPressure
        ? savedConsult.vitals.bloodPressure.replace(/\s*mmHg$/i, "").trim()
        : "",
      hr: savedConsult?.vitals?.heartRateBpm
        ? String(savedConsult.vitals.heartRateBpm)
        : "",
      temp: savedConsult?.vitals?.temperatureC
        ? String(savedConsult.vitals.temperatureC)
        : "",
      spo2: savedConsult?.vitals?.spo2Percent
        ? String(savedConsult.vitals.spo2Percent)
        : "",
      icd10Code: savedConsult?.icd10_code || "",
      clinicalNotes: savedConsult?.clinical_notes || "",
      summaryForPatient: savedRecord?.summary_for_patient || "",
      selectedMedName: formulary[0]?.name ?? "",
      draftItems: (savedRx?.items ?? []).map((item) => ({
        id: item.item_id,
        medicationName: item.medication_name,
        genericClass: item.generic_class,
        dosage: item.dosage,
        frequency: item.frequency,
        durationDays: item.duration_days,
        quantity: item.quantity,
        instructions: item.instructions,
      })),
    }
  }

  return {
    bp: "",
    hr: "",
    temp: "",
    spo2: "",
    icd10Code: "",
    clinicalNotes: "",
    summaryForPatient: "",
    selectedMedName: formulary[0]?.name ?? "",
    draftItems: [],
  }
}

const DOCTOR_DRAFTS_STORAGE_KEY = "healthpulse-doctor-drafts-v1"

function formatTitleCase(raw: string): string {
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase()
}

function formatQueueDateShort(isoDate: string): string {
  try {
    const dt = new Date(`${isoDate}T00:00:00+08:00`)
    if (Number.isNaN(dt.getTime())) return isoDate
    return new Intl.DateTimeFormat("en-MY", {
      timeZone: "Asia/Kuala_Lumpur",
      day: "numeric",
      month: "short",
    }).format(dt)
  } catch {
    return isoDate
  }
}

function CallDurationTimer({ active }: { active: boolean }) {
  const [seconds, setSeconds] = React.useState(0)

  React.useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      setSeconds((s) => s + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [active])

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0")
  const ss = String(seconds % 60).padStart(2, "0")
  if (!active) {
    return (
      <span className="text-[13px] text-muted-foreground tabular-nums">
        {mm}:{ss} · {seconds === 0 ? "Ready to join" : "Paused"}
      </span>
    )
  }
  return (
    <span className="text-[13px] font-medium text-clinical-emerald tabular-nums">
      {mm}:{ss} · Live
    </span>
  )
}

/**
 * Doctor Guided 2-Pane / 2-Tab Clinical Workspace (v3)
 * - Compact horizontal Patient Queue Strip with full per-patient chart state sync
 * - Single-row flush sticky AllergyBanner
 * - Left pane (col-span-5): Consult & Triage | EMR History & BP Trend
 * - Right pane (col-span-7): Guided 2-Tab Charting (1. Assessment & Notes | 2. E-Prescription)
 *   with flush non-sticky action footer (ZERO overlap, 100% above fold on 1440x900 & 1280x800)
 */
export function DoctorWorkspaceView() {
  const {
    state,
    clinicSettings,
    heldPrescriptions,
    activeDoctorId,
    icd10Catalog,
    medicationFormulary,
    ingestAuditLog,
    markTriageImported,
    startConsultationCall,
    completeConsultationAndPrescribe,
    setActivePatientId,
    handleSessionExpired,
  } = useHealthPulse()

  const myActiveQueue = state.appointments.filter(
    (a) =>
      a.doctor_id === activeDoctorId &&
      (a.status === "BOOKED" || a.status === "IN_PROGRESS")
  )
  const allActiveQueue = state.appointments.filter(
    (a) => a.status === "BOOKED" || a.status === "IN_PROGRESS"
  )
  const [queueScope, setQueueScope] = React.useState<"mine" | "all">(() =>
    myActiveQueue.length > 0 ? "mine" : "all"
  )
  const activeQueue = queueScope === "mine" ? myActiveQueue : allActiveQueue
  const scopedAppointments =
    queueScope === "mine"
      ? state.appointments.filter((a) => a.doctor_id === activeDoctorId)
      : state.appointments
  const pastQueue = scopedAppointments.filter(
    (a) => a.status === "COMPLETED" || a.status === "CANCELLED"
  )
  const [showPastQueue, setShowPastQueue] = React.useState(false)

  // Per-appointment draft preservation so switching patients never drops unsaved clinical edits
  const draftsByApptRef = React.useRef<
    Record<
      string,
      PatientChartPreset & { recordedOverrideReason: string | null }
    >
  >({})

  const initialAppt =
    myActiveQueue[0] ?? allActiveQueue[0] ?? scopedAppointments[0] ?? state.appointments[0]
  const initialPreset = buildDynamicChartDefaults(
    initialAppt,
    state,
    icd10Catalog,
    medicationFormulary
  )

  const [selectedApptId, setSelectedApptId] = React.useState<string>(
    initialAppt?.appointment_id ?? ""
  )

  // Progressive disclosure tabs & collapsible video state (Choice 3A: calm neutral collapsed default)
  const [mobilePane, setMobilePane] = React.useState<"consult" | "chart">(
    "consult"
  )
  const [leftTab, setLeftTab] = React.useState<"consult" | "emr">("consult")
  const [rightTab, setRightTab] = React.useState<"notes" | "rx">("notes")
  const [videoExpanded, setVideoExpanded] = React.useState(false)
  const [showVideoVitals, setShowVideoVitals] = React.useState(false)
  const todayIso = React.useMemo(() => getMalaysiaTodayIso(), [])

  // Video controls state (starts at 00:00 Ready to join until clinician clicks Start call)
  const [callActive, setCallActive] = React.useState(false)
  const [micOn, setMicOn] = React.useState(true)
  const [camOn, setCamOn] = React.useState(true)
  const doctorMedia = useLocalMedia()
  const doctorVideoRef = React.useRef<HTMLVideoElement | null>(null)

  React.useEffect(() => {
    const el = doctorVideoRef.current
    if (el) {
      el.srcObject = doctorMedia.stream
    }
  }, [doctorMedia.stream, videoExpanded, camOn])

  // Clinical form state (synced cleanly per patient & persisted in sessionStorage)
  const [bp, setBp] = React.useState(initialPreset.bp)
  const [hr, setHr] = React.useState(initialPreset.hr)
  const [temp, setTemp] = React.useState(initialPreset.temp)
  const [spo2, setSpo2] = React.useState(initialPreset.spo2)
  const [icd10Code, setIcd10Code] = React.useState(initialPreset.icd10Code)
  const [clinicalNotes, setClinicalNotes] = React.useState(
    initialPreset.clinicalNotes
  )
  const [summaryForPatient, setSummaryForPatient] = React.useState(
    initialPreset.summaryForPatient
  )

  // E-Prescription draft tray
  const [selectedMedName, setSelectedMedName] = React.useState<string>(
    initialPreset.selectedMedName
  )
  const [draftItems, setDraftItems] = React.useState<DraftRxItem[]>(
    initialPreset.draftItems
  )

  // F7 & F15: Inline validation error state (never fabricate vitals)
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({})
  // F10: Final clinician sign-off confirmation dialog + signing state (F5)
  const [signConfirmOpen, setSignConfirmOpen] = React.useState(false)
  const [signing, setSigning] = React.useState(false)
  // F9: Non-destructive Undo for Structure SOAP rewrite
  const [notesBeforeSoap, setNotesBeforeSoap] = React.useState<string | null>(
    null
  )

  // Post-Sign inline handoff banner
  const [signedBanner, setSignedBanner] = React.useState<{
    rxCode: string | null
    patientName: string
  } | null>(null)

  // Hard-stop allergy conflict modal state
  const [allergyConflictModal, setAllergyConflictModal] = React.useState<{
    med: MedicationFormularyItem
    allergen: string
    severity: string
    reaction: string
  } | null>(null)
  const [overrideReason, setOverrideReason] = React.useState("")
  const [recordedOverrideReason, setRecordedOverrideReason] = React.useState<
    string | null
  >(null)

  // Feature E: 5-Second Cross-Branch EMR Digest state
  const [loadingDigest, setLoadingDigest] = React.useState(false)
  const [emrDigest, setEmrDigest] = React.useState<{
    data: DoctorEmrDigestOutput
    telemetry: ClinicalAssistTelemetry
  } | null>(null)

  // Feature A: Bilingual Visit Summary (EN/BM) & SOAP Draft state
  const [loadingSummaryDraft, setLoadingSummaryDraft] = React.useState(false)
  const [summaryDialogOpen, setSummaryDialogOpen] = React.useState(false)
  const [soapAppliedFromSummary, setSoapAppliedFromSummary] =
    React.useState(false)
  const [summaryDraft, setSummaryDraft] = React.useState<{
    data: DoctorVisitSummaryOutput
    telemetry: ClinicalAssistTelemetry
  } | null>(null)
  const [loadingAmbientSoap, setLoadingAmbientSoap] = React.useState(false)
  const [ambientSoap, setAmbientSoap] =
    React.useState<DoctorAmbientSoapOutput | null>(null)

  const selectedAppt =
    state.appointments.find((a) => a.appointment_id === selectedApptId) ??
    activeQueue[0] ??
    scopedAppointments[0] ??
    state.appointments[0]

  // Auto-select incoming live booking if doctor opened workspace with an empty queue
  React.useEffect(() => {
    const nextId = selectedAppt?.appointment_id
    if (!selectedApptId && nextId) {
      queueMicrotask(() => setSelectedApptId(nextId))
    }
  }, [selectedApptId, selectedAppt?.appointment_id])

  // P0 F1: Keep HealthPulseContext activePatientId synced with currently open patient so Clinical Copilot is always accurate
  React.useEffect(() => {
    if (selectedAppt?.patient_id) {
      setActivePatientId(selectedAppt.patient_id)
    }
  }, [selectedAppt?.patient_id, setActivePatientId])

  const patient = state.patients.find(
    (p) => p.patient_id === selectedAppt?.patient_id
  )
  const doctor =
    state.doctors.find((d) => d.doctor_id === activeDoctorId) ??
    state.doctors.find((d) => d.doctor_id === selectedAppt?.doctor_id)
  const linkedTriage = selectedAppt?.triage_id
    ? state.triageAssessments.find(
        (t) => t.triage_id === selectedAppt.triage_id
      )
    : state.triageAssessments.find(
        (t) => t.patient_id === selectedAppt?.patient_id
      )

  const pastRecords = state.medicalRecords.filter(
    (r) => r.patient_id === patient?.patient_id
  )

  const nextQueuedAppt = activeQueue.find(
    (a) => a.appointment_id !== selectedAppt?.appointment_id
  )

  // F8: Hydrate per-appointment drafts from sessionStorage on mount
  const hydratedDraftsRef = React.useRef(false)
  React.useEffect(() => {
    if (hydratedDraftsRef.current) return
    hydratedDraftsRef.current = true
    try {
      const raw = window.sessionStorage.getItem(DOCTOR_DRAFTS_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Record<
        string,
        PatientChartPreset & { recordedOverrideReason: string | null }
      >
      if (parsed && typeof parsed === "object") {
        draftsByApptRef.current = parsed
        const saved = selectedApptId ? parsed[selectedApptId] : undefined
        if (saved) {
          queueMicrotask(() => {
            setBp(saved.bp)
            setHr(saved.hr)
            setTemp(saved.temp)
            setSpo2(saved.spo2)
            setIcd10Code(saved.icd10Code)
            setClinicalNotes(saved.clinicalNotes)
            setSummaryForPatient(saved.summaryForPatient)
            setSelectedMedName(saved.selectedMedName)
            setDraftItems(saved.draftItems)
            setRecordedOverrideReason(saved.recordedOverrideReason ?? null)
          })
        }
      }
    } catch {
      // Ignore storage parse failures
    }
  }, [selectedApptId])

  // F8: Persist current appointment draft to sessionStorage whenever fields update
  React.useEffect(() => {
    if (!hydratedDraftsRef.current || !selectedApptId) return
    draftsByApptRef.current[selectedApptId] = {
      bp,
      hr,
      temp,
      spo2,
      icd10Code,
      clinicalNotes,
      summaryForPatient,
      selectedMedName,
      draftItems,
      recordedOverrideReason,
    }
    try {
      window.sessionStorage.setItem(
        DOCTOR_DRAFTS_STORAGE_KEY,
        JSON.stringify(draftsByApptRef.current)
      )
    } catch {
      // Ignore quota errors
    }
  }, [
    selectedApptId,
    bp,
    hr,
    temp,
    spo2,
    icd10Code,
    clinicalNotes,
    summaryForPatient,
    selectedMedName,
    draftItems,
    recordedOverrideReason,
  ])

  // F12: Dynamically evaluate allergy conflicts from current staged draftItems
  const activeAllergyConflicts = React.useMemo(() => {
    if (!patient) return []
    return draftItems.filter((item) =>
      Boolean(
        checkAllergyConflict(
          item.medicationName,
          item.genericClass,
          patient.allergies
        )
      )
    )
  }, [draftItems, patient])

  // F12: Clear stale recordedOverrideReason automatically if all conflicting medications were removed
  React.useEffect(() => {
    if (activeAllergyConflicts.length === 0 && recordedOverrideReason) {
      queueMicrotask(() => setRecordedOverrideReason(null))
    }
  }, [activeAllergyConflicts.length, recordedOverrideReason])

  const getBranchName = (id: string) =>
    state.branches.find((b) => b.branch_id === id)?.name || id
  const getBranchCode = (id: string) =>
    state.branches.find((b) => b.branch_id === id)?.code || id

  const clearFieldError = (field: string) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const isTeleconsultAppt = selectedAppt?.mode === "TELEMEDICINE"

  const validateVitals = (): {
    valid: boolean
    errors: Record<string, string>
    parsed?: {
      bloodPressure?: string
      heartRateBpm?: number
      temperatureC?: number
      spo2Percent?: number
    }
  } => {
    const errors: Record<string, string> = {}
    const parsed: {
      bloodPressure?: string
      heartRateBpm?: number
      temperatureC?: number
      spo2Percent?: number
    } = {}

    const bpTrim = bp.trim()
    if (bpTrim) {
      const bpMatch = bpTrim.match(/^(\d{2,3})\s*\/\s*(\d{2,3})(?:\s*mmHg)?$/i)
      if (!bpMatch) {
        errors.bp = "Use systolic/diastolic format (e.g. 120/80)."
      } else {
        const sys = Number(bpMatch[1])
        const dia = Number(bpMatch[2])
        if (sys < 60 || sys > 260 || dia < 30 || dia > 160 || dia >= sys) {
          errors.bp = "BP must be 60–260 / 30–160 mmHg."
        } else {
          parsed.bloodPressure = `${bpMatch[1]}/${bpMatch[2]}`
        }
      }
    } else if (!isTeleconsultAppt) {
      errors.bp = "Required for in-clinic visits (e.g. 120/80)."
    }

    const hrTrim = hr.trim()
    if (hrTrim) {
      const hrNum = Number(hrTrim)
      if (Number.isNaN(hrNum) || hrNum < 30 || hrNum > 220) {
        errors.hr = "Heart rate must be 30–220 bpm."
      } else {
        parsed.heartRateBpm = Math.round(hrNum)
      }
    } else if (!isTeleconsultAppt) {
      errors.hr = "Required for in-clinic visits (30–220 bpm)."
    }

    const tempTrim = temp.trim()
    if (tempTrim) {
      const tempNum = Number(tempTrim)
      if (Number.isNaN(tempNum) || tempNum < 34.0 || tempNum > 43.0) {
        errors.temp = "Temperature must be 34.0–43.0 °C."
      } else {
        parsed.temperatureC = Number(tempNum.toFixed(1))
      }
    } else if (!isTeleconsultAppt) {
      errors.temp = "Required for in-clinic visits (34.0–43.0 °C)."
    }

    const spo2Trim = spo2.trim()
    if (spo2Trim) {
      const spo2Num = Number(spo2Trim)
      if (Number.isNaN(spo2Num) || spo2Num < 50 || spo2Num > 100) {
        errors.spo2 = "SpO₂ must be 50–100%."
      } else {
        parsed.spo2Percent = Math.round(spo2Num)
      }
    } else if (!isTeleconsultAppt) {
      errors.spo2 = "Required for in-clinic visits (50–100%)."
    }

    if (Object.keys(errors).length > 0) {
      return { valid: false, errors }
    }
    return {
      valid: true,
      errors: {},
      parsed,
    }
  }

  const formattedVitalsSummary = React.useMemo(() => {
    const parts: string[] = []
    if (bp.trim()) parts.push(`BP ${bp.trim()}`)
    if (hr.trim()) parts.push(`HR ${hr.trim()} bpm`)
    if (temp.trim()) parts.push(`${temp.trim()}°C`)
    if (spo2.trim()) parts.push(`SpO₂ ${spo2.trim()}%`)
    return parts.length > 0
      ? parts.join(" · ")
      : isTeleconsultAppt
        ? "No home vitals recorded (video visit)"
        : "Vitals pending"
  }, [bp, hr, temp, spo2, isTeleconsultAppt])

  const handleSelectAppointment = (appointmentId: string) => {
    if (selectedApptId) {
      draftsByApptRef.current[selectedApptId] = {
        bp,
        hr,
        temp,
        spo2,
        icd10Code,
        clinicalNotes,
        summaryForPatient,
        selectedMedName,
        draftItems,
        recordedOverrideReason,
      }
    }

    const nextAppt = state.appointments.find(
      (a) => a.appointment_id === appointmentId
    )
    const savedDraft = draftsByApptRef.current[appointmentId]
    const preset =
      savedDraft ??
      buildDynamicChartDefaults(
        nextAppt,
        state,
        icd10Catalog,
        medicationFormulary
      )
    setSelectedApptId(appointmentId)
    if (nextAppt) {
      setActivePatientId(nextAppt.patient_id)
    }
    setBp(preset.bp)
    setHr(preset.hr)
    setTemp(preset.temp)
    setSpo2(preset.spo2)
    setIcd10Code(preset.icd10Code)
    setClinicalNotes(preset.clinicalNotes)
    setSummaryForPatient(preset.summaryForPatient)
    setSelectedMedName(preset.selectedMedName)
    setDraftItems(preset.draftItems)
    setRecordedOverrideReason(savedDraft?.recordedOverrideReason ?? null)
    setFormErrors({})
    setCallActive(false)
    setVideoExpanded(false)
    setShowVideoVitals(false)
    setEmrDigest(null)
    setSummaryDraft(null)
    setAmbientSoap(null)
    setNotesBeforeSoap(null)
    setSummaryDialogOpen(false)
    setSignConfirmOpen(false)
    setSignedBanner(null)
    setRightTab("notes")
  }

  const updateDraftItem = (
    itemId: string,
    patch: Partial<
      Pick<DraftRxItem, "dosage" | "frequency" | "durationDays" | "quantity">
    >
  ) => {
    setDraftItems((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item))
    )
  }

  const handleStructureShorthand = async () => {
    const raw = clinicalNotes.trim()
    if (raw.length < 5) {
      setFormErrors((prev) => ({
        ...prev,
        clinicalNotes:
          "Enter at least brief shorthand clinical notes before structuring.",
      }))
      return
    }
    setLoadingAmbientSoap(true)
    try {
      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "doctor-ambient-soap",
          rawShorthand: raw,
          patientId: patient?.patient_id,
          vitals: {
            bloodPressure: bp.trim() || undefined,
            heartRateBpm: hr.trim() || undefined,
            temperatureC: temp.trim() || undefined,
            spo2Percent: spo2.trim() || undefined,
          },
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      if (!res.ok) throw new Error("Ambient SOAP assist failed")
      const json = (await res.json()) as {
        data: DoctorAmbientSoapOutput
      }
      setNotesBeforeSoap(clinicalNotes)
      setAmbientSoap(json.data)
      setClinicalNotes(json.data.structuredNotes)
      clearFieldError("clinicalNotes")
      toast.success(
        "Shorthand structured into SOAP. Click Undo rewrite anytime."
      )
    } catch {
      toast.error("Unable to structure notes right now.")
    } finally {
      setLoadingAmbientSoap(false)
    }
  }

  const handleGenerateEmrDigest = async () => {
    if (!patient || pastRecords.length === 0) return
    setLoadingDigest(true)
    try {
      const ageBand = ageToBand(patient.age)

      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "doctor-emr-digest",
          patientId: patient.patient_id,
          actorDoctorId: doctor?.doctor_id,
          ageBand,
          allergies: patient.allergies.map((a) => ({
            allergen: a.allergen,
            severity: a.severity,
          })),
          records: pastRecords.map((r) => ({
            branchCode: getBranchCode(r.branch_id),
            dateLabel: formatShortTimestamp(r.created_at),
            icd10Code: r.icd10_code,
            diagnosisTitle: r.diagnosis_title,
            bloodPressure: r.vitals?.bloodPressure,
            clinicalNotes: r.clinical_notes,
          })),
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      if (!res.ok) throw new Error("Digest request failed")
      const json = (await res.json()) as {
        data: DoctorEmrDigestOutput
        telemetry: ClinicalAssistTelemetry
        savedAudit?: AuditLog
      }
      if (json.savedAudit) {
        ingestAuditLog(json.savedAudit)
      }
      setEmrDigest(json)
      toast.success("Cross-branch EMR digest ready.")
    } catch {
      toast.error("Unable to compile EMR digest right now.")
    } finally {
      setLoadingDigest(false)
    }
  }

  const handleDraftBilingualSummary = async () => {
    const vitalsCheck = validateVitals()
    const nextErrors: Record<string, string> = { ...vitalsCheck.errors }
    if (!icd10Code) {
      nextErrors.icd10Code = "Select a primary ICD-10 diagnosis first."
    }
    if (!clinicalNotes.trim()) {
      nextErrors.clinicalNotes =
        "Enter brief consultation notes before drafting a summary."
    }
    if (Object.keys(nextErrors).length > 0 || !vitalsCheck.parsed) {
      setFormErrors(nextErrors)
      setRightTab("notes")
      toast.error("Review highlighted clinical fields first.")
      return
    }
    setFormErrors({})
    setLoadingSummaryDraft(true)
    try {
      const icdEntry = icd10Catalog.find((i) => i.code === icd10Code)
      if (!icdEntry) return
      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "doctor-visit-summary",
          icd10Code: icdEntry.code,
          diagnosisTitle: icdEntry.title,
          clinicalNotes: clinicalNotes.trim(),
          vitals: {
            bloodPressure: vitalsCheck.parsed.bloodPressure ?? "Not recorded",
            heartRateBpm: vitalsCheck.parsed.heartRateBpm ?? "Not recorded",
            temperatureC: vitalsCheck.parsed.temperatureC ?? "Not recorded",
            spo2Percent: vitalsCheck.parsed.spo2Percent ?? "Not recorded",
          },
          medications: draftItems.map((i) => ({
            name: i.medicationName,
            dosage: i.dosage,
            frequency: i.frequency,
            durationDays: i.durationDays,
          })),
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      if (!res.ok) throw new Error("Summary draft request failed")
      const json = (await res.json()) as {
        data: DoctorVisitSummaryOutput
        telemetry: ClinicalAssistTelemetry
      }
      setSummaryDraft(json)
      setSoapAppliedFromSummary(false)
      setSummaryDialogOpen(true)
      toast.success("Bilingual EN/BM summary & SOAP draft ready.")
    } catch {
      toast.error("Unable to draft bilingual summary right now.")
    } finally {
      setLoadingSummaryDraft(false)
    }
  }

  const handleImportTriage = () => {
    if (!linkedTriage) return
    setClinicalNotes((prev) =>
      prev.includes("[Pre-Triage")
        ? prev
        : `[Pre-Triage ${linkedTriage.urgency_level}] ${linkedTriage.clinical_summary}\n\n${prev}`
    )
    markTriageImported(linkedTriage.triage_id)
    setRightTab("notes")
    toast.success("Pre-triage summary imported into consultation notes.")
  }

  const addDraftMedication = (
    med: MedicationFormularyItem,
    bypassAllergyCheck = false
  ) => {
    if (
      draftItems.some(
        (d) => d.medicationName.toLowerCase() === med.name.toLowerCase()
      )
    ) {
      toast.info(
        `${med.name} is already staged. Adjust its dosage or quantity directly below.`
      )
      return
    }
    if (!bypassAllergyCheck && patient) {
      const conflict = checkAllergyConflict(
        med.name,
        med.genericClass,
        patient.allergies
      )
      if (conflict) {
        setOverrideReason("")
        setAllergyConflictModal({
          med,
          allergen: conflict.allergen,
          severity: conflict.severity,
          reaction: conflict.reaction,
        })
        return
      }
    }

    setDraftItems((prev) => [
      ...prev,
      {
        id: `draft-${Date.now()}-${prev.length + 1}`,
        medicationName: med.name,
        genericClass: med.genericClass,
        dosage: med.defaultDosage,
        frequency: med.defaultFrequency,
        durationDays: med.defaultDuration,
        quantity: med.defaultQty,
        instructions: med.defaultInstructions,
      },
    ])
    toast.success(`Added ${med.name} to e-prescription list.`)
  }

  const requestSignAndDispatch = () => {
    if (!selectedAppt || !patient || !doctor) return
    if (selectedAppt.status === "COMPLETED") {
      toast.info("This consultation has already been signed and locked.")
      return
    }
    const vitalsCheck = validateVitals()
    const nextErrors: Record<string, string> = { ...vitalsCheck.errors }
    if (!icd10Code) {
      nextErrors.icd10Code = "Select a primary ICD-10 diagnosis before signing."
    }
    if (!clinicalNotes.trim()) {
      nextErrors.clinicalNotes = "Clinical notes are required before signing."
    }
    if (!summaryForPatient.trim()) {
      nextErrors.summaryForPatient =
        "Patient visit summary is required before signing."
    }
    if (Object.keys(nextErrors).length > 0 || !vitalsCheck.parsed) {
      setFormErrors(nextErrors)
      setRightTab("notes")
      setMobilePane("chart")
      const hasVitalErr = Boolean(
        nextErrors.bp || nextErrors.hr || nextErrors.temp || nextErrors.spo2
      )
      toast.error(
        hasVitalErr
          ? "Complete the highlighted vital signs and assessment fields before signing."
          : "Complete the highlighted assessment fields before signing."
      )
      const firstId = nextErrors.bp
        ? "vitals-bp"
        : nextErrors.hr
          ? "vitals-hr"
          : nextErrors.temp
            ? "vitals-temp"
            : nextErrors.spo2
              ? "vitals-spo2"
              : nextErrors.icd10Code
                ? "doctor-icd10"
                : nextErrors.clinicalNotes
                  ? "doctor-notes"
                  : "doctor-patient-summary"
      requestAnimationFrame(() => {
        const el = document.getElementById(firstId)
        el?.scrollIntoView({ behavior: "smooth", block: "center" })
        el?.focus()
      })
      return
    }
    setFormErrors({})
    setSignConfirmOpen(true)
  }

  const confirmSignAndDispatch = async () => {
    if (!selectedAppt || !patient || !doctor || signing) return
    const vitalsCheck = validateVitals()
    if (!vitalsCheck.valid || !vitalsCheck.parsed) {
      setFormErrors(vitalsCheck.errors)
      setSignConfirmOpen(false)
      setRightTab("notes")
      return
    }
    const icdEntry = icd10Catalog.find((i) => i.code === icd10Code)
    if (!icdEntry) {
      setFormErrors((prev) => ({
        ...prev,
        icd10Code: "Select a primary ICD-10 diagnosis before signing.",
      }))
      setSignConfirmOpen(false)
      setRightTab("notes")
      return
    }

    const effectiveOverride =
      activeAllergyConflicts.length > 0 ? recordedOverrideReason : null

    setSigning(true)
    try {
      const result = await completeConsultationAndPrescribe({
        appointmentId: selectedAppt.appointment_id,
        doctorId: doctor.doctor_id,
        patientId: patient.patient_id,
        branchId: selectedAppt.branch_id,
        icd10Code: icdEntry.code,
        diagnosisTitle: icdEntry.title,
        summaryForPatient: summaryForPatient.trim(),
        clinicalNotes: clinicalNotes.trim(),
        vitals: {
          ...(vitalsCheck.parsed.bloodPressure
            ? { bloodPressure: `${vitalsCheck.parsed.bloodPressure} mmHg` }
            : {}),
          ...(vitalsCheck.parsed.heartRateBpm !== undefined
            ? { heartRateBpm: vitalsCheck.parsed.heartRateBpm }
            : {}),
          ...(vitalsCheck.parsed.temperatureC !== undefined
            ? { temperatureC: vitalsCheck.parsed.temperatureC }
            : {}),
          ...(vitalsCheck.parsed.spo2Percent !== undefined
            ? { spo2Percent: vitalsCheck.parsed.spo2Percent }
            : {}),
          recordedAt: new Date().toISOString(),
        },
        items: draftItems.map((i) => ({
          medicationName: i.medicationName,
          genericClass: i.genericClass,
          dosage: i.dosage,
          frequency: i.frequency,
          durationDays: i.durationDays,
          quantity: i.quantity,
          instructions: i.instructions,
        })),
        allergyOverrideReason: effectiveOverride,
      })

      setSignConfirmOpen(false)
      if (!result) return
      setSignedBanner({
        rxCode: result.prescription?.rx_code ?? null,
        patientName: patient.full_name,
      })
    } finally {
      setSigning(false)
    }
  }

  const isCompletedAppt = selectedAppt?.status === "COMPLETED"
  const safeAltFormularyMed =
    allergyConflictModal && patient
      ? findSafeAllergyAlternative(
          allergyConflictModal.allergen,
          allergyConflictModal.med.genericClass,
          medicationFormulary,
          patient.allergies
        )
      : null

  if (!patient || !selectedAppt) {
    return (
      <Card size="sm">
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          No active appointments in the doctor queue.
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      <h1 className="sr-only">
        Doctor teleconsultation, EMR and e-prescription workspace
      </h1>

      {/* 1. COMPACT HORIZONTAL PATIENT QUEUE STRIP (With Mobile Right-Edge Scroll Fade Cue) */}
      <div className="relative">
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 pr-6 lg:pr-0">
          <div
            role="group"
            aria-label="Filter clinician queue scope"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-secondary p-0.5"
          >
            <button
              type="button"
              aria-pressed={queueScope === "mine"}
              onClick={() => setQueueScope("mine")}
              className={`min-h-11 cursor-pointer rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8.5 sm:px-2 ${
                queueScope === "mine"
                  ? "border-surface-elevated-border bg-surface-elevated font-semibold text-foreground shadow-2xs"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              My queue{" "}
              <span className="ml-0.5 text-muted-foreground tabular-nums">
                {myActiveQueue.length}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={queueScope === "all"}
              onClick={() => setQueueScope("all")}
              className={`min-h-11 cursor-pointer rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8.5 sm:px-2 ${
                queueScope === "all"
                  ? "border-surface-elevated-border bg-surface-elevated font-semibold text-foreground shadow-2xs"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              All clinics{" "}
              <span className="ml-0.5 text-muted-foreground tabular-nums">
                {allActiveQueue.length}
              </span>
            </button>
          </div>
          {(showPastQueue ? scopedAppointments : activeQueue).map((appt) => {
            const pt = state.patients.find(
              (p) => p.patient_id === appt.patient_id
            )
            const triage = appt.triage_id
              ? state.triageAssessments.find(
                  (t) => t.triage_id === appt.triage_id
                )
              : null
            const isSelected = appt.appointment_id === selectedAppt.appointment_id
            return (
              <button
                key={appt.appointment_id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectAppointment(appt.appointment_id)}
                className={`flex min-h-11 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-9.5 ${
                  isSelected
                    ? "border-primary/40 bg-accent"
                    : "border-border bg-card hover:border-input"
                }`}
              >
                <span className="text-[13px] font-medium text-primary tabular-nums">
                  {appt.scheduled_date !== todayIso && appt.status === "BOOKED"
                    ? `${formatQueueDateShort(appt.scheduled_date)} · `
                    : ""}
                  {appt.scheduled_time}
                </span>
                <span className="text-[13.5px] font-medium whitespace-nowrap text-foreground">
                  {pt ? formatShortName(pt.full_name) : appt.patient_id}
                </span>
                <span className="text-xs whitespace-nowrap text-muted-foreground">
                  {getBranchCode(appt.branch_id)} ·{" "}
                  {appt.mode === "TELEMEDICINE" ? "Video" : "Clinic"}
                  {triage ? ` · ${formatTitleCase(triage.urgency_level)}` : ""}
                  {appt.scheduled_date < todayIso && appt.status === "BOOKED"
                    ? " · Overdue"
                    : ""}
                  {appt.status !== "BOOKED"
                    ? ` · ${formatTitleCase(appt.status)}`
                    : ""}
                </span>
              </button>
            )
          })}
          {pastQueue.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPastQueue((v) => !v)}
              className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-transparent bg-secondary/75 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9.5"
            >
              {showPastQueue
                ? "Hide completed"
                : `Completed · ${pastQueue.length}`}
            </button>
          )}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent lg:hidden"
        />
      </div>

      {/* 2. SINGLE-ROW FLUSH STICKY ALLERGY BANNER */}
      <AllergyBanner
        patient={patient}
        branchName={getBranchName(patient.primary_branch_id)}
      />

      {/* Pharmacist Clinical Hold Alert (Closed-Loop Cross-Role Visibility) */}
      {(() => {
        const patientHeldRxs = state.prescriptions.filter(
          (rx) =>
            rx.patient_id === patient.patient_id &&
            rx.status !== "DISPENSED" &&
            Boolean(heldPrescriptions[rx.prescription_id])
        )
        if (patientHeldRxs.length === 0) return null
        const heldRx = patientHeldRxs[0]
        const holdInfo = heldPrescriptions[heldRx.prescription_id]
        return (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-clinical-amber-border bg-clinical-amber-soft px-3.5 py-2 text-[13px] text-clinical-amber"
          >
            <span>
              <strong className="font-semibold">
                Pharmacy hold on{" "}
                <span className="clinical-code">{heldRx.rx_code}</span>:
              </strong>{" "}
              {holdInfo.reason} ({holdInfo.heldBy})
            </span>
          </div>
        )
      })()}

      {/* Single Flat 4-Tab Mobile / Tablet Bar (Eliminates Double-Stacked Line Tabs < xl) */}
      <div
        role="tablist"
        aria-label="Doctor workspace sections"
        className="flex items-center gap-4 overflow-x-auto border-b border-divider xl:hidden"
      >
        {(
          [
            {
              key: "consult",
              label: "Consult",
              active: mobilePane === "consult" && leftTab === "consult",
              onClick: () => {
                setMobilePane("consult")
                setLeftTab("consult")
              },
            },
            {
              key: "emr",
              label: "History",
              count: pastRecords.length,
              active: mobilePane === "consult" && leftTab === "emr",
              onClick: () => {
                setMobilePane("consult")
                setLeftTab("emr")
              },
            },
            {
              key: "notes",
              label: "Chart",
              active: mobilePane === "chart" && rightTab === "notes",
              onClick: () => {
                setMobilePane("chart")
                setRightTab("notes")
              },
            },
            {
              key: "rx",
              label: "Rx",
              count: draftItems.length,
              active: mobilePane === "chart" && rightTab === "rx",
              onClick: () => {
                setMobilePane("chart")
                setRightTab("rx")
              },
            },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={item.active}
            onClick={item.onClick}
            className={`relative inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-1.5 text-[13.5px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
              item.active
                ? "font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>{item.label}</span>
            {"count" in item && item.count !== undefined && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {item.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 3. BALANCED SPLIT-PANE CLINICAL WORKSPACE (Inner Panes Cap Cleanly — Footer Never Clips) */}
      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs xl:grid-cols-12 xl:divide-x xl:divide-divider">
        {/* LEFT PANE (col-span-5): Consult & Triage | History & BP Trend */}
        <div
          className={`min-h-0 flex-col xl:col-span-5 xl:flex ${
            mobilePane === "consult" ? "flex" : "hidden"
          }`}
        >
          <Tabs
            value={leftTab}
            onValueChange={(v) => setLeftTab(v as "consult" | "emr")}
            className="flex min-h-0 flex-1 flex-col gap-0"
          >
            <div className="hidden shrink-0 overflow-x-auto overflow-y-hidden border-b border-divider px-4 pt-1.5 sm:px-5 xl:block">
              <TabsList
                variant="line"
                className="w-max min-w-full justify-start gap-5 border-0"
              >
                <TabsTrigger value="consult" className="flex-none pb-2">
                  Consult
                </TabsTrigger>
                <TabsTrigger value="emr" className="flex-none gap-1.5 pb-2">
                  <span>History</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {pastRecords.length}
                  </span>
                </TabsTrigger>
              </TabsList>
            </div>

            {/* LEFT TAB 1: Mode-Aware Calm Neutral Consultation Bar + Pre-Triage Note */}
            <TabsContent
              value="consult"
              className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4 xl:max-h-[calc(100dvh-17rem)]"
            >
              {selectedAppt.mode === "TELEMEDICINE" ? (
                <div className="rounded-lg bg-surface-subtle p-3.5">
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 flex-col gap-0.5 text-[13px]">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`size-2 shrink-0 rounded-full ${
                            callActive
                              ? "bg-clinical-emerald"
                              : "bg-muted-foreground/50"
                          }`}
                        />
                        <span className="font-medium whitespace-nowrap text-foreground">
                          Video consultation
                        </span>
                      </div>
                      <div className="pl-4">
                        <CallDurationTimer
                          key={selectedAppt.appointment_id}
                          active={callActive}
                        />
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!callActive ? (
                        <Button
                          size="xs"
                          variant="clinical"
                          className="min-h-11 sm:min-h-7.5"
                          onClick={() => {
                            setCallActive(true)
                            setVideoExpanded(true)
                            setMicOn(true)
                            setCamOn(true)
                            startConsultationCall(selectedAppt.appointment_id)
                            void doctorMedia.start({ audio: true, video: true })
                          }}
                        >
                          <VideoCameraIcon className="size-3.5" />
                          Start call
                        </Button>
                      ) : (
                        <Button
                          size="xs"
                          variant="outline"
                          className="min-h-11 sm:min-h-7.5"
                          onClick={() => setVideoExpanded((v) => !v)}
                        >
                          {videoExpanded ? "Collapse" : "Show controls"}
                        </Button>
                      )}
                    </div>
                  </div>

                  {videoExpanded && (
                    <>
                      {doctorMedia.status === "active" && camOn && callActive ? (
                        <div className="relative my-3 aspect-video w-full overflow-hidden rounded-md bg-black">
                          <video
                            ref={doctorVideoRef}
                            autoPlay
                            playsInline
                            muted
                            className="size-full scale-x-[-1] object-cover"
                          />
                          <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-xs text-white">
                            Clinician camera live · {patient.full_name}
                          </span>
                        </div>
                      ) : (
                        <div className="my-3 flex items-center gap-3 rounded-md bg-card px-3.5 py-2.5">
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
                            {getPersonInitials(patient.full_name)}
                          </div>
                          <div className="min-w-0 text-left">
                            <p className="truncate text-sm font-medium text-foreground">
                              {patient.full_name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {doctorMedia.errorMessage
                                ? doctorMedia.errorMessage
                                : callActive
                                  ? camOn
                                    ? "Connected · Requesting camera..."
                                    : "Audio only · Camera off"
                                  : "Call ended"}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-11 w-full bg-card sm:min-h-8.5"
                          onClick={() => {
                            const next = !micOn
                            setMicOn(next)
                            doctorMedia.setMicEnabled(next)
                          }}
                        >
                          {micOn ? (
                            <MicrophoneIcon className="size-4 text-primary" />
                          ) : (
                            <MicrophoneSlashIcon className="size-4 text-clinical-danger" />
                          )}
                          {micOn ? "Mic" : "Muted"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-11 w-full bg-card sm:min-h-8.5"
                          onClick={() => {
                            const next = !camOn
                            setCamOn(next)
                            doctorMedia.setCamEnabled(next)
                          }}
                        >
                          {camOn ? (
                            <VideoCameraIcon className="size-4 text-primary" />
                          ) : (
                            <VideoCameraSlashIcon className="size-4 text-clinical-danger" />
                          )}
                          {camOn ? "Camera" : "Off"}
                        </Button>
                        <Button
                          size="sm"
                          variant={callActive ? "outline" : "clinical"}
                          className="col-span-2 min-h-11 w-full sm:col-span-1 sm:min-h-8.5"
                          onClick={() => {
                            if (callActive) {
                              setCallActive(false)
                              doctorMedia.stop()
                            } else {
                              setCallActive(true)
                              void doctorMedia.start({
                                audio: true,
                                video: true,
                              })
                            }
                          }}
                        >
                          {callActive ? "End call" : "Reconnect"}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="rounded-lg bg-surface-subtle p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <BuildingsIcon className="size-4 text-primary" />
                      <span>In-clinic consultation</span>
                    </div>
                    <span className="text-[13px] font-medium text-clinical-emerald tabular-nums">
                      Checked in · {selectedAppt.scheduled_time}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-foreground">
                      {getPersonInitials(patient.full_name)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {patient.full_name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {getBranchName(selectedAppt.branch_id)} ·{" "}
                        {selectedAppt.reason}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Patient-Submitted Pre-Triage Handoff (Flat Hairline Section) */}
              {linkedTriage ? (
                <div className="space-y-2 border-t border-divider pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13.5px] font-semibold text-foreground">
                      Pre-triage note ·{" "}
                      <span
                        className={
                          linkedTriage.urgency_level === "EMERGENCY" ||
                          linkedTriage.urgency_level === "HIGH"
                            ? "font-semibold text-clinical-danger"
                            : linkedTriage.urgency_level === "MODERATE"
                              ? "font-semibold text-clinical-amber"
                              : "font-medium text-clinical-emerald"
                        }
                      >
                        {formatTitleCase(linkedTriage.urgency_level)}
                      </span>
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      className="min-h-11 sm:min-h-7.5"
                      disabled={
                        isCompletedAppt ||
                        clinicalNotes.includes("[Pre-Triage")
                      }
                      onClick={handleImportTriage}
                    >
                      {clinicalNotes.includes("[Pre-Triage")
                        ? "In notes"
                        : "Import to notes"}
                    </Button>
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {linkedTriage.clinical_summary}
                  </p>
                </div>
              ) : (
                <p className="border-t border-divider pt-4 text-[13px] text-muted-foreground">
                  No pre-triage note attached.
                </p>
              )}

              {/* Quick Cross-Branch Baseline Snapshot */}
              {pastRecords.length > 0 && (
                <div className="space-y-1.5 border-t border-divider pt-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-foreground">
                      Latest recorded visit
                    </span>
                    <button
                      type="button"
                      onClick={() => setLeftTab("emr")}
                      className="inline-flex min-h-11 cursor-pointer items-center rounded text-[13px] font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                    >
                      All {pastRecords.length} visits
                    </button>
                  </div>
                  <div className="space-y-0.5 rounded-lg bg-surface-subtle/60 px-3 py-2.5 text-[13px]">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {pastRecords[0].diagnosis_title}
                      </span>
                      <span className="clinical-code rounded bg-secondary px-1.5 py-0.5 text-xs text-muted-foreground">
                        {pastRecords[0].icd10_code}
                      </span>
                    </div>
                    <p className="text-[13px] text-muted-foreground tabular-nums">
                      {getBranchCode(pastRecords[0].branch_id)} ·{" "}
                      {formatShortTimestamp(pastRecords[0].created_at)}
                      {pastRecords[0].vitals?.bloodPressure
                        ? ` · BP ${pastRecords[0].vitals.bloodPressure}`
                        : ""}
                    </p>
                  </div>
                </div>
              )}
            </TabsContent>

            {/* LEFT TAB 2: Cross-Branch EMR Digest + Compact BP Trend + Clean Timeline */}
            <TabsContent
              value="emr"
              className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4 xl:max-h-[calc(100dvh-17rem)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-muted-foreground tabular-nums">
                  {pastRecords.length}{" "}
                  {pastRecords.length === 1 ? "visit" : "visits"} across clinics
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  className="min-h-11 text-primary hover:bg-accent/60 hover:text-primary sm:min-h-7.5"
                  disabled={loadingDigest || pastRecords.length === 0}
                  onClick={handleGenerateEmrDigest}
                >
                  {loadingDigest ? "Summarizing..." : "5-sec EMR digest"}
                </Button>
              </div>

              {loadingDigest && (
                <div className="space-y-2 rounded-lg bg-surface-subtle/75 p-3">
                  <Skeleton className="h-4 w-44" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                </div>
              )}

              {!loadingDigest && emrDigest && (
                <div className="space-y-2 rounded-lg bg-accent/45 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-foreground">
                      Clinical digest
                    </span>
                    <button
                      type="button"
                      onClick={() => setEmrDigest(null)}
                      className="cursor-pointer rounded px-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      Hide
                    </button>
                  </div>
                  <p className="text-[13.5px] font-medium text-foreground">
                    {emrDigest.data.headlineTrend}
                  </p>
                  <ul className="list-disc space-y-1 pl-4 text-[13px] leading-snug text-foreground/85">
                    {emrDigest.data.bulletHighlights.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                  {emrDigest.data.safetyWatchouts.map((warn, idx) => (
                    <p
                      key={idx}
                      className="rounded-md bg-clinical-danger-soft px-2.5 py-1.5 text-[13px] font-medium text-clinical-danger"
                    >
                      Watchout: {warn}
                    </p>
                  ))}
                </div>
              )}

              {/* Compact Borderless Blood Pressure Trend Strip */}
              {(() => {
                const parseBp = (raw?: string) => {
                  const m = raw?.match(/(\d{2,3})\s*\/\s*(\d{2,3})/)
                  return m ? { sys: Number(m[1]), dia: Number(m[2]) } : null
                }
                const historical = [...pastRecords]
                  .reverse()
                  .map((r) => {
                    const p = parseBp(r.vitals?.bloodPressure)
                    if (!p) return null
                    const bCode =
                      state.branches.find((b) => b.branch_id === r.branch_id)
                        ?.code || "BR"
                    const shortDate = new Date(r.created_at).toLocaleDateString(
                      "en-GB",
                      { day: "2-digit", month: "short" }
                    )
                    return {
                      label: `${bCode} · ${shortDate}`,
                      sys: p.sys,
                      dia: p.dia,
                    }
                  })
                  .filter(
                    (x): x is { label: string; sys: number; dia: number } =>
                      Boolean(x)
                  )
                const liveBp = parseBp(bp)
                const points = liveBp
                  ? [...historical, { label: "Today", ...liveBp }]
                  : historical
                if (points.length < 2) return null

                const minVal = 65
                const maxVal = Math.max(
                  160,
                  ...points.map((p) => p.sys + 12)
                )
                const w = 380
                const h = 44
                const padX = 46
                const padY = 8
                const mapX = (i: number) =>
                  padX + (i / Math.max(1, points.length - 1)) * (w - padX * 2)
                const mapY = (v: number) => {
                  const clamped = Math.min(maxVal, Math.max(minVal, v))
                  return (
                    h -
                    padY -
                    ((clamped - minVal) / (maxVal - minVal)) * (h - padY * 2)
                  )
                }
                const sysPath = points
                  .map(
                    (p, i) => `${mapX(i).toFixed(1)},${mapY(p.sys).toFixed(1)}`
                  )
                  .join(" ")
                const diaPath = points
                  .map(
                    (p, i) => `${mapX(i).toFixed(1)},${mapY(p.dia).toFixed(1)}`
                  )
                  .join(" ")
                const latest = points[points.length - 1]
                const ref140Y = mapY(140)

                return (
                  <div className="rounded-lg bg-surface-subtle/75 px-3.5 py-2.5">
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="text-[13px] font-semibold text-foreground">
                        Blood pressure
                      </span>
                      <span
                        className={`text-[13px] font-semibold tabular-nums ${
                          latest.sys >= 140
                            ? "text-clinical-amber"
                            : "text-foreground"
                        }`}
                      >
                        {latest.sys}/{latest.dia}{" "}
                        <span className="font-normal text-muted-foreground">
                          mmHg
                        </span>
                      </span>
                    </div>
                    <svg
                      viewBox={`0 0 ${w} ${h + 30}`}
                      role="img"
                      aria-label={`Longitudinal blood pressure trend ending at ${latest.sys}/${latest.dia} mmHg`}
                      className="h-16 w-full"
                    >
                      <line
                        x1={padX}
                        y1={ref140Y}
                        x2={w - padX}
                        y2={ref140Y}
                        stroke="var(--clinical-amber)"
                        strokeOpacity="0.45"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <text
                        x={w - padX + 6}
                        y={ref140Y + 3.5}
                        fontSize="10.5"
                        fill="var(--clinical-amber)"
                      >
                        140
                      </text>
                      <polyline
                        fill="none"
                        stroke="var(--muted-foreground)"
                        strokeWidth="1.4"
                        strokeDasharray="2 2"
                        points={diaPath}
                      />
                      <polyline
                        fill="none"
                        stroke="var(--brand-blue)"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={sysPath}
                      />
                      {points.map((p, i) => {
                        const x = mapX(i)
                        const ySys = mapY(p.sys)
                        const yDia = mapY(p.dia)
                        return (
                          <g key={`${p.label}-${i}`}>
                            <circle
                              cx={x}
                              cy={yDia}
                              r="2.25"
                              fill="var(--card)"
                              stroke="var(--muted-foreground)"
                              strokeWidth="1.4"
                            />
                            <circle
                              cx={x}
                              cy={ySys}
                              r="3.25"
                              fill={
                                p.sys >= 140
                                  ? "var(--clinical-amber)"
                                  : "var(--brand-blue)"
                              }
                              stroke="var(--card)"
                              strokeWidth="1.5"
                            />
                            <text
                              x={x}
                              y={h + 12}
                              textAnchor="middle"
                              fontSize="10.5"
                              fill="var(--muted-foreground)"
                            >
                              <tspan x={x} dy="0">
                                {p.label}
                              </tspan>
                              <tspan x={x} dy="12.5" fontSize="10.5" fontWeight="600" fill="var(--foreground)">
                                {p.sys}/{p.dia}
                              </tspan>
                            </text>
                          </g>
                        )
                      })}
                    </svg>
                  </div>
                )
              })()}

              {/* Past Cross-Branch Visits (Uniform Single-Line Header + Quiet Muted Meta) */}
              <div className="divide-y divide-divider border-t border-divider">
                {pastRecords.map((rec) => {
                  const branchCode =
                    state.branches.find((b) => b.branch_id === rec.branch_id)
                      ?.code ?? ""
                  return (
                    <article
                      key={rec.record_id}
                      className="space-y-1 py-3 last:pb-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[13.5px] leading-snug font-semibold text-foreground">
                          {rec.diagnosis_title}
                        </span>
                        <span className="clinical-code shrink-0 rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                          {rec.icd10_code}
                        </span>
                      </div>
                      <p
                        title={`${rec.author_doctor_name} · ${getBranchName(rec.branch_id)}`}
                        className="text-xs text-muted-foreground tabular-nums"
                      >
                        {formatShortTimestamp(rec.created_at)}
                        {rec.vitals?.bloodPressure
                          ? ` · BP ${rec.vitals.bloodPressure.replace(/\s*mmHg$/i, "")}`
                          : ""}
                        {branchCode ? ` · ${branchCode}` : ""} ·{" "}
                        {formatShortName(rec.author_doctor_name)}
                      </p>
                      <p className="pt-0.5 text-[13px] leading-relaxed text-foreground/85">
                        {rec.clinical_notes}
                      </p>
                    </article>
                  )
                })}
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* RIGHT PANE (col-span-7): Assessment & E-Prescription (Aligned Tab Baseline with Left Pane) */}
        <div
          className={`min-h-0 flex-col border-t border-divider xl:col-span-7 xl:flex xl:border-t-0 ${
            mobilePane === "chart" ? "flex border-t-0" : "hidden"
          }`}
        >
          {/* Post-Sign Inline Handoff Banner */}
          {signedBanner && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-clinical-emerald-border bg-clinical-emerald-soft px-4 py-2.5 text-[13px] text-clinical-emerald"
            >
              <span className="flex items-center gap-2 font-medium">
                <CheckCircleIcon
                  className="size-4 shrink-0 text-clinical-emerald"
                  weight="fill"
                />
                {signedBanner.rxCode ? (
                  <span>
                    EMR signed &amp;{" "}
                    <span className="clinical-code font-semibold">
                      {signedBanner.rxCode}
                    </span>{" "}
                    dispatched live to pharmacy queue
                  </span>
                ) : (
                  <span>
                    EMR signed and saved for {signedBanner.patientName}
                  </span>
                )}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {signedBanner.rxCode && (
                  <span className="rounded-md border border-clinical-emerald-border bg-card px-2.5 py-1 text-xs font-medium text-clinical-emerald">
                    Transmitted ·{" "}
                    <span className="clinical-code">{signedBanner.rxCode}</span>
                  </span>
                )}
                {nextQueuedAppt && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11 sm:min-h-8"
                    onClick={() =>
                      handleSelectAppointment(nextQueuedAppt.appointment_id)
                    }
                  >
                    Next patient
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Guided 2-Tab Bar (Exact Same Top Baseline as Left Pane Consult / History) */}
          <Tabs
            value={rightTab}
            onValueChange={(v) => setRightTab(v as "notes" | "rx")}
            className="flex min-h-0 flex-1 flex-col gap-0"
          >
            <div className="hidden shrink-0 items-center justify-between gap-2 overflow-x-auto overflow-y-hidden border-b border-divider px-4 pt-1.5 sm:px-5 xl:flex">
              <TabsList
                variant="line"
                className="w-max justify-start gap-5 border-0"
              >
                <TabsTrigger value="notes" className="flex-none pb-2">
                  Assessment
                </TabsTrigger>
                <TabsTrigger value="rx" className="flex-none gap-1.5 pb-2">
                  <span>Prescription</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {draftItems.length}
                  </span>
                </TabsTrigger>
              </TabsList>
            </div>

            {/* RIGHT TAB 1: Vitals, ICD-10, Clinical Notes & Bilingual Summary */}
            <TabsContent
              value="notes"
              className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-5 xl:max-h-[calc(100dvh-20.5rem)]"
            >
              {Object.keys(formErrors).length > 0 && (
                <div
                  role="alert"
                  className="rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3.5 py-2.5 text-xs text-clinical-danger"
                >
                  <p className="font-semibold">
                    Review required clinical fields before continuing:
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {Object.values(formErrors).map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Progressive-Disclosure Vitals Strip (Collapsed on Video Unless Opened or Entered; Always Open In-Clinic) */}
              {(() => {
                const hasVitalInput = Boolean(
                  bp.trim() || hr.trim() || temp.trim() || spo2.trim()
                )
                const hasVitalErr = Boolean(
                  formErrors.bp ||
                    formErrors.hr ||
                    formErrors.temp ||
                    formErrors.spo2
                )
                const expandVitals =
                  !isTeleconsultAppt ||
                  showVideoVitals ||
                  hasVitalInput ||
                  hasVitalErr ||
                  isCompletedAppt

                if (!expandVitals) {
                  return (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-subtle/75 px-3 py-2 text-[13px]">
                      <span className="text-muted-foreground">
                        Home vitals (optional for video)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowVideoVitals(true)}
                        className="inline-flex min-h-10 cursor-pointer items-center rounded px-2 font-medium text-primary hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                      >
                        + Add readings
                      </button>
                    </div>
                  )
                }

                return (
                  <div className="space-y-1.5">
                    {isTeleconsultAppt && !isCompletedAppt && !hasVitalInput && (
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Home vitals (optional)</span>
                        <button
                          type="button"
                          onClick={() => setShowVideoVitals(false)}
                          className="cursor-pointer rounded px-1.5 py-0.5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          Hide
                        </button>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="space-y-1">
                        <label
                          htmlFor="vitals-bp"
                          className="block text-[13px] font-medium text-muted-foreground"
                        >
                          BP (mmHg)
                        </label>
                        <Input
                          id="vitals-bp"
                          disabled={isCompletedAppt}
                          aria-invalid={Boolean(formErrors.bp)}
                          aria-describedby={
                            formErrors.bp ? "vitals-bp-err" : undefined
                          }
                          placeholder="e.g. 120/80"
                          value={bp}
                          onChange={(e) => {
                            setBp(e.target.value)
                            clearFieldError("bp")
                          }}
                          className="h-10 text-sm tabular-nums placeholder:text-muted-foreground/65 sm:h-8.5"
                        />
                        {formErrors.bp && (
                          <p
                            id="vitals-bp-err"
                            className="text-xs text-clinical-danger"
                          >
                            {formErrors.bp}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="vitals-hr"
                          className="block text-[13px] font-medium text-muted-foreground"
                        >
                          Heart rate (bpm)
                        </label>
                        <Input
                          id="vitals-hr"
                          inputMode="numeric"
                          disabled={isCompletedAppt}
                          aria-invalid={Boolean(formErrors.hr)}
                          aria-describedby={
                            formErrors.hr ? "vitals-hr-err" : undefined
                          }
                          placeholder="e.g. 72"
                          value={hr}
                          onChange={(e) => {
                            setHr(e.target.value)
                            clearFieldError("hr")
                          }}
                          className="h-10 text-sm tabular-nums placeholder:text-muted-foreground/65 sm:h-8.5"
                        />
                        {formErrors.hr && (
                          <p
                            id="vitals-hr-err"
                            className="text-xs text-clinical-danger"
                          >
                            {formErrors.hr}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="vitals-temp"
                          className="block text-[13px] font-medium text-muted-foreground"
                        >
                          Temp (°C)
                        </label>
                        <Input
                          id="vitals-temp"
                          inputMode="decimal"
                          disabled={isCompletedAppt}
                          aria-invalid={Boolean(formErrors.temp)}
                          aria-describedby={
                            formErrors.temp ? "vitals-temp-err" : undefined
                          }
                          placeholder="e.g. 36.7"
                          value={temp}
                          onChange={(e) => {
                            setTemp(e.target.value)
                            clearFieldError("temp")
                          }}
                          className="h-10 text-sm tabular-nums placeholder:text-muted-foreground/65 sm:h-8.5"
                        />
                        {formErrors.temp && (
                          <p
                            id="vitals-temp-err"
                            className="text-xs text-clinical-danger"
                          >
                            {formErrors.temp}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="vitals-spo2"
                          className="block text-[13px] font-medium text-muted-foreground"
                        >
                          SpO₂ (%)
                        </label>
                        <Input
                          id="vitals-spo2"
                          inputMode="numeric"
                          disabled={isCompletedAppt}
                          aria-invalid={Boolean(formErrors.spo2)}
                          aria-describedby={
                            formErrors.spo2 ? "vitals-spo2-err" : undefined
                          }
                          placeholder="e.g. 98"
                          value={spo2}
                          onChange={(e) => {
                            setSpo2(e.target.value)
                            clearFieldError("spo2")
                          }}
                          className="h-10 text-sm tabular-nums placeholder:text-muted-foreground/65 sm:h-8.5"
                        />
                        {formErrors.spo2 && (
                          <p
                            id="vitals-spo2-err"
                            className="text-xs text-clinical-danger"
                          >
                            {formErrors.spo2}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })()}

              {/* ICD-10 Primary Diagnosis (Explicit Selection Required — Zero Silent Default) */}
              <div className="space-y-1">
                <label
                  htmlFor="doctor-icd10"
                  className="block text-[13px] font-semibold text-foreground"
                >
                  Primary diagnosis (ICD-10){" "}
                  <span className="text-clinical-danger">*</span>
                </label>
                <NativeSelect
                  id="doctor-icd10"
                  disabled={isCompletedAppt}
                  aria-required="true"
                  aria-invalid={Boolean(formErrors.icd10Code)}
                  aria-describedby={
                    formErrors.icd10Code ? "doctor-icd10-err" : undefined
                  }
                  value={icd10Code}
                  onChange={(e) => {
                    setIcd10Code(e.target.value)
                    clearFieldError("icd10Code")
                  }}
                  className="h-10 sm:h-9.5"
                >
                  <option value="" disabled>
                    Select primary ICD-10 diagnosis...
                  </option>
                  {icd10Catalog.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} — {item.title}
                    </option>
                  ))}
                </NativeSelect>
                {formErrors.icd10Code && (
                  <p
                    id="doctor-icd10-err"
                    className="text-xs text-clinical-danger"
                  >
                    {formErrors.icd10Code}
                  </p>
                )}
              </div>

              {/* Clinical Notes + Ambient Shorthand-to-SOAP Co-Pilot */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="doctor-notes"
                    className="block text-[13px] font-semibold text-foreground"
                  >
                    Clinical notes (EMR){" "}
                    <span className="text-clinical-danger">*</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {notesBeforeSoap !== null && !isCompletedAppt && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11 sm:min-h-8"
                        onClick={() => {
                          setClinicalNotes(notesBeforeSoap)
                          setNotesBeforeSoap(null)
                          toast.info("Restored your original clinical notes.")
                        }}
                      >
                        Undo rewrite
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="min-h-11 text-primary hover:bg-accent/60 hover:text-primary sm:min-h-7.5"
                      disabled={loadingAmbientSoap || isCompletedAppt}
                      onClick={() => void handleStructureShorthand()}
                    >
                      {loadingAmbientSoap ? "Structuring..." : "Structure SOAP"}
                    </Button>
                  </div>
                </div>
                <Textarea
                  id="doctor-notes"
                  disabled={isCompletedAppt}
                  aria-required="true"
                  aria-invalid={Boolean(formErrors.clinicalNotes)}
                  aria-describedby={
                    formErrors.clinicalNotes ? "doctor-notes-err" : undefined
                  }
                  value={clinicalNotes}
                  onChange={(e) => {
                    setClinicalNotes(e.target.value)
                    clearFieldError("clinicalNotes")
                  }}
                  rows={4}
                  className="min-h-[92px] py-2 text-sm leading-5"
                />
                {formErrors.clinicalNotes && (
                  <p
                    id="doctor-notes-err"
                    className="text-xs text-clinical-danger"
                  >
                    {formErrors.clinicalNotes}
                  </p>
                )}
                {ambientSoap && !isCompletedAppt && (
                  <div className="space-y-2 rounded-lg border border-accent-border bg-surface-subtle/75 p-3 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-semibold text-foreground">
                        Suggested ICD-10 (click to apply)
                      </span>
                      <button
                        type="button"
                        onClick={() => setAmbientSoap(null)}
                        className="inline-flex min-h-11 cursor-pointer items-center rounded px-1 text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                      >
                        Dismiss
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ambientSoap.suggestedIcd10.map((cand) => {
                        const validCode = icd10Catalog.some(
                          (c) => c.code === cand.code
                        )
                        return (
                          <button
                            key={cand.code}
                            type="button"
                            disabled={!validCode}
                            onClick={() => {
                              if (validCode) {
                                setIcd10Code(cand.code)
                                toast.success(
                                  `Applied ICD-10 ${cand.code} — ${cand.title}`
                                )
                              }
                            }}
                            title={cand.rationale}
                            className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 sm:px-2 ${
                              icd10Code === cand.code
                                ? "border-primary bg-accent font-medium text-foreground"
                                : "border-border bg-card text-foreground hover:border-primary/40"
                            }`}
                          >
                            <span className="clinical-code font-semibold text-primary">
                              {cand.code}
                            </span>
                            <span className="truncate">{cand.title}</span>
                          </button>
                        )
                      })}
                    </div>
                    {ambientSoap.vitalFlags.length > 0 && (
                      <ul className="list-disc space-y-0.5 pl-4 text-clinical-amber">
                        {ambientSoap.vitalFlags.map((flag) => (
                          <li key={flag}>{flag}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {/* Patient Visit Summary + Bilingual EN/BM & SOAP Co-Pilot */}
              <div className="space-y-1.5 border-t border-divider pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="doctor-patient-summary"
                    className="text-[13px] font-semibold text-foreground"
                  >
                    Patient visit summary{" "}
                    <span className="text-clinical-danger">*</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {summaryDraft && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 sm:min-h-8"
                        disabled={isCompletedAppt}
                        onClick={() => setSummaryDialogOpen(true)}
                      >
                        Review draft
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      className="min-h-11 text-primary hover:bg-accent/60 hover:text-primary sm:min-h-7.5"
                      disabled={loadingSummaryDraft || isCompletedAppt}
                      onClick={handleDraftBilingualSummary}
                    >
                      {loadingSummaryDraft ? "Drafting..." : "Draft EN/BM"}
                    </Button>
                  </div>
                </div>
                <Textarea
                  id="doctor-patient-summary"
                  disabled={isCompletedAppt}
                  aria-required="true"
                  aria-invalid={Boolean(formErrors.summaryForPatient)}
                  aria-describedby={
                    formErrors.summaryForPatient
                      ? "doctor-summary-err"
                      : undefined
                  }
                  value={summaryForPatient}
                  onChange={(e) => {
                    setSummaryForPatient(e.target.value)
                    clearFieldError("summaryForPatient")
                  }}
                  rows={3}
                  className="min-h-[72px] py-2 text-sm leading-5"
                />
                {formErrors.summaryForPatient && (
                  <p
                    id="doctor-summary-err"
                    className="text-xs text-clinical-danger"
                  >
                    {formErrors.summaryForPatient}
                  </p>
                )}
              </div>
            </TabsContent>

            {/* RIGHT TAB 2: E-Prescription Builder & Live Allergy Guard */}
            <TabsContent
              value="rx"
              className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-5 xl:max-h-[calc(100dvh-20.5rem)]"
            >
              {/* Compact Diagnosis & Vitals Context Strip (Never Renders Blank Units) */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-2 text-[13px] text-muted-foreground">
                {icd10Code ? (
                  <span className="font-medium text-foreground">
                    <span className="clinical-code mr-1.5 text-xs text-primary">
                      {icd10Code}
                    </span>
                    {icd10Catalog.find((i) => i.code === icd10Code)?.title}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRightTab("notes")}
                    className="inline-flex min-h-11 cursor-pointer items-center rounded text-xs font-medium text-clinical-amber hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                  >
                    Select primary ICD-10 diagnosis in Assessment →
                  </button>
                )}
                <span className="tabular-nums">{formattedVitalsSummary}</span>
              </div>

              {/* Formulary Selector + Add (Sticky AllergyBanner above already enforces allergy visibility) */}
              <div className="flex items-center gap-2">
                <NativeSelect
                  aria-label="Select medication from formulary"
                  disabled={isCompletedAppt}
                  value={selectedMedName}
                  onChange={(e) => setSelectedMedName(e.target.value)}
                  wrapperClassName="min-w-0 flex-1"
                  className="h-11 truncate sm:h-9.5"
                >
                  {medicationFormulary.map((med) => (
                    <option key={med.name} value={med.name}>
                      {med.name} ({med.genericClass})
                    </option>
                  ))}
                </NativeSelect>
                <Button
                  variant="outline"
                  className="min-h-11 shrink-0 sm:min-h-9.5"
                  disabled={isCompletedAppt}
                  onClick={() => {
                    const med = medicationFormulary.find(
                      (m) => m.name === selectedMedName
                    )
                    if (med) addDraftMedication(med)
                  }}
                >
                  Add
                </Button>
              </div>

              {/* Staged Medication List or 1-Click Dynamic Clinic Formulary Quick-Add */}
              {draftItems.length === 0 ? (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Quick-add from clinic formulary
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Optional — or sign without Rx
                    </span>
                  </div>
                  <div className="divide-y divide-divider border-y border-divider">
                    {medicationFormulary.slice(0, 5).map((med) => {
                      const conflict = patient
                        ? checkAllergyConflict(
                            med.name,
                            med.genericClass,
                            patient.allergies
                          )
                        : null
                      return (
                        <div
                          key={med.name}
                          className="flex items-center justify-between gap-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-medium text-foreground">
                                {med.name}
                              </span>
                              {conflict && (
                                <span className="rounded bg-clinical-danger-soft px-1.5 py-0.5 text-xs font-medium text-clinical-danger">
                                  Allergy: {conflict.allergen}
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {med.genericClass} · {med.defaultDosage} ·{" "}
                              {med.defaultFrequency}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant={conflict ? "danger-outline" : "outline"}
                            disabled={isCompletedAppt}
                            className="min-h-10 shrink-0 sm:min-h-7.5"
                            onClick={() => addDraftMedication(med)}
                          >
                            + Add
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div
                  data-testid="staged-rx-list"
                  className="divide-y divide-divider border-y border-divider"
                >
                  {draftItems.map((item) => {
                    const rowConflict = patient
                      ? checkAllergyConflict(
                          item.medicationName,
                          item.genericClass,
                          patient.allergies
                        )
                      : null
                    return (
                    <div key={item.id} className="space-y-2 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-foreground">
                              {item.medicationName}
                            </p>
                            {rowConflict && (
                              <span className="inline-flex items-center gap-1 rounded bg-clinical-danger-soft px-1.5 py-0.5 text-xs font-semibold text-clinical-danger">
                                <ShieldWarningIcon
                                  className="size-3 shrink-0"
                                  weight="fill"
                                />
                                Override: {rowConflict.allergen}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {item.instructions}
                          </p>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={isCompletedAppt}
                          className="shrink-0 text-muted-foreground hover:text-destructive"
                          onClick={() =>
                            setDraftItems((prev) =>
                              prev.filter((d) => d.id !== item.id)
                            )
                          }
                          aria-label={`Remove ${item.medicationName}`}
                        >
                          <TrashIcon className="size-4" />
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="space-y-0.5 text-xs text-muted-foreground">
                          <span>Dosage</span>
                          <Input
                            aria-label={`Dosage for ${item.medicationName}`}
                            disabled={isCompletedAppt}
                            value={item.dosage}
                            onChange={(e) =>
                              updateDraftItem(item.id, {
                                dosage: e.target.value,
                              })
                            }
                            className="h-10 bg-card text-xs sm:h-8"
                          />
                        </label>
                        <label className="space-y-0.5 text-xs text-muted-foreground">
                          <span>Frequency</span>
                          <Input
                            aria-label={`Frequency for ${item.medicationName}`}
                            disabled={isCompletedAppt}
                            value={item.frequency}
                            onChange={(e) =>
                              updateDraftItem(item.id, {
                                frequency: e.target.value,
                              })
                            }
                            className="h-10 bg-card text-xs sm:h-8"
                          />
                        </label>
                        <label className="space-y-0.5 text-xs text-muted-foreground">
                          <span>Days</span>
                          <Input
                            type="number"
                            min={1}
                            max={180}
                            aria-label={`Duration days for ${item.medicationName}`}
                            disabled={isCompletedAppt}
                            value={item.durationDays}
                            onChange={(e) =>
                              updateDraftItem(item.id, {
                                durationDays: Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                ),
                              })
                            }
                            className="h-10 bg-card text-xs tabular-nums sm:h-8"
                          />
                        </label>
                        <label className="space-y-0.5 text-xs text-muted-foreground">
                          <span>Qty</span>
                          <Input
                            type="number"
                            min={1}
                            max={360}
                            aria-label={`Quantity for ${item.medicationName}`}
                            disabled={isCompletedAppt}
                            value={item.quantity}
                            onChange={(e) =>
                              updateDraftItem(item.id, {
                                quantity: Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                ),
                              })
                            }
                            className="h-10 bg-card text-xs tabular-nums sm:h-8"
                          />
                        </label>
                      </div>
                    </div>
                  )
                  })}
                </div>
              )}

              {draftItems.length > 0 && !isCompletedAppt && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[13px] text-muted-foreground">
                  <span>
                    Include{" "}
                    {draftItems.length === 1
                      ? "this 1 medication"
                      : `these ${draftItems.length} medications`}{" "}
                    in the patient&apos;s EN/BM visit summary?
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="min-h-11 sm:min-h-7.5"
                    disabled={loadingSummaryDraft}
                    onClick={handleDraftBilingualSummary}
                  >
                    {loadingSummaryDraft ? "Drafting..." : "Update EN/BM"}
                  </Button>
                </div>
              )}
            </TabsContent>
          </Tabs>

          {/* PINNED ACTION FOOTER (Always Visible Inside Viewport-Locked Pane) */}
          <div className="mt-auto flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-divider bg-surface-subtle px-4 py-2.5 sm:px-5">
            {isCompletedAppt ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-clinical-emerald">
                  <CheckCircleIcon className="size-4" weight="fill" />
                  Consultation signed · EMR locked
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {nextQueuedAppt && (
                    <Button
                      size="sm"
                      variant="clinical"
                      onClick={() =>
                        handleSelectAppointment(nextQueuedAppt.appointment_id)
                      }
                    >
                      Next patient
                    </Button>
                  )}
                </div>
              </>
            ) : rightTab === "notes" ? (
              <>
                <span className="text-[13px] text-muted-foreground tabular-nums">
                  {draftItems.length > 0
                    ? `${draftItems.length} ${draftItems.length === 1 ? "medication" : "medications"} staged`
                    : ""}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {draftItems.length === 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 sm:min-h-8.5"
                      onClick={requestSignAndDispatch}
                    >
                      Sign without Rx
                    </Button>
                  )}
                  <Button
                    variant="clinical"
                    className="min-h-11 sm:min-h-9"
                    onClick={() => setRightTab("rx")}
                  >
                    {draftItems.length > 0
                      ? "Review prescription"
                      : "Add prescription"}
                    {draftItems.length > 0 && (
                      <span className="ml-0.5 opacity-85 tabular-nums">
                        · {draftItems.length}
                      </span>
                    )}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-11 sm:min-h-8.5"
                  onClick={() => setRightTab("notes")}
                >
                  Back to notes
                </Button>
                <Button
                  variant="clinical"
                  className="min-h-11 sm:min-h-9"
                  onClick={requestSignAndDispatch}
                >
                  {draftItems.length > 0
                    ? "Sign & send prescription"
                    : "Sign & save EMR"}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* F10: FINAL CLINICIAN SIGN-OFF CONFIRMATION DIALOG */}
      <AlertDialog open={signConfirmOpen} onOpenChange={setSignConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Confirm clinical sign-off &amp; lock EMR?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Signing permanently locks this consultation note for{" "}
              <strong className="text-foreground">{patient.full_name}</strong>
              {draftItems.length > 0
                ? ` and dispatches ${draftItems.length} ${draftItems.length === 1 ? "medication" : "medications"} to ${clinicSettings.network_profile.pharmacyName}.`
                : " without issuing a new prescription."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="max-h-[50dvh] divide-y divide-divider overflow-y-auto border-y border-divider py-1 text-[13px] text-foreground">
            <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span className="text-muted-foreground">Diagnosis</span>
              <span className="font-medium">
                <span className="clinical-code mr-1 text-xs text-primary">
                  {icd10Code}
                </span>
                {icd10Catalog.find((i) => i.code === icd10Code)?.title}
              </span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span className="text-muted-foreground">Vitals</span>
              <span className="tabular-nums">{formattedVitalsSummary}</span>
            </div>
            {draftItems.length > 0 && (
              <div className="py-2">
                <p className="flex items-center justify-between font-medium text-muted-foreground">
                  <span>Prescription items</span>
                  <span className="tabular-nums">{draftItems.length}</span>
                </p>
                <ul className="mt-1 space-y-0.5">
                  {draftItems.map((item) => (
                    <li key={item.id} className="text-foreground">
                      {item.medicationName} · {item.dosage} ·{" "}
                      {formatFrequencyPlain(item.frequency)} ·{" "}
                      <span className="tabular-nums">{item.quantity} qty</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {activeAllergyConflicts.length > 0 && recordedOverrideReason && (
              <div className="my-1 rounded-md border border-clinical-danger-border bg-clinical-danger-soft/80 px-3 py-2 text-clinical-danger">
                <strong>Audited allergy override logged:</strong>{" "}
                {recordedOverrideReason}
              </div>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={signing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="clinical"
              disabled={signing}
              onClick={confirmSignAndDispatch}
            >
              {signing ? "Signing & locking..." : "Confirm & sign"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* SPACIOUS BILINGUAL EN/BM & SOAP CLINICIAN REVIEW DIALOG */}
      <Dialog
        open={summaryDialogOpen && Boolean(summaryDraft)}
        onOpenChange={setSummaryDialogOpen}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Bilingual visit summary &amp; SOAP draft</DialogTitle>
            <DialogDescription>
              Review clinician draft before applying to the patient record. Zero
              patient identifiers were shared.
            </DialogDescription>
          </DialogHeader>

          {summaryDraft && (
            <div className="max-h-[56dvh] divide-y divide-divider overflow-y-auto border-y border-divider pr-1">
              <div className="grid grid-cols-1 gap-4 py-3.5 sm:grid-cols-2 sm:divide-x sm:divide-divider">
                <div className="space-y-1">
                  <p className="text-[13px] font-semibold text-foreground">
                    English patient summary
                  </p>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {summaryDraft.data.summaryEn}
                  </p>
                </div>
                <div className="space-y-1 sm:pl-4">
                  <p className="text-[13px] font-semibold text-primary">
                    Ringkasan Bahasa Melayu
                  </p>
                  <p className="text-sm leading-relaxed text-foreground/85">
                    {summaryDraft.data.summaryBm}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 py-3.5 text-[13px] leading-relaxed text-muted-foreground">
                <p className="font-semibold text-foreground">
                  Structured SOAP note draft
                </p>
                <p>
                  <strong className="text-foreground">S:</strong>{" "}
                  {summaryDraft.data.soap.subjective}
                </p>
                <p>
                  <strong className="text-foreground">O:</strong>{" "}
                  {summaryDraft.data.soap.objective}
                </p>
                <p>
                  <strong className="text-foreground">A:</strong>{" "}
                  {summaryDraft.data.soap.assessment}
                </p>
                <p>
                  <strong className="text-foreground">P:</strong>{" "}
                  {summaryDraft.data.soap.plan}
                </p>
              </div>
            </div>
          )}

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:flex-wrap">
            <Button
              variant="outline"
              className="min-h-11 w-full sm:min-h-9 sm:w-auto"
              disabled={soapAppliedFromSummary}
              onClick={() => {
                if (!summaryDraft) return
                setNotesBeforeSoap(clinicalNotes)
                setClinicalNotes(
                  `S: ${summaryDraft.data.soap.subjective}\nO: ${summaryDraft.data.soap.objective}\nA: ${summaryDraft.data.soap.assessment}\nP: ${summaryDraft.data.soap.plan}`
                )
                setSoapAppliedFromSummary(true)
                toast.success(
                  "Applied structured SOAP note into EMR editor. Undo anytime."
                )
              }}
            >
              {soapAppliedFromSummary ? "SOAP applied" : "Apply SOAP to notes"}
            </Button>
            <Button
              variant="clinical"
              className="min-h-11 w-full sm:min-h-9 sm:w-auto"
              onClick={() => {
                if (!summaryDraft) return
                setSummaryForPatient(
                  `${summaryDraft.data.summaryEn}\n\nBM: ${summaryDraft.data.summaryBm}`
                )
                toast.success("Applied EN/BM summary for clinician review.")
                setSummaryDialogOpen(false)
              }}
            >
              Apply EN/BM summary
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* HARD-STOP CLINICAL ALLERGY CONFLICT MODAL (Dynamic Class-Matched Substitution) */}
      <AlertDialog
        open={Boolean(allergyConflictModal)}
        onOpenChange={(open) => {
          if (!open) setAllergyConflictModal(null)
        }}
      >
        <AlertDialogContent className="max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-clinical-danger">
              <ShieldWarningIcon
                className="size-5 shrink-0 text-clinical-danger"
                weight="fill"
              />
              Drug allergy conflict detected
            </AlertDialogTitle>
            <AlertDialogDescription>
              <strong className="text-foreground">
                {allergyConflictModal?.med.name}
              </strong>{" "}
              ({allergyConflictModal?.med.genericClass}) conflicts with{" "}
              <strong className="text-foreground">
                {patient.full_name}&apos;s
              </strong>{" "}
              recorded allergy:{" "}
              <strong className="text-clinical-danger">
                {allergyConflictModal?.allergen} (
                {allergyConflictModal?.reaction} ·{" "}
                {allergyConflictModal
                  ? formatTitleCase(allergyConflictModal.severity)
                  : ""}
                )
              </strong>
              .{" "}
              {safeAltFormularyMed ? (
                <>
                  Switch to a class-safe alternative such as{" "}
                  <strong className="text-foreground">
                    {safeAltFormularyMed.name}
                  </strong>
                  .
                </>
              ) : (
                "Cancel and choose a non-conflicting medication from the formulary."
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="allergy-override-reason"
                className="block text-[13px] font-medium text-foreground"
              >
                Audited override justification (forwarded to Pharmacist)
              </label>
              <span
                className={`text-xs font-medium tabular-nums ${
                  overrideReason.trim().length >=
                  (allergyConflictModal?.severity === "SEVERE" ? 15 : 8)
                    ? "text-clinical-emerald"
                    : "text-muted-foreground"
                }`}
              >
                {overrideReason.trim().length} /{" "}
                {allergyConflictModal?.severity === "SEVERE" ? 15 : 8} chars
              </span>
            </div>
            <Input
              id="allergy-override-reason"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder={
                allergyConflictModal?.severity === "SEVERE"
                  ? "Required: document specialist rationale & anaphylaxis monitoring plan..."
                  : "Leave blank to cancel and select a safe alternative..."
              }
              className="h-10 text-sm"
            />
          </div>

          <AlertDialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <AlertDialogCancel autoFocus={!safeAltFormularyMed}>
              Cancel
            </AlertDialogCancel>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              {safeAltFormularyMed && (
                <Button
                  autoFocus
                  variant="clinical"
                  onClick={() => {
                    setSelectedMedName(safeAltFormularyMed.name)
                    addDraftMedication(safeAltFormularyMed, true)
                    setAllergyConflictModal(null)
                  }}
                >
                  Switch to {safeAltFormularyMed.name.replace(" Tablet", "")}{" "}
                  (safe)
                </Button>
              )}
              <AlertDialogAction
                variant="destructive"
                disabled={
                  overrideReason.trim().length <
                  (allergyConflictModal?.severity === "SEVERE" ? 15 : 8)
                }
                onClick={() => {
                  if (allergyConflictModal) {
                    setRecordedOverrideReason(overrideReason.trim())
                    addDraftMedication(allergyConflictModal.med, true)
                    setAllergyConflictModal(null)
                  }
                }}
              >
                Log audited override
              </AlertDialogAction>
            </div>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
