"use client"

import * as React from "react"
import {
  BuildingsIcon,
  CheckCircleIcon,
  PrinterIcon,
  WarningOctagonIcon,
  XIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import type { PatientRecordExplainerOutput } from "@/lib/groq/clinical-assist-schemas"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { useHealthPulse } from "@/hooks/use-healthpulse"
import {
  formatBranchShort,
  formatFrequencyPatient,
  formatShortTimestamp,
} from "@/lib/format"
import type { AllergyEntry } from "@/types/domain"

export function PatientRecordsView() {
  const {
    state,
    clinicSettings,
    heldPrescriptions,
    icd10Catalog,
    activePatientId,
    setActiveSection,
    setPendingBookingIntent,
    setPendingMessageIntent,
    updatePatientAllergies,
    handleSessionExpired,
  } = useHealthPulse()
  const network = clinicSettings.network_profile

  const [mobilePane, setMobilePane] = React.useState<"visits" | "prescriptions">(
    "visits"
  )
  const [allergyDialogOpen, setAllergyDialogOpen] = React.useState(false)
  const [draftAllergies, setDraftAllergies] = React.useState<AllergyEntry[]>([])
  const [newAllergen, setNewAllergen] = React.useState("")
  const [newReaction, setNewReaction] = React.useState("")
  const [newSeverity, setNewSeverity] =
    React.useState<AllergyEntry["severity"]>("MODERATE")
  const [allergyError, setAllergyError] = React.useState<string | null>(null)
  const [savingAllergies, setSavingAllergies] = React.useState(false)
  const [explainingId, setExplainingId] = React.useState<string | null>(null)
  const [explanationsByRecord, setExplanationsByRecord] = React.useState<
    Record<string, PatientRecordExplainerOutput>
  >({})

  const handleExplainRecord = async (recordId: string) => {
    if (explainingId) return
    setExplainingId(recordId)
    try {
      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "patient-record-explainer",
          recordId,
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      const json = (await res.json()) as {
        data?: PatientRecordExplainerOutput
        error?: string
      }
      if (!res.ok || !json.data) {
        toast.error(
          json.error || "Unable to prepare a plain-language guide right now."
        )
        return
      }
      setExplanationsByRecord((prev) => ({ ...prev, [recordId]: json.data! }))
    } catch {
      toast.error("Unable to prepare a plain-language guide right now.")
    } finally {
      setExplainingId(null)
    }
  }

  const plainGlossary = React.useMemo(() => {
    const map: Record<string, string> = {}
    for (const item of icd10Catalog) {
      if (item.plain_label) map[item.code] = item.plain_label
    }
    return map
  }, [icd10Catalog])

  const activePatient = state.patients.find(
    (p) => p.patient_id === activePatientId
  )
  const records = state.medicalRecords.filter(
    (r) => r.patient_id === activePatientId
  )
  const prescriptions = state.prescriptions.filter(
    (p) => p.patient_id === activePatientId
  )

  const getBranchName = (id: string) =>
    state.branches.find((b) => b.branch_id === id)?.name || id

  return (
    <div className="space-y-5">
      {/* Official Clinic Letterhead & Allergy Alert Strip (Print-Only Output) */}
      {activePatient && (
        <div className="hidden rounded-lg border border-foreground bg-card p-4 print:block print:bg-white">
          <div className="flex items-start justify-between gap-4 border-b border-border pb-3">
            <div>
              <p className="text-xs font-semibold text-foreground">
                {network.name} ({network.regionShort})
              </p>
              <p className="mt-0.5 text-base font-semibold text-foreground">
                Unified patient health summary &amp; e-prescription record
              </p>
              <p className="text-xs text-muted-foreground">
                {state.branches.map((b) => formatBranchShort(b.name)).join(" · ")}
              </p>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">
                Confidential patient copy
              </p>
              <p>HealthPulse EMR · {network.shortName}</p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-foreground">
            <p>
              <strong>Patient:</strong> {activePatient.full_name} (
              <span className="clinical-code">{activePatient.mrn}</span>)
            </p>
            <p>
              <strong>Masked NRIC:</strong>{" "}
              <span className="clinical-code">{activePatient.ic_masked}</span>
            </p>
            <p>
              <strong>Patient details:</strong> {activePatient.age}y ·{" "}
              {activePatient.gender} · Blood {activePatient.blood_type}
            </p>
            <p>
              <strong>Primary branch:</strong>{" "}
              {getBranchName(activePatient.primary_branch_id)}
            </p>
          </div>

          <div
            className={`mt-3 rounded border px-3 py-2 text-xs ${
              activePatient.allergies.length > 0
                ? "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger"
                : "border-clinical-emerald-border bg-clinical-emerald-soft text-clinical-emerald"
            }`}
          >
            <strong>Recorded drug allergies: </strong>
            {activePatient.allergies.length > 0
              ? activePatient.allergies
                  .map((a) => `${a.allergen} (${a.reaction} - ${a.severity})`)
                  .join("; ")
              : "No known drug allergies recorded"}
          </div>
        </div>
      )}

      {/* Compact Page Header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="text-[19px] leading-tight font-semibold tracking-tight text-balance text-foreground">
            Health records
          </h1>
          <p className="text-[13px] text-pretty text-muted-foreground">
            {state.branches.length} clinics
            {activePatient ? (
              <>
                {" "}
                · Blood {activePatient.blood_type} ·{" "}
                <span className="clinical-code text-xs">
                  {activePatient.ic_masked}
                </span>
              </>
            ) : null}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 sm:min-h-8.5"
          onClick={() => window.print()}
        >
          <PrinterIcon className="size-4 text-primary" />
          Print summary
        </Button>
      </div>

      {/* Visible On-Screen Recorded Drug Allergies Plate (Strictly Safety — No Demographics Mixed In) */}
      {activePatient && (
        <div
          role="region"
          aria-label="Recorded drug allergies"
          className={`no-print flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3.5 py-2.5 text-[13px] ${
            activePatient.allergies.length > 0
              ? "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger"
              : "border-clinical-emerald-border bg-clinical-emerald-soft text-clinical-emerald"
          }`}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {activePatient.allergies.length > 0 ? (
                <WarningOctagonIcon className="size-4 shrink-0" weight="fill" />
              ) : (
                <CheckCircleIcon className="size-4 shrink-0" weight="fill" />
              )}
              Drug allergies:
            </span>
            {activePatient.allergies.length > 0 ? (
              activePatient.allergies.map((allergy) => (
                <span
                  key={allergy.allergen}
                  className="inline-flex flex-wrap items-center gap-x-1 text-[13.5px]"
                >
                  <strong className="font-medium">{allergy.allergen}</strong>
                  <span className="opacity-85">
                    ({allergy.reaction} ·{" "}
                    {allergy.severity.charAt(0) +
                      allergy.severity.slice(1).toLowerCase()}
                    )
                  </span>
                </span>
              ))
            ) : (
              <span>No known drug allergies</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setDraftAllergies(activePatient.allergies)
              setNewAllergen("")
              setNewReaction("")
              setNewSeverity("MODERATE")
              setAllergyError(null)
              setAllergyDialogOpen(true)
            }}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded px-2 text-xs font-semibold underline underline-offset-2 opacity-90 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
          >
            Edit
          </button>
        </div>
      )}

      {/* Mobile Pane Switcher (Reach Prescriptions & Book Refill in 1 Tap) */}
      <div
        role="tablist"
        aria-label="Health record sections"
        className="no-print flex items-center gap-5 border-b border-divider lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "visits"}
          onClick={() => setMobilePane("visits")}
          className={`relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-[13.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
            mobilePane === "visits"
              ? "font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-primary"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <span>Visit history</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {records.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "prescriptions"}
          onClick={() => setMobilePane("prescriptions")}
          className={`relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-[13.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
            mobilePane === "prescriptions"
              ? "font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-primary"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <span>Prescriptions</span>
          <span className="rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground tabular-nums">
            {prescriptions.length}
          </span>
        </button>
      </div>

      {/* Viewport-Locked Split-Pane Record Sheet (Zero Page Scroll on 1280x800) */}
      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs lg:h-[calc(100dvh-13.75rem)] lg:min-h-[460px] lg:grid-cols-12 lg:divide-x lg:divide-divider print:h-auto print:min-h-0 print:grid-cols-1 print:divide-x-0 print:overflow-visible print:bg-white">
        {/* Visit History */}
        <section
          className={`min-w-0 p-4 sm:p-5 lg:col-span-7 lg:block lg:overflow-y-auto print:col-span-1 print:block print:overflow-visible ${
            mobilePane === "visits" ? "block" : "hidden"
          }`}
        >
          <div className="hidden border-b border-divider pb-2.5 lg:block print:block">
            <h2 className="text-[15px] font-semibold text-foreground">
              Visit history
            </h2>
            <p className="text-[13px] text-muted-foreground tabular-nums">
              {records.length} recorded visits across {network.shortName}{" "}
              clinics.
            </p>
          </div>

          {records.length === 0 ? (
            <div className="space-y-3 py-8 text-center">
              <p className="text-sm font-medium text-foreground">
                No clinic visits recorded yet
              </p>
              <p className="mx-auto max-w-xs text-[13px] text-muted-foreground">
                Your visit summaries will appear here after your first clinic or
                video consultation.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setActiveSection("patient-booking")}
              >
                Book an appointment
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {records.map((rec) => {
                const plainLabel = plainGlossary[rec.icd10_code]
                return (
                  <article
                    key={rec.record_id}
                    className="space-y-2 py-4 last:pb-0 print:break-inside-avoid"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[14.5px] font-semibold text-balance text-foreground">
                          {rec.diagnosis_title}
                        </h3>
                        <span
                          title={plainLabel || `ICD-10 code ${rec.icd10_code}`}
                          className="clinical-code rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-muted-foreground"
                        >
                          {rec.icd10_code}
                        </span>
                      </div>
                      <time className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatShortTimestamp(rec.created_at)}
                      </time>
                    </div>

                    {plainLabel && (
                      <p className="text-[13px] text-pretty text-muted-foreground">
                        {plainLabel}
                      </p>
                    )}

                    <p className="break-words text-sm leading-relaxed text-foreground/90">
                      {rec.summary_for_patient}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[13px] text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <BuildingsIcon className="size-3.5 shrink-0" />
                        {getBranchName(rec.branch_id)} ·{" "}
                        {rec.author_doctor_name}
                      </span>
                      {rec.vitals && (
                        <span
                          title="Recorded clinical vitals"
                          className="clinical-code text-xs text-muted-foreground"
                        >
                          {[
                            rec.vitals.bloodPressure
                              ? `BP ${rec.vitals.bloodPressure}`
                              : null,
                            rec.vitals.heartRateBpm !== undefined
                              ? `Pulse ${rec.vitals.heartRateBpm} bpm`
                              : null,
                            rec.vitals.spo2Percent !== undefined
                              ? `Oxygen ${rec.vitals.spo2Percent}%`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Remote visit (no vitals)"}
                        </span>
                      )}
                    </div>

                    {/* Plain-Language EN/BM Visit Explainer (Printable Once Expanded!) */}
                    <div className="pt-1">
                      {!explanationsByRecord[rec.record_id] ? (
                        <button
                          type="button"
                          disabled={explainingId === rec.record_id}
                          onClick={() => void handleExplainRecord(rec.record_id)}
                          className="no-print inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-surface-subtle px-3 py-1.5 text-[13px] font-medium text-primary transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-wait disabled:opacity-65 sm:min-h-8.5 sm:px-2.5 sm:py-1"
                        >
                          {explainingId === rec.record_id
                            ? "Preparing EN / BM guide..."
                            : "Explain in plain EN / BM"}
                        </button>
                      ) : (
                        <div className="mt-1.5 space-y-2 rounded-lg border border-accent-border bg-surface-subtle/75 p-3 text-[13px] leading-relaxed print:border-border print:bg-white">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              Plain-language visit guide (EN / BM)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setExplanationsByRecord((prev) => {
                                  const next = { ...prev }
                                  delete next[rec.record_id]
                                  return next
                                })
                              }
                              className="no-print inline-flex min-h-11 cursor-pointer items-center rounded px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7 sm:px-1.5"
                            >
                              Hide
                            </button>
                          </div>
                          <p className="text-foreground/90">
                            <strong className="font-medium text-foreground">
                              EN:{" "}
                            </strong>
                            {explanationsByRecord[rec.record_id].plainSummaryEn}
                          </p>
                          <p className="text-foreground/90">
                            <strong className="font-medium text-primary">
                              BM:{" "}
                            </strong>
                            {explanationsByRecord[rec.record_id].plainSummaryBm}
                          </p>
                          <p className="text-muted-foreground">
                            {explanationsByRecord[rec.record_id].vitalsNote}
                          </p>
                          <div className="border-t border-divider pt-2">
                            <p className="font-medium text-foreground">
                              Questions to ask at your next follow-up:
                            </p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                              {explanationsByRecord[
                                rec.record_id
                              ].nextVisitQuestions.map((q) => (
                                <li key={q}>{q}</li>
                              ))}
                            </ul>
                          </div>
                          <p className="border-t border-divider pt-1.5 text-muted-foreground">
                            {explanationsByRecord[rec.record_id].disclaimer}
                          </p>
                        </div>
                      )}
                      {explainingId === rec.record_id && (
                        <div className="mt-2 space-y-1.5 border-l-2 border-divider py-2 pl-3.5">
                          <Skeleton className="h-3.5 w-44" />
                          <Skeleton className="h-3.5 w-full" />
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* Prescriptions */}
        <section
          className={`min-w-0 border-t border-divider bg-surface-subtle/50 p-4 sm:p-5 lg:col-span-5 lg:block lg:overflow-y-auto lg:border-t-0 print:col-span-1 print:block print:overflow-visible print:bg-white ${
            mobilePane === "prescriptions" ? "block border-t-0" : "hidden"
          }`}
        >
          <div className="hidden border-b border-divider pb-2.5 lg:block print:block">
            <h2 className="text-[15px] font-semibold text-foreground">
              Prescriptions
            </h2>
            <p className="text-[13px] text-muted-foreground tabular-nums">
              {prescriptions.length}{" "}
              {prescriptions.length === 1 ? "prescription" : "prescriptions"} ·{" "}
              {network.pharmacyName}
            </p>
          </div>

          {prescriptions.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-muted-foreground">
              No active e-prescriptions yet. Digital prescriptions from your
              doctor will appear here automatically.
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {prescriptions.map((rx) => {
                const holdRecord = heldPrescriptions[rx.prescription_id]
                const isHeld = rx.status !== "DISPENSED" && Boolean(holdRecord)
                return (
                <div
                  key={rx.prescription_id}
                  className="space-y-3 py-4 first:pt-1 last:pb-0 lg:first:pt-4 print:break-inside-avoid"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="clinical-code text-[13px] font-semibold text-foreground">
                      {rx.rx_code}
                    </span>
                    <Badge
                      variant={
                        rx.status === "DISPENSED" ? "dispensed" : "pending"
                      }
                    >
                      {rx.status === "DISPENSED"
                        ? "Dispensed"
                        : isHeld
                          ? "On hold"
                          : "Pending"}
                    </Badge>
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    {rx.doctor_name} ·{" "}
                    <span className="text-xs whitespace-nowrap tabular-nums">
                      {formatShortTimestamp(rx.issued_at)}
                    </span>
                  </p>
                  <div className="divide-y divide-divider">
                    {rx.items.map((item) => (
                      <div
                        key={item.item_id}
                        className="space-y-0.5 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 break-words text-sm font-medium text-foreground">
                            {item.medication_name}
                          </span>
                          <span className="shrink-0 text-[13px] font-medium text-primary tabular-nums">
                            Quantity: {item.quantity}
                          </span>
                        </div>
                        <p className="text-[13px] text-muted-foreground tabular-nums">
                          {item.dosage} ·{" "}
                          {formatFrequencyPatient(item.frequency)} ·{" "}
                          {item.duration_days} days
                        </p>
                        <p className="text-[13px] text-muted-foreground">
                          {item.instructions}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      className={`text-[13px] text-pretty ${
                        isHeld
                          ? "font-medium text-clinical-amber"
                          : "text-muted-foreground"
                      }`}
                    >
                      {(rx.status === "DISPENSED"
                        ? `Dispensed at ${getBranchName(rx.branch_id)} Pharmacy.`
                        : isHeld
                          ? `On hold — pharmacy is confirming a clinical detail with ${rx.doctor_name} before counter pickup.`
                          : `Being verified at ${getBranchName(rx.branch_id)} Pharmacy for counter pickup.`
                      ).replace(/(\S+)\s+(\S+)$/, "$1\u00A0$2")}
                    </p>
                    <div className="no-print flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const medSummary = rx.items
                            .map((i) => `${i.medication_name} (${i.dosage})`)
                            .join(", ")
                          setPendingBookingIntent({
                            doctorId: rx.doctor_id,
                            branchId: rx.branch_id,
                            mode: "TELEMEDICINE",
                            reason: `Prescription refill (${rx.rx_code}): ${medSummary}`,
                            label: `Refill request: ${medSummary} (${rx.rx_code})`,
                          })
                          setActiveSection("patient-booking")
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center rounded px-1.5 text-[13px] font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8"
                      >
                        Book refill
                      </button>
                      <span aria-hidden="true" className="text-input">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const medNames = rx.items
                            .map((i) => i.medication_name)
                            .join(", ")
                          setPendingMessageIntent({
                            doctorId: rx.doctor_id,
                            draft: `Hello ${rx.doctor_name}, I have a follow-up question regarding my prescription ${rx.rx_code} (${medNames}).`,
                          })
                          setActiveSection("patient-messages")
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center rounded px-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8"
                      >
                        Ask doctor
                      </button>
                    </div>
                  </div>
                </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Patient Drug Allergy Editor Dialog (F6 — Post-Registration Clinical Safety Update) */}
      {activePatient && (
        <Dialog open={allergyDialogOpen} onOpenChange={setAllergyDialogOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="pr-8">Update drug allergies</DialogTitle>
              <DialogDescription>
                Changes update your safety profile across all{" "}
                {state.branches.length} {network.shortName} clinics immediately.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3.5">
              {draftAllergies.length === 0 ? (
                <p className="rounded-lg border border-divider bg-surface-subtle px-3 py-2.5 text-[13px] text-muted-foreground">
                  No drug allergies listed. Add any medication or substance
                  allergy below.
                </p>
              ) : (
                <div className="divide-y divide-divider rounded-lg border border-border bg-card">
                  {draftAllergies.map((entry, idx) => (
                    <div
                      key={`${entry.allergen}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {entry.allergen}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {entry.reaction} ·{" "}
                          {entry.severity.charAt(0) +
                            entry.severity.slice(1).toLowerCase()}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${entry.allergen}`}
                        onClick={() =>
                          setDraftAllergies((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-clinical-danger-soft hover:text-clinical-danger focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-7"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2.5 border-t border-divider pt-3">
                <p className="text-[13px] font-medium text-foreground">
                  Add allergy
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    aria-label="Medication or substance"
                    placeholder="e.g. Penicillin, Aspirin"
                    value={newAllergen}
                    onChange={(e) => {
                      setNewAllergen(e.target.value)
                      setAllergyError(null)
                    }}
                    className="h-10 text-sm sm:h-9"
                  />
                  <NativeSelect
                    aria-label="Allergy severity"
                    value={newSeverity}
                    onChange={(e) =>
                      setNewSeverity(e.target.value as AllergyEntry["severity"])
                    }
                    className="h-10 text-[13px] sm:h-9"
                  >
                    <option value="MILD">Mild</option>
                    <option value="MODERATE">Moderate</option>
                    <option value="SEVERE">Severe</option>
                  </NativeSelect>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    aria-label="Reaction symptoms"
                    placeholder="Reaction (e.g. Rash, facial swelling)"
                    value={newReaction}
                    onChange={(e) => {
                      setNewReaction(e.target.value)
                      setAllergyError(null)
                    }}
                    className="h-10 flex-1 text-sm sm:h-9"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-10 shrink-0 sm:min-h-9"
                    onClick={() => {
                      const allergen = newAllergen.trim()
                      const reaction = newReaction.trim()
                      if (allergen.length < 2 || reaction.length < 2) {
                        setAllergyError(
                          "Enter both the medication name and reaction."
                        )
                        return
                      }
                      if (
                        draftAllergies.some(
                          (a) =>
                            a.allergen.toLowerCase() === allergen.toLowerCase()
                        )
                      ) {
                        setAllergyError("This allergy is already listed.")
                        return
                      }
                      const todayIso = new Intl.DateTimeFormat("en-CA", {
                        timeZone: "Asia/Kuala_Lumpur",
                      }).format(new Date())
                      setDraftAllergies((prev) => [
                        ...prev,
                        {
                          allergen,
                          reaction,
                          severity: newSeverity,
                          verifiedDate: todayIso,
                          source: "PATIENT_REPORTED",
                        },
                      ])
                      setNewAllergen("")
                      setNewReaction("")
                      setNewSeverity("MODERATE")
                      setAllergyError(null)
                    }}
                  >
                    Add
                  </Button>
                </div>
                {allergyError && (
                  <p role="alert" className="text-xs text-clinical-danger">
                    {allergyError}
                  </p>
                )}
              </div>
            </div>

            <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full sm:min-h-9 sm:w-auto"
                disabled={savingAllergies}
                onClick={() => setAllergyDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="clinical"
                className="min-h-11 w-full sm:min-h-9 sm:w-auto"
                disabled={savingAllergies}
                onClick={async () => {
                  setSavingAllergies(true)
                  try {
                    const ok = await updatePatientAllergies(
                      activePatient.patient_id,
                      draftAllergies
                    )
                    if (ok) setAllergyDialogOpen(false)
                  } finally {
                    setSavingAllergies(false)
                  }
                }}
              >
                {savingAllergies ? "Saving..." : "Save allergies"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
