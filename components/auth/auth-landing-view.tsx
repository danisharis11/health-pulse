"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import {
  EyeIcon,
  EyeSlashIcon,
  HeartbeatIcon,
  MoonIcon,
  PhoneCallIcon,
  SunIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { MotionReveal } from "@/components/shared/motion-reveal"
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
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { formatShortName } from "@/lib/format"
import type { UserRole } from "@/types/domain"

const ROLE_LABELS: Record<UserRole, string> = {
  PATIENT: "Patient",
  DOCTOR: "Doctor",
  PHARMACIST: "Pharmacist",
  ADMIN: "Clinic Admin",
}

function parseNhsDobToIso(
  dayRaw: string,
  monthRaw: string,
  yearRaw: string
): { iso: string | null; error: string | null } {
  const dStr = dayRaw.trim()
  const mStr = monthRaw.trim()
  const yStr = yearRaw.trim()
  if (!dStr || !mStr || !yStr) {
    return { iso: null, error: "Enter day, month, and 4-digit year." }
  }
  const day = Number(dStr)
  const month = Number(mStr)
  const year = Number(yStr)
  const now = new Date()
  const currentYear = now.getFullYear()

  if (
    !Number.isInteger(day) ||
    !Number.isInteger(month) ||
    !Number.isInteger(year) ||
    yStr.length !== 4 ||
    year < 1900 ||
    year > currentYear ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return { iso: null, error: "Enter a valid birth date (DD / MM / YYYY)." }
  }

  const candidate = new Date(Date.UTC(year, month - 1, day))
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return { iso: null, error: "That calendar date does not exist." }
  }

  const todayUtc = Date.UTC(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  )
  if (candidate.getTime() > todayUtc) {
    return { iso: null, error: "Date of birth cannot be in the future." }
  }

  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  return { iso, error: null }
}

