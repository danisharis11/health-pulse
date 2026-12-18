"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  EyeIcon,
  EyeSlashIcon,
  HeartbeatIcon,
  LockKeyIcon,
  MapPinIcon,
  MoonIcon,
  PhoneCallIcon,
  ShieldCheckIcon,
  SignInIcon,
  SunIcon,
  UserPlusIcon,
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

  // Patient registration state (PDPA 2010 — zero pre-checked toggles, no silent gender default)
  const [regName, setRegName] = React.useState("")
  const [regEmail, setRegEmail] = React.useState("")
  const [regPhone, setRegPhone] = React.useState("")
  const [regDob, setRegDob] = React.useState("")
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

  const validateRegisterStep1 = (): boolean => {
    const errors: Record<string, string> = {}
    if (regName.trim().length < 3) {
      errors.regName = "Enter your full name as shown on your NRIC."
    }
    if (!regDob) {
      errors.regDob = "Enter your date of birth."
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

    if (Object.keys(errors).length > 0) {
      setRegFieldErrors(errors)
      const firstIdMap: Record<string, string> = {
        regName: "landing-reg-name",
        regDob: "landing-reg-dob",
        regGender: "landing-reg-gender-female",
        regEmail: "landing-reg-email",
        regPassword: "landing-reg-password",
      }
      const firstKey = Object.keys(errors)[0]
      if (firstKey && firstIdMap[firstKey]) {
        document.getElementById(firstIdMap[firstKey])?.focus()
      }
      return false
    }

    setRegFieldErrors({})
    setRegError(null)
    return true
  }

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    const email = loginEmail.trim().toLowerCase()
    const pwd = loginPassword.trim()

    if (!email.includes("@") || pwd.length < 6) {
      setLoginError("Enter your registered email and password (min. 6 characters).")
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
      setMfaError("Enter the 6-digit verification code issued for this sign-in.")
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

    if (!validateRegisterStep1()) {
      setRegStep(1)
      return
    }
    if (!regGender) {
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
        dateOfBirth: regDob,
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
      {/* Slim Neutral Top Bar */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:h-13 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-blue text-white">
              <HeartbeatIcon className="size-4.5" weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[14.5px] leading-tight font-semibold tracking-tight text-foreground">
                HealthPulse
              </p>
              <p className="truncate text-xs text-muted-foreground">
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
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-clinical-danger-border bg-clinical-danger-soft px-3 text-xs font-semibold whitespace-nowrap text-clinical-danger transition-colors hover:bg-clinical-danger-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
            >
              <PhoneCallIcon className="size-3.5 shrink-0" weight="fill" />
              <span>Emergency: {emergency.emergencyNumber}</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Split Editorial Layout — Proper Reading Order on Mobile & 0 Scroll on Desktop */}
      <main className="mx-auto my-auto grid w-full max-w-6xl grid-cols-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-10 lg:gap-y-4 lg:px-8 lg:py-6">
        {/* 1. Headline & Value Summary (First in DOM & Mobile Visual Order, Top-Left on Desktop) */}
        <MotionReveal className="lg:col-span-6 lg:col-start-1 lg:row-start-1 lg:pt-2">
          <div className="space-y-2">
            <h1 className="text-2xl leading-tight font-bold tracking-tight text-balance text-foreground sm:text-[28px]">
              Unified care across Harmoni Care Batu Pahat
            </h1>
            <p className="max-w-[54ch] text-sm leading-relaxed text-pretty text-muted-foreground">
              Private symptom checks, upfront clinic fees, shared medical
              records, and live pharmacy tracking across {publicBranches.length}{" "}
              clinics.
            </p>
          </div>
        </MotionReveal>

        {/* 2. Crisp Neutral Auth & 2-Step Registration Card (Right Column Spanning Both Rows on Desktop) */}
        <MotionReveal
          delay={0.04}
          className="lg:col-span-6 lg:col-start-7 lg:row-span-2 lg:row-start-1 lg:self-center"
        >
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex items-center gap-2.5 border-b border-divider pb-3.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                <LockKeyIcon className="size-4" weight="bold" />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  {pendingMfa
                    ? "Two-factor verification"
                    : tab === "login"
                      ? "Sign in to HealthPulse"
                      : "Create patient account"}
                </h2>
                <p className="text-[13px] text-muted-foreground">
                  {pendingMfa
                    ? "Single-use 6-digit staff verification code"
                    : tab === "login"
                      ? "Access for patients and Harmoni Care staff"
                      : `Step ${regStep} of 2 · ${regStep === 1 ? "Your details" : "Clinic & PDPA 2010 privacy"}`}
                </p>
              </div>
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
            >
              {!pendingMfa && (
                <TabsList className="mb-4 w-full">
                  <TabsTrigger value="login" className="flex-1">
                    <SignInIcon className="size-4" />
                    Sign in
                  </TabsTrigger>
                  <TabsTrigger value="register" className="flex-1">
                    <UserPlusIcon className="size-4" />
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
                    <div className="space-y-2 rounded-lg border border-border bg-surface-subtle p-4 text-[13.5px]">
                      <p className="font-semibold text-foreground">
                        Staff verification required ({pendingMfa.label})
                      </p>
                      <p className="text-muted-foreground">
                        Enter the single-use 6-digit code for{" "}
                        <span className="font-medium text-foreground">
                          {formatShortName(pendingMfa.personName)}
                        </span>{" "}
                        via {pendingMfa.deliveryChannel}. Valid for{" "}
                        {Math.round(pendingMfa.expiresInSec / 60)} minutes.
                      </p>
                      {pendingMfa.authenticatorCode && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs">
                          <span className="text-muted-foreground">
                            One-time code:{" "}
                            <strong className="clinical-code text-sm font-semibold tracking-widest text-primary">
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
                        className="flex items-start gap-2 rounded-md border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2.5 text-[13px] text-clinical-danger"
                      >
                        <WarningCircleIcon
                          className="mt-0.5 size-4 shrink-0"
                          weight="fill"
                        />
                        <span>{mfaError}</span>
                      </div>
                    )}

                    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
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
                        Back to sign in
                      </Button>
                      <Button
                        type="submit"
                        variant="clinical"
                        className="min-h-11 w-full sm:min-h-10 sm:w-auto"
                        disabled={submitting}
                      >
                        <ShieldCheckIcon className="size-4" />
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
                    <p className="text-[13.5px] text-muted-foreground">
                      Sign in with your email and password. Staff verify with a
                      6-digit code.
                    </p>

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
                          className="cursor-pointer rounded text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
                        className="flex items-start gap-2 rounded-md border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2.5 text-[13px] text-clinical-danger"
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
                      <SignInIcon className="size-4" />
                      {submitting ? "Signing in..." : "Sign in"}
                    </Button>

                    <p className="text-center text-[13px] text-muted-foreground">
                      New to Harmoni Care?{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setTab("register")
                          setRegStep(1)
                          setLoginError(null)
                        }}
                        className="cursor-pointer rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        Register a patient account
                      </button>
                    </p>
                  </form>
                )}
              </TabsContent>

              {/* REGISTER PATIENT TAB — 2-STEP PROGRESSIVE ONBOARDING (NHS / ONE MEDICAL PATTERN) */}
              <TabsContent value="register" className="mt-0 space-y-3.5">
                {/* Clean 2-Step Progress Indicator */}
                <div
                  aria-label="Registration progress"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setRegStep(1)}
                    className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      regStep === 1
                        ? "border-primary/45 bg-accent text-accent-foreground"
                        : "border-border bg-surface-subtle text-foreground hover:border-input"
                    }`}
                  >
                    <span
                      className={`clinical-code flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        regStep === 1
                          ? "bg-brand-blue text-white"
                          : "bg-clinical-emerald-soft text-clinical-emerald"
                      }`}
                    >
                      1
                    </span>
                    <span className="truncate">Your details</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (regStep === 1 && validateRegisterStep1()) {
                        setRegStep(2)
                      }
                    }}
                    className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      regStep === 2
                        ? "border-primary/45 bg-accent text-accent-foreground"
                        : "border-border bg-surface-subtle text-muted-foreground hover:border-input hover:text-foreground"
                    }`}
                  >
                    <span
                      className={`clinical-code flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        regStep === 2
                          ? "bg-brand-blue text-white"
                          : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      2
                    </span>
                    <span className="truncate">Clinic &amp; privacy</span>
                  </button>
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
                          Full name <span className="text-clinical-danger">*</span>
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
                            className="text-xs text-clinical-danger"
                          >
                            {regFieldErrors.regName}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <label
                              htmlFor="landing-reg-dob"
                              className="text-[13.5px] font-medium text-foreground"
                            >
                              Date of birth{" "}
                              <span className="text-clinical-danger">*</span>
                            </label>
                            <span className="clinical-code text-xs text-muted-foreground">
                              DD/MM/YYYY
                            </span>
                          </div>
                          <Input
                            id="landing-reg-dob"
                            type="date"
                            required
                            aria-invalid={Boolean(regFieldErrors.regDob)}
                            aria-describedby={
                              regFieldErrors.regDob
                                ? "landing-reg-dob-err"
                                : undefined
                            }
                            value={regDob}
                            max={new Date().toISOString().slice(0, 10)}
                            onChange={(e) => {
                              setRegDob(e.target.value)
                              clearRegFieldError("regDob")
                            }}
                            className="h-11 sm:h-10"
                          />
                          {regFieldErrors.regDob && (
                            <p
                              id="landing-reg-dob-err"
                              className="text-xs text-clinical-danger"
                            >
                              {regFieldErrors.regDob}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <span className="block text-[13.5px] font-medium text-foreground">
                            Gender{" "}
                            <span className="text-clinical-danger">*</span>
                          </span>
                          <div
                            role="group"
                            aria-label="Select gender"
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
                                  className={`min-h-11 cursor-pointer rounded-md border text-[13.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-10 ${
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
                            <p className="text-xs text-clinical-danger">
                              {regFieldErrors.regGender}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label
                            htmlFor="landing-reg-email"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Email address{" "}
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
                              className="text-xs text-clinical-danger"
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
                              placeholder="Min. 8 characters"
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
                              className="text-xs text-clinical-danger"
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
                        <span>Continue to clinic &amp; privacy</span>
                        <ArrowRightIcon className="size-4" />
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
                          <select
                            id="landing-reg-branch"
                            value={effectiveRegBranchId}
                            onChange={(e) => setRegBranchId(e.target.value)}
                            className="h-11 w-full rounded-md border border-input bg-card px-3 pr-8 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-10"
                          >
                            {publicBranches.map((b) => (
                              <option key={b.branch_id} value={b.branch_id}>
                                {b.code} ·{" "}
                                {b.name
                                  .replace(" Main Polyclinic (HQ)", " HQ")
                                  .replace(" Town Centre Clinic", " Town")
                                  .replace(" Community Clinic", "")}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="landing-reg-phone"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Mobile phone{" "}
                            <span className="font-normal text-muted-foreground">
                              (optional)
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

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="space-y-1 sm:col-span-2">
                          <label
                            htmlFor="landing-reg-allergy"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Known drug allergy{" "}
                            <span className="font-normal text-muted-foreground">
                              (optional)
                            </span>
                          </label>
                          <Input
                            id="landing-reg-allergy"
                            value={regAllergy}
                            onChange={(e) => setRegAllergy(e.target.value)}
                            placeholder="e.g. Penicillin, Aspirin"
                            className="h-11 sm:h-10"
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="landing-reg-blood"
                            className="text-[13.5px] font-medium text-foreground"
                          >
                            Blood type
                          </label>
                          <select
                            id="landing-reg-blood"
                            value={regBloodType}
                            onChange={(e) =>
                              setRegBloodType(
                                e.target.value as typeof regBloodType
                              )
                            }
                            className="h-11 w-full rounded-md border border-input bg-card px-2.5 pr-7 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-10"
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
                          </select>
                        </div>
                      </div>

                      {/* Lab 1 Zero Dark Patterns: all PDPA toggles strictly default OFF */}
                      <div
                        className={`divide-y divide-divider rounded-lg border bg-surface-subtle ${
                          regFieldErrors.regConsentEmr
                            ? "border-clinical-danger-border"
                            : "border-border"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                          <div>
                            <label
                              htmlFor="landing-consent-emr"
                              className="cursor-pointer text-[13px] font-semibold text-foreground"
                            >
                              Medical record consent (Required)
                            </label>
                            <p className="text-xs leading-snug text-muted-foreground">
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
                              onCheckedChange={(v) => {
                                setRegConsentEmr(Boolean(v))
                                clearRegFieldError("regConsentEmr")
                              }}
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                          <div>
                            <label
                              htmlFor="landing-consent-triage"
                              className="cursor-pointer text-[13px] font-medium text-foreground"
                            >
                              Symptom guidance (Optional)
                            </label>
                            <p className="text-xs leading-snug text-muted-foreground">
                              NRIC and phone are hidden automatically. Direct
                              booking stays open if off.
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
                        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                          <div>
                            <label
                              htmlFor="landing-consent-sms"
                              className="cursor-pointer text-[13px] font-medium text-foreground"
                            >
                              Visit SMS reminders (Optional)
                            </label>
                            <p className="text-xs leading-snug text-muted-foreground">
                              24-hour appointment reminders only. Zero
                              marketing.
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
                          className="flex items-start gap-2 rounded-md border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2 text-xs text-clinical-danger"
                        >
                          <WarningCircleIcon
                            className="mt-0.5 size-4 shrink-0"
                            weight="fill"
                          />
                          <span>{regError}</span>
                        </div>
                      )}

                      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 sm:min-h-10.5"
                          onClick={() => {
                            setRegStep(1)
                            setRegError(null)
                          }}
                        >
                          <ArrowLeftIcon className="size-4" />
                          Back
                        </Button>
                        <Button
                          type="submit"
                          variant="clinical"
                          className="min-h-11 flex-1 sm:min-h-10.5"
                          disabled={submitting}
                        >
                          <CheckCircleIcon className="size-4" />
                          {submitting
                            ? "Creating patient account..."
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

        {/* 3. Live Batu Pahat Clinic Directory & 24/7 HSNI Referral (Bottom-Left on Desktop, Below Auth on Mobile) */}
        <MotionReveal
          delay={0.06}
          className="space-y-3.5 lg:col-span-6 lg:col-start-1 lg:row-start-2"
        >
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider bg-surface-subtle px-3.5 py-2">
              <p className="text-xs font-semibold text-foreground">
                Batu Pahat clinics ({publicBranches.length}) ·{" "}
                <span className="font-normal text-muted-foreground">
                  {publicClinicSettings.operating_hours.defaultHours}
                </span>
              </p>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-clinical-emerald">
                <ShieldCheckIcon className="size-3.5 shrink-0" weight="fill" />
                PDPA 2010
              </span>
            </div>
            <div className="divide-y divide-divider">
              {publicBranches.map((branch) => (
                <div
                  key={branch.branch_id}
                  className="space-y-0.5 px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-1.5 text-[13.5px] font-semibold text-foreground">
                      <MapPinIcon className="size-3.5 shrink-0 text-primary" />
                      <span className="truncate">{branch.name}</span>
                    </p>
                    <span className="clinical-code shrink-0 rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                      {branch.code}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="min-w-0 truncate">{branch.address}</span>
                    <a
                      href={`tel:${branch.phone.replace(/[^0-9+]/g, "")}`}
                      className="clinical-code shrink-0 rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {branch.phone}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Concise 24/7 Emergency Department Referral with Clickable tel: Links */}
          <div className="rounded-xl border border-clinical-danger-border bg-clinical-danger-soft/75 px-3.5 py-2.5 text-[13px] leading-snug text-foreground">
            <p className="font-semibold text-clinical-danger">
              24/7 Emergency · Call{" "}
              <a
                href={`tel:${emergency.emergencyNumber}`}
                className="clinical-code rounded underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {emergency.emergencyNumber}
              </a>
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              For chest pain, severe breathing trouble, or sudden weakness,
              visit {emergency.hospitalName} ({emergency.hospitalShort} ·{" "}
              <a
                href={`tel:${emergency.phone.replace(/[^0-9+]/g, "")}`}
                className="clinical-code rounded font-medium text-foreground underline underline-offset-2 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
            <div className="divide-y divide-divider rounded-lg border border-border bg-surface-subtle text-xs">
              {publicBranches.map((branch) => (
                <div
                  key={branch.branch_id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="truncate font-medium text-foreground">
                    {branch.name}
                  </span>
                  <a
                    href={`tel:${branch.phone.replace(/[^0-9+]/g, "")}`}
                    className="clinical-code shrink-0 rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {branch.phone}
                  </a>
                </div>
              ))}
            </div>
            <p className="text-xs">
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
