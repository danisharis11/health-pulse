"use client"

import * as React from "react"
import {
  BuildingsIcon,
  CheckCircleIcon,
  PrinterIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import type { PatientRecordExplainerOutput } from "@/lib/groq/clinical-assist-schemas"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { formatFrequencyPatient, formatShortTimestamp } from "@/lib/format"

export function PatientRecordsView() {
  const {
    state,
    icd10Catalog,
    activePatientId,
    setActiveSection,
    handleSessionExpired,
  } = useHealthPulse()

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
                Harmoni Care Polyclinic Network (Batu Pahat)
              </p>
              <p className="mt-0.5 text-base font-semibold text-foreground">
                Unified patient health summary &amp; e-prescription record
              </p>
              <p className="text-xs text-muted-foreground">
                Parit Raja HQ · Batu Pahat Town Centre · Sri Gading Community
                Clinic
              </p>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">
                PDPA 2010 protected copy
              </p>
              <p>HealthPulse EMR · Harmoni Care</p>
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
            Synced across all {state.branches.length} Harmoni Care Batu
            Pahat&nbsp;clinics.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="min-h-10 sm:min-h-8.5"
          onClick={() => window.print()}
        >
          <PrinterIcon className="size-4 text-primary" />
          Print summary
        </Button>
      </div>

      {/* Visible On-Screen Recorded Drug Allergies Plate */}
      {activePatient && (
        <div
          role="region"
          aria-label="Recorded drug allergies"
          className={`no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-[13px] ${
            activePatient.allergies.length > 0
              ? "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger"
              : "border-clinical-emerald-border bg-clinical-emerald-soft text-clinical-emerald"
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
          <span className="rounded-md bg-card/85 px-2 py-0.5 text-[13px] font-medium text-foreground">
            Blood {activePatient.blood_type} ·{" "}
            <span className="clinical-code text-xs">
              {activePatient.ic_masked}
            </span>
          </span>
        </div>
      )}

      {/* Viewport-Locked Split-Pane Record Sheet (Zero Page Scroll on 1280x800) */}
      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs lg:h-[calc(100dvh-13.75rem)] lg:min-h-[460px] lg:grid-cols-12 lg:divide-x lg:divide-divider print:h-auto print:min-h-0 print:grid-cols-1 print:divide-x-0 print:overflow-visible print:bg-white">
        {/* Visit History */}
        <section className="min-w-0 p-4 sm:p-5 lg:col-span-7 lg:overflow-y-auto print:col-span-1 print:overflow-visible">
          <div className="border-b border-divider pb-2.5">
            <h2 className="text-[15px] font-semibold text-foreground">
              Visit history
            </h2>
            <p className="text-[13px] text-muted-foreground tabular-nums">
              {records.length} recorded visits across Harmoni Care clinics.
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
                      <time className="clinical-code text-xs text-muted-foreground">
                        {formatShortTimestamp(rec.created_at)}
                      </time>
                    </div>

                    {plainLabel && (
                      <p className="text-[13px] text-pretty text-muted-foreground">
                        Plain language: {plainLabel}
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
                          className="text-[13px] text-muted-foreground tabular-nums"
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
        <section className="min-w-0 border-t border-divider bg-surface-subtle/50 p-4 sm:p-5 lg:col-span-5 lg:overflow-y-auto lg:border-t-0 print:col-span-1 print:overflow-visible print:bg-white">
          <div className="border-b border-divider pb-2.5">
            <h2 className="text-[15px] font-semibold text-foreground">
              Prescriptions
            </h2>
            <p className="text-[13px] text-muted-foreground">
              Live status synced with Harmoni Care Pharmacy.
            </p>
          </div>

          {prescriptions.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-muted-foreground">
              No active e-prescriptions yet. Digital prescriptions from your
              doctor will appear here automatically.
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {prescriptions.map((rx) => (
                <div
                  key={rx.prescription_id}
                  className="space-y-3 py-4 last:pb-0 print:break-inside-avoid"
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
                      {rx.status === "DISPENSED" ? "Dispensed" : "Pending"}
                    </Badge>
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    {rx.doctor_name} ·{" "}
                    <span className="clinical-code text-xs">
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
                            Qty {item.quantity}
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
                    <p className="text-[13px] text-pretty text-muted-foreground">
                      {(rx.status === "DISPENSED"
                        ? `Dispensed at ${getBranchName(rx.branch_id)} Pharmacy.`
                        : `Being verified at ${getBranchName(rx.branch_id)} Pharmacy for counter pickup.`
                      ).replace(/(\S+)\s+(\S+)$/, "$1\u00A0$2")}
                    </p>
                    <div className="no-print flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setActiveSection("patient-booking")}
                        className="inline-flex min-h-11 cursor-pointer items-center rounded px-1.5 text-[13px] font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8"
                      >
                        Book refill
                      </button>
                      <span aria-hidden="true" className="text-input">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveSection("patient-messages")}
                        className="inline-flex min-h-11 cursor-pointer items-center rounded px-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8"
                      >
                        Ask doctor
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
