"use client"

import * as React from "react"
import {
  EyeIcon,
  EyeSlashIcon,
  LockKeyIcon,
  ShieldCheckIcon,
  SignInIcon,
  UserPlusIcon,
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
  const { signInWithCredentials } = useHealthPulse()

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
    authenticatorCode?: string
  } | null>(null)
  const [mfaCode, setMfaCode] = React.useState("")
  const [mfaError, setMfaError] = React.useState<string | null>(null)

  const resetForm = React.useCallback(() => {
    setEmail("")
    setPassword("")
    setShowPwd(false)
    setError(null)
    setPendingMfa(null)
    setMfaCode("")
    setMfaError(null)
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
      setError("Enter a valid Harmoni Care email and password (min. 6 characters).")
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
          authenticatorCode: result.authenticatorCode,
        })
        setMfaCode("")
        setMfaError(null)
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
          <DialogTitle className="flex items-center gap-2 pr-8">
            {pendingMfa ? (
              <>
                <LockKeyIcon className="size-4.5 text-primary" weight="bold" />
                Two-factor verification
              </>
            ) : (
              <>
                <UserPlusIcon className="size-4.5 text-primary" weight="bold" />
                Sign in another account
              </>
            )}
          </DialogTitle>
          <DialogDescription>
            {pendingMfa
              ? `Enter the single-use 6-digit code issued for ${formatShortName(pendingMfa.personName)} (${pendingMfa.label}).`
              : "Your current signed-in session stays active so you can switch between roles in one click."}
          </DialogDescription>
        </DialogHeader>

        {pendingMfa ? (
          <form onSubmit={handleVerifyMfa} className="space-y-4">
            <div className="space-y-2 rounded-lg border border-border bg-surface-subtle p-3.5 text-xs">
              <p className="font-semibold text-foreground">
                Staff verification required ({pendingMfa.label})
              </p>
              <p className="leading-relaxed text-muted-foreground">
                Delivered via {pendingMfa.deliveryChannel}. Valid for 5 minutes.
              </p>
              {pendingMfa.authenticatorCode && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
                  <span className="text-muted-foreground">
                    One-time code:{" "}
                    <strong className="clinical-code text-sm tracking-wider text-primary">
                      {pendingMfa.authenticatorCode}
                    </strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">
                      Single-use · 5 min
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaCode(pendingMfa.authenticatorCode ?? "")
                        setMfaError(null)
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center rounded border border-border bg-surface-subtle px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7 sm:px-2"
                    >
                      Fill code
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="add-acct-mfa"
                className="block text-xs font-medium text-foreground"
              >
                6-digit verification code
              </label>
              <Input
                id="add-acct-mfa"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="Enter 6-digit code"
                value={mfaCode}
                onChange={(e) => {
                  setMfaCode(e.target.value.replace(/[^0-9]/g, ""))
                  setMfaError(null)
                }}
                aria-invalid={Boolean(mfaError)}
                aria-describedby={mfaError ? "add-acct-mfa-error" : undefined}
                className="clinical-code min-h-11 tracking-widest sm:min-h-9"
              />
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
                <ShieldCheckIcon className="size-4" />
                {submitting ? "Verifying..." : "Verify & switch"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleSignIn} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="add-acct-email"
                className="block text-xs font-medium text-foreground"
              >
                Email address
              </label>
              <Input
                id="add-acct-email"
                type="email"
                autoComplete="username"
                placeholder="name@harmonicare.my"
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
                className="block text-xs font-medium text-foreground"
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
                <SignInIcon className="size-4" />
                {submitting ? "Signing in..." : "Sign in & switch"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
