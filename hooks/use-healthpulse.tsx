"use client"

import * as React from "react"
import { toast } from "sonner"

import { formatRM, generateClinicalId } from "@/lib/format"
import type {
  AllergyEntry,
  Appointment,
  AuditLog,
  AuthenticatedUser,
  Branch,
  ClinicSettings,
  ConsultationMode,
  DataSourceMode,
  HealthPulseDatabaseState,
  HeldPrescriptionRecord,
  Icd10Entry,
  MedicalRecord,
  MedicationFormularyItem,
  Message,
  Patient,
  Prescription,
  SignedInAccountSummary,
  SymptomCatalogItem,
  TriageApiResponse,
  TriageAssessment,
  UserRole,
  VitalsSnapshot,
} from "@/types/domain"

export type WorkspaceSection =
  | "patient-overview"
  | "patient-booking"
  | "patient-records"
  | "patient-messages"
  | "doctor-workspace"
  | "doctor-messages"
  | "pharmacist-queue"
  | "admin-analytics"
  | "admin-schedules"
  | "admin-audit"

export type { HeldPrescriptionRecord }

export interface PendingBookingIntent {
  doctorId?: string
  branchId?: string
  mode?: ConsultationMode
  reason: string
  label: string
  rescheduleAppointmentId?: string
}

export interface PendingMessageIntent {
  doctorId: string
  draft?: string
}

export type SignInResult =
  | {
      ok: true
      mfaRequired: true
      challengeId: string
      expiresInSec: number
      deliveryChannel: string
      authenticatorCode?: string
      user: {
        userId: string
        fullName: string
        role: UserRole
        email: string
      }
    }
  | {
      ok: true
      mfaRequired: false
      user: AuthenticatedUser
    }
  | { ok: false; mfaRequired?: boolean; error: string }

const ROLE_DEFAULT_SECTION: Record<UserRole, WorkspaceSection> = {
  PATIENT: "patient-overview",
  DOCTOR: "doctor-workspace",
  PHARMACIST: "pharmacist-queue",
  ADMIN: "admin-analytics",
}

const ROLE_ALLOWED_SECTIONS: Record<UserRole, WorkspaceSection[]> = {
  PATIENT: [
    "patient-overview",
    "patient-booking",
    "patient-records",
    "patient-messages",
  ],
  DOCTOR: ["doctor-workspace", "doctor-messages"],
  PHARMACIST: ["pharmacist-queue"],
  ADMIN: ["admin-analytics", "admin-schedules", "admin-audit"],
}

function resolveInitialDoctorPatientId(
  doctorId: string | null | undefined,
  state: HealthPulseDatabaseState | null | undefined
): string {
  if (!state) return ""
  if (doctorId) {
    const ownActive = state.appointments.find(
      (a) =>
        a.doctor_id === doctorId &&
        (a.status === "BOOKED" || a.status === "IN_PROGRESS")
    )
    if (ownActive) return ownActive.patient_id
    const anyActive = state.appointments.find(
      (a) => a.status === "BOOKED" || a.status === "IN_PROGRESS"
    )
    if (anyActive) return anyActive.patient_id
  }
  return state.patients[0]?.patient_id ?? ""
}

function resolveInitialPrescriptionId(
  state: HealthPulseDatabaseState | null | undefined
): string {
  if (!state || state.prescriptions.length === 0) return ""
  const overridePending = state.prescriptions.find(
    (p) => p.status === "PENDING" && Boolean(p.allergy_override_reason)
  )
  if (overridePending) return overridePending.prescription_id
  const firstPending = state.prescriptions.find((p) => p.status === "PENDING")
  if (firstPending) return firstPending.prescription_id
  return state.prescriptions[0]?.prescription_id ?? ""
}

function createEmptyState(
  branches: Branch[],
  clinicSettings: ClinicSettings
): HealthPulseDatabaseState {
  return {
    version: 4,
    branches,
    users: [],
    patients: [],
    doctors: [],
    appointments: [],
    bookedSlots: [],
    triageAssessments: [],
    consultations: [],
    medicalRecords: [],
    messages: [],
    prescriptions: [],
    heldPrescriptions: {},
    auditLogs: [],
    icd10Catalog: [],
    medicationFormulary: [],
    symptomCatalog: [],
    clinicSettings,
  }
}

interface HealthPulseContextValue {
  currentUser: AuthenticatedUser | null
  signedInAccounts: SignedInAccountSummary[]
  switchingAccountId: string | null
  state: HealthPulseDatabaseState
  publicBranches: Branch[]
  publicClinicSettings: ClinicSettings
  hydrated: boolean
  dataSource: DataSourceMode
  icd10Catalog: readonly Icd10Entry[]
  medicationFormulary: readonly MedicationFormularyItem[]
  symptomCatalog: readonly SymptomCatalogItem[]
  clinicSettings: ClinicSettings
  activeRole: UserRole
  activeSection: WorkspaceSection
  activePatientId: string
  activeDoctorId: string
  activePrescriptionId: string
  heldPrescriptions: Record<string, HeldPrescriptionRecord>
  recommendedSpecialtyFilter: string | null
  pendingBookingIntent: PendingBookingIntent | null
  pendingMessageIntent: PendingMessageIntent | null
  setActiveSection: (section: WorkspaceSection) => void
  setActivePatientId: (id: string) => void
  setActiveDoctorId: (id: string) => void
  setActivePrescriptionId: (id: string) => void
  toggleHoldPrescription: (
    prescriptionId: string,
    reason: string | null
  ) => Promise<boolean>
  setRecommendedSpecialtyFilter: (spec: string | null) => void
  setPendingBookingIntent: (intent: PendingBookingIntent | null) => void
  setPendingMessageIntent: (intent: PendingMessageIntent | null) => void
  refreshFromRemote: () => Promise<void>
  signInWithCredentials: (input: {
    email: string
    password: string
    challengeId?: string
    mfaCode?: string
  }) => Promise<SignInResult>
  registerPatient: (input: {
    fullName: string
    email: string
    phone: string
    password: string
    branchId?: string
    dateOfBirth: string
    gender: "Male" | "Female"
    bloodType?: "O+" | "O-" | "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "Unknown"
    knownAllergy?: string
    consentTriageAi: boolean
    consentSmsReminders: boolean
  }) => Promise<{ ok: true; patient: Patient } | { ok: false; error: string }>
  switchAccount: (userId: string) => Promise<boolean>
  signOut: (scope?: "current" | "all") => Promise<void>
  handleSessionExpired: () => void
  updatePdpaConsent: (
    patientId: string,
    prefs: { consentTriageAi: boolean; consentSmsReminders: boolean }
  ) => void
  updatePatientAllergies: (
    patientId: string,
    allergies: AllergyEntry[]
  ) => Promise<boolean>
  isSlotAvailable: (
    doctorId: string,
    scheduledDate: string,
    scheduledTime: string
  ) => boolean
  recordTriageAssessment: (
    patientId: string,
    meta: { symptomChips: string[]; durationLabel: string; ageBand: string },
    result: TriageApiResponse
  ) => TriageAssessment
  ingestAuditLog: (audit: AuditLog) => void
  clearActiveEmergencyFlag: (patientId: string) => void
  markTriageImported: (triageId: string) => void
  bookAppointment: (input: {
    patientId: string
    doctorId: string
    branchId: string
    triageId: string | null
    mode: ConsultationMode
    scheduledDate: string
    scheduledTime: string
    reason: string
  }) => Promise<Appointment | null>
  rescheduleAppointment: (input: {
    oldAppointmentId: string
    doctorId: string
    triageId: string | null
    mode: ConsultationMode
    scheduledDate: string
    scheduledTime: string
    reason: string
  }) => Promise<Appointment | null>
  cancelAppointment: (appointmentId: string) => void
  startConsultationCall: (appointmentId: string) => void
  completeConsultationAndPrescribe: (input: {
    appointmentId: string
    doctorId: string
    patientId: string
    branchId: string
    icd10Code: string
    diagnosisTitle: string
    summaryForPatient: string
    clinicalNotes: string
    vitals: VitalsSnapshot
    items: Array<{
      medicationName: string
      genericClass: string
      dosage: string
      frequency: string
      durationDays: number
      quantity: number
      instructions: string
    }>
    allergyOverrideReason: string | null
  }) => Promise<{ record: MedicalRecord; prescription: Prescription | null } | null>
  sendSecureMessage: (input: {
    patientId: string
    doctorId: string
    senderRole: "PATIENT" | "DOCTOR"
    body: string
  }) => Promise<boolean>
  markThreadRead: (
    patientId: string,
    doctorId: string,
    viewerRole: "PATIENT" | "DOCTOR"
  ) => void
  dispensePrescription: (prescriptionId: string) => Promise<boolean>
  toggleDoctorTeleconsult: (doctorId: string) => void
  recordReportExport: (branchLabel: string) => void
}