export function AuthLandingView() {
  const { resolvedTheme, setTheme } = useTheme()
  const {
    publicBranches,
    publicClinicSettings,
    signInWithCredentials,
    registerPatient,
  } = useHealthPulse()

  const pilotBranchId =
    publicBranches.find((b) => b.is_pilot)?.branch_id ??
    publicBranches[0]?.branch_id ??
    ""

  const [tab, setTab] = React.useState<"login" | "register">("login")
  const [forgotOpen, setForgotOpen] = React.useState(false)
  const [regStep, setRegStep] = React.useState<1 | 2>(1)

  // Sign-in state
  const [loginEmail, setLoginEmail] = React.useState("")
  const [loginPassword, setLoginPassword] = React.useState("")
  const [showLoginPwd, setShowLoginPwd] = React.useState(false)
  const [loginError, setLoginError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  // Staff 2FA state
  const [pendingMfa, setPendingMfa] = React.useState<{
    role: UserRole
    label: string
    personName: string
    challengeId: string
    expiresInSec: number
    deliveryChannel: string
    authenticatorCode?: string
  } | null>(null)
  const [mfaCode, setMfaCode] = React.useState("")
  const [mfaError, setMfaError] = React.useState<string | null>(null)

  // Patient registration state (PDPA 2010 — zero pre-checked toggles, NHS 3-field DOB)
  const [regName, setRegName] = React.useState("")
  const [regEmail, setRegEmail] = React.useState("")
  const [regPhone, setRegPhone] = React.useState("")
  const [regDobDay, setRegDobDay] = React.useState("")
  const [regDobMonth, setRegDobMonth] = React.useState("")
  const [regDobYear, setRegDobYear] = React.useState("")
  const [regGender, setRegGender] = React.useState<"" | "Female" | "Male">("")
  const [regBloodType, setRegBloodType] = React.useState<
    "O+" | "O-" | "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "Unknown"
  >("Unknown")
  const [regBranchId, setRegBranchId] = React.useState("")
  const effectiveRegBranchId = regBranchId || pilotBranchId
  const [regAllergy, setRegAllergy] = React.useState("")
  const [regPassword, setRegPassword] = React.useState("")
  const [showRegPwd, setShowRegPwd] = React.useState(false)
  const [regConsentEmr, setRegConsentEmr] = React.useState(false)
  const [regConsentTriage, setRegConsentTriage] = React.useState(false)
  const [regConsentSms, setRegConsentSms] = React.useState(false)
  const [regError, setRegError] = React.useState<string | null>(null)
  const [regFieldErrors, setRegFieldErrors] = React.useState<
    Record<string, string>
  >({})

  const clearRegFieldError = (key: string) => {
    setRegFieldErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
    if (regError) setRegError(null)
  }

  const validateRegisterStep1 = (): string | null => {
    const errors: Record<string, string> = {}
    if (regName.trim().length < 3) {
      errors.regName = "Enter your full name as shown on your NRIC."
    }
    const dobCheck = parseNhsDobToIso(regDobDay, regDobMonth, regDobYear)
    if (dobCheck.error) {
      errors.regDob = dobCheck.error
    }
    if (!regGender) {
      errors.regGender = "Select your gender for clinical records."
    }
    if (!regEmail.trim().includes("@")) {
      errors.regEmail = "Enter a valid email address."
    }
    if (regPassword.trim().length < 8) {
      errors.regPassword = "Use at least 8 characters."
    }

    if (Object.keys(errors).length > 0 || !dobCheck.iso) {
      setRegFieldErrors(errors)
      const firstIdMap: Record<string, string> = {
        regName: "landing-reg-name",
        regDob: "landing-reg-dob-day",
        regGender: "landing-reg-gender-female",
        regEmail: "landing-reg-email",
        regPassword: "landing-reg-password",
      }
      const firstKey = Object.keys(errors)[0]
      if (firstKey && firstIdMap[firstKey]) {
        document.getElementById(firstIdMap[firstKey])?.focus()
      }
      return null
    }

    setRegFieldErrors({})
    setRegError(null)
    return dobCheck.iso
  }

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    const email = loginEmail.trim().toLowerCase()
    const pwd = loginPassword.trim()

    if (!email.includes("@") || pwd.length < 6) {
      setLoginError(
        "Enter your registered email and password (min. 6 characters)."
      )
      return
    }

    setSubmitting(true)
    setLoginError(null)
    try {
      const result = await signInWithCredentials({ email, password: pwd })
      if (!result.ok) {
        setLoginError(result.error)
        return
      }
      if (result.mfaRequired) {
        setPendingMfa({
          role: result.user.role,
          label: ROLE_LABELS[result.user.role],
          personName: result.user.fullName,
          challengeId: result.challengeId,
          expiresInSec: result.expiresInSec,
          deliveryChannel: result.deliveryChannel,
          authenticatorCode: result.authenticatorCode,
        })
        setMfaCode("")
        setMfaError(null)
        return
      }
      toast.success(
        `Signed in as ${result.user.fullName} (${ROLE_LABELS[result.user.role]}).`
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingMfa) return
    const cleanOtp = mfaCode.trim()
    if (cleanOtp.length !== 6) {
      setMfaError(
        "Enter the 6-digit verification code issued for this sign-in."
      )
      return
    }
    setSubmitting(true)
    setMfaError(null)
    try {
      const result = await signInWithCredentials({
        email: loginEmail.trim().toLowerCase(),
        password: loginPassword.trim(),
        challengeId: pendingMfa.challengeId,
        mfaCode: cleanOtp,
      })
      if (!result.ok) {
        setMfaError(result.error)
        return
      }
      toast.success(
        `Two-factor verification complete. Welcome, ${formatShortName(pendingMfa.personName)}.`
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    if (regStep === 1) {
      if (validateRegisterStep1()) {
        setRegStep(2)
      }
      return
    }

    const dobIso = validateRegisterStep1()
    if (!dobIso || !regGender) {
      setRegStep(1)
      return
    }
    if (!regConsentEmr) {
      setRegFieldErrors({
        regConsentEmr:
          "Turn on medical record consent to create an account. Optional choices can stay off.",
      })
      setRegError(
        "Turn on medical record consent to create an account. Optional choices can stay off."
      )
      document.getElementById("landing-consent-emr")?.focus()
      return
    }

    setSubmitting(true)
    setRegError(null)
    setRegFieldErrors({})
    try {
      const result = await registerPatient({
        fullName: regName.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
        password: regPassword.trim(),
        branchId: effectiveRegBranchId || undefined,
        dateOfBirth: dobIso,
        gender: regGender,
        bloodType: regBloodType,
        knownAllergy: regAllergy.trim(),
        consentTriageAi: regConsentTriage,
        consentSmsReminders: regConsentSms,
      })
      if (!result.ok) {
        setRegError(result.error)
        return
      }
      toast.success(
        `Welcome, ${result.patient.full_name} (${result.patient.mrn}). Your Harmoni Care account is active.`
      )
    } finally {
      setSubmitting(false)
    }
  }

  const emergency = publicClinicSettings.emergency_contact

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#auth-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-brand-blue focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:ring-2 focus:ring-ring focus:outline-none"
      >
        Skip to main content
      </a>

      {/* Quiet Top Bar */}
      <header className="sticky top-0 z-40 border-b border-divider bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:h-13 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-blue text-white">
              <HeartbeatIcon className="size-4.5" weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[15px] leading-tight font-semibold tracking-tight text-foreground">
                HealthPulse
              </p>
              <p className="truncate text-[13px] leading-tight text-muted-foreground">
                <span className="sm:hidden">Harmoni Care</span>
                <span className="hidden sm:inline">
                  Harmoni Care Polyclinic Network
                </span>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 cursor-pointer sm:size-9"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              aria-label="Toggle light or dark display theme"
            >
              <SunIcon className="hidden size-4 dark:block" />
              <MoonIcon className="size-4 dark:hidden" />
            </Button>

            <a
              href={`tel:${emergency.emergencyNumber}`}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-clinical-danger-border bg-clinical-danger-soft px-3 text-[13px] font-semibold whitespace-nowrap text-clinical-danger tabular-nums transition-colors hover:bg-clinical-danger-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
            >
              <PhoneCallIcon className="size-3.5 shrink-0" weight="fill" />
              <span>Emergency {emergency.emergencyNumber}</span>
            </a>
          </div>
        </div>
      </header>

      {/* Asymmetric Editorial Split (7/5 Desktop — Borderless Left, Single Elevated Card Right) */}
      <main
        id="auth-main"
        tabIndex={-1}
        className="mx-auto my-auto grid w-full max-w-6xl grid-cols-1 gap-6 px-4 py-5 focus:outline-none sm:px-6 lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-14 lg:gap-y-5 lg:px-8 lg:py-6"
      >
        {/* 1. Editorial Headline & Live Operating Status (First in DOM & Mobile Visual Order) */}
        <MotionReveal className="lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:pt-1">
          <div className="space-y-2.5">
            <p className="inline-flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-clinical-emerald"
              />
              <span>
                Open daily ·{" "}
                <span className="tabular-nums">
                  {publicClinicSettings.operating_hours.defaultHours.replace(
                    " Daily",
                    ""
                  )}{" "}
                  MYT
                </span>{" "}
                · PDPA 2010
                <span className="hidden sm:inline"> protected</span>
              </span>
            </p>
            <h1 className="text-[28px] leading-[1.12] font-bold tracking-[-0.03em] text-balance text-foreground sm:text-[34px]">
              Unified care across Harmoni Care Batu Pahat
            </h1>
            <p className="max-w-[52ch] text-sm leading-relaxed text-pretty text-muted-foreground">
              Private symptom checks, upfront clinic fees, shared medical
              records, and pharmacy pickup across {publicBranches.length}{" "}
              clinics.
            </p>
          </div>
        </MotionReveal>

        {/* 2. Single Elevated Auth & 2-Step Registration Card (Right 5 Columns, Zero Box-in-Box) */}
        <MotionReveal
          delay={0.04}
          className="lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:self-center"
        >
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
            <div className="mb-3.5 space-y-0.5">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {pendingMfa
                  ? "Two-factor verification"
                  : tab === "login"
                    ? "Welcome back"
                    : "Create patient account"}
              </h2>
              <p className="text-[13.5px] text-muted-foreground">
                {pendingMfa
                  ? "Single-use 6-digit staff verification code"
                  : tab === "login"
                    ? "For patients and Harmoni Care staff"
                    : `Step ${regStep} of 2 · ${regStep === 1 ? "Your details" : "Clinic & PDPA 2010 privacy"}`}
              </p>
            </div>

            <Tabs
              value={tab}
              onValueChange={(v) => {
                setTab(v as "login" | "register")
                setLoginError(null)
                setRegError(null)
                setRegFieldErrors({})
                setPendingMfa(null)
                setMfaError(null)
              }}
              className="gap-4"
            >
              {!pendingMfa && (
                <TabsList
                  variant="line"
                  className="h-9.5 w-full justify-start gap-6 border-b border-divider"
                >
                  <TabsTrigger value="login" className="flex-none px-0 pb-2">
                    Sign in
                  </TabsTrigger>
                  <TabsTrigger value="register" className="flex-none px-0 pb-2">
                    Register patient
                  </TabsTrigger>
                </TabsList>
              )}

              {/* SIGN IN TAB */}
              <TabsContent value="login" className="mt-0 space-y-4">
                {pendingMfa ? (
                  <form
                    onSubmit={handleVerifyMfa}
                    noValidate
                    className="space-y-4"
                  >
                    <div className="space-y-2 rounded-lg bg-surface-subtle p-3.5 text-[13.5px]">
                      <p className="font-semibold text-foreground">
                        Staff verification required ({pendingMfa.label})
                      </p>
                      <p className="text-muted-foreground">
                        Enter the 6-digit code for{" "}
                        <span className="font-medium text-foreground">
                          {formatShortName(pendingMfa.personName)}
                        </span>{" "}
                        via {pendingMfa.deliveryChannel}. Valid for{" "}
                        {Math.round(pendingMfa.expiresInSec / 60)} minutes.
                      </p>
                      {pendingMfa.authenticatorCode && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-card px-3 py-2 text-[13px]">
                          <span className="text-muted-foreground">
                            One-time code:{" "}
                            <strong className="clinical-code text-sm font-semibold tracking-widest text-primary">
                              {pendingMfa.authenticatorCode}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setMfaCode(pendingMfa.authenticatorCode ?? "")
                              setMfaError(null)
                            }}
                            className="inline-flex min-h-10 cursor-pointer items-center rounded px-2 text-[13px] font-medium text-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                          >
                            Fill code
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-mfa-code"
                        className="text-[13.5px] font-medium text-foreground"
                      >
                        6-digit verification code
                      </label>
                      <Input
                        id="landing-mfa-code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        autoFocus
                        placeholder="000000"
                        value={mfaCode}
                        onChange={(e) => {
                          setMfaCode(e.target.value.replace(/[^0-9]/g, ""))
                          setMfaError(null)
                        }}
                        aria-invalid={Boolean(mfaError)}
                        aria-describedby={
                          mfaError ? "landing-mfa-error" : undefined
                        }
                        className="clinical-code h-11 text-base tracking-[0.25em]"
                      />
                    </div>

                    {mfaError && (
                      <div
                        id="landing-mfa-error"
                        role="alert"
                        className="flex items-start gap-2 rounded-md bg-clinical-danger-soft px-3 py-2.5 text-[13px] text-clinical-danger"
                      >
                        <WarningCircleIcon
                          className="mt-0.5 size-4 shrink-0"
                          weight="fill"
                        />
                        <span>{mfaError}</span>
                      </div>
                    )}

                    <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 w-full sm:min-h-10 sm:w-auto"
                        onClick={() => {
                          setPendingMfa(null)
                          setMfaError(null)
                          setMfaCode("")
                        }}
                      >
                        Back
                      </Button>
                      <Button
                        type="submit"
                        variant="clinical"
                        className="min-h-11 w-full sm:min-h-10 sm:w-auto"
                        disabled={submitting}
                      >
                        {submitting ? "Verifying..." : "Verify & continue"}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form
                    onSubmit={handleSignIn}
                    noValidate
                    className="space-y-4"
                  >
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-login-email"
                        className="text-[13.5px] font-medium text-foreground"
                      >
                        Email address
                      </label>
                      <Input
                        id="landing-login-email"
                        type="email"
                        autoComplete="email"
                        required
                        aria-invalid={Boolean(loginError)}
                        aria-describedby={
                          loginError ? "landing-login-error" : undefined
                        }
                        value={loginEmail}
                        onChange={(e) => {
                          setLoginEmail(e.target.value)
                          setLoginError(null)
                        }}
                        placeholder="you@example.my"
                        className="h-11 sm:h-10"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="landing-login-password"
                          className="text-[13.5px] font-medium text-foreground"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => setForgotOpen(true)}
                          className="inline-flex min-h-9 cursor-pointer items-center rounded text-[13px] font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-0"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <Input
                          id="landing-login-password"
                          type={showLoginPwd ? "text" : "password"}
                          autoComplete="current-password"
                          required
                          aria-invalid={Boolean(loginError)}
                          aria-describedby={
                            loginError ? "landing-login-error" : undefined
                          }
                          value={loginPassword}
                          onChange={(e) => {
                            setLoginPassword(e.target.value)
                            setLoginError(null)
                          }}
                          placeholder="Enter your password"
                          className="h-11 pr-11 sm:h-10 sm:pr-10"
                        />
                        <button
                          type="button"
                          aria-label={
                            showLoginPwd ? "Hide password" : "Show password"
                          }
                          onClick={() => setShowLoginPwd((v) => !v)}
                          className="absolute inset-y-0 right-0 inline-flex w-11 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-10"
                        >
                          {showLoginPwd ? (
                            <EyeSlashIcon className="size-4" />
                          ) : (
                            <EyeIcon className="size-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {loginError && (
                      <div
                        id="landing-login-error"
                        role="alert"
                        className="flex items-start gap-2 rounded-md bg-clinical-danger-soft px-3 py-2.5 text-[13px] text-clinical-danger"
                      >
                        <WarningCircleIcon
                          className="mt-0.5 size-4 shrink-0"
                          weight="fill"
                        />
                        <span>{loginError}</span>
                      </div>
                    )}

                    <Button
                      type="submit"
                      variant="clinical"
                      className="min-h-11 w-full"
                      disabled={submitting}
                    >
                      {submitting ? "Signing in..." : "Sign in"}
                    </Button>

                    <p className="text-center text-[13px] text-muted-foreground">
                      Staff verify with a 6-digit code. New patient?{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setTab("register")
                          setRegStep(1)
                          setLoginError(null)
                        }}
                        className="inline-flex min-h-9 cursor-pointer items-center rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-0"
                      >
                        Register here
                      </button>
                    </p>
                  </form>
                )}
              </TabsContent>

              {/* REGISTER PATIENT TAB — CLEAN 2-STEP PROGRESS BAR + NHS 3-FIELD DOB */}
              <TabsContent value="register" className="mt-0 space-y-3.5">
                {/* Minimal 2px Progress Hairline (Zero Box-in-Box Stepper) */}
                <div className="space-y-1.5">
                  <div
                    role="progressbar"
                    aria-label="Registration step"
                    aria-valuemin={1}
                    aria-valuemax={2}
                    aria-valuenow={regStep}
                    className="grid grid-cols-2 gap-1.5"
                  >
                    <div className="h-1 rounded-full bg-brand-blue" />
                    <div
                      className={`h-1 rounded-full transition-colors ${
                        regStep === 2 ? "bg-brand-blue" : "bg-secondary"
                      }`}
                    />
                  </div>
                  {regStep === 2 && (
                    <div className="flex items-center justify-between text-[13px] text-muted-foreground">
                      <span>{regName.trim() || "Patient profile"}</span>
                      <button
                        type="button"
                        onClick={() => setRegStep(1)}
                        className="cursor-pointer rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        Edit details
                      </button>
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleRegister}
                  noValidate
                  className="space-y-3"
                >
                  {regStep === 1 ? (
                    <>
                      <div className="space-y-1">
                        <label
                          htmlFor="landing-reg-name"
                          className="text-[13.5px] font-medium text-foreground"
                        >
                          Full name{" "}
                          <span className="text-clinical-danger">*</span>
                        </label>
                        <Input
                          id="landing-reg-name"
                          autoComplete="name"
                          required
                          aria-invalid={Boolean(regFieldErrors.regName)}
                          aria-describedby={
                            regFieldErrors.regName
                              ? "landing-reg-name-err"
                              : undefined
                          }
                          value={regName}
                          onChange={(e) => {
                            setRegName(e.target.value)
                            clearRegFieldError("regName")
                          }}
                          placeholder="Full name as on NRIC"
                          className="h-11 sm:h-10"
                        />
                        {regFieldErrors.regName && (
                          <p
                            id="landing-reg-name-err"
                            className="text-[13px] text-clinical-danger"
                          >
                            {regFieldErrors.regName}
                          </p>
                        )}
                      </div>

                      {/* NHS Digital 3-Field Birth Date (Visible Labels + Standard Autocomplete) */}
                      <fieldset className="space-y-1">
                        <legend className="text-[13.5px] font-medium text-foreground">
                          Date of birth{" "}
                          <span className="text-clinical-danger">*</span>
                        </legend>
                        <div className="grid grid-cols-12 gap-2">
                          <div className="col-span-3 space-y-0.5">
                            <label
                              htmlFor="landing-reg-dob-day"
                              className="block text-xs text-muted-foreground"
                            >
                              Day
                            </label>
                            <Input
                              id="landing-reg-dob-day"
                              autoComplete="bday-day"
                              inputMode="numeric"
                              maxLength={2}
                              placeholder="DD"
                              aria-invalid={Boolean(regFieldErrors.regDob)}
                              aria-describedby={
                                regFieldErrors.regDob
                                  ? "landing-reg-dob-err"
                                  : undefined
                              }
                              value={regDobDay}
                              onChange={(e) => {
                                setRegDobDay(
                                  e.target.value.replace(/[^0-9]/g, "")
                                )
                                clearRegFieldError("regDob")
                              }}
                              className="h-11 text-center tabular-nums sm:h-9.5"
                            />
                          </div>
                          <div className="col-span-3 space-y-0.5">
                            <label
                              htmlFor="landing-reg-dob-month"
                              className="block text-xs text-muted-foreground"
                            >
                              Month
                            </label>
                            <Input
                              id="landing-reg-dob-month"
                              autoComplete="bday-month"
                              inputMode="numeric"
                              maxLength={2}
                              placeholder="MM"
                              aria-invalid={Boolean(regFieldErrors.regDob)}
                              aria-describedby={
                                regFieldErrors.regDob
                                  ? "landing-reg-dob-err"
                                  : undefined
                              }
                              value={regDobMonth}
                              onChange={(e) => {
                                setRegDobMonth(
                                  e.target.value.replace(/[^0-9]/g, "")
                                )
                                clearRegFieldError("regDob")
                              }}
                              className="h-11 text-center tabular-nums sm:h-9.5"
                            />
                          </div>
                          <div className="col-span-6 space-y-0.5">
                            <label
                              htmlFor="landing-reg-dob-year"
                              className="block text-xs text-muted-foreground"
                            >
                              Year
                            </label>
                            <Input
                              id="landing-reg-dob-year"
                              autoComplete="bday-year"
                              inputMode="numeric"
                              maxLength={4}
                              placeholder="YYYY"
                              aria-invalid={Boolean(regFieldErrors.regDob)}
                              aria-describedby={
                                regFieldErrors.regDob
                                  ? "landing-reg-dob-err"
                                  : undefined
                              }
                              value={regDobYear}
                              onChange={(e) => {
                                setRegDobYear(
                                  e.target.value.replace(/[^0-9]/g, "")
                                )
                                clearRegFieldError("regDob")
                              }}
                              className="h-11 tabular-nums sm:h-9.5"
                            />
                          </div>
                        </div>
                        {regFieldErrors.regDob && (
                          <p
                            id="landing-reg-dob-err"
                            role="alert"
                            className="text-[13px] text-clinical-danger"
                          >
                            {regFieldErrors.regDob}
                          </p>
                        )}
                      </fieldset>

                      <div className="space-y-1">
                        <span className="block text-[13.5px] font-medium text-foreground">
                          Gender{" "}
                          <span className="text-clinical-danger">*</span>
                        </span>
                        <div
                          role="group"
                          aria-label="Select gender"
                          aria-describedby={
                            regFieldErrors.regGender
                              ? "landing-reg-gender-err"
                              : undefined
                          }
                          className="grid grid-cols-2 gap-2"
                        >
                          {(["Female", "Male"] as const).map((option) => {
                            const active = regGender === option
                            return (
                              <button
                                key={option}
                                id={
                                  option === "Female"
                                    ? "landing-reg-gender-female"
                                    : "landing-reg-gender-male"
                                }
                                type="button"
                                aria-pressed={active}
                                onClick={() => {
                                  setRegGender(option)
                                  clearRegFieldError("regGender")
                                }}
                                className={`min-h-11 cursor-pointer rounded-md border text-[13.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-9.5 ${
                                  active
                                    ? "border-primary bg-accent font-semibold text-accent-foreground"
                                    : regFieldErrors.regGender
                                      ? "border-destructive bg-card text-foreground hover:bg-surface-subtle"
                                      : "border-input bg-card text-foreground hover:border-input-hover hover:bg-surface-subtle"
                                }`}
                              >
                                {option}
                              </button>
                            )
                          })}
                        </div>
                        {regFieldErrors.regGender && (
                          <p
                            id="landing-reg-gender-err"
                            role="alert"
                            className="text-[13px] text-clinical-danger"
                          >
                            {regFieldErrors.regGender}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label
                            htmlFor="landing-reg-email"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Email{" "}
                            <span className="text-clinical-danger">*</span>
                          </label>
                          <Input
                            id="landing-reg-email"
                            type="email"
                            autoComplete="email"
                            required
                            aria-invalid={Boolean(regFieldErrors.regEmail)}
                            aria-describedby={
                              regFieldErrors.regEmail
                                ? "landing-reg-email-err"
                                : undefined
                            }
                            value={regEmail}
                            onChange={(e) => {
                              setRegEmail(e.target.value)
                              clearRegFieldError("regEmail")
                            }}
                            placeholder="you@example.my"
                            className="h-11 sm:h-10"
                          />
                          {regFieldErrors.regEmail && (
                            <p
                              id="landing-reg-email-err"
                              className="text-[13px] text-clinical-danger"
                            >
                              {regFieldErrors.regEmail}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="landing-reg-password"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Password{" "}
                            <span className="text-clinical-danger">*</span>
                          </label>
                          <div className="relative">
                            <Input
                              id="landing-reg-password"
                              type={showRegPwd ? "text" : "password"}
                              autoComplete="new-password"
                              required
                              aria-invalid={Boolean(regFieldErrors.regPassword)}
                              aria-describedby={
                                regFieldErrors.regPassword
                                  ? "landing-reg-pwd-err"
                                  : undefined
                              }
                              value={regPassword}
                              onChange={(e) => {
                                setRegPassword(e.target.value)
                                clearRegFieldError("regPassword")
                              }}
                              placeholder="Min. 8 chars"
                              className="h-11 pr-11 sm:h-10 sm:pr-10"
                            />
                            <button
                              type="button"
                              aria-label={
                                showRegPwd ? "Hide password" : "Show password"
                              }
                              onClick={() => setShowRegPwd((v) => !v)}
                              className="absolute inset-y-0 right-0 inline-flex w-11 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-10"
                            >
                              {showRegPwd ? (
                                <EyeSlashIcon className="size-4" />
                              ) : (
                                <EyeIcon className="size-4" />
                              )}
                            </button>
                          </div>
                          {regFieldErrors.regPassword && (
                            <p
                              id="landing-reg-pwd-err"
                              className="text-[13px] text-clinical-danger"
                            >
                              {regFieldErrors.regPassword}
                            </p>
                          )}
                        </div>
                      </div>

                      <Button
                        type="submit"
                        variant="clinical"
                        className="min-h-11 w-full"
                      >
                        Continue to clinic &amp; privacy
                      </Button>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label
                            htmlFor="landing-reg-branch"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Preferred clinic
                          </label>
                          <NativeSelect
                            id="landing-reg-branch"
                            value={effectiveRegBranchId}
                            onChange={(e) => setRegBranchId(e.target.value)}
                          >
                            {publicBranches.map((b) => (
                              <option key={b.branch_id} value={b.branch_id}>
                                {b.name
                                  .replace(" Main Polyclinic (HQ)", " (HQ)")
                                  .replace(" Town Centre Clinic", " Town")
                                  .replace(" Community Clinic", "")}
                              </option>
                            ))}
                          </NativeSelect>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="landing-reg-phone"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Mobile phone{" "}
                            <span className="font-normal text-muted-foreground">
                              (opt.)
                            </span>
                          </label>
                          <Input
                            id="landing-reg-phone"
                            type="tel"
                            autoComplete="tel"
                            value={regPhone}
                            onChange={(e) => setRegPhone(e.target.value)}
                            placeholder="012-XXXXXXX"
                            className="h-11 sm:h-10"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="space-y-1 sm:col-span-7">
                          <label
                            htmlFor="landing-reg-allergy"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Drug allergy{" "}
                            <span className="font-normal text-muted-foreground">
                              (opt.)
                            </span>
                          </label>
                          <Input
                            id="landing-reg-allergy"
                            value={regAllergy}
                            onChange={(e) => setRegAllergy(e.target.value)}
                            placeholder="e.g. Penicillin"
                            className="h-11 sm:h-10"
                          />
                        </div>

                        <div className="space-y-1 sm:col-span-5">
                          <label
                            htmlFor="landing-reg-blood"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Blood type
                          </label>
                          <NativeSelect
                            id="landing-reg-blood"
                            value={regBloodType}
                            onChange={(e) =>
                              setRegBloodType(
                                e.target.value as typeof regBloodType
                              )
                            }
                          >
                            <option value="Unknown">Unknown</option>
                            <option value="O+">O+</option>
                            <option value="O-">O-</option>
                            <option value="A+">A+</option>
                            <option value="A-">A-</option>
                            <option value="B+">B+</option>
                            <option value="B-">B-</option>
                            <option value="AB+">AB+</option>
                            <option value="AB-">AB-</option>
                          </NativeSelect>
                        </div>
                      </div>

                      {/* Lab 1 Zero Dark Patterns: Borderless Hairline PDPA Switches Strictly Default OFF */}
                      <div
                        className={`divide-y divide-divider border-y ${
                          regFieldErrors.regConsentEmr
                            ? "border-clinical-danger-border"
                            : "border-divider"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <div>
                            <label
                              htmlFor="landing-consent-emr"
                              className="cursor-pointer text-[13.5px] font-semibold text-foreground"
                            >
                              Medical record consent (Required)
                            </label>
                            <p className="text-[13px] leading-snug text-muted-foreground">
                              Lets Harmoni Care doctors keep your care history
                              under PDPA 2010.
                            </p>
                          </div>
                          <div className="flex min-h-11 min-w-11 shrink-0 items-center justify-end sm:min-h-9">
                            <Switch
                              id="landing-consent-emr"
                              checked={regConsentEmr}
                              aria-invalid={Boolean(
                                regFieldErrors.regConsentEmr
                              )}
                              aria-describedby={
                                regFieldErrors.regConsentEmr && regError
                                  ? "landing-reg-error"
                                  : undefined
                              }
                              onCheckedChange={(v) => {
                                setRegConsentEmr(Boolean(v))
                                clearRegFieldError("regConsentEmr")
                              }}
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <div>
                            <label
                              htmlFor="landing-consent-triage"
                              className="cursor-pointer text-[13.5px] font-medium text-foreground"
                            >
                              Symptom guidance (Optional)
                            </label>
                            <p className="text-[13px] leading-snug text-muted-foreground">
                              NRIC and phone are hidden automatically. Booking
                              stays open if off.
                            </p>
                          </div>
                          <div className="flex min-h-11 min-w-11 shrink-0 items-center justify-end sm:min-h-9">
                            <Switch
                              id="landing-consent-triage"
                              checked={regConsentTriage}
                              onCheckedChange={(v) =>
                                setRegConsentTriage(Boolean(v))
                              }
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <div>
                            <label
                              htmlFor="landing-consent-sms"
                              className="cursor-pointer text-[13.5px] font-medium text-foreground"
                            >
                              Visit SMS reminders (Optional)
                            </label>
                            <p className="text-[13px] leading-snug text-muted-foreground">
                              24-hour visit reminders only. Zero marketing.
                            </p>
                          </div>
                          <div className="flex min-h-11 min-w-11 shrink-0 items-center justify-end sm:min-h-9">
                            <Switch
                              id="landing-consent-sms"
                              checked={regConsentSms}
                              onCheckedChange={(v) =>
                                setRegConsentSms(Boolean(v))
                              }
                            />
                          </div>
                        </div>
                      </div>

                      {regError && (
                        <div
                          id="landing-reg-error"
                          role="alert"
                          className="flex items-start gap-2 rounded-md bg-clinical-danger-soft px-3 py-2 text-[13px] text-clinical-danger"
                        >
                          <WarningCircleIcon
                            className="mt-0.5 size-4 shrink-0"
                            weight="fill"
                          />
                          <span>{regError}</span>
                        </div>
                      )}

                      <div className="flex flex-col-reverse gap-2 pt-0.5 sm:flex-row sm:items-center">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 sm:min-h-10"
                          onClick={() => {
                            setRegStep(1)
                            setRegError(null)
                          }}
                        >
                          Back
                        </Button>
                        <Button
                          type="submit"
                          variant="clinical"
                          className="min-h-11 flex-1 sm:min-h-10"
                          disabled={submitting}
                        >
                          {submitting
                            ? "Creating account..."
                            : "Create patient account"}
                        </Button>
                      </div>
                    </>
                  )}
                </form>
              </TabsContent>
            </Tabs>
          </div>
        </MotionReveal>

        {/* 3. Borderless Editorial Batu Pahat Clinic Directory & Crimson-Bar 999 Notice */}
        <MotionReveal
          delay={0.06}
          className="space-y-5 lg:col-span-7 lg:col-start-1 lg:row-start-2"
        >
          <div>
            <div className="flex items-baseline justify-between gap-2 pb-2">
              <p className="text-[13px] font-semibold tracking-tight text-foreground">
                Batu Pahat clinics
              </p>
              <span className="text-[13px] text-muted-foreground tabular-nums">
                {publicBranches.length} connected locations
              </span>
            </div>
            <div className="divide-y divide-divider border-y border-divider">
              {publicBranches.map((branch) => (
                <div key={branch.branch_id} className="space-y-0.5 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {branch.name}
                    </p>
                    <span className="clinical-code shrink-0 text-xs font-medium text-muted-foreground">
                      {branch.code}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-[13px] text-muted-foreground">
                    <span className="min-w-0 sm:truncate">
                      {branch.address}
                    </span>
                    <a
                      href={`tel:${branch.phone.replace(/[^0-9+]/g, "")}`}
                      className="shrink-0 rounded font-medium text-primary tabular-nums hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {branch.phone}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Editorial Left-Accent 24/7 Emergency Notice (Zero Pink Card Clutter) */}
          <div className="border-l-2 border-destructive py-0.5 pl-3.5 text-[13.5px] leading-snug">
            <p className="font-semibold text-clinical-danger">
              24/7 Emergency · Call{" "}
              <a
                href={`tel:${emergency.emergencyNumber}`}
                className="rounded tabular-nums underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {emergency.emergencyNumber}
              </a>
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
              For chest pain, severe breathing trouble, or sudden weakness, go
              directly to {emergency.hospitalName} ({emergency.hospitalShort} ·{" "}
              <a
                href={`tel:${emergency.phone.replace(/[^0-9+]/g, "")}`}
                className="rounded font-medium text-foreground tabular-nums underline underline-offset-2 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {emergency.phone}
              </a>
              ).
            </p>
          </div>
        </MotionReveal>
      </main>

      {/* Honest Password Recovery Help Dialog */}
      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Password &amp; access help</DialogTitle>
            <DialogDescription>
              Protect your Harmoni Care medical record under Malaysia PDPA 2010.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-[13.5px] leading-relaxed text-muted-foreground">
            <p>
              <strong className="font-semibold text-foreground">
                Patients:
              </strong>{" "}
              Call your nearest Batu Pahat clinic desk with your NRIC or MRN to
              verify identity and issue a one-time password reset link.
            </p>
            <div className="divide-y divide-divider border-y border-divider text-[13px]">
              {publicBranches.map((branch) => (
                <div
                  key={branch.branch_id}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <span className="truncate font-medium text-foreground">
                    {branch.name}
                  </span>
                  <a
                    href={`tel:${branch.phone.replace(/[^0-9+]/g, "")}`}
                    className="shrink-0 rounded font-medium text-primary tabular-nums hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {branch.phone}
                  </a>
                </div>
              ))}
            </div>
            <p className="text-[13px]">
              <strong className="font-semibold text-foreground">
                Clinic staff:
              </strong>{" "}
              Contact your Harmoni Care Clinic Admin to reset credentials or
              re-issue two-factor verification.
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="clinical"
              className="min-h-11 sm:min-h-9"
              onClick={() => setForgotOpen(false)}
            >
              Back to sign in
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
