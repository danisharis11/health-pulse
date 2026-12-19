"use client"

import * as React from "react"
import { PhoneCallIcon, WarningCircleIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const { network_profile, emergency_contact } = FALLBACK_CLINIC_SETTINGS

  React.useEffect(() => {
    console.error("[HealthPulse] Unhandled workspace error:", error)
  }, [error])

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-10 text-foreground">
      <div
        role="alert"
        className="w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-6 shadow-xs"
      >
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-clinical-danger">
            <WarningCircleIcon className="size-4 shrink-0" weight="fill" />
            <span>{network_profile.shortName} · HealthPulse</span>
          </div>
          <h1 className="font-heading text-lg font-semibold tracking-tight text-foreground">
            Something went wrong loading this page
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Your medical records remain safe and unchanged. Try reloading this
            view, or call our reception desk if you need immediate assistance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="clinical"
            className="min-h-11 sm:min-h-9"
            onClick={() => reset()}
          >
            Try again
          </Button>
          <a
            href={`tel:${emergency_contact.emergencyNumber}`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-clinical-danger-border bg-clinical-danger-soft px-3.5 text-sm font-semibold text-clinical-danger transition-colors hover:bg-clinical-danger-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
          >
            <PhoneCallIcon className="size-4 shrink-0" weight="fill" />
            <span>Emergency {emergency_contact.emergencyNumber}</span>
          </a>
        </div>

        <p className="border-t border-divider pt-3 text-xs leading-relaxed text-muted-foreground">
          Medical emergency? Call{" "}
          <span className="font-semibold text-clinical-danger tabular-nums">
            {emergency_contact.emergencyNumber}
          </span>{" "}
          or go to {emergency_contact.hospitalName} (
          {emergency_contact.hospitalShort} ·{" "}
          <span className="font-medium text-foreground tabular-nums">
            {emergency_contact.phone}
          </span>
          ).
        </p>
      </div>
    </div>
  )
}