const HealthPulseContext = React.createContext<HealthPulseContextValue | null>(
  null
)

export function HealthPulseProvider({
  children,
  initialUser,
  initialAccounts = [],
  initialState,
  publicBranches,
  publicClinicSettings,
}: {
  children: React.ReactNode
  initialUser: AuthenticatedUser | null
  initialAccounts?: SignedInAccountSummary[]
  initialState: HealthPulseDatabaseState | null
  publicBranches: Branch[]
  publicClinicSettings: ClinicSettings
}) {
  const [currentUser, setCurrentUser] =
    React.useState<AuthenticatedUser | null>(initialUser)
  const [signedInAccounts, setSignedInAccounts] =
    React.useState<SignedInAccountSummary[]>(() =>
      initialAccounts.length > 0
        ? initialAccounts
        : initialUser
          ? [
              {
                userId: initialUser.userId,
                branchId: initialUser.branchId,
                email: initialUser.email,
                fullName: initialUser.fullName,
                role: initialUser.role,
                isCurrent: true,
              },
            ]
          : []
    )
  const [switchingAccountId, setSwitchingAccountId] = React.useState<
    string | null
  >(null)
  const [state, setState] = React.useState<HealthPulseDatabaseState>(
    () => initialState ?? createEmptyState(publicBranches, publicClinicSettings)
  )
  const stateRef = React.useRef<HealthPulseDatabaseState>(state)
  const hydrated = true

  const activeRole: UserRole = currentUser?.role ?? "PATIENT"
  const [activeSection, setActiveSectionState] =
    React.useState<WorkspaceSection>(() =>
      initialUser ? ROLE_DEFAULT_SECTION[initialUser.role] : "patient-overview"
    )
  const [activePatientId, setActivePatientId] = React.useState(() =>
    initialUser?.role === "DOCTOR"
      ? resolveInitialDoctorPatientId(initialUser.doctorId, initialState)
      : (initialUser?.patientId ?? initialState?.patients[0]?.patient_id ?? "")
  )
  const [activeDoctorId, setActiveDoctorId] = React.useState(
    () => initialUser?.doctorId ?? initialState?.doctors[0]?.doctor_id ?? ""
  )
  const [activePrescriptionId, setActivePrescriptionId] = React.useState(() =>
    resolveInitialPrescriptionId(initialState)
  )
  const [recommendedSpecialtyFilter, setRecommendedSpecialtyFilter] =
    React.useState<string | null>(null)
  const [pendingBookingIntent, setPendingBookingIntent] =
    React.useState<PendingBookingIntent | null>(null)
  const [pendingMessageIntent, setPendingMessageIntent] =
    React.useState<PendingMessageIntent | null>(null)

  const heldPrescriptions = React.useMemo(
    () => state.heldPrescriptions ?? {},
    [state.heldPrescriptions]
  )

  const setActiveSection = React.useCallback(
    (section: WorkspaceSection) => {
      if (!currentUser) return
      const allowed = ROLE_ALLOWED_SECTIONS[currentUser.role]
      if (!allowed.includes(section)) return
      setActiveSectionState(section)
    },
    [currentUser]
  )

  const applyAuthenticatedBootstrap = React.useCallback(
    (
      user: AuthenticatedUser,
      nextState: HealthPulseDatabaseState,
      accounts?: SignedInAccountSummary[]
    ) => {
      signingOutRef.current = false
      setCurrentUser(user)
      if (accounts && accounts.length > 0) {
        setSignedInAccounts(accounts)
      } else {
        setSignedInAccounts((prev) => {
          const rest = prev
            .filter((a) => a.userId !== user.userId)
            .map((a) => ({ ...a, isCurrent: false }))
          return [
            ...rest,
            {
              userId: user.userId,
              branchId: user.branchId,
              email: user.email,
              fullName: user.fullName,
              role: user.role,
              isCurrent: true,
            },
          ]
        })
      }
      stateRef.current = nextState
      setState(nextState)
      setActiveSectionState(ROLE_DEFAULT_SECTION[user.role])
      setActivePatientId(
        user.role === "DOCTOR"
          ? resolveInitialDoctorPatientId(user.doctorId, nextState)
          : (user.patientId ?? nextState.patients[0]?.patient_id ?? "")
      )
      setActiveDoctorId(user.doctorId ?? nextState.doctors[0]?.doctor_id ?? "")
      setActivePrescriptionId(resolveInitialPrescriptionId(nextState))
      setRecommendedSpecialtyFilter(null)
      setPendingBookingIntent(null)
      setPendingMessageIntent(null)
    },
    []
  )

  const commit = React.useCallback(
    (updater: (prev: HealthPulseDatabaseState) => HealthPulseDatabaseState) => {
      const prev = stateRef.current
      const next = updater(prev)
      if (Object.is(next, prev)) return
      stateRef.current = next
      setState(next)
    },
    []
  )

  const handleUnauthorized = React.useCallback(() => {
    setCurrentUser(null)
    setSignedInAccounts([])
    setPendingBookingIntent(null)
    setPendingMessageIntent(null)
    const empty = createEmptyState(publicBranches, publicClinicSettings)
    stateRef.current = empty
    setState(empty)
    toast.error("Your clinic session expired. Please sign in again.")
  }, [publicBranches, publicClinicSettings])

  const toggleHoldPrescription = React.useCallback(
    async (prescriptionId: string, reason: string | null): Promise<boolean> => {
      const previousState = stateRef.current
      const cleanedReason = reason ? reason.trim() : null

      commit((prev) => {
        const nextHolds = { ...(prev.heldPrescriptions ?? {}) }
        if (!cleanedReason) {
          delete nextHolds[prescriptionId]
        } else {
          nextHolds[prescriptionId] = {
            reason: cleanedReason,
            heldAt: new Date().toISOString(),
            heldBy: currentUser?.fullName ?? "Clinic Pharmacist",
            heldByUserId: currentUser?.userId,
          }
        }
        return { ...prev, heldPrescriptions: nextHolds }
      })

      try {
        const res = await fetch("/api/healthpulse/prescriptions/hold", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prescriptionId, reason: cleanedReason }),
        })
        if (res.status === 401) {
          handleUnauthorized()
          return false
        }
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          heldPrescriptions?: Record<string, HeldPrescriptionRecord>
          audit?: AuditLog
        }
        if (!res.ok || !json.ok) {
          stateRef.current = previousState
          setState(previousState)
          toast.error(json.error || "Could not update clinical hold.")
          return false
        }
        if (json.heldPrescriptions || json.audit) {
          commit((prev) => ({
            ...prev,
            ...(json.heldPrescriptions
              ? { heldPrescriptions: json.heldPrescriptions }
              : {}),
            ...(json.audit
              ? {
                  auditLogs: [
                    json.audit,
                    ...prev.auditLogs.filter(
                      (a) => a.audit_id !== json.audit!.audit_id
                    ),
                  ],
                }
              : {}),
          }))
        }
        return true
      } catch {
        stateRef.current = previousState
        setState(previousState)
        toast.error("Network error while saving clinical hold.")
        return false
      }
    },
    [commit, currentUser?.fullName, currentUser?.userId, handleUnauthorized]
  )

  const signingOutRef = React.useRef(false)
  const bootstrapAbortRef = React.useRef<AbortController | null>(null)

  const refreshFromRemote = React.useCallback(async () => {
    if (!currentUser || signingOutRef.current) return
    bootstrapAbortRef.current?.abort()
    const controller = new AbortController()
    bootstrapAbortRef.current = controller
    try {
      const res = await fetch("/api/healthpulse/bootstrap", {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      })
      if (signingOutRef.current || controller.signal.aborted) return
      if (res.status === 401) {
        handleUnauthorized()
        return
      }
      if (!res.ok) return
      const json = (await res.json()) as {
        ok?: boolean
        user?: AuthenticatedUser
        accounts?: SignedInAccountSummary[]
        state?: HealthPulseDatabaseState
      }
      if (signingOutRef.current || controller.signal.aborted) return
      if (json.ok && json.state) {
        stateRef.current = json.state
        setState(json.state)
        if (json.user) setCurrentUser(json.user)
        if (json.accounts) setSignedInAccounts(json.accounts)
      }
    } catch {
      // Transient network error or intentional abort on sign-out
    }
  }, [currentUser, handleUnauthorized])

  // Real cross-browser / multi-device live synchronization (focus + visibility + 8s gentle poll)
  React.useEffect(() => {
    if (!currentUser || typeof window === "undefined") return

    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshFromRemote()
      }
    }

    window.addEventListener("focus", onFocusOrVisible)
    document.addEventListener("visibilitychange", onFocusOrVisible)
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshFromRemote()
      }
    }, 8000)

    return () => {
      window.removeEventListener("focus", onFocusOrVisible)
      document.removeEventListener("visibilitychange", onFocusOrVisible)
      window.clearInterval(interval)
    }
  }, [currentUser, refreshFromRemote])

  // Restore ?section= query param strictly within the signed-in user's permitted sections
  React.useEffect(() => {
    if (!currentUser || typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const qSection = params.get("section") as WorkspaceSection | null
    if (qSection && ROLE_ALLOWED_SECTIONS[currentUser.role].includes(qSection)) {
      queueMicrotask(() => setActiveSectionState(qSection))
    }
  }, [currentUser])

  // Sync allowed section to URL cleanly (never exposes/switches roles via URL)
  React.useEffect(() => {
    if (!hydrated || !currentUser || typeof window === "undefined") return
    const url = new URL(window.location.href)
    url.searchParams.delete("role")
    if (activeSection === ROLE_DEFAULT_SECTION[currentUser.role]) {
      url.searchParams.delete("section")
    } else {
      url.searchParams.set("section", activeSection)
    }
    const nextSearch = url.search
    if (nextSearch !== window.location.search) {
      window.history.replaceState(null, "", `${url.pathname}${nextSearch}`)
    }
  }, [hydrated, currentUser, activeSection])

  const signInWithCredentials = React.useCallback(
    async (input: {
      email: string
      password: string
      challengeId?: string
      mfaCode?: string
    }): Promise<SignInResult> => {
      try {
        const res = await fetch("/api/healthpulse/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: input.email.trim().toLowerCase(),
            password: input.password.trim(),
            challengeId: input.challengeId?.trim() || undefined,
            mfaCode: input.mfaCode?.trim() || undefined,
          }),
        })
        const json = (await res.json()) as {
          ok?: boolean
          mfaRequired?: boolean
          challengeId?: string
          expiresInSec?: number
          deliveryChannel?: string
          authenticatorCode?: string
          localOtpPreview?: string
          error?: string
          user?: AuthenticatedUser & {
            userId: string
            fullName: string
            role: UserRole
            email: string
          }
          accounts?: SignedInAccountSummary[]
          state?: HealthPulseDatabaseState | null
        }

        if (res.ok && json.ok && json.user) {
          if (json.mfaRequired && json.challengeId) {
            return {
              ok: true,
              mfaRequired: true,
              challengeId: json.challengeId,
              expiresInSec: json.expiresInSec ?? 300,
              deliveryChannel:
                json.deliveryChannel || "HealthPulse Authenticator",
              authenticatorCode:
                json.authenticatorCode ?? json.localOtpPreview,
              user: {
                userId: json.user.userId,
                fullName: json.user.fullName,
                role: json.user.role,
                email: json.user.email,
              },
            }
          }
          bootstrapAbortRef.current?.abort()
          bootstrapAbortRef.current = null
          if (json.state) {
            applyAuthenticatedBootstrap(json.user, json.state, json.accounts)
          } else {
            // Session cookie is already set; fetch full workspace state cleanly
            const bootRes = await fetch("/api/healthpulse/bootstrap", {
              method: "GET",
              cache: "no-store",
            })
            if (bootRes.ok) {
              const boot = (await bootRes.json()) as {
                ok?: boolean
                user?: AuthenticatedUser
                accounts?: SignedInAccountSummary[]
                state?: HealthPulseDatabaseState
              }
              if (boot.ok && boot.state) {
                applyAuthenticatedBootstrap(
                  boot.user ?? json.user,
                  boot.state,
                  boot.accounts ?? json.accounts
                )
              } else {
                setCurrentUser(json.user)
                if (json.accounts) setSignedInAccounts(json.accounts)
              }
            } else {
              setCurrentUser(json.user)
              if (json.accounts) setSignedInAccounts(json.accounts)
            }
          }
          return { ok: true, mfaRequired: false, user: json.user }
        }

        return {
          ok: false,
          mfaRequired: json.mfaRequired,
          error: json.error || "Invalid email or password.",
        }
      } catch {
        return {
          ok: false,
          error: "Unable to reach authentication server. Please try again.",
        }
      }
    },
    [applyAuthenticatedBootstrap]
  )

  const registerPatient = React.useCallback(
    async (input: {
      fullName: string
      email: string
      phone: string
      password: string
      branchId?: string
      dateOfBirth: string
      gender: "Male" | "Female"
      bloodType?:
        | "O+"
        | "O-"
        | "A+"
        | "A-"
        | "B+"
        | "B-"
        | "AB+"
        | "AB-"
        | "Unknown"
      knownAllergy?: string
      consentTriageAi: boolean
      consentSmsReminders: boolean
    }): Promise<
      { ok: true; patient: Patient } | { ok: false; error: string }
    > => {
      try {
        const res = await fetch("/api/healthpulse/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        })
        const json = (await res.json()) as {
          ok?: boolean
          error?: string
          user?: AuthenticatedUser
          patient?: Patient
          accounts?: SignedInAccountSummary[]
          state?: HealthPulseDatabaseState | null
        }
        if (res.ok && json.ok && json.user && json.patient) {
          bootstrapAbortRef.current?.abort()
          bootstrapAbortRef.current = null
          if (json.state) {
            applyAuthenticatedBootstrap(json.user, json.state, json.accounts)
          } else {
            const bootRes = await fetch("/api/healthpulse/bootstrap", {
              method: "GET",
              cache: "no-store",
            })
            if (bootRes.ok) {
              const boot = (await bootRes.json()) as {
                ok?: boolean
                user?: AuthenticatedUser
                accounts?: SignedInAccountSummary[]
                state?: HealthPulseDatabaseState
              }
              if (boot.ok && boot.state) {
                applyAuthenticatedBootstrap(
                  boot.user ?? json.user,
                  boot.state,
                  boot.accounts ?? json.accounts
                )
              } else {
                setCurrentUser(json.user)
                if (json.accounts) setSignedInAccounts(json.accounts)
              }
            } else {
              setCurrentUser(json.user)
              if (json.accounts) setSignedInAccounts(json.accounts)
            }
          }
          return { ok: true, patient: json.patient }
        }
        return {
          ok: false,
          error: json.error || "Could not create patient account.",
        }
      } catch {
        return {
          ok: false,
          error: "Unable to connect to registration server. Please try again.",
        }
      }
    },
    [applyAuthenticatedBootstrap]
  )

  const switchAccount = React.useCallback(
    async (userId: string): Promise<boolean> => {
      if (!userId || userId === currentUser?.userId) return true
      setSwitchingAccountId(userId)
      bootstrapAbortRef.current?.abort()
      bootstrapAbortRef.current = null
      try {
        const res = await fetch("/api/healthpulse/auth/switch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId }),
        })
        const json = (await res.json()) as {
          ok?: boolean
          error?: string
          user?: AuthenticatedUser
          accounts?: SignedInAccountSummary[]
          state?: HealthPulseDatabaseState
        }
        if (!res.ok || !json.ok || !json.user || !json.state) {
          toast.error(
            json.error || "That account session expired. Sign in again."
          )
          // Refresh remaining accounts cleanly
          void refreshFromRemote()
          return false
        }
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href)
          url.searchParams.delete("role")
          url.searchParams.delete("section")
          window.history.replaceState(null, "", url.pathname)
        }
        applyAuthenticatedBootstrap(json.user, json.state, json.accounts)
        const roleTag =
          json.user.role === "ADMIN"
            ? "Clinic Admin"
            : json.user.role.charAt(0) + json.user.role.slice(1).toLowerCase()
        toast.success(`Switched to ${json.user.fullName} (${roleTag}).`)
        return true
      } catch {
        toast.error("Unable to switch accounts right now. Please try again.")
        return false
      } finally {
        setSwitchingAccountId(null)
      }
    },
    [currentUser?.userId, applyAuthenticatedBootstrap, refreshFromRemote]
  )

  const signOut = React.useCallback(
    async (scope: "current" | "all" = "current") => {
      const leavingName = currentUser?.fullName ?? "current account"
      // eslint-disable-next-line react-hooks/immutability -- ref flag tracks in-flight sign-out across async callbacks
      signingOutRef.current = true
      bootstrapAbortRef.current?.abort()
      bootstrapAbortRef.current = null

      const clearLocalCompletely = () => {
        setCurrentUser(null)
        setSignedInAccounts([])
        const empty = createEmptyState(publicBranches, publicClinicSettings)
        stateRef.current = empty
        setState(empty)
        setActivePatientId("")
        setActiveDoctorId("")
        setRecommendedSpecialtyFilter(null)
        if (typeof window !== "undefined") {
          window.sessionStorage.removeItem("healthpulse-triage-draft-v1")
          window.sessionStorage.removeItem("healthpulse-doctor-drafts-v1")
          window.sessionStorage.removeItem("healthpulse-msg-draft-v1")
          const url = new URL(window.location.href)
          url.searchParams.delete("role")
          url.searchParams.delete("section")
          window.history.replaceState(null, "", url.pathname)
        }
      }

      try {
        const res = await fetch("/api/healthpulse/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope }),
        })
        const json = (await res.json()) as {
          ok?: boolean
          switchedTo?: AuthenticatedUser | null
          accounts?: SignedInAccountSummary[]
          state?: HealthPulseDatabaseState | null
        }

        if (
          scope === "current" &&
          res.ok &&
          json.ok &&
          json.switchedTo &&
          json.state
        ) {
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href)
            url.searchParams.delete("role")
            url.searchParams.delete("section")
            window.history.replaceState(null, "", url.pathname)
          }
          applyAuthenticatedBootstrap(
            json.switchedTo,
            json.state,
            json.accounts
          )
          toast.info(
            `Signed out of ${leavingName}. Active account: ${json.switchedTo.fullName}.`
          )
          return
        }

        clearLocalCompletely()
        toast.info(
          scope === "all"
            ? "Signed out of all accounts cleanly."
            : "Signed out cleanly."
        )
      } catch {
        clearLocalCompletely()
        toast.info("Signed out cleanly.")
      }
    },
    [
      currentUser?.fullName,
      publicBranches,
      publicClinicSettings,
      applyAuthenticatedBootstrap,
    ]
  )

  const ingestAuditLog = React.useCallback(
    (audit: AuditLog) => {
      commit((prev) => {
        if (prev.auditLogs.some((a) => a.audit_id === audit.audit_id)) {
          return prev
        }
        return { ...prev, auditLogs: [audit, ...prev.auditLogs] }
      })
    },
    [commit]
  )

  const updatePdpaConsent = React.useCallback(
    (
      patientId: string,
      prefs: { consentTriageAi: boolean; consentSmsReminders: boolean }
    ) => {
      const previousState = stateRef.current
      const now = new Date().toISOString()

      commit((prev) => ({
        ...prev,
        patients: prev.patients.map((p) =>
          p.patient_id === patientId
            ? {
                ...p,
                pdpa_consent_at: now,
                consent_triage_ai: prefs.consentTriageAi,
                consent_sms_reminders: prefs.consentSmsReminders,
              }
            : p
        ),
      }))

      void fetch("/api/healthpulse/patients/consent", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefs),
      })
        .then(async (res) => {
          if (res.status === 401) {
            handleUnauthorized()
            return
          }
          if (!res.ok) {
            const err = (await res.json().catch(() => ({}))) as {
              error?: string
            }
            stateRef.current = previousState
            setState(previousState)
            toast.error(err.error || "Could not save PDPA consent preferences.")
            return
          }
          toast.success("PDPA 2010 consent preferences saved.")
        })
        .catch(() => {
          stateRef.current = previousState
          setState(previousState)
          toast.error("Network error while saving consent preferences.")
        })
    },
    [commit, handleUnauthorized]
  )

  const isSlotAvailable = React.useCallback(
    (doctorId: string, scheduledDate: string, scheduledTime: string) => {
      const occupied = stateRef.current.bookedSlots
      if (Array.isArray(occupied)) {
        return !occupied.some(
          (s) =>
            s.doctor_id === doctorId &&
            s.scheduled_date === scheduledDate &&
            s.scheduled_time === scheduledTime
        )
      }
      return !stateRef.current.appointments.some(
        (a) =>
          a.doctor_id === doctorId &&
          a.scheduled_date === scheduledDate &&
          a.scheduled_time === scheduledTime &&
          a.status === "BOOKED"
      )
    },
    []
  )

  const recordTriageAssessment = React.useCallback(
    (
      patientId: string,
      meta: { symptomChips: string[]; durationLabel: string; ageBand: string },
      result: TriageApiResponse
    ): TriageAssessment => {
      const saved: TriageAssessment = result.savedAssessment ?? {
        triage_id: generateClinicalId("tr"),
        patient_id: patientId,
        sanitized_symptoms: result.sanitizedSymptoms,
        symptom_chips: meta.symptomChips,
        duration_label: meta.durationLabel,
        age_band: meta.ageBand,
        urgency_level: result.urgencyLevel,
        red_flag_triggered: result.redFlagTriggered,
        red_flag_reasons: result.redFlagReasons,
        recommended_specialty: result.recommendedSpecialty,
        clinical_summary: result.clinicalSummaryForDoctor,
        patient_guidance: result.patientGuidance,
        disclaimer: result.disclaimer,
        inference_mode: result.inferenceMode,
        model_used: result.modelUsed,
        latency_ms: result.latencyMs,
        pii_fields_scrubbed: result.piiFieldsScrubbed,
        scrubbed_categories: result.scrubbedCategories,
        redacted_spans: result.redactedSpans,
        clarifying_questions: result.clarifyingQuestions,
        key_slot_used: result.keySlotUsed,
        pool_size: result.poolSize,
        failover_attempts: result.failoverAttempts,
        imported_to_emr: false,
        created_at: new Date().toISOString(),
      }

      commit((prev) => ({
        ...prev,
        triageAssessments: prev.triageAssessments.some(
          (t) => t.triage_id === saved.triage_id
        )
          ? prev.triageAssessments
          : [saved, ...prev.triageAssessments],
      }))

      return saved
    },
    [commit]
  )

  const markTriageImported = React.useCallback(
    (triageId: string) => {
      const previousState = stateRef.current
      commit((prev) => ({
        ...prev,
        triageAssessments: prev.triageAssessments.map((t) =>
          t.triage_id === triageId ? { ...t, imported_to_emr: true } : t
        ),
      }))
      void fetch("/api/healthpulse/triage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import", triageId }),
      }).then((res) => {
        if (res.status === 401) {
          handleUnauthorized()
          return
        }
        if (!res.ok) {
          stateRef.current = previousState
          setState(previousState)
          toast.error("Could not mark pre-triage as imported.")
        }
      })
    },
    [commit, handleUnauthorized]
  )

  const clearActiveEmergencyFlag = React.useCallback(
    (patientId: string) => {
      const previousState = stateRef.current
      const dismissedAt = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        triageAssessments: prev.triageAssessments.map((t) =>
          t.patient_id === patientId &&
          t.red_flag_triggered &&
          !t.emergency_dismissed_at
            ? { ...t, emergency_dismissed_at: dismissedAt }
            : t
        ),
      }))
      void fetch("/api/healthpulse/triage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear-emergency" }),
      }).then((res) => {
        if (res.status === 401) {
          handleUnauthorized()
          return
        }
        if (!res.ok) {
          stateRef.current = previousState
          setState(previousState)
          toast.error("Could not dismiss alert.")
          return
        }
        toast.info("Emergency alert dismissed. Online booking restored.")
      })
    },
    [commit, handleUnauthorized]
  )

  const bookAppointment = React.useCallback(
    async (input: {
      patientId: string
      doctorId: string
      branchId: string
      triageId: string | null
      mode: ConsultationMode
      scheduledDate: string
      scheduledTime: string
      reason: string
    }): Promise<Appointment | null> => {
      try {
        const res = await fetch("/api/healthpulse/appointments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            appointment: {
              doctor_id: input.doctorId,
              triage_id: input.triageId,
              mode: input.mode,
              scheduled_date: input.scheduledDate,
              scheduled_time: input.scheduledTime,
              reason: input.reason,
            },
          }),
        })
        if (res.status === 401) {
          handleUnauthorized()
          return null
        }
        const json = (await res.json()) as {
          ok?: boolean
          conflict?: boolean
          error?: string
          appointment?: Appointment
        }
        if (!res.ok || !json.ok || !json.appointment) {
          toast.error(json.error || "Unable to confirm appointment slot.")
          void refreshFromRemote()
          return null
        }

        const savedAppt = json.appointment
        commit((prev) => ({
          ...prev,
          appointments: [savedAppt, ...prev.appointments],
          bookedSlots: [
            ...(prev.bookedSlots ?? []),
            {
              doctor_id: savedAppt.doctor_id,
              scheduled_date: savedAppt.scheduled_date,
              scheduled_time: savedAppt.scheduled_time,
            },
          ],
        }))

        toast.success(
          `Appointment confirmed for ${savedAppt.scheduled_date} at ${savedAppt.scheduled_time} (RM ${savedAppt.fee_rm.toFixed(2)}).`
        )
        return savedAppt
      } catch {
        toast.error("Network error while booking appointment.")
        return null
      }
    },
    [commit, handleUnauthorized, refreshFromRemote]
  )

  const rescheduleAppointment = React.useCallback(
    async (input: {
      oldAppointmentId: string
      doctorId: string
      triageId: string | null
      mode: ConsultationMode
      scheduledDate: string
      scheduledTime: string
      reason: string
    }): Promise<Appointment | null> => {
      try {
        const res = await fetch("/api/healthpulse/appointments", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            oldAppointmentId: input.oldAppointmentId,
            appointment: {
              doctor_id: input.doctorId,
              triage_id: input.triageId,
              mode: input.mode,
              scheduled_date: input.scheduledDate,
              scheduled_time: input.scheduledTime,
              reason: input.reason,
            },
          }),
        })
        if (res.status === 401) {
          handleUnauthorized()
          return null
        }
        const json = (await res.json()) as {
          ok?: boolean
          conflict?: boolean
          error?: string
          appointment?: Appointment
          cancelledAppointmentId?: string
          cancelledAt?: string
        }
        if (!res.ok || !json.ok || !json.appointment) {
          toast.error(json.error || "Unable to reschedule appointment slot.")
          void refreshFromRemote()
          return null
        }

        const savedAppt = json.appointment
        const cancelledId = json.cancelledAppointmentId ?? input.oldAppointmentId
        const cancelledAt = json.cancelledAt ?? new Date().toISOString()

        commit((prev) => {
          const oldTarget = prev.appointments.find(
            (a) => a.appointment_id === cancelledId
          )
          const prunedSlots = (prev.bookedSlots ?? []).filter((s) =>
            oldTarget
              ? !(
                  s.doctor_id === oldTarget.doctor_id &&
                  s.scheduled_date === oldTarget.scheduled_date &&
                  s.scheduled_time === oldTarget.scheduled_time
                )
              : true
          )
          return {
            ...prev,
            appointments: [
              savedAppt,
              ...prev.appointments.map((a) =>
                a.appointment_id === cancelledId
                  ? { ...a, status: "CANCELLED" as const, cancelled_at: cancelledAt }
                  : a
              ),
            ],
            bookedSlots: [
              ...prunedSlots,
              {
                doctor_id: savedAppt.doctor_id,
                scheduled_date: savedAppt.scheduled_date,
                scheduled_time: savedAppt.scheduled_time,
              },
            ],
          }
        })

        const rescheduleFee =
          stateRef.current.clinicSettings?.billing_policy.rescheduleFeeRm ?? 0
        toast.success(
          `Visit rescheduled to ${savedAppt.scheduled_date} at ${savedAppt.scheduled_time} (${formatRM(rescheduleFee)} reschedule fee).`
        )
        return savedAppt
      } catch {
        toast.error("Network error while rescheduling appointment.")
        return null
      }
    },
    [commit, handleUnauthorized, refreshFromRemote]
  )

  const updatePatientAllergies = React.useCallback(
    async (patientId: string, allergies: AllergyEntry[]): Promise<boolean> => {
      try {
        const res = await fetch("/api/healthpulse/patients/allergies", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ allergies }),
        })
        if (res.status === 401) {
          handleUnauthorized()
          return false
        }
        const json = (await res.json()) as {
          ok?: boolean
          error?: string
          allergies?: AllergyEntry[]
          audit?: AuditLog
        }
        if (!res.ok || !json.ok || !json.allergies) {
          toast.error(json.error || "Could not update drug allergies.")
          return false
        }
        const savedAllergies = json.allergies
        commit((prev) => ({
          ...prev,
          patients: prev.patients.map((p) =>
            p.patient_id === patientId
              ? { ...p, allergies: savedAllergies }
              : p
          ),
          auditLogs: json.audit
            ? [json.audit, ...prev.auditLogs]
            : prev.auditLogs,
        }))
        toast.success("Drug allergies updated.")
        return true
      } catch {
        toast.error("Network error while updating drug allergies.")
        return false
      }
    },
    [commit, handleUnauthorized]
  )

  const startConsultationCall = React.useCallback(
    (appointmentId: string) => {
      const target = stateRef.current.appointments.find(
        (a) => a.appointment_id === appointmentId
      )
      if (!target || target.status !== "BOOKED") return

      commit((prev) => ({
        ...prev,
        appointments: prev.appointments.map((a) =>
          a.appointment_id === appointmentId
            ? { ...a, status: "IN_PROGRESS" as const }
            : a
        ),
      }))

      void fetch("/api/healthpulse/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId, status: "IN_PROGRESS" }),
      }).then((res) => {
        if (res.status === 401) handleUnauthorized()
      })
    },
    [commit, handleUnauthorized]
  )

  const cancelAppointment = React.useCallback(
    (appointmentId: string) => {
      const previousState = stateRef.current
      const target = previousState.appointments.find(
        (a) => a.appointment_id === appointmentId
      )
      if (!target || target.status === "CANCELLED") return
      const now = new Date().toISOString()

      commit((prev) => ({
        ...prev,
        appointments: prev.appointments.map((a) =>
          a.appointment_id === appointmentId
            ? { ...a, status: "CANCELLED", cancelled_at: now }
            : a
        ),
        bookedSlots: (prev.bookedSlots ?? []).filter(
          (s) =>
            !(
              s.doctor_id === target.doctor_id &&
              s.scheduled_date === target.scheduled_date &&
              s.scheduled_time === target.scheduled_time
            )
        ),
      }))

      void fetch("/api/healthpulse/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId }),
      })
        .then(async (res) => {
          if (res.status === 401) {
            handleUnauthorized()
            return
          }
          if (!res.ok) {
            const err = (await res.json().catch(() => ({}))) as {
              error?: string
            }
            stateRef.current = previousState
            setState(previousState)
            toast.error(err.error || "Could not cancel appointment.")
            return
          }
          const cancelFee =
            stateRef.current.clinicSettings?.billing_policy.cancelFeeRm ?? 0
          toast.info(
            `Appointment cancelled. Slot released immediately with ${formatRM(cancelFee)} fee.`
          )
        })
        .catch(() => {
          stateRef.current = previousState
          setState(previousState)
          toast.error("Network error while cancelling appointment.")
        })
    },
    [commit, handleUnauthorized]
  )

  const completeConsultationAndPrescribe = React.useCallback(
    async (input: {
      appointmentId: string
      doctorId: string
      patientId: string
      branchId: string
      icd10Code: string
      diagnosisTitle: string
      summaryForPatient: string
      clinicalNotes: string
      vitals: VitalsSnapshot
      items: Array<{
        medicationName: string
        genericClass: string
        dosage: string
        frequency: string
        durationDays: number
        quantity: number
        instructions: string
      }>
      allergyOverrideReason: string | null
    }): Promise<{
      record: MedicalRecord
      prescription: Prescription | null
    } | null> => {
      try {
        const res = await fetch("/api/healthpulse/consultations/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            appointmentId: input.appointmentId,
            icd10Code: input.icd10Code,
            diagnosisTitle: input.diagnosisTitle,
            summaryForPatient: input.summaryForPatient,
            clinicalNotes: input.clinicalNotes,
            vitals: input.vitals,
            items: input.items,
            allergyOverrideReason: input.allergyOverrideReason,
          }),
        })
        if (res.status === 401) {
          handleUnauthorized()
          return null
        }
        const json = (await res.json()) as {
          ok?: boolean
          error?: string
          consultation?: HealthPulseDatabaseState["consultations"][number]
          record?: MedicalRecord
          prescription?: Prescription | null
          audits?: AuditLog[]
        }
        if (!res.ok || !json.ok || !json.record || !json.consultation) {
          toast.error(json.error || "Unable to save consultation record.")
          void refreshFromRemote()
          return null
        }

        const savedConsultation = json.consultation
        const savedRecord = json.record
        const savedRx = json.prescription ?? null
        const savedAudits = json.audits ?? []

        commit((prev) => ({
          ...prev,
          appointments: prev.appointments.map((a) =>
            a.appointment_id === input.appointmentId
              ? { ...a, status: "COMPLETED" }
              : a
          ),
          consultations: [savedConsultation, ...prev.consultations],
          medicalRecords: [savedRecord, ...prev.medicalRecords],
          prescriptions: savedRx
            ? [savedRx, ...prev.prescriptions]
            : prev.prescriptions,
          auditLogs: [...savedAudits, ...prev.auditLogs],
        }))

        toast.success(
          savedRx
            ? `EMR signed & ${savedRx.rx_code} routed live to Pharmacy Queue.`
            : "EMR clinical consultation record signed and saved."
        )
        return { record: savedRecord, prescription: savedRx }
      } catch {
        toast.error("Network error while signing consultation.")
        return null
      }
    },
    [commit, handleUnauthorized, refreshFromRemote]
  )

  const sendSecureMessage = React.useCallback(
    async (input: {
      patientId: string
      doctorId: string
      senderRole: "PATIENT" | "DOCTOR"
      body: string
    }): Promise<boolean> => {
      const trimmed = input.body.trim()
      if (!trimmed) return false

      try {
        const res = await fetch("/api/healthpulse/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patientId: input.patientId,
            doctorId: input.doctorId,
            body: trimmed,
          }),
        })
        if (res.status === 401) {
          handleUnauthorized()
          return false
        }
        const json = (await res.json()) as {
          ok?: boolean
          error?: string
          message?: Message
        }
        if (!res.ok || !json.ok || !json.message) {
          toast.error(json.error || "Could not send message.")
          return false
        }
        const savedMsg = json.message
        commit((prev) => ({
          ...prev,
          messages: prev.messages.some(
            (m) => m.message_id === savedMsg.message_id
          )
            ? prev.messages
            : [...prev.messages, savedMsg],
        }))
        return true
      } catch {
        toast.error("Network error while sending message.")
        return false
      }
    },
    [commit, handleUnauthorized]
  )

  const markThreadRead = React.useCallback(
    (
      patientId: string,
      doctorId: string,
      viewerRole: "PATIENT" | "DOCTOR"
    ) => {
      const hasUnread = stateRef.current.messages.some(
        (m) =>
          m.patient_id === patientId &&
          m.doctor_id === doctorId &&
          m.sender_role !== viewerRole &&
          !m.is_read
      )
      if (!hasUnread) return

      commit((prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.patient_id === patientId &&
          m.doctor_id === doctorId &&
          m.sender_role !== viewerRole &&
          !m.is_read
            ? { ...m, is_read: true }
            : m
        ),
      }))

      void fetch("/api/healthpulse/messages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, doctorId }),
      })
    },
    [commit]
  )

  const dispensePrescription = React.useCallback(
    async (prescriptionId: string): Promise<boolean> => {
      const previousState = stateRef.current
      const rx = previousState.prescriptions.find(
        (p) => p.prescription_id === prescriptionId
      )
      if (!rx || rx.status === "DISPENSED") return false

      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        prescriptions: prev.prescriptions.map((p) =>
          p.prescription_id === prescriptionId
            ? {
                ...p,
                status: "DISPENSED",
                pharmacist_id: currentUser?.userId ?? null,
                dispensed_at: now,
              }
            : p
        ),
      }))

      try {
        const res = await fetch("/api/healthpulse/prescriptions/dispense", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prescriptionId }),
        })
        if (res.status === 401) {
          handleUnauthorized()
          return false
        }
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            error?: string
          }
          stateRef.current = previousState
          setState(previousState)
          toast.error(err.error || "Could not record dispensing.")
          return false
        }
        toggleHoldPrescription(prescriptionId, null)
        toast.success("Medication dispensed and logged to PDPA audit trail.")
        return true
      } catch {
        stateRef.current = previousState
        setState(previousState)
        toast.error("Network error while dispensing prescription.")
        return false
      }
    },
    [commit, currentUser, handleUnauthorized, toggleHoldPrescription]
  )

  const toggleDoctorTeleconsult = React.useCallback(
    (doctorId: string) => {
      const previousState = stateRef.current
      const targetDoc = previousState.doctors.find(
        (d) => d.doctor_id === doctorId
      )
      if (!targetDoc) return
      const nextVal = !targetDoc.teleconsult_enabled
      const activeVideoCount = previousState.appointments.filter(
        (a) =>
          a.doctor_id === doctorId &&
          a.mode === "TELEMEDICINE" &&
          a.status === "BOOKED"
      ).length

      commit((prev) => ({
        ...prev,
        doctors: prev.doctors.map((d) =>
          d.doctor_id === doctorId
            ? { ...d, teleconsult_enabled: nextVal }
            : d
        ),
      }))

      void fetch("/api/healthpulse/admin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doctorId, teleconsultEnabled: nextVal }),
      })
        .then(async (res) => {
          if (res.status === 401) {
            handleUnauthorized()
            return
          }
          const json = (await res.json().catch(() => ({}))) as {
            ok?: boolean
            error?: string
            audit?: AuditLog
          }
          if (!res.ok || !json.ok) {
            stateRef.current = previousState
            setState(previousState)
            toast.error(json.error || "Could not update schedule.")
            return
          }
          if (json.audit) ingestAuditLog(json.audit)
          if (!nextVal && activeVideoCount > 0) {
            toast.warning(
              `Paused video slots for ${targetDoc.full_name}. ${activeVideoCount} existing video visit(s) remain booked.`
            )
          } else {
            toast.success(
              `${targetDoc.full_name} telemedicine slots ${nextVal ? "opened" : "paused"}.`
            )
          }
        })
        .catch(() => {
          stateRef.current = previousState
          setState(previousState)
          toast.error("Network error while updating schedule.")
        })
    },
    [commit, handleUnauthorized, ingestAuditLog]
  )

  const recordReportExport = React.useCallback(
    (branchLabel: string) => {
      void fetch("/api/healthpulse/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "export-log", branchLabel }),
      })
        .then(async (res) => {
          if (!res.ok) return
          const json = (await res.json()) as { audit?: AuditLog }
          if (json.audit) ingestAuditLog(json.audit)
        })
        .catch(() => {
          // Non-blocking audit log notification
        })
    },
    [ingestAuditLog]
  )

  const icd10Catalog = React.useMemo(
    () => state.icd10Catalog ?? [],
    [state.icd10Catalog]
  )
  const medicationFormulary = React.useMemo(
    () => state.medicationFormulary ?? [],
    [state.medicationFormulary]
  )
  const symptomCatalog = React.useMemo(
    () => state.symptomCatalog ?? [],
    [state.symptomCatalog]
  )
  const clinicSettings = React.useMemo(
    () => state.clinicSettings ?? publicClinicSettings,
    [state.clinicSettings, publicClinicSettings]
  )

  const contextValue = React.useMemo<HealthPulseContextValue>(
    () => ({
      currentUser,
      signedInAccounts,
      switchingAccountId,
      state,
      publicBranches,
      publicClinicSettings,
      hydrated,
      dataSource: "SUPABASE_LIVE",
      icd10Catalog,
      medicationFormulary,
      symptomCatalog,
      clinicSettings,
      activeRole,
      activeSection,
      activePatientId,
      activeDoctorId,
      activePrescriptionId,
      heldPrescriptions,
      recommendedSpecialtyFilter,
      pendingBookingIntent,
      pendingMessageIntent,
      setActiveSection,
      setActivePatientId,
      setActiveDoctorId,
      setActivePrescriptionId,
      toggleHoldPrescription,
      setRecommendedSpecialtyFilter,
      setPendingBookingIntent,
      setPendingMessageIntent,
      refreshFromRemote,
      signInWithCredentials,
      registerPatient,
      switchAccount,
      signOut,
      handleSessionExpired: handleUnauthorized,
      updatePdpaConsent,
      updatePatientAllergies,
      isSlotAvailable,
      recordTriageAssessment,
      ingestAuditLog,
      clearActiveEmergencyFlag,
      markTriageImported,
      bookAppointment,
      rescheduleAppointment,
      cancelAppointment,
      startConsultationCall,
      completeConsultationAndPrescribe,
      sendSecureMessage,
      markThreadRead,
      dispensePrescription,
      toggleDoctorTeleconsult,
      recordReportExport,
    }),
    [
      currentUser,
      signedInAccounts,
      switchingAccountId,
      state,
      publicBranches,
      publicClinicSettings,
      hydrated,
      icd10Catalog,
      medicationFormulary,
      symptomCatalog,
      clinicSettings,
      activeRole,
      activeSection,
      activePatientId,
      activeDoctorId,
      activePrescriptionId,
      heldPrescriptions,
      recommendedSpecialtyFilter,
      pendingBookingIntent,
      pendingMessageIntent,
      setActiveSection,
      toggleHoldPrescription,
      refreshFromRemote,
      signInWithCredentials,
      registerPatient,
      switchAccount,
      signOut,
      handleUnauthorized,
      updatePdpaConsent,
      updatePatientAllergies,
      isSlotAvailable,
      recordTriageAssessment,
      ingestAuditLog,
      clearActiveEmergencyFlag,
      markTriageImported,
      bookAppointment,
      rescheduleAppointment,
      cancelAppointment,
      startConsultationCall,
      completeConsultationAndPrescribe,
      sendSecureMessage,
      markThreadRead,
      dispensePrescription,
      toggleDoctorTeleconsult,
      recordReportExport,
    ]
  )

  return (
    <HealthPulseContext.Provider value={contextValue}>
      {children}
    </HealthPulseContext.Provider>
  )
}

export function useHealthPulse() {
  const ctx = React.useContext(HealthPulseContext)
  if (!ctx) {
    throw new Error("useHealthPulse must be used within HealthPulseProvider")
  }
  return ctx
}
