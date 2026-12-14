"use client"

import * as React from "react"
import {
  ArrowRightIcon,
  CaretDownIcon,
  PhoneCallIcon,
  ShieldCheckIcon,
  WarningCircleIcon,
  WarningOctagonIcon,
  XIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { formatShortTimestamp } from "@/lib/format"
import { scrubClinicalPii } from "@/lib/groq/pii-scrubber"
import type {
  Patient,
  TriageApiResponse,
  TriageAssessment,
} from "@/types/domain"

const TRIAGE_DRAFT_STORAGE_KEY = "healthpulse-triage-draft-v1"

function ageToBand(age: number): string {
  if (age < 12) return "Under 12"
  if (age < 25) return "12-24"
  if (age < 45) return "25-44"
  if (age < 60) return "45-59"
  return "60 and above"
}

function buildSnapshotKey(
  chips: string[],
  text: string,
  duration: string,
  age: string
) {
  return JSON.stringify({
    chips: [...chips].sort(),
    text: text.trim(),
    duration,
    age,
  })
}

function formatUrgencyLabel(level: TriageAssessment["urgency_level"]): string {
  if (level === "EMERGENCY") return "Emergency · Call 999"
  if (level === "HIGH") return "High priority"
  if (level === "MODERATE") return "Moderate priority"
  return "Routine care"
}

function renderHighlightedRedactions(sanitized: string) {
  const parts = sanitized.split(/(\[REDACTED_[A-Z_]+\])/g)
  return parts.map((part, idx) =>
    /^\[REDACTED_[A-Z_]+\]$/.test(part) ? (
      <span
        key={`${part}-${idx}`}
        className="clinical-code mx-0.5 inline-block rounded bg-clinical-emerald-soft px-1.5 py-0.5 text-xs font-medium text-clinical-emerald"
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  )
}

interface StoredTriageDraft {
  patientId: string
  chips: string[]
  symptoms: string
  durationLabel: string
  ageBand: string
}

function loadTriageDraft(patientId: string): StoredTriageDraft | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.sessionStorage.getItem(TRIAGE_DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredTriageDraft
    return parsed.patientId === patientId ? parsed : null
  } catch {
    return null
  }
}

export function ClinicalTriagePanel({
  patient,
  onOpenPdpa,
}: {
  patient: Patient
  onOpenPdpa: () => void
}) {
  const {
    state,
    symptomCatalog,
    clinicSettings,
    recordTriageAssessment,
    clearActiveEmergencyFlag,
    setRecommendedSpecialtyFilter,
    setActiveSection,
    handleSessionExpired,
  } = useHealthPulse()

  const symptomGroups = React.useMemo(() => {
    const ordered = [...symptomCatalog].sort(
      (a, b) => a.sort_order - b.sort_order
    )
    const groups: Array<{
      key: string
      title: string
      urgent: boolean
      chips: string[]
    }> = []
    for (const item of ordered) {
      let group = groups.find((g) => g.key === item.group_key)
      if (!group) {
        group = {
          key: item.group_key,
          title: item.group_title,
          urgent: item.is_urgent,
          chips: [],
        }
        groups.push(group)
      }
      group.chips.push(item.label)
      if (item.is_urgent) group.urgent = true
    }
    return groups
  }, [symptomCatalog])

  const defaultAgeBand = ageToBand(patient.age)
  const [selectedChips, setSelectedChips] = React.useState<string[]>(() => {
    const saved = loadTriageDraft(patient.patient_id)
    return saved?.chips ?? []
  })
  const [symptoms, setSymptoms] = React.useState(() => {
    const saved = loadTriageDraft(patient.patient_id)
    return saved?.symptoms ?? ""
  })
  const [durationLabel, setDurationLabel] = React.useState(() => {
    const saved = loadTriageDraft(patient.patient_id)
    return saved?.durationLabel ?? "1-2 days"
  })
  const [ageBand, setAgeBand] = React.useState(() => {
    const saved = loadTriageDraft(patient.patient_id)
    return saved?.ageBand ?? defaultAgeBand
  })
  const [submitting, setSubmitting] = React.useState(false)
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)
  const [hasScreenedThisSession, setHasScreenedThisSession] =
    React.useState(false)
  const [lastScreenedKey, setLastScreenedKey] = React.useState("")
  const resultPaneRef = React.useRef<HTMLElement | null>(null)

  // Restore saved draft when switching active patient (F8)
  React.useEffect(() => {
    const saved = loadTriageDraft(patient.patient_id)
    setSelectedChips(saved?.chips ?? [])
    setSymptoms(saved?.symptoms ?? "")
    setDurationLabel(saved?.durationLabel ?? "1-2 days")
    setAgeBand(saved?.ageBand ?? ageToBand(patient.age))
    setFormError(null)
  }, [patient.patient_id, patient.age])

  // Persist draft in sessionStorage so navigating to Records never wipes input (F8)
  React.useEffect(() => {
    if (typeof window === "undefined") return
    try {
      const payload: StoredTriageDraft = {
        patientId: patient.patient_id,
        chips: selectedChips,
        symptoms,
        durationLabel,
        ageBand,
      }
      window.sessionStorage.setItem(
        TRIAGE_DRAFT_STORAGE_KEY,
        JSON.stringify(payload)
      )
    } catch {
      // Ignore storage failures
    }
  }, [patient.patient_id, selectedChips, symptoms, durationLabel, ageBand])

  const latestAssessment =
    state.triageAssessments.find(
      (t) =>
        t.patient_id === patient.patient_id &&
        !(t.red_flag_triggered && t.emergency_dismissed_at)
    ) ?? null
  const isActiveEmergency = Boolean(
    latestAssessment?.red_flag_triggered &&
      !latestAssessment?.emergency_dismissed_at
  )

  const currentInputKey = buildSnapshotKey(
    selectedChips,
    symptoms,
    durationLabel,
    ageBand
  )
  const hasUserInput = symptoms.trim().length > 0 || selectedChips.length > 0
  const isDirty =
    hasUserInput &&
    (!hasScreenedThisSession || currentInputKey !== lastScreenedKey)

  // Single primary Clinical Pine CTA discipline:
  // Intake owns primary focus until user runs a clean check; then Booking CTA owns primary focus.
  const bookingOwnsPrimaryCta =
    hasScreenedThisSession &&
    !isDirty &&
    Boolean(latestAssessment) &&
    !isActiveEmergency

  const livePiiPreview = React.useMemo(
    () => scrubClinicalPii(symptoms),
    [symptoms]
  )

  const toggleChip = (chip: string) => {
    setFormError(null)
    setSelectedChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
    )
  }

  const handleClearIntake = () => {
    setSelectedChips([])
    setSymptoms("")
    setDurationLabel("1-2 days")
    setAgeBand(defaultAgeBand)
    setFormError(null)
  }

  const scrollResultIntoViewOnMobile = () => {
    if (typeof window === "undefined" || window.innerWidth >= 1024) return
    const prefersReducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches
    window.requestAnimationFrame(() => {
      resultPaneRef.current?.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "start",
      })
    })
  }

  const handleRunScreening = async () => {
    if (!patient.consent_triage_ai) {
      const msg =
        "Symptom screening is turned off in your privacy settings. You can still book any doctor directly."
      setFormError(msg)
      toast.error(msg)
      return
    }
    if (symptoms.trim().length < 3 && selectedChips.length === 0) {
      const msg =
        "Select at least one symptom above or briefly describe how you feel before checking."
      setFormError(msg)
      return
    }

    setFormError(null)
    setSubmitting(true)
    try {
      const res = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.patient_id,
          symptoms: symptoms.trim() || selectedChips.join(", "),
          symptomChips: selectedChips,
          durationLabel,
          ageBand,
          gender: patient.gender,
        }),
      })

      if (res.status === 401) {
        handleSessionExpired()
        return
      }

      if (!res.ok) {
        let serverError = "Screening service returned an error."
        try {
          const errJson = (await res.json()) as { error?: string }
          if (errJson.error) serverError = errJson.error
        } catch {
          // ignore JSON parse failure
        }
        setFormError(serverError)
        toast.error(serverError)
        return
      }

      const data = (await res.json()) as TriageApiResponse
      recordTriageAssessment(
        patient.patient_id,
        { symptomChips: selectedChips, durationLabel, ageBand },
        data
      )
      setLastScreenedKey(currentInputKey)
      setHasScreenedThisSession(true)
      scrollResultIntoViewOnMobile()

      if (data.redFlagTriggered) {
        toast.error("Emergency warning signs detected. Please call 999 now.")
      } else {
        toast.success("Care recommendation updated.")
      }
    } catch {
      const msg =
        "We couldn't complete symptom screening right now. You can retry or book any Harmoni Care doctor directly."
      setFormError(msg)
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const nearestRecommendedDoctor = React.useMemo(() => {
    if (!latestAssessment) return state.doctors[0]
    return (
      state.doctors.find(
        (d) => d.specialty === latestAssessment.recommended_specialty
      ) ?? state.doctors[0]
    )
  }, [latestAssessment, state.doctors])

  return (
    <div
      className={`overflow-hidden rounded-xl border bg-card lg:grid lg:grid-cols-12 lg:divide-x lg:divide-divider ${
        isActiveEmergency
          ? "border-clinical-danger-border"
          : "border-border"
      }`}
    >
      {/* LEFT PANE: Compact Patient-Authentic Symptom Intake (Fits Above 1280x800 Fold — F6) */}
      <section className="flex flex-col justify-between gap-4 p-4 sm:p-5 lg:col-span-7">
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-foreground">
                What are you experiencing?
              </h2>
              <p className="mt-0.5 text-[13.5px] text-pretty text-muted-foreground">
                Select any that apply, or describe your symptoms&nbsp;below.
              </p>
            </div>
            {hasUserInput && (
              <button
                type="button"
                onClick={handleClearIntake}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8"
              >
                <XIcon className="size-3.5" />
                Clear
              </button>
            )}
          </div>

          {!patient.consent_triage_ai && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg bg-clinical-amber-soft px-3.5 py-2.5 text-[13.5px] text-clinical-amber">
              <span>
                Symptom screening is off in your privacy settings. You can still
                book any clinic doctor directly.
              </span>
              <Button size="sm" variant="outline" onClick={onOpenPdpa}>
                Privacy settings
              </Button>
            </div>
          )}

          {/* 3 Small Scannable Symptom Clusters (Single-Row Fit at 1280px, 44px Mobile Touch) */}
          <div
            className={
              patient.consent_triage_ai
                ? "space-y-2.5"
                : "space-y-2.5 opacity-75 transition-opacity"
            }
          >
            {symptomGroups.map((group) => (
              <div key={group.key} className="space-y-1">
                <p
                  className={`text-xs font-medium ${
                    group.urgent
                      ? "text-clinical-danger"
                      : "text-muted-foreground"
                  }`}
                >
                  {group.title}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {group.chips.map((chip) => {
                    const active = selectedChips.includes(chip)
                    const isRedFlagChip = Boolean(group.urgent)
                    return (
                      <button
                        key={chip}
                        type="button"
                        aria-pressed={active}
                        disabled={!patient.consent_triage_ai}
                        onClick={() => toggleChip(chip)}
                        className={`min-h-11 cursor-pointer rounded-full border px-3 py-1 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed sm:min-h-8 sm:px-2.5 sm:text-[12.5px] ${
                          active
                            ? isRedFlagChip
                              ? "border-destructive bg-destructive font-medium text-white"
                              : "border-navy bg-navy font-medium text-navy-foreground"
                            : isRedFlagChip
                              ? "border-clinical-danger-border bg-clinical-danger-soft/60 font-normal text-clinical-danger hover:bg-clinical-danger-soft"
                              : "border-border bg-surface-subtle font-normal text-foreground hover:border-input hover:bg-secondary"
                        }`}
                      >
                        {chip}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Symptom Description + Inline Validation (F15) */}
          <div className="space-y-1.5">
            <label
              htmlFor="symptom-input"
              className="block text-[13px] font-medium text-foreground"
            >
              Additional details or home readings
            </label>
            <Textarea
              id="symptom-input"
              value={symptoms}
              onChange={(e) => {
                setSymptoms(e.target.value)
                if (formError) setFormError(null)
              }}
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? "triage-form-error" : undefined}
              rows={2}
              className="min-h-[62px] bg-card py-2 text-[14px] leading-relaxed placeholder:text-muted-foreground"
              placeholder="e.g. Home BP 146/92 since Tuesday with mild headache, or fever for 2 days..."
            />
            {formError && (
              <div
                id="triage-form-error"
                role="alert"
                className="flex items-start gap-2 rounded-md border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2 text-[13px] text-clinical-danger"
              >
                <WarningCircleIcon
                  className="mt-0.5 size-4 shrink-0"
                  weight="fill"
                />
                <span>{formError}</span>
              </div>
            )}
          </div>

          {/* Duration & Age */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="duration-select"
                className="block text-[13px] font-medium text-foreground"
              >
                How long?
              </label>
              <select
                id="duration-select"
                value={durationLabel}
                onChange={(e) => setDurationLabel(e.target.value)}
                className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-9.5"
              >
                <option value="Less than 24 hours">Less than 24 hours</option>
                <option value="1-2 days">1-2 days</option>
                <option value="3-5 days">3-5 days</option>
                <option value="Over 1 week">Over 1 week</option>
                <option value="Ongoing chronic care">
                  Ongoing chronic care
                </option>
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="age-select"
                className="block text-[13px] font-medium text-foreground"
              >
                Age group
              </label>
              <select
                id="age-select"
                value={ageBand}
                onChange={(e) => setAgeBand(e.target.value)}
                className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-9.5"
              >
                <option value="Under 12">Under 12</option>
                <option value="12-24">12-24</option>
                <option value="25-44">25-44</option>
                <option value="45-59">45-59</option>
                <option value="60 and above">60 and above</option>
              </select>
            </div>
          </div>

          {/* Quiet Inline PDPA Privacy Protection Preview */}
          <div className="border-t border-divider pt-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-clinical-emerald">
              <ShieldCheckIcon className="size-4 shrink-0" weight="fill" />
              <span>
                {livePiiPreview.scrubbedCount > 0
                  ? `${livePiiPreview.scrubbedCount} personal detail hidden automatically before screening`
                  : "Personal details like NRIC and phone numbers are removed before screening"}
              </span>
            </div>
            {livePiiPreview.scrubbedCount > 0 && symptoms.trim() && (
              <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                {renderHighlightedRedactions(livePiiPreview.sanitizedText)}
              </p>
            )}
          </div>
        </div>

        {/* Clean Action Row — Visible Above Fold on 1280x800 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider pt-3">
          <button
            type="button"
            onClick={onOpenPdpa}
            className="min-h-11 cursor-pointer rounded text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8"
          >
            Privacy preferences
          </button>

          <div className="flex w-full flex-wrap items-center justify-end gap-2.5 sm:w-auto sm:gap-3">
            {isDirty && hasScreenedThisSession && (
              <span className="text-xs font-medium text-clinical-amber">
                Edits not checked yet
              </span>
            )}
            <Button
              variant={bookingOwnsPrimaryCta ? "outline" : "clinical"}
              className="min-h-11 sm:min-h-9.5"
              onClick={handleRunScreening}
              disabled={submitting || !patient.consent_triage_ai}
            >
              {submitting
                ? "Checking..."
                : bookingOwnsPrimaryCta
                  ? "Re-check symptoms"
                  : "Check symptoms"}
              <ArrowRightIcon className="size-4" />
            </Button>
          </div>
        </div>
      </section>

      {/* RIGHT PANE: Care Recommendation (Dated, Source-Attributed, Stale-Dimmed on Edit — F5) */}
      <section
        ref={resultPaneRef}
        className="flex scroll-mt-28 flex-col justify-between gap-4 border-t border-divider bg-surface-subtle/60 p-4 sm:p-5 lg:col-span-5 lg:border-t-0"
      >
        {submitting ? (
          <div className="space-y-4 py-1" role="status" aria-live="polite">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-12 w-full rounded-lg" />
            <div className="space-y-2.5">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-2/3" />
            </div>
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
        ) : !latestAssessment ? (
          <div className="flex flex-1 flex-col justify-center py-8 text-center">
            <h2 className="text-[15px] font-semibold text-foreground">
              Care guidance
            </h2>
            <p className="mx-auto mt-1.5 max-w-xs text-sm text-pretty text-muted-foreground">
              Select your symptoms on the left to see suggested urgency and
              upfront clinic&nbsp;fees.
            </p>
            <div className="mt-4">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 sm:min-h-9"
                onClick={() => {
                  setRecommendedSpecialtyFilter(null)
                  setActiveSection("patient-booking")
                }}
              >
                Browse all 3 clinics directly
              </Button>
            </div>
          </div>
        ) : isActiveEmergency && latestAssessment ? (
          /* EMERGENCY 999 TAKEOVER */
          <div
            role="alert"
            className="flex flex-1 flex-col justify-between space-y-5"
          >
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 text-clinical-danger">
                <WarningOctagonIcon
                  className="mt-0.5 size-5 shrink-0"
                  weight="fill"
                />
                <div>
                  <h2 className="text-base font-semibold text-clinical-danger">
                    Seek emergency care now
                  </h2>
                  <p className="mt-0.5 text-[13px] text-clinical-danger/90">
                    Warning signs noticed:{" "}
                    {latestAssessment.red_flag_reasons.join(", ")}
                  </p>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-foreground">
                {latestAssessment.patient_guidance}
              </p>

              <div className="space-y-1 border-t border-clinical-danger-border pt-3.5 text-[13px]">
                <p className="font-medium text-clinical-danger">
                  Nearest 24/7 Emergency Department
                </p>
                <p className="font-medium text-foreground">
                  {clinicSettings.emergency_contact.hospitalName} (
                  {clinicSettings.emergency_contact.hospitalShort}) ·{" "}
                  {clinicSettings.emergency_contact.region}
                </p>
                <p className="clinical-code text-xs text-muted-foreground">
                  Emergency: {clinicSettings.emergency_contact.emergencyNumber}{" "}
                  · Hospital: {clinicSettings.emergency_contact.phone}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <a
                href="tel:999"
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-destructive px-4 text-sm font-medium text-white transition-colors hover:bg-clinical-danger focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-10"
              >
                <PhoneCallIcon className="size-4" weight="fill" />
                Call 999 now
              </a>
              <Button
                variant="outline"
                className="min-h-11 sm:min-h-10"
                onClick={() => {
                  clearActiveEmergencyFlag(patient.patient_id)
                  setSelectedChips((prev) =>
                    prev.filter((c) => !c.toLowerCase().includes("chest pain"))
                  )
                  setSymptoms("")
                  setHasScreenedThisSession(false)
                }}
              >
                Dismiss
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div
              className={`space-y-4 transition-opacity ${
                isDirty ? "opacity-65" : "opacity-100"
              }`}
            >
              {/* Dated, Source-Attributed Header */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-foreground">
                    {hasScreenedThisSession
                      ? "Recommended care"
                      : "Previous check"}
                  </h2>
                  {isDirty ? (
                    <span className="rounded bg-clinical-amber-soft px-1.5 py-0.5 text-xs font-medium text-clinical-amber">
                      Outdated
                    </span>
                  ) : (
                    <time className="clinical-code text-xs text-muted-foreground">
                      {formatShortTimestamp(latestAssessment.created_at)}
                    </time>
                  )}
                </div>
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-0.5 text-[13px] text-pretty text-muted-foreground"
                >
                  {isDirty
                    ? "Run Check symptoms to refresh for your new\u00A0input."
                    : latestAssessment.symptom_chips.length > 0
                      ? `Based on: ${latestAssessment.symptom_chips.join(", ").replace(/(\S+)\s+(\S+)$/, "$1\u00A0$2")}`
                      : "Updated and ready for your clinic\u00A0doctor."}
                </p>
              </div>

              {/* Quiet Priority Indicator */}
              <div className="flex items-start gap-2.5 border-y border-divider py-3">
                <span
                  aria-hidden="true"
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${
                    latestAssessment.urgency_level === "HIGH"
                      ? "bg-destructive"
                      : latestAssessment.urgency_level === "MODERATE"
                        ? "bg-[#B46916]"
                        : "bg-clinical-emerald"
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-foreground">
                    {formatUrgencyLabel(latestAssessment.urgency_level)}
                  </p>
                  <p className="text-[13px] text-pretty text-muted-foreground">
                    No emergency warning signs&nbsp;detected
                  </p>
                </div>
              </div>

              {/* Clean Details Ledger */}
              <dl className="space-y-2 text-[13.5px]">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">Suggested clinic</dt>
                  <dd className="text-right font-medium text-foreground">
                    {latestAssessment.recommended_specialty}
                  </dd>
                </div>
                {nearestRecommendedDoctor && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">Consultation fee</dt>
                    <dd className="clinical-code font-medium text-foreground">
                      RM {nearestRecommendedDoctor.consult_fee_rm.toFixed(2)}
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">Cancellation</dt>
                  <dd className="font-medium text-clinical-emerald">
                    Free (RM 0.00 fee)
                  </dd>
                </div>
              </dl>

              {/* Plain Guidance + Non-Diagnostic Disclaimer */}
              <div className="space-y-2 border-t border-divider pt-3">
                <p className="text-sm leading-relaxed text-pretty text-foreground">
                  {latestAssessment.patient_guidance}
                </p>
                <p className="text-xs leading-relaxed text-pretty text-muted-foreground">
                  {latestAssessment.disclaimer.replace(
                    /(\S+)\s+(\S+)$/,
                    "$1\u00A0$2"
                  )}
                </p>
              </div>
            </div>

            {/* Bottom Actions & Progressive Disclosure — Visible Above Fold on 1280x800 */}
            <div className="space-y-2.5 border-t border-divider pt-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button
                  variant={bookingOwnsPrimaryCta ? "clinical" : "outline"}
                  className="min-h-11 w-full min-w-0 sm:min-h-9.5 sm:flex-1"
                  onClick={() => {
                    setRecommendedSpecialtyFilter(
                      latestAssessment.recommended_specialty
                    )
                    setActiveSection("patient-booking")
                  }}
                >
                  <span className="truncate">
                    Book{" "}
                    {latestAssessment.recommended_specialty
                      .split("&")[0]
                      .trim()}
                  </span>
                  <ArrowRightIcon className="size-4 shrink-0" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11 w-full shrink-0 sm:min-h-9.5 sm:w-auto"
                  onClick={() => {
                    setRecommendedSpecialtyFilter(null)
                    setActiveSection("patient-booking")
                  }}
                >
                  All clinics
                </Button>
              </div>

              <div>
                <button
                  type="button"
                  aria-expanded={detailsOpen}
                  onClick={() => setDetailsOpen((v) => !v)}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8"
                >
                  <span>
                    {detailsOpen
                      ? "Hide clinician note"
                      : "View anonymized note for doctor"}
                  </span>
                  <CaretDownIcon
                    className={`size-3.5 transition-transform ${
                      detailsOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {detailsOpen && (
                  <div className="mt-2.5 space-y-3 border-t border-divider pt-3 text-[13px] text-muted-foreground">
                    <p className="leading-relaxed text-foreground">
                      {latestAssessment.clinical_summary}
                    </p>

                    {latestAssessment.pii_fields_scrubbed > 0 &&
                      latestAssessment.redacted_spans &&
                      latestAssessment.redacted_spans.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-muted-foreground">
                            Removed:
                          </span>
                          {latestAssessment.redacted_spans.map((span, i) => (
                            <span
                              key={`${span.category}-${i}`}
                              className="clinical-code inline-flex items-center gap-1 rounded bg-clinical-emerald-soft px-2 py-0.5 text-xs text-clinical-emerald"
                            >
                              <span className="line-through opacity-75">
                                {span.maskedPreview}
                              </span>
                              <span>→</span>
                              <span>{span.replacement}</span>
                            </span>
                          ))}
                        </div>
                      )}

                    {latestAssessment.clarifying_questions &&
                      latestAssessment.clarifying_questions.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-xs font-medium text-foreground">
                            Add helpful context
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {latestAssessment.clarifying_questions.map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => {
                                  setSymptoms((prev) =>
                                    prev.includes(q)
                                      ? prev
                                      : `${prev.trim()} ${q} `
                                  )
                                  toast.info(
                                    "Added to your symptom note. Run check again to update."
                                  )
                                }}
                                className="min-h-10 cursor-pointer rounded-md border border-border bg-card px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 sm:py-1"
                              >
                                + {q}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
