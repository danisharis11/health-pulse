"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import {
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

  // Patient registration state (PDPA 2010 — zero pre-checked toggles)
  const [regName, setRegName] = React.useState("")
  const [regEmail, setRegEmail] = React.useState("")
  const [regPhone, setRegPhone] = React.useState("")
  const [regDob, setRegDob] = React.useState("")
  const [regGender, setRegGender] = React.useState<"Female" | "Male">("Female")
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
    if (regName.trim().length < 3) {
      setRegError("Enter your full name as shown on your NRIC.")
      return
    }
    if (!regDob) {
      setRegError("Select your date of birth so clinicians have an accurate record.")
      return
    }
    if (!regEmail.trim().includes("@")) {
      setRegError("Enter a valid email address for appointment updates.")
      return
    }
    if (regPassword.trim().length < 8) {
      setRegError("Choose a password with at least 8 characters.")
      return
    }
    if (!regConsentEmr) {
      setRegError(
        "Turn on essential treatment record consent to create an account. Optional preferences can remain off."
      )
      return
    }

    setSubmitting(true)
    setRegError(null)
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
    <div className="min-h-dvh bg-muted/35 text-foreground dark:bg-background">
      {/* Architectural Top Bar (UTHM-Go Inspired) */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-navy text-navy-foreground shadow-xs dark:bg-brand-blue dark:text-white">
              <HeartbeatIcon className="size-4.5" weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[15px] leading-tight font-bold tracking-tight text-primary">
                HealthPulse
              </p>
              <p className="truncate text-xs text-muted-foreground">
                Harmoni Care Polyclinic Network
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 cursor-pointer"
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
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-clinical-danger-border bg-clinical-danger-soft px-3 text-xs font-semibold whitespace-nowrap text-clinical-danger transition-colors hover:bg-clinical-danger-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
            >
              <PhoneCallIcon className="size-3.5 shrink-0" weight="fill" />
              <span>Emergency: {emergency.emergencyNumber}</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Split Architectural Layout (Mobile: Sign-In First; Desktop: Navy Network Panel Left / Auth Card Right) */}
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 py-6 sm:px-6 sm:py-10 lg:grid-cols-12 lg:items-start lg:gap-10 lg:px-8 lg:py-12">
        {/* Left on Desktop / Second on Mobile: Deep Architectural Navy Framing Panel (UTHM-Go Signature) */}
        <MotionReveal className="order-2 lg:order-1 lg:col-span-6">
          <section
            className="relative overflow-hidden rounded-2xl border border-[#64B5F6]/25 bg-[#0B1929] p-6 text-white shadow-xl shadow-[#071322]/15 sm:p-8 dark:shadow-black/45"
            style={{
              backgroundImage:
                "linear-gradient(135deg, #071322 0%, #0B1929 52%, #102A43 100%)",
            }}
          >
            {/* Subtle architectural grid & single ambient blue luminance (Max 2 GPU layers) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-50"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(100, 181, 246, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(100, 181, 246, 0.08) 1px, transparent 1px)",
                backgroundSize: "40px 40px",
                maskImage:
                  "radial-gradient(ellipse 85% 85% at 85% 15%, black 18%, transparent 88%)",
                WebkitMaskImage:
                  "radial-gradient(ellipse 85% 85% at 85% 15%, black 18%, transparent 88%)",
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(25, 118, 210, 0.34) 0%, rgba(100, 181, 246, 0.1) 50%, transparent 74%)",
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-[#64B5F6]/50 to-transparent"
            />

            <div className="relative z-10 space-y-6">
              <div className="space-y-3">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4ADE80]">
                  <ShieldCheckIcon className="size-4 shrink-0" weight="fill" />
                  <span>
                    Malaysia PDPA 2010 Protected · Encrypted Clinic Sessions
                  </span>
                </p>
                <h1 className="text-2xl leading-tight font-bold tracking-tight text-balance text-white sm:text-3xl">
                  Unified care across Harmoni Care Batu Pahat
                </h1>
                <p className="max-w-[62ch] text-sm leading-relaxed text-pretty text-white/80">
                  Sign in with your Harmoni Care patient or staff credentials to
                  access anonymized symptom pre-triage, transparent clinic and
                  video appointments, cross-branch health records, and pharmacy
                  dispensing.
                </p>
              </div>

              {/* Live Clinic Network Directory from Supabase */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-[#64B5F6]">
                  Connected Batu Pahat clinics ({publicBranches.length})
                </p>
                <div className="divide-y divide-white/10 rounded-xl border border-white/15 bg-white/[0.04] backdrop-blur-xs">
                  {publicBranches.map((branch) => (
                    <div key={branch.branch_id} className="space-y-1 p-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-white">
                          <MapPinIcon className="size-3.5 shrink-0 text-[#64B5F6]" />
                          <span>{branch.name}</span>
                        </p>
                        <span className="clinical-code rounded bg-[#64B5F6]/15 px-1.5 py-0.5 text-xs font-semibold text-[#64B5F6]">
                          {branch.code}
                        </span>
                      </div>
                      <p className="text-xs text-pretty text-white/75">
                        {branch.address}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-white/75">
                        <span className="clinical-code font-medium text-white">
                          {branch.phone}
                        </span>
                        <span>{branch.operating_hours}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Emergency & Privacy Notice */}
              <div className="rounded-xl border border-[#F87171]/30 bg-[#3B1219]/65 p-4 text-xs leading-relaxed text-white/85">
                <p className="font-semibold text-[#FCA5A5]">
                  24/7 Emergency Department Referral
                </p>
                <p className="mt-1">
                  For chest pain, severe breathing difficulty, or sudden
                  weakness, do not wait for an online slot. Call{" "}
                  <strong className="clinical-code text-[#FCA5A5]">
                    {emergency.emergencyNumber}
                  </strong>{" "}
                  or go directly to {emergency.hospitalName} (
                  {emergency.hospitalShort} ·{" "}
                  <span className="clinical-code text-white">
                    {emergency.phone}
                  </span>
                  ).
                </p>
              </div>
            </div>
          </section>
        </MotionReveal>

        {/* Right on Desktop / First on Mobile: Real Authentication & Patient Registration Card */}
        <MotionReveal delay={0.05} className="order-1 lg:order-2 lg:col-span-6">
          <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
            <div className="mb-5 flex items-center gap-2.5 border-b border-divider pb-4">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                <LockKeyIcon className="size-4.5" weight="bold" />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight text-primary">
                  {pendingMfa
                    ? "Two-factor verification"
                    : tab === "login"
                      ? "Sign in to HealthPulse"
                      : "Create patient account"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {pendingMfa
                    ? "Single-use 6-digit staff verification code"
                    : tab === "login"
                      ? "Role-based access for patients and Harmoni Care staff"
                      : "Malaysia PDPA 2010 opt-in registration"}
                </p>
              </div>
            </div>

            <Tabs
              value={tab}
              onValueChange={(v) => {
                setTab(v as "login" | "register")
                setLoginError(null)
                setRegError(null)
                setPendingMfa(null)
                setMfaError(null)
              }}
            >
              {!pendingMfa && (
                <TabsList className="mb-5 w-full">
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
                        Enter the single-use 6-digit verification code generated
                        for{" "}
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
                              className="inline-flex min-h-9 cursor-pointer items-center rounded border border-border bg-surface-subtle px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7 sm:px-2"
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
                        className="text-[13px] font-medium text-foreground"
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
                      Patients sign in with email and password. Doctors,
                      pharmacists, and clinic admins complete an additional
                      6-digit two-factor check before accessing clinical
                      records.
                    </p>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-login-email"
                        className="text-[13px] font-medium text-foreground"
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
                      <label
                        htmlFor="landing-login-password"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Password
                      </label>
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
                          className="absolute inset-y-0 right-0 inline-flex w-11 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-10"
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

                    <p className="text-center text-xs text-muted-foreground">
                      New to Harmoni Care?{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setTab("register")
                          setLoginError(null)
                        }}
                        className="cursor-pointer font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        Register a patient account
                      </button>
                    </p>
                  </form>
                )}
              </TabsContent>

              {/* REGISTER PATIENT TAB */}
              <TabsContent value="register" className="mt-0 space-y-4">
                <form
                  onSubmit={handleRegister}
                  noValidate
                  className="space-y-3.5"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-name"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Full name
                      </label>
                      <Input
                        id="landing-reg-name"
                        autoComplete="name"
                        required
                        value={regName}
                        onChange={(e) => {
                          setRegName(e.target.value)
                          setRegError(null)
                        }}
                        placeholder="Full name as on NRIC"
                        className="h-11 sm:h-9.5"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-phone"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Mobile phone (optional)
                      </label>
                      <Input
                        id="landing-reg-phone"
                        type="tel"
                        autoComplete="tel"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="012-XXXXXXX"
                        className="h-11 sm:h-9.5"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-dob"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Date of birth
                      </label>
                      <Input
                        id="landing-reg-dob"
                        type="date"
                        required
                        value={regDob}
                        max={new Date().toISOString().slice(0, 10)}
                        onChange={(e) => {
                          setRegDob(e.target.value)
                          setRegError(null)
                        }}
                        className="h-11 sm:h-9.5"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-gender"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Gender
                      </label>
                      <select
                        id="landing-reg-gender"
                        value={regGender}
                        onChange={(e) =>
                          setRegGender(e.target.value as "Female" | "Male")
                        }
                        className="h-11 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-9.5"
                      >
                        <option value="Female">Female</option>
                        <option value="Male">Male</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-blood"
                        className="text-[13px] font-medium text-foreground"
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
                        className="h-11 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-9.5"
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

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-branch"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Primary clinic branch
                      </label>
                      <select
                        id="landing-reg-branch"
                        value={effectiveRegBranchId}
                        onChange={(e) => setRegBranchId(e.target.value)}
                        className="h-11 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-9.5"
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
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-allergy"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Known drug allergy (optional)
                      </label>
                      <Input
                        id="landing-reg-allergy"
                        value={regAllergy}
                        onChange={(e) => setRegAllergy(e.target.value)}
                        placeholder="e.g. Penicillin, Aspirin (optional)"
                        className="h-11 sm:h-9.5"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-email"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Email address
                      </label>
                      <Input
                        id="landing-reg-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={regEmail}
                        onChange={(e) => {
                          setRegEmail(e.target.value)
                          setRegError(null)
                        }}
                        placeholder="you@example.my"
                        className="h-11 sm:h-9.5"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="landing-reg-password"
                        className="text-[13px] font-medium text-foreground"
                      >
                        Password (min. 8 characters)
                      </label>
                      <div className="relative">
                        <Input
                          id="landing-reg-password"
                          type={showRegPwd ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          value={regPassword}
                          onChange={(e) => {
                            setRegPassword(e.target.value)
                            setRegError(null)
                          }}
                          placeholder="Create a strong password"
                          className="h-11 pr-11 sm:h-9.5 sm:pr-10"
                        />
                        <button
                          type="button"
                          aria-label={
                            showRegPwd ? "Hide password" : "Show password"
                          }
                          onClick={() => setShowRegPwd((v) => !v)}
                          className="absolute inset-y-0 right-0 inline-flex w-11 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-10"
                        >
                          {showRegPwd ? (
                            <EyeSlashIcon className="size-4" />
                          ) : (
                            <EyeIcon className="size-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Lab 1 Zero Dark Patterns: all PDPA toggles strictly default OFF */}
                  <div className="divide-y divide-divider rounded-lg border border-border bg-surface-subtle">
                    <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div>
                        <label
                          htmlFor="landing-consent-emr"
                          className="cursor-pointer text-[13px] font-semibold text-foreground"
                        >
                          Essential PDPA 2010 EMR &amp; treatment consent
                          (Required)
                        </label>
                        <p className="text-xs text-muted-foreground">
                          Allows Harmoni Care clinicians across Batu Pahat
                          branches to maintain your clinical record securely.
                        </p>
                      </div>
                      <div className="flex min-h-10 min-w-11 shrink-0 items-center justify-end">
                        <Switch
                          id="landing-consent-emr"
                          checked={regConsentEmr}
                          onCheckedChange={(v) => {
                            setRegConsentEmr(Boolean(v))
                            setRegError(null)
                          }}
                        />
                      </div>
                    </div>
                    <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div>
                        <label
                          htmlFor="landing-consent-triage"
                          className="cursor-pointer text-[13px] font-medium text-foreground"
                        >
                          Anonymized symptom pre-triage (Optional — starts off)
                        </label>
                        <p className="text-xs text-muted-foreground">
                          Personal details are removed server-side before
                          screening. You can still book directly if kept off.
                        </p>
                      </div>
                      <div className="flex min-h-10 min-w-11 shrink-0 items-center justify-end">
                        <Switch
                          id="landing-consent-triage"
                          checked={regConsentTriage}
                          onCheckedChange={(v) =>
                            setRegConsentTriage(Boolean(v))
                          }
                        />
                      </div>
                    </div>
                    <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div>
                        <label
                          htmlFor="landing-consent-sms"
                          className="cursor-pointer text-[13px] font-medium text-foreground"
                        >
                          Appointment SMS reminders (Optional — starts off)
                        </label>
                        <p className="text-xs text-muted-foreground">
                          Reminders 24 hours before booked visits. Zero
                          marketing messages.
                        </p>
                      </div>
                      <div className="flex min-h-10 min-w-11 shrink-0 items-center justify-end">
                        <Switch
                          id="landing-consent-sms"
                          checked={regConsentSms}
                          onCheckedChange={(v) => setRegConsentSms(Boolean(v))}
                        />
                      </div>
                    </div>
                  </div>

                  {regError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2.5 text-[13px] text-clinical-danger"
                    >
                      <WarningCircleIcon
                        className="mt-0.5 size-4 shrink-0"
                        weight="fill"
                      />
                      <span>{regError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="clinical"
                    className="min-h-11 w-full"
                    disabled={submitting}
                  >
                    <CheckCircleIcon className="size-4" />
                    {submitting
                      ? "Creating patient account..."
                      : "Create patient account"}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          </div>
        </MotionReveal>
      </main>
    </div>
  )
}
