"use client"

import * as React from "react"
import {
  EyeIcon,
  EyeSlashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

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
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { formatShortName } from "@/lib/format"
import type { UserRole } from "@/types/domain"

const ROLE_LABELS: Record<UserRole, string> = {
  PATIENT: "Patient",
  DOCTOR: "Doctor",
  PHARMACIST: "Pharmacist",
  ADMIN: "Clinic Admin",
}

interface AddAccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AddAccountDialog({
  open,
  onOpenChange,
}: AddAccountDialogProps) {
  const { signInWithCredentials, clinicSettings } = useHealthPulse()
  const networkShort = clinicSettings.network_profile.shortName

  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [showPwd, setShowPwd] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  const [pendingMfa, setPendingMfa] = React.useState<{
    role: UserRole
    label: string
    personName: string
    challengeId: string
    deliveryChannel: string
  } | null>(null)
  const [mfaCode, setMfaCode] = React.useState("")
  const [mfaError, setMfaError] = React.useState<string | null>(null)
  const [showMfaHelp, setShowMfaHelp] = React.useState(false)

  const resetForm = React.useCallback(() => {
    setEmail("")
    setPassword("")
    setShowPwd(false)
    setError(null)
    setPendingMfa(null)
    setMfaCode("")
    setMfaError(null)
    setShowMfaHelp(false)
    setSubmitting(false)
  }, [])

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) resetForm()
    onOpenChange(nextOpen)
  }

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanEmail = email.trim().toLowerCase()
    const cleanPwd = password.trim()
    if (!cleanEmail.includes("@") || cleanPwd.length < 6) {
      setError(
        `Enter a valid ${networkShort} email and password (min. 6 characters).`
      )
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const result = await signInWithCredentials({
        email: cleanEmail,
        password: cleanPwd,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (result.mfaRequired) {
        setPendingMfa({
          role: result.user.role,
          label: ROLE_LABELS[result.user.role],
          personName: result.user.fullName,
          challengeId: result.challengeId,
          deliveryChannel: result.deliveryChannel,
        })
        setMfaCode("")
        setMfaError(null)
        setShowMfaHelp(false)
        return
      }
      toast.success(
        `Added & switched to ${result.user.fullName} (${ROLE_LABELS[result.user.role]}).`
      )
      handleOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingMfa) return
    const cleanOtp = mfaCode.trim()
    if (cleanOtp.length !== 6) {
      setMfaError("Enter the 6-digit verification code issued for this sign-in.")
      return
    }

    setSubmitting(true)
    setMfaError(null)
    try {
      const result = await signInWithCredentials({
        email: email.trim().toLowerCase(),
        password: password.trim(),
        challengeId: pendingMfa.challengeId,
        mfaCode: cleanOtp,
      })
      if (!result.ok) {
        setMfaError(result.error)
        return
      }
      toast.success(
        `Verified & switched to ${formatShortName(pendingMfa.personName)} (${pendingMfa.label}).`
      )
      handleOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8">
            {pendingMfa ? "Two-factor verification" : "Sign in another account"}
          </DialogTitle>
          <DialogDescription>
            {pendingMfa
              ? `Enter the single-use 6-digit code issued for ${formatShortName(pendingMfa.personName)} (${pendingMfa.label}).`
              : "Your current signed-in session stays active so you can switch between roles in one click."}
          </DialogDescription>
        </DialogHeader>

        {pendingMfa ? (
          <form onSubmit={handleVerifyMfa} className="space-y-4">
            <div className="rounded-lg border border-border bg-surface-subtle px-3.5 py-3 text-[13px]">
              <p className="font-semibold text-foreground">
                Staff verification required ({pendingMfa.label})
              </p>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                Enter the 6-digit verification code sent to your staff email or
                authenticator. Valid for 5 minutes.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="add-acct-mfa"
                  className="block text-[13.5px] font-medium text-foreground"
                >
                  6-digit verification code
                </label>
                <button
                  type="button"
                  onClick={() => setShowMfaHelp((prev) => !prev)}
                  className="cursor-pointer text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Didn&apos;t receive a code?
                </button>
              </div>
              <Input
                id="add-acct-mfa"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={mfaCode}
                onChange={(e) => {
                  setMfaCode(e.target.value.replace(/[^0-9]/g, ""))
                  setMfaError(null)
                }}
                aria-invalid={Boolean(mfaError)}
                aria-describedby={mfaError ? "add-acct-mfa-error" : undefined}
                className="clinical-code min-h-11 tracking-widest sm:min-h-9"
              />
              {showMfaHelp && (
                <p className="rounded-md bg-surface-subtle px-3 py-2 text-xs text-muted-foreground">
                  Check your clinic email inbox or spam folder, or click Back to
                  request a new 6-digit code.
                </p>
              )}
            </div>

            {mfaError && (
              <div
                id="add-acct-mfa-error"
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2 text-xs text-clinical-danger"
              >
                <WarningCircleIcon
                  className="mt-0.5 size-4 shrink-0"
                  weight="fill"
                />
                <span>{mfaError}</span>
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={submitting}
                onClick={() => {
                  setPendingMfa(null)
                  setMfaCode("")
                  setMfaError(null)
                }}
              >
                Back
              </Button>
              <Button
                type="submit"
                variant="clinical"
                className="min-h-11 sm:min-h-9"
                disabled={submitting}
              >
                {submitting ? "Verifying..." : "Verify & switch"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleSignIn} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="add-acct-email"
                className="block text-[13.5px] font-medium text-foreground"
              >
                Email address
              </label>
              <Input
                id="add-acct-email"
                type="email"
                autoComplete="username"
                placeholder="name@clinic.my"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  setError(null)
                }}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "add-acct-error" : undefined}
                className="min-h-11 sm:min-h-9"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="add-acct-password"
                className="block text-[13.5px] font-medium text-foreground"
              >
                Password
              </label>
              <div className="relative">
                <Input
                  id="add-acct-password"
                  type={showPwd ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter account password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    setError(null)
                  }}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "add-acct-error" : undefined}
                  className="min-h-11 pr-11 sm:min-h-9 sm:pr-10"
                />
                <button
                  type="button"
                  aria-label={showPwd ? "Hide password" : "Show password"}
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute inset-y-0 right-0 inline-flex w-11 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-9"
                >
                  {showPwd ? (
                    <EyeSlashIcon className="size-4" />
                  ) : (
                    <EyeIcon className="size-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                id="add-acct-error"
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2 text-xs text-clinical-danger"
              >
                <WarningCircleIcon
                  className="mt-0.5 size-4 shrink-0"
                  weight="fill"
                />
                <span>{error}</span>
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={submitting}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="clinical"
                className="min-h-11 sm:min-h-9"
                disabled={submitting}
              >
                {submitting ? "Signing in..." : "Sign in & switch"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
