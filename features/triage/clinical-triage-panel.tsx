"use client"

import * as React from "react"
import {
  ArrowRightIcon,
  CaretDownIcon,
  CheckIcon,
  PhoneCallIcon,
  ShieldCheckIcon,
  WarningCircleIcon,
  WarningOctagonIcon,
  XIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { AGE_BANDS, ageToBand } from "@/lib/clinic-defaults"
import { formatRM, formatShortName, formatShortTimestamp } from "@/lib/format"
import { scrubClinicalPii } from "@/lib/groq/pii-scrubber"
import { evaluateEmergencyRedFlags } from "@/lib/groq/red-flag-guard"
import type {
  Patient,
  TriageApiResponse,
  TriageAssessment,
} from "@/types/domain"

const TRIAGE_DRAFT_STORAGE_KEY = "healthpulse-triage-draft-v1"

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

function formatUrgencyLabel(
  level: TriageAssessment["urgency_level"],
  emergencyNumber: string
): string {
  if (level === "EMERGENCY") return `Emergency · Call ${emergencyNumber}`
  if (level === "HIGH") return "High priority"
  if (level === "MODERATE") return "Moderate priority"
  return "Routine care"
}

const REDACTION_LABELS: Record<string, string> = {
  "[REDACTED_NRIC]": "NRIC hidden",
  "[REDACTED_PHONE]": "Phone hidden",
  "[REDACTED_EMAIL]": "Email hidden",
  "[REDACTED_MRN]": "Record ID hidden",
  "[REDACTED_NAME]": "Name hidden",
}

function formatRedactionBadge(token: string): string {
  return REDACTION_LABELS[token] ?? "Personal detail hidden"
}

const RED_FLAG_PLAIN_LABELS: Record<string, string> = {
  "Acute Chest Pain or Pressure": "Chest pain or tightness",
  "Severe Breathing Difficulty": "Severe breathing difficulty",
  "Suspected Stroke Symptoms": "Sudden weakness or slurred speech",
  "Uncontrolled Bleeding or Trauma": "Severe or uncontrolled bleeding",
  "Loss of Consciousness or Seizure": "Fainting, collapse, or seizure",
  "Suspected Anaphylaxis": "Severe allergic swelling",
}

function formatRedFlagPlain(flag: string): string {
  return RED_FLAG_PLAIN_LABELS[flag] ?? flag
}

function renderHighlightedRedactions(sanitized: string) {
  const parts = sanitized.split(/(\[REDACTED_[A-Z_]+\])/g)
  return parts.map((part, idx) =>
    /^\[REDACTED_[A-Z_]+\]$/.test(part) ? (
      <span
        key={`${part}-${idx}`}
        className="mx-0.5 inline-block rounded bg-clinical-emerald-soft px-1.5 py-0.5 text-xs font-medium text-clinical-emerald"
      >
        {formatRedactionBadge(part)}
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
  const [showAllSymptoms, setShowAllSymptoms] = React.useState(false)
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const [ageOverrideOpen, setAgeOverrideOpen] = React.useState(false)
  const [mobileEditDuringEmergency, setMobileEditDuringEmergency] =
    React.useState(false)
  const [confirmDismissEmergency, setConfirmDismissEmergency] =
    React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)
  const [hasScreenedThisSession, setHasScreenedThisSession] =
    React.useState(false)
  const [lastScreenedKey, setLastScreenedKey] = React.useState("")
  const resultPaneRef = React.useRef<HTMLElement | null>(null)
  const symptomInputRef = React.useRef<HTMLTextAreaElement | null>(null)

  const nonUrgentChips = React.useMemo(
    () => symptomGroups.filter((g) => !g.urgent).flatMap((g) => g.chips),
    [symptomGroups]
  )
  const urgentGroup = React.useMemo(
    () => symptomGroups.find((g) => g.urgent) ?? null,
    [symptomGroups]
  )
  const visibleCommonChips = React.useMemo(() => {
    if (showAllSymptoms || nonUrgentChips.length <= 6) return nonUrgentChips
    const core = nonUrgentChips.slice(0, 6)
    const extraSelected = nonUrgentChips
      .slice(6)
      .filter((chip) => selectedChips.includes(chip))
    return [...core, ...extraSelected]
  }, [nonUrgentChips, selectedChips, showAllSymptoms])
  const hiddenCommonCount = Math.max(
    0,
    nonUrgentChips.length - visibleCommonChips.length
  )

  const urgentChipSet = React.useMemo(
    () =>
      new Set(
        symptomGroups.filter((g) => g.urgent).flatMap((g) => g.chips)
      ),
    [symptomGroups]
  )

  // Deterministic client-side instant 999 detection — works immediately even if optional AI consent is OFF (F2)
  const instantRedFlag = React.useMemo(() => {
    const selectedUrgent = selectedChips.filter((c) => urgentChipSet.has(c))
    const textCheck = evaluateEmergencyRedFlags(symptoms, selectedChips)
    if (selectedUrgent.length > 0 || textCheck.triggered) {
      const normalized =
        textCheck.matchedFlags.length > 0
          ? textCheck.matchedFlags.map(formatRedFlagPlain)
          : selectedUrgent
      const reasons = Array.from(new Set(normalized))
      return { triggered: true, reasons }
    }
    return { triggered: false, reasons: [] as string[] }
  }, [selectedChips, symptoms, urgentChipSet])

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
  const isPersistedEmergency = Boolean(
    latestAssessment?.red_flag_triggered &&
      !latestAssessment?.emergency_dismissed_at
  )
  const isActiveEmergency = isPersistedEmergency || instantRedFlag.triggered
  const emergencyReasons = instantRedFlag.triggered
    ? instantRedFlag.reasons
    : Array.from(
        new Set((latestAssessment?.red_flag_reasons ?? []).map(formatRedFlagPlain))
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
    setConfirmDismissEmergency(false)
    setSelectedChips((prev) => {
      const next = prev.includes(chip)
        ? prev.filter((c) => c !== chip)
        : [...prev, chip]
      if (!prev.includes(chip) && urgentChipSet.has(chip)) {
        scrollResultIntoViewOnMobile()
      }
      return next
    })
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
        toast.error(
          `Emergency warning signs detected. Please call ${clinicSettings.emergency_contact.emergencyNumber} now.`
        )
      } else {
        toast.success("Care recommendation updated.")
      }
    } catch {
      const msg = `We couldn't complete symptom screening right now. You can retry or book any ${clinicSettings.network_profile.shortName} doctor directly.`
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

  const emergencyNumber = clinicSettings.emergency_contact.emergencyNumber

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs lg:grid lg:grid-cols-12 lg:divide-x lg:divide-divider ${
        isActiveEmergency
          ? "border-clinical-danger-border"
          : "border-border"
      }`}
    >
      {/* LEFT PANE: Compact Patient-Authentic Symptom Intake (Collapsed Behind Toggle on Mobile During 999) */}
      <section
        className={`flex flex-col justify-between gap-3 p-4 sm:p-5 lg:col-span-7 ${
          isActiveEmergency && !mobileEditDuringEmergency
            ? "hidden lg:flex"
            : "flex"
        }`}
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
              What are you experiencing?
            </h2>
            {hasUserInput && (
              <button
                type="button"
                onClick={handleClearIntake}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8"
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

          {/* Distilled Symptom Picker (<= 6 Core Chips + Quiet Expand + Separated Urgent 999 Strip) */}
          <div className="space-y-2.5">
            {visibleCommonChips.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleCommonChips.map((chip) => {
                    const active = selectedChips.includes(chip)
                    return (
                      <button
                        key={chip}
                        type="button"
                        aria-pressed={active}
                        disabled={!patient.consent_triage_ai}
                        onClick={() => toggleChip(chip)}
                        className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-8.5 sm:px-2.5 ${
                          active
                            ? "border-primary bg-accent font-semibold text-accent-foreground"
                            : "border-border bg-surface-subtle font-normal text-foreground hover:border-input hover:bg-secondary"
                        }`}
                      >
                        {active && (
                          <CheckIcon
                            className="size-3.5 shrink-0"
                            weight="bold"
                          />
                        )}
                        <span>{chip}</span>
                      </button>
                    )
                  })}
                  {nonUrgentChips.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSymptoms((v) => !v)}
                      className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-2 text-[13px] font-medium text-primary hover:bg-accent/50 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8.5"
                    >
                      {showAllSymptoms
                        ? "Fewer"
                        : `+${hiddenCommonCount} more`}
                    </button>
                  )}
                </div>
              </div>
            )}

            {urgentGroup && (
              <div className="space-y-1.5 border-t border-divider pt-2">
                <p className="text-[13px] font-medium text-clinical-danger">
                  Emergency signs · Call {emergencyNumber}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {urgentGroup.chips.map((chip) => {
                    const active = selectedChips.includes(chip)
                    return (
                      <button
                        key={chip}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleChip(chip)}
                        className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8.5 sm:px-2.5 ${
                          active
                            ? "border-destructive bg-destructive font-semibold text-white"
                            : "border-clinical-danger-border bg-clinical-danger-soft/65 font-normal text-clinical-danger hover:bg-clinical-danger-soft"
                        }`}
                      >
                        {active && (
                          <CheckIcon
                            className="size-3.5 shrink-0"
                            weight="bold"
                          />
                        )}
                        <span>{chip}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Symptom Description + Inline Validation (F15) */}
          <div className="space-y-1.5">
            <label
              htmlFor="symptom-input"
              className="block text-[13.5px] font-medium text-foreground"
            >
              Additional details or home readings
            </label>
            <Textarea
              ref={symptomInputRef}
              id="symptom-input"
              value={symptoms}
              onChange={(e) => {
                setSymptoms(e.target.value)
                setConfirmDismissEmergency(false)
                if (formError) setFormError(null)
              }}
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? "triage-form-error" : undefined}
              rows={2}
              className="min-h-[54px] bg-card py-1.5 text-[13.5px] leading-snug placeholder:text-muted-foreground"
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

          {/* Touch-Friendly Duration Pills + Quiet Optional Family-Member Age Override (F16) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-foreground">
                How long?
              </span>
              <button
                type="button"
                onClick={() => setAgeOverrideOpen((v) => !v)}
                className="inline-flex min-h-11 cursor-pointer items-center rounded text-[13px] font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
              >
                {ageOverrideOpen
                  ? `Hide age · ${ageBand}`
                  : `Age: ${ageBand} · Change`}
              </button>
            </div>
            <div
              role="group"
              aria-label="Symptom duration"
              className="grid grid-cols-2 gap-0.5 rounded-lg bg-secondary p-0.5 sm:grid-cols-4"
            >
              {[
                { value: "Less than 24 hours", label: "< 24 hours" },
                { value: "1-2 days", label: "1–2 days" },
                { value: "3-5 days", label: "3–5 days" },
                { value: "Over 1 week", label: "1+ week / ongoing" },
              ].map((opt) => {
                const active =
                  durationLabel === opt.value ||
                  (opt.value === "Over 1 week" &&
                    durationLabel === "Ongoing chronic care")
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDurationLabel(opt.value)}
                    className={`min-h-11 cursor-pointer rounded-md border px-2 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                      active
                        ? "border-surface-elevated-border bg-surface-elevated font-semibold text-foreground shadow-2xs"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            {ageOverrideOpen && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <label
                  htmlFor="age-select"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Screening age group:
                </label>
                <NativeSelect
                  id="age-select"
                  value={ageBand}
                  onChange={(e) => setAgeBand(e.target.value)}
                  className="h-10 sm:h-8.5"
                >
                  {AGE_BANDS.map((band) => (
                    <option key={band} value={band}>
                      {band}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
          </div>

          {/* Conditional Privacy Redaction Notice (Visible Only When Personal Details Are Detected) */}
          {livePiiPreview.scrubbedCount > 0 && symptoms.trim() && (
            <div className="border-t border-divider pt-2">
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-clinical-emerald">
                <ShieldCheckIcon className="size-4 shrink-0" weight="fill" />
                <span>
                  {livePiiPreview.scrubbedCount} personal{" "}
                  {livePiiPreview.scrubbedCount === 1 ? "detail" : "details"}{" "}
                  hidden automatically
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {renderHighlightedRedactions(livePiiPreview.sanitizedText)}
              </p>
            </div>
          )}
        </div>

        {/* Clean Action Row — Visible Above Fold on 1280x800 */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-divider pt-2.5 sm:gap-3">
          {isDirty && hasScreenedThisSession && (
            <span className="text-xs font-medium text-clinical-amber">
              Edits not checked yet
            </span>
          )}
          <Button
            variant={
              isActiveEmergency || bookingOwnsPrimaryCta
                ? "outline"
                : "clinical"
            }
            className="min-h-11 w-full sm:min-h-9.5 sm:w-auto"
            onClick={handleRunScreening}
            disabled={
              isActiveEmergency || submitting || !patient.consent_triage_ai
            }
          >
            {isActiveEmergency
              ? "Paused during emergency alert"
              : submitting
                ? "Checking..."
                : bookingOwnsPrimaryCta
                  ? "Re-check symptoms"
                  : "Check symptoms"}
            {!isActiveEmergency && <ArrowRightIcon className="size-4" />}
          </Button>
        </div>
      </section>

      {/* RIGHT PANE: Care Recommendation (Promoted to First Position on Mobile During 999 Emergency) */}
      <section
        ref={resultPaneRef}
        className={`flex scroll-mt-24 flex-col justify-between gap-3 bg-surface-subtle/75 p-4 sm:p-5 lg:col-span-5 lg:border-t-0 ${
          isActiveEmergency
            ? "order-first border-b border-clinical-danger-border lg:order-none lg:border-b-0"
            : "border-t border-divider"
        }`}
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
        ) : isActiveEmergency ? (
          /* IMMEDIATE 999 EMERGENCY TAKEOVER (Bypasses AI & Works Even if AI Consent Is OFF) */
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
                    Warning signs noticed: {emergencyReasons.join(", ")}
                  </p>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-foreground">
                {latestAssessment?.red_flag_triggered &&
                !latestAssessment.emergency_dismissed_at
                  ? latestAssessment.patient_guidance
                  : `These symptoms need urgent emergency evaluation. Do not wait for an online consultation slot — call ${emergencyNumber} or head to the nearest emergency department immediately.`}
              </p>

              <div className="space-y-1.5 border-t border-clinical-danger-border pt-3.5 text-[13px]">
                <p className="font-medium text-clinical-danger">
                  Nearest 24/7 Emergency Department
                </p>
                <p className="font-medium text-foreground">
                  {clinicSettings.emergency_contact.hospitalName} (
                  {clinicSettings.emergency_contact.hospitalShort}) ·{" "}
                  {clinicSettings.emergency_contact.region}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
                  <a
                    href={`tel:${emergencyNumber}`}
                    className="inline-flex min-h-11 items-center rounded font-semibold text-clinical-danger tabular-nums underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                  >
                    Emergency: {emergencyNumber}
                  </a>
                  <a
                    href={`tel:${clinicSettings.emergency_contact.phone.replace(/[^0-9+]/g, "")}`}
                    className="inline-flex min-h-11 items-center rounded font-medium text-foreground tabular-nums underline underline-offset-2 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                  >
                    Hospital: {clinicSettings.emergency_contact.phone}
                  </a>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <a
                href={`tel:${emergencyNumber}`}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-destructive px-4 text-sm font-semibold text-white transition-colors hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-10"
              >
                <PhoneCallIcon className="size-4" weight="fill" />
                Call {emergencyNumber} now
              </a>
              <button
                type="button"
                onClick={() => setMobileEditDuringEmergency((v) => !v)}
                className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md text-[13px] font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:hidden"
              >
                {mobileEditDuringEmergency
                  ? "Hide symptom list"
                  : "Review or edit selected symptoms"}
              </button>
              {!confirmDismissEmergency ? (
                <Button
                  variant="outline"
                  className="min-h-11 w-full sm:min-h-9.5"
                  onClick={() => setConfirmDismissEmergency(true)}
                >
                  Not an emergency — go back
                </Button>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-clinical-danger-border bg-card p-2.5 text-xs">
                  <span className="text-foreground">
                    Confirm you do not have emergency warning signs?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      className="min-h-9 sm:min-h-7.5"
                      onClick={() => setConfirmDismissEmergency(false)}
                    >
                      Keep alert
                    </Button>
                    <Button
                      size="xs"
                      variant="danger-outline"
                      className="min-h-9 sm:min-h-7.5"
                      onClick={() => {
                        clearActiveEmergencyFlag(patient.patient_id)
                        setSelectedChips((prev) =>
                          prev.filter((c) => !urgentChipSet.has(c))
                        )
                        setSymptoms("")
                        setHasScreenedThisSession(false)
                        setConfirmDismissEmergency(false)
                      }}
                    >
                      Confirm &amp; clear
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : !latestAssessment ? (
          <div className="flex flex-1 flex-col justify-center py-6 text-center">
            <h2 className="text-[15px] font-semibold text-foreground">
              Care guidance
            </h2>
            <p className="mx-auto mt-1.5 max-w-xs text-sm text-pretty text-muted-foreground">
              Select symptoms on the left to see recommended care and clinic
              fees.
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
                Browse all clinics
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-4">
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
                      ? "bg-clinical-high"
                      : latestAssessment.urgency_level === "MODERATE"
                        ? "bg-clinical-amber"
                        : "bg-clinical-emerald"
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-foreground">
                    {formatUrgencyLabel(
                      latestAssessment.urgency_level,
                      emergencyNumber
                    )}
                  </p>
                  <p className="text-[13px] text-pretty text-muted-foreground">
                    No emergency warning signs&nbsp;detected
                  </p>
                </div>
              </div>

              {/* Clean Details Ledger */}
              <dl className="space-y-2 text-[13.5px]">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="shrink-0 text-muted-foreground">Care team</dt>
                  <dd className="text-right font-medium text-foreground">
                    {latestAssessment.recommended_specialty}
                  </dd>
                </div>
                {nearestRecommendedDoctor && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">
                      Consultation fee (
                      {formatShortName(nearestRecommendedDoctor.full_name)})
                    </dt>
                    <dd className="clinical-code font-medium text-foreground">
                      RM {nearestRecommendedDoctor.consult_fee_rm.toFixed(2)}
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">Cancellation</dt>
                  <dd className="font-medium text-clinical-emerald tabular-nums">
                    {formatRM(clinicSettings.billing_policy.cancelFeeRm)} · Free
                  </dd>
                </div>
              </dl>

              {/* Plain Guidance + Non-Diagnostic Disclaimer */}
              <div className="space-y-2 border-t border-divider pt-3">
                <p className="text-sm leading-relaxed text-pretty text-foreground">
                  {latestAssessment.patient_guidance}
                </p>
                <p className="text-[13px] leading-relaxed text-pretty text-muted-foreground">
                  Guidance only, not a diagnosis. A{" "}
                  {clinicSettings.network_profile.shortName} doctor will confirm
                  your&nbsp;care.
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
                  className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded text-left text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8"
                >
                  <span>
                    {detailsOpen
                      ? "Hide clinician note"
                      : "View note for your doctor (personal details hidden)"}
                  </span>
                  <CaretDownIcon
                    className={`size-3.5 transition-transform motion-reduce:transition-none ${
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
                              className="inline-flex items-center gap-1 rounded bg-clinical-emerald-soft px-2 py-0.5 text-xs font-medium text-clinical-emerald"
                            >
                              <span className="line-through opacity-75">
                                {span.maskedPreview}
                              </span>
                              <span aria-hidden="true">→</span>
                              <span>{formatRedactionBadge(span.replacement)}</span>
                            </span>
                          ))}
                        </div>
                      )}

                    {latestAssessment.clarifying_questions &&
                      latestAssessment.clarifying_questions.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <p className="text-xs font-medium text-foreground">
                            Quick follow-up answers (updates your note)
                          </p>
                          <div className="space-y-1.5">
                            {latestAssessment.clarifying_questions.map((q) => {
                              const shortTopic = q
                                .replace(/\?+$/, "")
                                .replace(/^(do you have|are you experiencing|have you had|any)\s+/i, "")
                                .trim()
                              return (
                                <div
                                  key={q}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-2 text-xs"
                                >
                                  <span className="min-w-0 flex-1 text-foreground">
                                    {q}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const note = `Yes: ${shortTopic}.`
                                        setSymptoms((prev) =>
                                          prev.includes(note)
                                            ? prev
                                            : `${prev.trim()} ${note}`.trim()
                                        )
                                        toast.info(
                                          "Answer added. Run Re-check symptoms to update."
                                        )
                                      }}
                                      className="min-h-9 cursor-pointer rounded border border-border bg-surface-subtle px-2 font-medium text-foreground hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                                    >
                                      Yes
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const note = `No ${shortTopic.toLowerCase()}.`
                                        setSymptoms((prev) =>
                                          prev.includes(note)
                                            ? prev
                                            : `${prev.trim()} ${note}`.trim()
                                        )
                                        toast.info(
                                          "Answer added. Run Re-check symptoms to update."
                                        )
                                      }}
                                      className="min-h-9 cursor-pointer rounded border border-border bg-surface-subtle px-2 font-medium text-foreground hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                                    >
                                      No
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        symptomInputRef.current?.focus()
                                      }}
                                      className="min-h-9 cursor-pointer rounded border border-border bg-card px-2 font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                                    >
                                      Type
                                    </button>
                                  </div>
                                </div>
                              )
                            })}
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
