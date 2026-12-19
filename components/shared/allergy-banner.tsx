import { CheckCircleIcon, ShieldWarningIcon } from "@phosphor-icons/react"
import { cn } from "cn"

import type { Patient } from "@/types/domain"

function formatSeverity(severity: string): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1).toLowerCase()
}

export function AllergyBanner({
  patient,
  branchName,
}: {
  patient: Patient
  branchName?: string
}) {
  const hasAllergies = patient.allergies.length > 0
  const hasSevere = patient.allergies.some((a) => a.severity === "SEVERE")

  return (
    <div
      role="region"
      aria-label="Patient identity and recorded drug allergies"
      className={cn(
        "flex flex-col gap-2 overflow-hidden rounded-xl border border-border bg-card px-4 py-2.5 shadow-2xs lg:sticky lg:top-12 lg:z-20 lg:flex-row lg:items-center lg:justify-between lg:gap-3",
        hasSevere
          ? "border-l-[3px] border-l-clinical-danger"
          : hasAllergies
            ? "border-l-[3px] border-l-clinical-amber"
            : ""
      )}
    >
      {/* Left: Quiet Patient Identity — Masked NRIC visible at ALL viewports for safe verification (F4) */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[14px] font-semibold text-foreground">
          {patient.full_name}
        </span>
        <span className="clinical-code rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
          {patient.mrn}
        </span>
        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {patient.age}y · {patient.gender} · {patient.blood_type}
        </span>
        <span className="text-xs whitespace-nowrap text-muted-foreground">
          IC{" "}
          <span className="clinical-code font-medium text-foreground">
            {patient.ic_masked}
          </span>
        </span>
        {branchName && (
          <span className="hidden truncate text-xs text-muted-foreground 2xl:inline">
            {branchName}
          </span>
        )}
      </div>

      {hasAllergies ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg px-2.5 py-1 text-[12.5px]",
            hasSevere
              ? "bg-clinical-danger-soft text-clinical-danger"
              : "bg-clinical-amber-soft text-clinical-amber"
          )}
        >
          <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold">
            <ShieldWarningIcon className="size-4 shrink-0" weight="fill" />
            {hasSevere ? "Severe allergy:" : "Allergy:"}
          </span>
          {patient.allergies.map((allergy) => (
            <span
              key={allergy.allergen}
              className="inline-flex flex-wrap items-center gap-x-1"
            >
              <strong className="font-medium">{allergy.allergen}</strong>
              <span className="opacity-85">
                ({allergy.reaction} · {formatSeverity(allergy.severity)})
              </span>
            </span>
          ))}
        </div>
      ) : (
        <div className="inline-flex w-fit shrink-0 items-center gap-1.5 text-[13px] font-medium text-clinical-emerald">
          <CheckCircleIcon className="size-4 shrink-0" weight="fill" />
          <span>No known drug allergies</span>
        </div>
      )}
    </div>
  )
}
