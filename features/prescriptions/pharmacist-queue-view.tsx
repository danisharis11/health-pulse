"use client"

import * as React from "react"
import {
  CheckCircleIcon,
  CopyIcon,
  PauseCircleIcon,
  PhoneCallIcon,
  PrinterIcon,
  ShieldWarningIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import type {
  PharmacyCounselingOutput,
  PharmacyInteractionCheckOutput,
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
import { Badge } from "@/components/ui/badge"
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
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import {
  checkAllergyConflict,
  formatFrequencyBm,
  formatFrequencyPatient,
  formatFrequencyPlain,
  formatShortName,
  formatShortTimestamp,
  translateMedicationInstructionBm,
} from "@/lib/format"
import type { Patient, Prescription, PrescriptionStatus } from "@/types/domain"

function buildInstantCounselingDraft(
  rx: Prescription,
  patient: Patient
): PharmacyCounselingOutput {
  const enLines = rx.items.map(
    (item) =>
      `${item.medication_name} (${item.dosage}, ${formatFrequencyPatient(item.frequency).toLowerCase()} for ${item.duration_days} ${item.duration_days === 1 ? "day" : "days"}): ${item.instructions}`
  )
  const bmLines = rx.items.map(
    (item) =>
      `${item.medication_name} (${item.dosage}, ${formatFrequencyBm(item.frequency)} selama ${item.duration_days} hari): ${translateMedicationInstructionBm(item.medication_name, item.instructions, item.duration_days)}`
  )
  const precautions: string[] = []
  if (rx.allergy_override_reason) {
    precautions.push(
      `Allergy override logged: "${rx.allergy_override_reason}". Confirm monitoring before release.`
    )
  }
  if (patient.allergies.length > 0) {
    precautions.push(
      `Recorded allergies: ${patient.allergies.map((a) => a.allergen).join(", ")}. Confirm no cross-sensitivity.`
    )
  }
  return {
    summaryEn: enLines.join(" "),
    summaryBm: bmLines.join(" "),
    keyPrecautions: precautions,
    missedDoseEn:
      "Take when remembered. Skip if your next dose is near and never double.",
    missedDoseBm:
      "Ambil segera jika teringat. Langkau jika hampir waktu dos seterusnya dan jangan gandakan.",
  }
}

const FILTER_OPTIONS: Array<{
  value: "ALL" | PrescriptionStatus
  label: string
}> = [
  { value: "PENDING", label: "Pending" },
  { value: "DISPENSED", label: "Dispensed" },
  { value: "ALL", label: "All" },
]

/**
 * Pharmacist Balanced 2-Column Fulfillment Workspace (v3)
 * - Top horizontal Rx queue bar (eliminates empty vertical left column)
 * - Single-row flush AllergyBanner
 * - Left (col-span-7): Medication verification table + 3-Point Safety Checklist + Flush Confirm Dispense
 * - Right (col-span-5): Always-visible BM/EN Counseling Label Card with 1-click Step 3 verification
 */
export function PharmacistQueueView({
  statusFilter: controlledStatusFilter,
  onStatusFilterChange,
}: {
  statusFilter?: "ALL" | PrescriptionStatus
  onStatusFilterChange?: (next: "ALL" | PrescriptionStatus) => void
} = {}) {
  const {
    state,
    clinicSettings,
    activePrescriptionId,
    setActivePrescriptionId,
    heldPrescriptions,
    toggleHoldPrescription,
    dispensePrescription,
    handleSessionExpired,
  } = useHealthPulse()
  const network = clinicSettings.network_profile

  const [internalStatusFilter, setInternalStatusFilter] = React.useState<
    "ALL" | PrescriptionStatus
  >("PENDING")
  const [slipLang, setSlipLang] = React.useState<"en" | "bm">("en")
  const statusFilter = controlledStatusFilter ?? internalStatusFilter
  const setStatusFilter = onStatusFilterChange ?? setInternalStatusFilter

  // Mandatory 3-Point Pharmacist Verification Checklist
  const [checkAllergy, setCheckAllergy] = React.useState(false)
  const [checkDosage, setCheckDosage] = React.useState(false)
  const [checkCounseling, setCheckCounseling] = React.useState(false)
  const [dispenseConfirmOpen, setDispenseConfirmOpen] = React.useState(false)
  const [dispensing, setDispensing] = React.useState(false)
  const [holdDialogOpen, setHoldDialogOpen] = React.useState(false)
  const [holdReason, setHoldReason] = React.useState("")
  const [savingHold, setSavingHold] = React.useState(false)
  const [mobilePane, setMobilePane] = React.useState<"verify" | "counseling">(
    "verify"
  )

  // Feature B: Bilingual (BM + EN) Medication Counseling Label Guide
  const [loadingGuide, setLoadingGuide] = React.useState(false)
  const [counselingGuide, setCounselingGuide] = React.useState<{
    data: PharmacyCounselingOutput
    telemetry: ClinicalAssistTelemetry
  } | null>(null)
  const [loadingInteraction, setLoadingInteraction] = React.useState(false)
  const [interactionCheck, setInteractionCheck] =
    React.useState<PharmacyInteractionCheckOutput | null>(null)

  // Priority-sort: Allergy-overridden PENDING first, then other PENDING, then DISPENSED (F3)
  const filteredRx = React.useMemo(() => {
    const list = state.prescriptions.filter((rx) =>
      statusFilter === "ALL" ? true : rx.status === statusFilter
    )
    return [...list].sort((a, b) => {
      const rank = (rx: Prescription) => {
        if (rx.status === "PENDING" && rx.allergy_override_reason) return 0
        if (rx.status === "PENDING") return 1
        return 2
      }
      return rank(a) - rank(b)
    })
  }, [state.prescriptions, statusFilter])

  const selectedRx =
    filteredRx.find((r) => r.prescription_id === activePrescriptionId) ??
    filteredRx.find((r) => r.status === "PENDING") ??
    filteredRx[0] ??
    null

  const patient = selectedRx
    ? state.patients.find((p) => p.patient_id === selectedRx.patient_id)
    : null
  const activeHold = selectedRx
    ? heldPrescriptions[selectedRx.prescription_id] ?? null
    : null
  const prescriberBranch = selectedRx
    ? state.branches.find((b) => b.branch_id === selectedRx.branch_id)
    : null

  const resetInspectionState = React.useCallback(() => {
    setCheckAllergy(false)
    setCheckDosage(false)
    setCheckCounseling(false)
    setCounselingGuide(null)
    setInteractionCheck(null)
    setDispenseConfirmOpen(false)
    setHoldDialogOpen(false)
    setHoldReason("")
  }, [])

  // P0 F1: Reset checklist & keep Context activePrescriptionId synced whenever selection changes
  const prevSelectedRxIdRef = React.useRef<string | null>(
    selectedRx?.prescription_id ?? null
  )
  React.useEffect(() => {
    const nextId = selectedRx?.prescription_id ?? ""
    if (nextId && nextId !== activePrescriptionId) {
      setActivePrescriptionId(nextId)
    }
    if (nextId !== prevSelectedRxIdRef.current) {
      prevSelectedRxIdRef.current = nextId
      resetInspectionState()
    }
  }, [
    selectedRx?.prescription_id,
    activePrescriptionId,
    setActivePrescriptionId,
    resetInspectionState,
  ])

  const handleSelectRx = (rxId: string) => {
    if (rxId === selectedRx?.prescription_id) return
    setActivePrescriptionId(rxId)
    resetInspectionState()
  }

  const handleFilterChange = (nextFilter: "ALL" | PrescriptionStatus) => {
    setStatusFilter(nextFilter)
    resetInspectionState()
  }

  const handleConfirmDispense = async () => {
    if (!selectedRx || dispensing) return
    setDispensing(true)
    try {
      const ok = await dispensePrescription(selectedRx.prescription_id)
      if (ok) {
        setDispenseConfirmOpen(false)
      }
    } finally {
      setDispensing(false)
    }
  }

  const handleRunInteractionCheck = async () => {
    if (!selectedRx || loadingInteraction) return
    setLoadingInteraction(true)
    try {
      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pharmacy-interaction-check",
          prescriptionId: selectedRx.prescription_id,
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      if (!res.ok) throw new Error("Interaction check failed")
      const json = (await res.json()) as {
        data: PharmacyInteractionCheckOutput
      }
      setInteractionCheck(json.data)
      toast.success("Drug interaction and meal-timing check completed.")
    } catch {
      toast.error("Unable to run interaction check right now.")
    } finally {
      setLoadingInteraction(false)
    }
  }

  const handleGenerateCounselingGuide = async () => {
    if (!selectedRx || !patient) return
    setLoadingGuide(true)
    try {
      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pharmacy-counseling",
          prescriptionId: selectedRx.prescription_id,
          items: selectedRx.items.map((item) => ({
            medicationName: item.medication_name,
            genericClass: item.generic_class,
            dosage: item.dosage,
            frequency: item.frequency,
            durationDays: item.duration_days,
            instructions: item.instructions,
          })),
          allergyClasses: patient.allergies.map((a) => a.allergen),
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      if (!res.ok) throw new Error("Counseling guide request failed")
      const json = (await res.json()) as {
        data: PharmacyCounselingOutput
        telemetry: ClinicalAssistTelemetry
      }
      setCounselingGuide(json)
      toast.success("BM/EN patient counseling label ready.")
    } catch {
      toast.error("Unable to generate counseling label right now.")
    } finally {
      setLoadingGuide(false)
    }
  }

  const getBranchName = (id: string) =>
    state.branches.find((b) => b.branch_id === id)?.name || id

  const pendingTotal = state.prescriptions.filter(
    (p) => p.status === "PENDING"
  ).length
  const completedChecksCount =
    Number(checkAllergy) + Number(checkDosage) + Number(checkCounseling)
  const allChecksPassed = completedChecksCount === 3

  // Instant deterministic BM/EN draft so the right pane is immediately ready without empty space (F15)
  const activeCounselingData = counselingGuide
    ? counselingGuide.data
    : selectedRx && patient
      ? buildInstantCounselingDraft(selectedRx, patient)
      : null

  const conflictingDispenseItems =
    selectedRx && patient
      ? selectedRx.items.filter((item) =>
          Boolean(
            checkAllergyConflict(
              item.medication_name,
              item.generic_class,
              patient.allergies
            )
          )
        )
      : []
  const hasSafetyEscalation = Boolean(
    selectedRx?.allergy_override_reason ||
      activeHold ||
      conflictingDispenseItems.length > 0
  )

  return (
    <div className="space-y-2.5">
      <h1 className="sr-only">
        Pharmacist Prescription Verification and Dispensing Queue
      </h1>

      {/* 1. MOBILE / TABLET HORIZONTAL RX QUEUE BAR (Hidden on Desktop where Left Sidebar Owns Live Queue) */}
      <div className="no-print flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:hidden">
        <div
          role="group"
          aria-label="Filter prescription queue"
          className="inline-flex w-fit shrink-0 items-center gap-1 rounded-md border border-border bg-secondary p-1"
        >
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={statusFilter === opt.value}
              onClick={() => handleFilterChange(opt.value)}
              className={`min-h-11 min-w-11 cursor-pointer rounded border px-3 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 sm:min-w-0 ${
                statusFilter === opt.value
                  ? "border-surface-elevated-border bg-surface-elevated font-semibold text-foreground shadow-2xs"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{opt.label}</span>
              {opt.value === "PENDING" && pendingTotal > 0 && (
                <span className="ml-1.5 text-muted-foreground tabular-nums">
                  {pendingTotal}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="relative min-w-0 flex-1">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 pr-6 sm:pr-0">
            {filteredRx.length === 0 ? (
              <span className="text-[13px] text-muted-foreground">
                No prescriptions match this filter.
              </span>
            ) : (
              filteredRx.map((rx) => {
                const active = rx.prescription_id === selectedRx?.prescription_id
                const isHeld = Boolean(heldPrescriptions[rx.prescription_id])
                const hasOverride = Boolean(rx.allergy_override_reason)
                return (
                  <button
                    key={rx.prescription_id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectRx(rx.prescription_id)}
                    className={`flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-md border px-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-9 ${
                      active
                        ? "border-primary bg-accent"
                        : hasOverride && rx.status === "PENDING"
                          ? "border-clinical-danger-border bg-clinical-danger-soft/50 hover:border-clinical-danger"
                          : "border-border bg-card hover:border-input"
                    }`}
                  >
                    <span
                      className={`size-2 shrink-0 rounded-full ${
                        rx.status === "DISPENSED"
                          ? "bg-clinical-emerald"
                          : hasOverride
                            ? "bg-destructive"
                            : "bg-clinical-amber"
                      }`}
                    />
                    <span className="clinical-code text-xs font-semibold whitespace-nowrap text-foreground">
                      {rx.rx_code}
                    </span>
                    <span className="text-[13px] font-medium whitespace-nowrap text-foreground">
                      {formatShortName(rx.patient_name)}
                    </span>
                    {rx.status === "PENDING" && hasOverride && (
                      <span className="rounded bg-clinical-danger-soft px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-clinical-danger">
                        Override
                      </span>
                    )}
                    {rx.status === "PENDING" && isHeld && (
                      <span className="rounded bg-clinical-amber-soft px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-clinical-amber">
                        On hold
                      </span>
                    )}
                    {rx.status === "DISPENSED" && (
                      <span className="text-xs font-medium whitespace-nowrap text-clinical-emerald">
                        · Dispensed
                      </span>
                    )}
                  </button>
                )
              })
            )}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent sm:hidden"
          />
        </div>
      </div>

      {selectedRx && patient ? (
        <>
          {/* Print-Only Official Clinic Letterhead */}
          <div className="hidden items-baseline justify-between border-b-2 border-foreground pb-2 print:flex">
            <div>
              <p className="text-base font-semibold text-foreground">
                {network.name} ({network.regionShort})
              </p>
              <p className="text-xs text-muted-foreground">
                Official bilingual patient medication &amp; counseling slip ·{" "}
                {getBranchName(selectedRx.branch_id)}
              </p>
            </div>
            <p className="text-xs font-semibold text-foreground">
              <span className="clinical-code">{selectedRx.rx_code}</span> ·
              Confidential
            </p>
          </div>

          {/* 2. SINGLE-ROW FLUSH ALLERGY SAFETY BANNER */}
          <AllergyBanner
            patient={patient}
            branchName={getBranchName(selectedRx.branch_id)}
          />

          {/* Mobile / Tablet Pane Switcher (1-Tap Toggle Between Verify & Counseling Slip) */}
          <div
            role="tablist"
            aria-label="Prescription workspace sections"
            className="no-print flex items-center gap-5 border-b border-divider xl:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === "verify"}
              onClick={() => setMobilePane("verify")}
              className={`relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-[13.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                mobilePane === "verify"
                  ? "font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>Verify &amp; dispense</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === "counseling"}
              onClick={() => setMobilePane("counseling")}
              className={`relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-1 text-[13.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                mobilePane === "counseling"
                  ? "font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>Counseling slip (BM / EN)</span>
            </button>
          </div>

          {/* 3. VIEWPORT-LOCKED SPLIT-PANE VERIFICATION + COUNSELING SHEET (Zero Page Scroll on 1280x800) */}
          <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs xl:h-[calc(100dvh-9rem)] xl:min-h-[490px] xl:grid-cols-12 xl:divide-x xl:divide-divider print:h-auto print:min-h-0 print:grid-cols-1 print:divide-x-0 print:overflow-visible print:bg-white">
            {/* LEFT (col-span-7): Verification Items + Hairline Safety Checklist + Pinned Confirm Footer */}
            <div
              className={`min-h-0 min-w-0 flex-col xl:col-span-7 xl:flex print:col-span-1 print:flex ${
                mobilePane === "verify" ? "flex" : "hidden"
              }`}
            >
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-divider px-4 py-2.5 sm:px-5">
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-semibold text-foreground">
                    Prescription{" "}
                    <span className="clinical-code whitespace-nowrap">
                      {selectedRx.rx_code}
                    </span>
                  </h2>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    {selectedRx.doctor_name} ·{" "}
                    {getBranchName(selectedRx.branch_id)} ·{" "}
                    <span className="text-xs whitespace-nowrap tabular-nums">
                      {formatShortTimestamp(selectedRx.issued_at)}
                    </span>
                  </p>
                </div>
                <Badge
                  variant={
                    selectedRx.status === "DISPENSED" ? "dispensed" : "pending"
                  }
                  className={`shrink-0 whitespace-nowrap ${
                    selectedRx.status === "PENDING" ? "no-print" : ""
                  }`}
                >
                  {selectedRx.status === "DISPENSED" ? "Dispensed" : "Pending"}
                </Badge>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
              {/* Closed-Loop Doctor Allergy Override Visibility Alert */}
              {selectedRx.allergy_override_reason && (
                <div
                  role="alert"
                  className="mx-5 mt-3 flex items-start gap-2.5 rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3.5 py-2.5 text-[13px] text-clinical-danger"
                >
                  <ShieldWarningIcon
                    className="mt-0.5 size-4.5 shrink-0"
                    weight="fill"
                  />
                  <div>
                    <p className="font-semibold">
                      Doctor allergy override recorded — pharmacist verification
                      required
                    </p>
                    <p className="mt-0.5 text-foreground">
                      Clinician justification:{" "}
                      <span className="font-medium">
                        &ldquo;{selectedRx.allergy_override_reason}&rdquo;
                      </span>
                    </p>
                  </div>
                </div>
              )}

              {/* Pharmacist Clinical Hold Banner (P0 F3) */}
              {activeHold && selectedRx.status === "PENDING" && (
                <div
                  role="alert"
                  className="mx-4 mt-3 flex flex-wrap items-start justify-between gap-2.5 rounded-lg border border-clinical-amber-border bg-clinical-amber-soft px-3.5 py-2.5 text-[13px] text-clinical-amber sm:mx-5"
                >
                  <div className="flex items-start gap-2">
                    <PauseCircleIcon
                      className="mt-0.5 size-4.5 shrink-0"
                      weight="fill"
                    />
                    <div>
                      <p className="font-semibold">
                        Dispensing on hold — awaiting doctor clarification
                      </p>
                      <p className="mt-0.5 text-foreground">
                        Reason: &ldquo;{activeHold.reason}&rdquo;
                      </p>
                      {prescriberBranch && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Prescriber desk ({prescriberBranch.name}):{" "}
                          <a
                            href={`tel:${prescriberBranch.phone.replace(/[^0-9+]/g, "")}`}
                            className="rounded font-medium text-primary tabular-nums underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            {prescriberBranch.phone}
                          </a>
                        </p>
                      )}
                    </div>
                  </div>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={savingHold}
                    className="min-h-11 sm:min-h-7.5"
                    onClick={async () => {
                      setSavingHold(true)
                      try {
                        const ok = await toggleHoldPrescription(
                          selectedRx.prescription_id,
                          null
                        )
                        if (ok) {
                          toast.info("Prescription hold released.")
                        }
                      } finally {
                        setSavingHold(false)
                      }
                    }}
                  >
                    {savingHold ? "Releasing..." : "Release hold"}
                  </Button>
                </div>
              )}

              {/* F13 + F3: Responsive Stacked Dispensing Cards (< md) with Per-Row Allergy Highlighting */}
              <div className="divide-y divide-divider px-4 py-2 sm:px-5 md:hidden print:hidden">
                {selectedRx.items.map((item) => {
                  const rowConflict = checkAllergyConflict(
                    item.medication_name,
                    item.generic_class,
                    patient.allergies
                  )
                  return (
                  <div
                    key={item.item_id}
                    className={`space-y-2 py-3 first:pt-1.5 ${
                      rowConflict ? "-mx-2 rounded-lg bg-clinical-danger-soft/50 px-2" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="break-words text-sm font-semibold text-foreground">
                            {item.medication_name}
                          </p>
                          {rowConflict && (
                            <span className="inline-flex items-center gap-1 rounded bg-clinical-danger-soft px-1.5 py-0.5 text-xs font-semibold text-clinical-danger">
                              <ShieldWarningIcon
                                className="size-3 shrink-0"
                                weight="fill"
                              />
                              Conflicts: {rowConflict.allergen}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[13px] leading-relaxed text-pretty text-muted-foreground">
                          {item.instructions.replace(
                            /(\S+)\s+(\S+)$/,
                            "$1\u00A0$2"
                          )}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md bg-accent px-2 py-1 text-xs font-semibold text-accent-foreground tabular-nums">
                        Qty {item.quantity}
                      </span>
                    </div>
                    <p className="text-[13px] text-muted-foreground tabular-nums">
                      <span className="font-medium text-foreground">
                        {item.dosage}
                      </span>{" "}
                      · {item.duration_days}{" "}
                      {item.duration_days === 1 ? "day" : "days"} ·{" "}
                      {formatFrequencyPlain(item.frequency)}
                    </p>
                  </div>
                  )
                })}
              </div>

              <div className="hidden px-4 py-1.5 sm:px-5 md:block print:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="h-8 px-2.5">Medication</TableHead>
                      <TableHead className="h-8 px-2.5">Dosage</TableHead>
                      <TableHead className="h-8 px-2.5">Frequency</TableHead>
                      <TableHead className="h-8 px-2.5">Duration</TableHead>
                      <TableHead className="h-8 px-2.5">Qty</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedRx.items.map((item) => {
                      const rowConflict = checkAllergyConflict(
                        item.medication_name,
                        item.generic_class,
                        patient.allergies
                      )
                      return (
                      <TableRow
                        key={item.item_id}
                        className={
                          rowConflict
                            ? "bg-clinical-danger-soft/55 hover:bg-clinical-danger-soft/75"
                            : undefined
                        }
                      >
                        <TableCell className="px-2.5 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-medium text-foreground">
                              {item.medication_name}
                            </p>
                            {rowConflict && (
                              <span className="inline-flex items-center gap-1 rounded bg-clinical-danger-soft px-1.5 py-0.5 text-xs font-semibold text-clinical-danger">
                                <ShieldWarningIcon
                                  className="size-3 shrink-0"
                                  weight="fill"
                                />
                                Allergy: {rowConflict.allergen}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {item.instructions}
                          </p>
                        </TableCell>
                        <TableCell className="px-2.5 py-2 whitespace-nowrap">
                          {item.dosage}
                        </TableCell>
                        <TableCell className="px-2.5 py-2">
                          {formatFrequencyPlain(item.frequency)}
                        </TableCell>
                        <TableCell className="px-2.5 py-2 whitespace-nowrap">
                          {item.duration_days} days
                        </TableCell>
                        <TableCell className="px-2.5 py-2 font-semibold text-primary tabular-nums">
                          {item.quantity}
                        </TableCell>
                      </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>

              {selectedRx.status === "PENDING" ? (
                <>
                  {/* Hairline 3-Point Safety Checklist (Responsive Wrap on Narrow Mobile) */}
                  <div className="no-print space-y-2 border-t border-divider px-4 py-2.5 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="text-[13.5px] font-semibold whitespace-nowrap text-foreground">
                          Safety verification
                        </span>
                        <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                          {completedChecksCount}/3
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={loadingInteraction}
                        onClick={() => void handleRunInteractionCheck()}
                        className="min-h-11 shrink-0 whitespace-nowrap sm:min-h-8"
                      >
                        {loadingInteraction
                          ? "Checking..."
                          : "Interaction check"}
                      </Button>
                    </div>

                    {interactionCheck && (
                      <div
                        className={`space-y-2 rounded-lg border p-3 text-[13px] ${
                          interactionCheck.overallRisk === "ALERT"
                            ? "border-clinical-danger-border bg-clinical-danger-soft/75 text-foreground"
                            : interactionCheck.overallRisk === "CAUTION"
                              ? "border-clinical-amber-border bg-clinical-amber-soft/75 text-foreground"
                              : "border-clinical-emerald-border bg-clinical-emerald-soft/75 text-foreground"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">
                            {interactionCheck.overallRisk === "ALERT"
                              ? "Safety alert"
                              : interactionCheck.overallRisk === "CAUTION"
                                ? "Counseling caution"
                                : "Interaction check clear"}
                            :{" "}
                            <span className="font-normal">
                              {interactionCheck.headline}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setInteractionCheck(null)}
                            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7 sm:px-1.5"
                          >
                            Hide
                          </button>
                        </div>
                        <ul className="list-disc space-y-0.5 pl-4 text-foreground/90">
                          {interactionCheck.allergyFindings.map((f) => (
                            <li key={f}>{f}</li>
                          ))}
                        </ul>
                        <div className="divide-y divide-divider border-t border-divider pt-1">
                          {interactionCheck.interactionAndTiming.map((row) => (
                            <div
                              key={row.medication}
                              className="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:items-baseline sm:justify-between"
                            >
                              <span className="font-medium text-foreground">
                                {row.medication}
                              </span>
                              <span className="text-muted-foreground sm:text-right">
                                <strong className="font-medium text-primary">
                                  {row.timingRule}
                                </strong>{" "}
                                · {row.note}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="divide-y divide-divider">
                      {[
                        {
                          id: "chk-allergy",
                          checked: checkAllergy,
                          setChecked: setCheckAllergy,
                          text: selectedRx.allergy_override_reason
                            ? "Allergy override verified"
                            : "Allergies checked",
                          hint: selectedRx.allergy_override_reason
                            ? "Override logged"
                            : null,
                        },
                        {
                          id: "chk-dosage",
                          checked: checkDosage,
                          setChecked: setCheckDosage,
                          text: "Dose, frequency & qty verified",
                          hint: null as string | null,
                        },
                        {
                          id: "chk-counseling",
                          checked: checkCounseling,
                          setChecked: setCheckCounseling,
                          text: "Counseling slip reviewed",
                          hint: checkCounseling
                            ? "Reviewed"
                            : activeCounselingData
                              ? "Open slip"
                              : null,
                        },
                      ].map((row) => (
                        <div
                          key={row.id}
                          className="flex min-h-11 items-center justify-between gap-3 py-1.5 text-[13.5px] text-foreground lg:min-h-8 lg:py-1"
                        >
                          <label
                            htmlFor={row.id}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 transition-colors hover:text-primary"
                          >
                            <input
                              id={row.id}
                              type="checkbox"
                              checked={row.checked}
                              onChange={(e) => row.setChecked(e.target.checked)}
                              className="size-4 shrink-0 cursor-pointer accent-primary"
                            />
                            <span
                              className={
                                row.checked
                                  ? "font-medium text-foreground"
                                  : "text-muted-foreground"
                              }
                            >
                              {row.text}
                            </span>
                          </label>
                          {row.hint &&
                            (row.hint === "Open slip" ? (
                              <button
                                type="button"
                                onClick={() => setMobilePane("counseling")}
                                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded px-1.5 text-xs font-medium whitespace-nowrap text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:hidden"
                              >
                                Open slip &rarr;
                              </button>
                            ) : (
                              <span
                                className={`shrink-0 whitespace-nowrap text-xs font-medium ${
                                  row.hint === "Override logged"
                                    ? "text-clinical-danger"
                                    : row.hint === "Reviewed"
                                      ? "text-clinical-emerald"
                                      : "text-muted-foreground"
                                }`}
                              >
                                {row.hint}
                              </span>
                            ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
              </div>

              {selectedRx.status === "PENDING" ? (
                /* Pinned Confirm & Hold Footer at Bottom of Left Pane (P0 F3) */
                <div className="no-print mt-auto flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-divider bg-surface-subtle px-4 py-2.5 sm:px-5">
                  <span className="text-[13px] text-muted-foreground">
                    {activeHold
                      ? "On hold — awaiting doctor clarification."
                      : allChecksPassed
                        ? "Ready to dispense."
                        : ""}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={
                        hasSafetyEscalation ? "danger-outline" : "outline"
                      }
                      className="min-h-11 sm:min-h-9"
                      onClick={() => {
                        setHoldReason(activeHold?.reason ?? "")
                        setHoldDialogOpen(true)
                      }}
                    >
                      {activeHold ? "Edit hold" : "Hold & clarify"}
                    </Button>
                    <Button
                      type="button"
                      variant="clinical"
                      className="min-h-11 sm:min-h-9"
                      disabled={!allChecksPassed || Boolean(activeHold) || dispensing}
                      onClick={() => setDispenseConfirmOpen(true)}
                    >
                      {dispensing ? "Dispensing..." : "Confirm & dispense"}
                    </Button>
                  </div>
                </div>
              ) : (
                /* Post-Dispense Inline Handoff Banner */
                <div className="mt-auto shrink-0 border-t border-clinical-emerald-border bg-clinical-emerald-soft px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-clinical-emerald">
                      <CheckCircleIcon
                        className="size-4 shrink-0"
                        weight="fill"
                      />
                      <span>
                        Dispensed{" "}
                        {selectedRx.dispensed_at
                          ? formatShortTimestamp(selectedRx.dispensed_at)
                          : "and logged"}{" "}
                        · Saved to patient record.
                      </span>
                    </div>
                    <div className="no-print flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11 sm:min-h-8.5"
                        onClick={() => window.print()}
                      >
                        <PrinterIcon className="size-3.5" />
                        Print slip
                      </Button>
                      {state.prescriptions.some(
                        (p) =>
                          p.status === "PENDING" &&
                          p.prescription_id !== selectedRx.prescription_id
                      ) && (
                        <Button
                          size="sm"
                          variant="clinical"
                          className="min-h-11 sm:min-h-8.5"
                          onClick={() => {
                            const nextPending = state.prescriptions.find(
                              (p) =>
                                p.status === "PENDING" &&
                                p.prescription_id !== selectedRx.prescription_id
                            )
                            if (nextPending) {
                              setActivePrescriptionId(
                                nextPending.prescription_id
                              )
                              resetInspectionState()
                            }
                          }}
                        >
                          Next pending prescription
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT (col-span-5): Calm Model-2 Per-Drug Counseling Preview (EN | BM Toggle, Auto-Prints Both) */}
            <div
              className={`print-slip-card min-h-0 min-w-0 flex-col border-t border-divider bg-surface-subtle/50 xl:col-span-5 xl:flex xl:overflow-y-auto xl:border-t-0 print:col-span-1 print:flex print:overflow-visible print:bg-white ${
                mobilePane === "counseling" ? "flex border-t-0" : "hidden"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-4 py-3 sm:flex-nowrap sm:px-5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <h2 className="truncate text-[15px] font-semibold text-foreground">
                    Counseling slip
                  </h2>
                  <div
                    role="group"
                    aria-label="Counseling slip language"
                    className="no-print inline-flex shrink-0 items-center rounded-md bg-secondary p-0.5"
                  >
                    {(
                      [
                        { id: "en", label: "EN" },
                        { id: "bm", label: "BM" },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        aria-pressed={slipLang === lang.id}
                        onClick={() => setSlipLang(lang.id)}
                        className={`min-h-8 cursor-pointer rounded px-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-6.5 ${
                          slipLang === lang.id
                            ? "bg-card font-semibold text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeCounselingData && (
                  <div className="no-print flex shrink-0 items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      aria-label="Copy EN and BM counseling slip"
                      title="Copy EN & BM slip"
                      className="min-h-11 px-2.5 sm:min-h-8 sm:px-2"
                      onClick={() => {
                        const txt = [
                          `[EN] ${activeCounselingData.summaryEn}`,
                          `[BM] ${activeCounselingData.summaryBm}`,
                          ...(activeCounselingData.keyPrecautions.length > 0
                            ? [
                                `Precautions: ${activeCounselingData.keyPrecautions.join(" ; ")}`,
                              ]
                            : []),
                          `Missed Dose (EN): ${activeCounselingData.missedDoseEn}`,
                          `Dos Terlepas (BM): ${activeCounselingData.missedDoseBm}`,
                        ].join("\n")
                        void navigator.clipboard?.writeText(txt)
                        if (selectedRx.status === "PENDING") {
                          setCheckCounseling(true)
                        }
                        toast.success(
                          selectedRx.status === "PENDING"
                            ? "EN/BM counseling slip copied & Step 3 checked."
                            : "EN/BM counseling slip copied."
                        )
                      }}
                    >
                      <CopyIcon className="size-3.5" />
                      <span className="sr-only">Copy</span>
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      className="min-h-11 sm:min-h-8"
                      onClick={() => {
                        if (selectedRx.status === "PENDING") {
                          setCheckCounseling(true)
                        }
                        window.print()
                      }}
                    >
                      <PrinterIcon className="size-3.5 text-primary" />
                      Print
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                {loadingGuide ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5 rounded-md bg-background p-3">
                      <Skeleton className="h-3.5 w-32" />
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-5/6" />
                    </div>
                    <div className="space-y-1.5 rounded-md bg-accent p-3">
                      <Skeleton className="h-3.5 w-36" />
                      <Skeleton className="h-4 w-full" />
                    </div>
                  </div>
                ) : (
                  activeCounselingData && (
                    <>
                      <div className="space-y-4">
                        {/* Precautions Shown ONLY When Allergies / Override / Tailored Alerts Exist */}
                        {activeCounselingData.keyPrecautions.length > 0 && (
                          <div className="space-y-1.5 rounded-lg border border-clinical-amber-border/70 bg-clinical-amber-soft/50 px-3 py-2.5">
                            <p className="text-[13px] font-semibold text-foreground">
                              Precautions
                            </p>
                            <ul className="list-disc space-y-1 pl-4 text-[13px] leading-snug text-foreground/90">
                              {activeCounselingData.keyPrecautions.map(
                                (tip, idx) => (
                                  <li key={idx}>{tip}</li>
                                )
                              )}
                            </ul>
                          </div>
                        )}

                        {/* ENGLISH LABEL BLOCK (Visible on EN tab & Always Printed) */}
                        <div
                          className={
                            slipLang === "en"
                              ? "space-y-3"
                              : "hidden space-y-3 print:block"
                          }
                        >
                          <p className="hidden text-[13px] font-semibold text-foreground print:block">
                            English medication guide
                          </p>
                          {counselingGuide ? (
                            <p className="text-sm leading-relaxed text-pretty text-foreground/90">
                              {counselingGuide.data.summaryEn}
                            </p>
                          ) : (
                            <ul className="divide-y divide-divider">
                              {selectedRx.items.map((item) => (
                                <li
                                  key={`en-${item.item_id}`}
                                  className="space-y-0.5 py-2.5 first:pt-0 last:pb-0"
                                >
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-sm font-medium text-foreground">
                                      {item.medication_name}
                                    </span>
                                    <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                                      {item.duration_days}{" "}
                                      {item.duration_days === 1
                                        ? "day"
                                        : "days"}
                                    </span>
                                  </div>
                                  <p className="text-[13px] leading-snug text-muted-foreground">
                                    {item.instructions}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          )}
                          <p className="border-t border-divider pt-3 text-[13px] leading-snug text-muted-foreground">
                            <strong className="font-medium text-foreground">
                              Missed dose:
                            </strong>{" "}
                            {activeCounselingData.missedDoseEn}
                          </p>
                        </div>

                        {/* BAHASA MELAYU LABEL BLOCK (Visible on BM tab & Always Printed) */}
                        <div
                          className={
                            slipLang === "bm"
                              ? "space-y-3"
                              : "hidden space-y-3 print:block print:border-t print:border-divider print:pt-3"
                          }
                        >
                          <p className="hidden text-[13px] font-semibold text-primary print:block">
                            Panduan Bahasa Melayu
                          </p>
                          {counselingGuide ? (
                            <p className="text-sm leading-relaxed text-pretty text-foreground/90">
                              {counselingGuide.data.summaryBm}
                            </p>
                          ) : (
                            <ul className="divide-y divide-divider">
                              {selectedRx.items.map((item) => (
                                <li
                                  key={`bm-${item.item_id}`}
                                  className="space-y-0.5 py-2.5 first:pt-0 last:pb-0"
                                >
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-sm font-medium text-foreground">
                                      {item.medication_name}
                                    </span>
                                    <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                                      {item.duration_days} hari
                                    </span>
                                  </div>
                                  <p className="text-[13px] leading-snug text-muted-foreground">
                                    {translateMedicationInstructionBm(
                                      item.medication_name,
                                      item.instructions,
                                      item.duration_days
                                    )}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          )}
                          <p className="border-t border-divider pt-3 text-[13px] leading-snug text-muted-foreground">
                            <strong className="font-medium text-foreground">
                              Terlupa dos:
                            </strong>{" "}
                            {activeCounselingData.missedDoseBm}
                          </p>
                        </div>
                      </div>

                      {selectedRx.status === "PENDING" && (
                        <div className="no-print flex items-center justify-between gap-2 border-t border-divider pt-3 text-xs text-muted-foreground">
                          <span>Prints in both EN &amp; BM</span>
                          <div className="flex items-center gap-3">
                            {counselingGuide && (
                              <button
                                type="button"
                                onClick={() => setCounselingGuide(null)}
                                className="inline-flex min-h-11 cursor-pointer items-center rounded font-medium text-muted-foreground hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={loadingGuide}
                              onClick={handleGenerateCounselingGuide}
                              className="inline-flex min-h-11 cursor-pointer items-center rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60 sm:min-h-7"
                            >
                              {loadingGuide ? "Tailoring..." : "Tailor wording"}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        <Card size="sm">
          <CardContent className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-clinical-emerald-soft text-clinical-emerald">
              <CheckCircleIcon className="size-5" weight="fill" />
            </div>
            <p className="text-[15px] font-semibold text-foreground">
              {statusFilter === "PENDING"
                ? "All pending prescriptions dispensed"
                : "No prescriptions match this filter"}
            </p>
            <p className="text-sm text-muted-foreground">
              {statusFilter === "PENDING"
                ? `All ${network.shortName} prescriptions have completed safety verification.`
                : "Switch the queue filter above to inspect another prescription."}
            </p>
            {statusFilter !== "ALL" && (
              <Button
                size="sm"
                variant="outline"
                className="min-h-10 sm:min-h-8.5"
                onClick={() => handleFilterChange("ALL")}
              >
                Show all {state.prescriptions.length} prescriptions
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* P0 F3: PHARMACIST HOLD & CLARIFY WITH PRESCRIBING DOCTOR DIALOG */}
      <Dialog open={holdDialogOpen} onOpenChange={setHoldDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-clinical-danger">
              <PauseCircleIcon className="size-5 shrink-0" weight="fill" />
              Hold prescription &amp; clarify with doctor
            </DialogTitle>
            <DialogDescription>
              Pause dispensing for{" "}
              <strong className="clinical-code text-foreground">
                {selectedRx?.rx_code}
              </strong>{" "}
              ({selectedRx?.patient_name}) until{" "}
              <strong className="text-foreground">
                {selectedRx?.doctor_name}
              </strong>{" "}
              confirms clinical safety.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="rx-hold-reason"
                className="block text-[13px] font-medium text-foreground"
              >
                Reason for clinical hold
              </label>
              <Input
                id="rx-hold-reason"
                value={holdReason}
                onChange={(e) => setHoldReason(e.target.value)}
                placeholder="e.g. Confirm allergy override or dosage adjustment with doctor"
                className="h-10 text-sm"
              />
            </div>

            {prescriberBranch && (
              <div className="flex items-center justify-between gap-2 border-t border-divider pt-2.5 text-[13px]">
                <span className="truncate text-muted-foreground">
                  {prescriberBranch.name}
                </span>
                <a
                  href={`tel:${prescriberBranch.phone.replace(/[^0-9+]/g, "")}`}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded font-semibold text-primary tabular-nums hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                >
                  <PhoneCallIcon className="size-3.5" weight="fill" />
                  {prescriberBranch.phone}
                </a>
              </div>
            )}
          </div>

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={() => setHoldDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11 sm:min-h-9"
              disabled={
                holdReason.trim().length < 5 || !selectedRx || savingHold
              }
              onClick={async () => {
                if (!selectedRx) return
                setSavingHold(true)
                try {
                  const ok = await toggleHoldPrescription(
                    selectedRx.prescription_id,
                    holdReason.trim()
                  )
                  if (ok) {
                    setHoldDialogOpen(false)
                    toast.warning(
                      `${selectedRx.rx_code} placed on hold and saved across pharmacy terminals.`
                    )
                  }
                } finally {
                  setSavingHold(false)
                }
              }}
            >
              {savingHold ? "Saving hold..." : "Place prescription on hold"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* P0 F4: FINAL DISPENSE CONFIRMATION DIALOG (Mirrors Doctor Allergy Override Warning) */}
      <AlertDialog
        open={dispenseConfirmOpen}
        onOpenChange={(open) => {
          if (!dispensing) setDispenseConfirmOpen(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Confirm medication dispense ({selectedRx?.rx_code})?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This marks{" "}
              <strong className="text-foreground">
                {selectedRx?.items.length ?? 0}{" "}
                {(selectedRx?.items.length ?? 0) === 1
                  ? "medication"
                  : "medications"}
              </strong>{" "}
              as dispensed for{" "}
              <strong className="text-foreground">
                {selectedRx?.patient_name}
              </strong>{" "}
              and saves a dispensing record.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {(selectedRx?.allergy_override_reason ||
            conflictingDispenseItems.length > 0) && (
            <div
              role="alert"
              className="space-y-1.5 rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3.5 py-2.5 text-[13px] text-clinical-danger"
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <ShieldWarningIcon className="size-4 shrink-0" weight="fill" />
                <span>Allergy override verification required</span>
              </p>
              {conflictingDispenseItems.length > 0 && (
                <p className="text-foreground">
                  Conflicting medication:{" "}
                  <strong>
                    {conflictingDispenseItems
                      .map((i) => i.medication_name)
                      .join(", ")}
                  </strong>
                </p>
              )}
              {selectedRx?.allergy_override_reason && (
                <p className="text-foreground">
                  Doctor justification:{" "}
                  <span className="font-medium">
                    &ldquo;{selectedRx.allergy_override_reason}&rdquo;
                  </span>
                </p>
              )}
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={dispensing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={
                selectedRx?.allergy_override_reason ||
                conflictingDispenseItems.length > 0
                  ? "destructive"
                  : "clinical"
              }
              disabled={dispensing}
              onClick={() => void handleConfirmDispense()}
            >
              {dispensing ? "Dispensing..." : "Confirm & dispense"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
