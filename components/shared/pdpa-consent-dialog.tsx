"use client"

import * as React from "react"
import { LockKeyIcon } from "@phosphor-icons/react"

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
import { Switch } from "@/components/ui/switch"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { formatShortTimestamp } from "@/lib/format"
import type { Patient } from "@/types/domain"

function PdpaConsentFormBody({
  patient,
  triageOptIn,
  smsOptIn,
  onTriageChange,
  onSmsChange,
  onClose,
}: {
  patient: Patient
  triageOptIn: boolean
  smsOptIn: boolean
  onTriageChange: (next: boolean) => void
  onSmsChange: (next: boolean) => void
  onClose: () => void
}) {
  const { state, clinicSettings, updatePdpaConsent } = useHealthPulse()
  const network = clinicSettings.network_profile

  const handleSave = () => {
    updatePdpaConsent(patient.patient_id, {
      consentTriageAi: triageOptIn,
      consentSmsReminders: smsOptIn,
    })
    onClose()
  }

  const handleTurnOffAllOptional = () => {
    onTriageChange(false)
    onSmsChange(false)
    updatePdpaConsent(patient.patient_id, {
      consentTriageAi: false,
      consentSmsReminders: false,
    })
    onClose()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">Privacy &amp; consent</DialogTitle>
        <DialogDescription>
          PDPA 2010 preferences (
          {patient.pdpa_consent_at
            ? `updated ${formatShortTimestamp(patient.pdpa_consent_at)}`
            : "active"}
          ). Optional items can be turned off anytime without affecting booking.
        </DialogDescription>
      </DialogHeader>

      <div className="max-h-[54dvh] divide-y divide-divider overflow-y-auto rounded-lg border border-border bg-card">
        <div className="flex items-start justify-between gap-3 p-3.5 sm:gap-4 sm:p-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="pdpa-switch-emr"
                className="text-sm font-semibold text-foreground"
              >
                1. Essential medical record
              </label>
              <Badge variant="verified">Required</Badge>
            </div>
            <p className="text-[13.5px] leading-relaxed text-muted-foreground">
              Shares your visit notes, allergies, and prescriptions across{" "}
              {state.branches.length} {network.shortName} clinics for treating
              clinicians only.
            </p>
          </div>
          <div className="flex min-h-10 min-w-11 shrink-0 items-center justify-end">
            <Switch id="pdpa-switch-emr" checked={true} disabled />
          </div>
        </div>

        <div className="flex items-start justify-between gap-3 p-3.5 sm:gap-4 sm:p-4">
          <div className="space-y-1">
            <label
              htmlFor="pdpa-switch-triage"
              className="cursor-pointer text-sm font-semibold text-foreground"
            >
              2. Symptom guidance screening
            </label>
            <p className="text-[13.5px] leading-relaxed text-muted-foreground">
              Optional. NRIC, phone, and email are hidden before screening.
              Direct doctor booking stays open if off.
            </p>
          </div>
          <div className="flex min-h-10 min-w-11 shrink-0 items-center justify-end">
            <Switch
              id="pdpa-switch-triage"
              checked={triageOptIn}
              onCheckedChange={(checked) => onTriageChange(Boolean(checked))}
            />
          </div>
        </div>

        <div className="flex items-start justify-between gap-3 p-3.5 sm:gap-4 sm:p-4">
          <div className="space-y-1">
            <label
              htmlFor="pdpa-switch-sms"
              className="cursor-pointer text-sm font-semibold text-foreground"
            >
              3. Visit &amp; refill reminders
            </label>
            <p className="text-[13.5px] leading-relaxed text-muted-foreground">
              Optional. Sends reminders 24 hours before booked visits. Never
              shared with third parties.
            </p>
          </div>
          <div className="flex min-h-10 min-w-11 shrink-0 items-center justify-end">
            <Switch
              id="pdpa-switch-sms"
              checked={smsOptIn}
              onCheckedChange={(checked) => onSmsChange(Boolean(checked))}
            />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <LockKeyIcon className="size-3.5 shrink-0 text-clinical-emerald" />
        <span>Changes are recorded automatically.</span>
      </div>

      <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button
          variant="outline"
          className="min-h-11 w-full sm:min-h-9 sm:w-auto"
          onClick={handleTurnOffAllOptional}
        >
          Turn off all optional
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          <Button
            variant="outline"
            className="min-h-11 w-full sm:min-h-9 sm:w-auto"
            onClick={onClose}
          >
            Keep current
          </Button>
          <Button
            variant="clinical"
            className="min-h-11 w-full sm:min-h-9 sm:w-auto"
            onClick={handleSave}
          >
            Save preferences
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

export function PdpaConsentDialog({
  open,
  onOpenChange,
  patient,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  patient: Patient
}) {
  const [draftTriage, setDraftTriage] = React.useState<boolean | null>(null)
  const [draftSms, setDraftSms] = React.useState<boolean | null>(null)

  const handleOpenChange = (nextOpen: boolean) => {
    setDraftTriage(null)
    setDraftSms(null)
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <PdpaConsentFormBody
          patient={patient}
          triageOptIn={draftTriage ?? patient.consent_triage_ai}
          smsOptIn={draftSms ?? patient.consent_sms_reminders}
          onTriageChange={setDraftTriage}
          onSmsChange={setDraftSms}
          onClose={() => handleOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
