"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import { useTheme } from "next-themes"
import { Menu } from "@base-ui/react/menu"
import {
  ArrowCounterClockwiseIcon,
  ArrowsLeftRightIcon,
  BuildingsIcon,
  CalendarCheckIcon,
  CaretDownIcon,
  ChatCircleTextIcon,
  CheckIcon,
  CopyIcon,
  FileTextIcon,
  HeartbeatIcon,
  LifebuoyIcon,
  ListIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  MoonIcon,
  PhoneCallIcon,
  PillIcon,
  QuestionIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  SignOutIcon,
  StethoscopeIcon,
  SunIcon,
  UserPlusIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react"
import { cn } from "cn"
import { toast } from "sonner"

import { AddAccountDialog } from "@/components/auth/add-account-dialog"
import { MotionReveal } from "@/components/shared/motion-reveal"
import { PdpaConsentDialog } from "@/components/shared/pdpa-consent-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import {
  useHealthPulse,
  type WorkspaceSection,
} from "@/hooks/use-healthpulse"
import { ROLE_ASSISTANT_META } from "@/lib/groq/assistant-policy"
import { formatRM, formatShortName, getPersonInitials } from "@/lib/format"
import type { PrescriptionStatus, UserRole } from "@/types/domain"

function WorkspacePanelSkeleton() {
  return (
    <div
      className="space-y-4 py-2"
      role="status"
      aria-label="Loading clinical workspace"
    >
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Skeleton className="h-64 rounded-xl lg:col-span-7" />
        <Skeleton className="h-64 rounded-xl lg:col-span-5" />
      </div>
    </div>
  )
}

const AuthLandingView = dynamic(
  () =>
    import("@/components/auth/auth-landing-view").then(
      (mod) => mod.AuthLandingView
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)
const QuickCommandDialog = dynamic(
  () =>
    import("@/components/layout/quick-command-dialog").then(
      (mod) => mod.QuickCommandDialog
    ),
  { ssr: false }
)
const ClinicalTriagePanel = dynamic(
  () =>
    import("@/features/triage/clinical-triage-panel").then(
      (mod) => mod.ClinicalTriagePanel
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)

const RoleAssistantDrawer = dynamic(
  () =>
    import("@/components/shared/role-assistant-drawer").then(
      (mod) => mod.RoleAssistantDrawer
    ),
  { ssr: false }
)
const PatientAppointmentsView = dynamic(
  () =>
    import("@/features/appointments/patient-appointments-view").then(
      (mod) => mod.PatientAppointmentsView
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)
const PatientRecordsView = dynamic(
  () =>
    import("@/features/emr/patient-records-view").then(
      (mod) => mod.PatientRecordsView
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)
const SecureMessagingView = dynamic(
  () =>
    import("@/features/messaging/secure-messaging-view").then(
      (mod) => mod.SecureMessagingView
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)
const DoctorWorkspaceView = dynamic(
  () =>
    import("@/features/teleconsult/doctor-workspace-view").then(
      (mod) => mod.DoctorWorkspaceView
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)
const PharmacistQueueView = dynamic(
  () =>
    import("@/features/prescriptions/pharmacist-queue-view").then(
      (mod) => mod.PharmacistQueueView
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)
const AdminDashboardView = dynamic(
  () =>
    import("@/features/analytics/admin-dashboard-view").then(
      (mod) => mod.AdminDashboardView
    ),
  { loading: () => <WorkspacePanelSkeleton /> }
)

const ROLE_LABELS: Record<UserRole, string> = {
  PATIENT: "Patient",
  DOCTOR: "Doctor",
  PHARMACIST: "Pharmacist",
  ADMIN: "Clinic Admin",
}

export function HealthPulseShell() {
  const { resolvedTheme, setTheme } = useTheme()
  const {
    currentUser,
    signedInAccounts,
    switchingAccountId,
    state,
    clinicSettings,
    activeRole,
    activeSection,
    activePatientId,
    activeDoctorId,
    activePrescriptionId,
    heldPrescriptions,
    setActiveSection,
    setActivePrescriptionId,
    switchAccount,
    signOut,
  } = useHealthPulse()

  const [cmdOpen, setCmdOpen] = React.useState(false)
  const [pdpaOpen, setPdpaOpen] = React.useState(false)
  const [addAccountOpen, setAddAccountOpen] = React.useState(false)
  const [helpOpen, setHelpOpen] = React.useState(false)
  const [assistantOpen, setAssistantOpen] = React.useState(false)
  const [assistantMounted, setAssistantMounted] = React.useState(false)
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false)
  const [rxStatusFilter, setRxStatusFilter] = React.useState<
    "ALL" | PrescriptionStatus
  >("ALL")

  const openCmdPalette = React.useCallback(() => {
    setCmdOpen(true)
  }, [])

  const openAddAccountDialog = React.useCallback(() => {
    setAddAccountOpen(true)
  }, [])

  const dynamicFeeRangeLabel = React.useMemo(() => {
    const fees = state.doctors
      .map((d) => d.consult_fee_rm)
      .filter((f) => Number.isFinite(f) && f > 0)
    if (fees.length === 0) return "upfront RM clinic fees"
    const minFee = Math.min(...fees)
    const maxFee = Math.max(...fees)
    return minFee === maxFee
      ? formatRM(minFee)
      : `${formatRM(minFee)}–${formatRM(maxFee)}`
  }, [state.doctors])

  const openPdpaDialog = React.useCallback(() => {
    setPdpaOpen(true)
  }, [])

  const openAssistantDrawer = React.useCallback(() => {
    setAssistantMounted(true)
    setAssistantOpen(true)
  }, [])

  React.useEffect(() => {
    toast.dismiss()
  }, [activeSection])

  React.useEffect(() => {
    if (!currentUser) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setCmdOpen((open) => !open)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [currentUser])

  const activePatient = React.useMemo(
    () =>
      state.patients.find((p) => p.patient_id === activePatientId) ??
      state.patients[0] ??
      null,
    [state.patients, activePatientId]
  )

  const activeDoctor = React.useMemo(
    () =>
      state.doctors.find((d) => d.doctor_id === activeDoctorId) ??
      state.doctors[0] ??
      null,
    [state.doctors, activeDoctorId]
  )

  // Real auth gate: unauthenticated users land on the Sign In / Register screen
  if (!currentUser) {
    return <AuthLandingView />
  }

  const pendingRxCount = state.prescriptions.filter(
    (p) => p.status === "PENDING"
  ).length
  const doctorOwnQueueCount = activeDoctor
    ? state.appointments.filter(
        (a) =>
          a.doctor_id === activeDoctor.doctor_id &&
          (a.status === "BOOKED" || a.status === "IN_PROGRESS")
      ).length
    : state.appointments.filter(
        (a) => a.status === "BOOKED" || a.status === "IN_PROGRESS"
      ).length
  const unreadPatientMsgs = activePatient
    ? state.messages.filter(
        (m) =>
          m.patient_id === activePatient.patient_id &&
          m.sender_role === "DOCTOR" &&
          !m.is_read
      ).length
    : 0
  const unreadDoctorMsgs = activeDoctor
    ? state.messages.filter(
        (m) =>
          m.doctor_id === activeDoctor.doctor_id &&
          m.sender_role === "PATIENT" &&
          !m.is_read
      ).length
    : 0

  const navItemsByRole: Record<
    UserRole,
    Array<{
      id: WorkspaceSection
      label: string
      mobileLabel: string
      icon: React.ReactNode
      count?: number
    }>
  > = {
    PATIENT: [
      {
        id: "patient-overview",
        label: "Symptom check",
        mobileLabel: "Symptoms",
        icon: <HeartbeatIcon className="size-4" />,
      },
      {
        id: "patient-booking",
        label: "Appointments",
        mobileLabel: "Appts",
        icon: <CalendarCheckIcon className="size-4" />,
        count: activePatient
          ? state.appointments.filter(
              (a) =>
                a.patient_id === activePatient.patient_id &&
                a.status === "BOOKED"
            ).length
          : 0,
      },
      {
        id: "patient-records",
        label: "Health records",
        mobileLabel: "Records",
        icon: <FileTextIcon className="size-4" />,
      },
      {
        id: "patient-messages",
        label: "Messages",
        mobileLabel: "Messages",
        icon: <ChatCircleTextIcon className="size-4" />,
        count: unreadPatientMsgs,
      },
    ],
    DOCTOR: [
      {
        id: "doctor-workspace",
        label: "Consultations",
        mobileLabel: "Consults",
        icon: <StethoscopeIcon className="size-4" />,
        count: doctorOwnQueueCount,
      },
      {
        id: "doctor-messages",
        label: "Messages",
        mobileLabel: "Messages",
        icon: <ChatCircleTextIcon className="size-4" />,
        count: unreadDoctorMsgs,
      },
    ],
    PHARMACIST: [
      {
        id: "pharmacist-queue",
        label: "Prescriptions",
        mobileLabel: "Rx Queue",
        icon: <PillIcon className="size-4" />,
        count: pendingRxCount,
      },
    ],
    ADMIN: [
      {
        id: "admin-analytics",
        label: "Overview",
        mobileLabel: "Overview",
        icon: <BuildingsIcon className="size-4" />,
      },
      {
        id: "admin-schedules",
        label: "Doctor schedules",
        mobileLabel: "Schedules",
        icon: <StethoscopeIcon className="size-4" />,
      },
      {
        id: "admin-audit",
        label: "Audit logs",
        mobileLabel: "Audit",
        icon: <ShieldCheckIcon className="size-4" />,
      },
    ],
  }

  // Pharmacist live sorted queue for sidebar workbench (allergy-override pending first)
  const sidebarPrescriptions =
    activeRole === "PHARMACIST"
      ? [...state.prescriptions]
          .filter((rx) =>
            rxStatusFilter === "ALL" ? true : rx.status === rxStatusFilter
          )
          .sort((a, b) => {
            const rank = (rx: (typeof state.prescriptions)[number]) => {
              if (rx.status === "PENDING" && rx.allergy_override_reason) return 0
              if (rx.status === "PENDING") return 1
              return 2
            }
            return rank(a) - rank(b)
          })
      : []

  const findBranch = (branchId?: string) =>
    state.branches.find((b) => b.branch_id === branchId) ?? state.branches[0]

  const userBranch = findBranch(currentUser.branchId)
  const network = clinicSettings.network_profile
  const roleName = ROLE_LABELS[activeRole]
  const assistantMeta = ROLE_ASSISTANT_META[activeRole]
  const contextLabel =
    activeRole === "PATIENT"
      ? userBranch?.name.replace(" (HQ)", "") ?? `${network.shortName} Clinic`
      : activeRole === "DOCTOR"
        ? `${activeDoctor?.specialty.split("&")[0]?.trim() ?? "Clinical Care"} · ${userBranch?.code ?? "BP"}`
        : activeRole === "PHARMACIST"
          ? `Pharmacy · ${userBranch?.code ?? "BP"}`
          : `${network.regionShort} Network`

  const visibleNav = navItemsByRole[activeRole]
  const hasSevereAllergy = Boolean(
    activePatient?.allergies.some((a) => a.severity === "SEVERE")
  )
  const displayUserName =
    activeRole === "PATIENT"
      ? currentUser.fullName
      : formatShortName(currentUser.fullName)
  const displayInitials = getPersonInitials(currentUser.fullName)
  const displayBranchShort =
    activeRole === "ADMIN"
      ? `${state.branches.length} Branches`
      : userBranch?.code ?? "BP"

  const otherSignedInAccounts = signedInAccounts.filter(
    (acct) => acct.userId !== currentUser.userId
  )
  const hasMultipleAccounts = otherSignedInAccounts.length > 0

  const renderAccountPopup = () => (
    <Menu.Popup
      aria-label="Account and workspace switcher"
      className="w-72 space-y-1 rounded-xl border border-border bg-popover p-1.5 shadow-lg outline-none"
    >
      <div className="flex items-center gap-2.5 px-2 py-1.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
          {displayInitials}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <p className="truncate text-[13px] font-semibold text-foreground">
              {currentUser.fullName}
            </p>
            <CheckIcon
              className="size-3.5 shrink-0 text-clinical-emerald"
              weight="bold"
              aria-hidden="true"
            />
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {roleName} · {currentUser.email}
          </p>
        </div>
      </div>

      {hasMultipleAccounts && (
        <>
          <Menu.Separator className="my-1 h-px bg-divider" />
          <Menu.Group className="space-y-0.5">
            <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
              Switch signed-in account
            </p>
            {otherSignedInAccounts.map((acct) => {
              const acctRoleLabel = ROLE_LABELS[acct.role]
              const acctDisplay =
                acct.role === "PATIENT"
                  ? acct.fullName
                  : formatShortName(acct.fullName)
              const isSwitching = switchingAccountId === acct.userId
              return (
                <Menu.Item
                  key={acct.userId}
                  disabled={switchingAccountId !== null}
                  onClick={() => void switchAccount(acct.userId)}
                  className="flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors outline-none data-[highlighted]:bg-surface-subtle disabled:opacity-60 sm:min-h-9"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
                    {getPersonInitials(acct.fullName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">
                      {isSwitching ? "Switching..." : acctDisplay}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {acctRoleLabel}
                    </p>
                  </div>
                  <ArrowsLeftRightIcon
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </Menu.Item>
              )
            })}
          </Menu.Group>
        </>
      )}

      <Menu.Separator className="my-1 h-px bg-divider" />
      <Menu.Group className="space-y-0.5">
        <Menu.Item
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground transition-colors outline-none data-[highlighted]:bg-surface-subtle sm:hidden"
        >
          <SunIcon className="hidden size-3.5 shrink-0 dark:block" />
          <MoonIcon className="size-3.5 shrink-0 dark:hidden" />
          <span>
            {resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          </span>
        </Menu.Item>
        <Menu.Item
          onClick={openAddAccountDialog}
          className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium text-primary transition-colors outline-none data-[highlighted]:bg-accent/60 sm:min-h-8.5"
        >
          <UserPlusIcon className="size-3.5 shrink-0" weight="bold" />
          <span>Sign in another account</span>
        </Menu.Item>
        {activeRole === "PATIENT" && (
          <Menu.Item
            onClick={openPdpaDialog}
            className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground transition-colors outline-none data-[highlighted]:bg-surface-subtle sm:min-h-8.5"
          >
            <ShieldCheckIcon className="size-3.5 shrink-0 text-clinical-emerald" />
            <span>Privacy &amp; PDPA consent</span>
          </Menu.Item>
        )}
      </Menu.Group>

      <Menu.Separator className="my-1 h-px bg-divider" />
      <Menu.Group className="space-y-0.5">
        <Menu.Item
          onClick={() => void signOut("current")}
          className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium text-clinical-danger transition-colors outline-none data-[highlighted]:bg-clinical-danger-soft sm:min-h-8.5"
        >
          <SignOutIcon className="size-3.5 shrink-0" />
          <span>
            {hasMultipleAccounts ? `Sign out ${roleName}` : "Sign out"}
          </span>
        </Menu.Item>
        {hasMultipleAccounts && (
          <Menu.Item
            onClick={() => void signOut("all")}
            className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors outline-none data-[highlighted]:bg-surface-subtle data-[highlighted]:text-foreground sm:min-h-8"
          >
            <ArrowCounterClockwiseIcon className="size-3.5 shrink-0" />
            <span>Sign out of all accounts</span>
          </Menu.Item>
        )}
      </Menu.Group>
    </Menu.Popup>
  )

  const renderRailContent = (isMobileDrawer = false) => (
    <div
      className={cn(
        "flex h-full flex-col justify-between bg-sidebar px-3 py-3.5 text-sidebar-foreground",
        isMobileDrawer && "pb-[max(1rem,env(safe-area-inset-bottom))]"
      )}
    >
      {/* Top: Quiet Neutral Clinical Brand Header + Quick Search + Navigation */}
      <div className="space-y-3.5 overflow-y-auto">
        <div className="flex items-center justify-between gap-2 border-b border-sidebar-border px-1.5 pb-3">
          <button
            type="button"
            onClick={() => {
              setActiveSection(visibleNav[0].id)
              if (isMobileDrawer) setMobileNavOpen(false)
            }}
            className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-md py-0.5 text-left focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
          >
            <div className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-brand-blue text-white">
              <HeartbeatIcon className="size-4" weight="bold" />
            </div>
            <div className="min-w-0">
              <div className="text-[14.5px] leading-tight font-semibold tracking-tight text-sidebar-foreground">
                HealthPulse
              </div>
              <div className="truncate text-xs text-sidebar-muted">
                {network.shortName}
              </div>
            </div>
          </button>
        </div>

        <div className="px-0.5">
          <button
            type="button"
            onClick={() => {
              openCmdPalette()
              if (isMobileDrawer) setMobileNavOpen(false)
            }}
            aria-label="Quick search (Ctrl K)"
            className="flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-sidebar-border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:border-input-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
          >
            <span className="flex items-center gap-2 truncate">
              <MagnifyingGlassIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">Quick jump</span>
            </span>
            <kbd className="clinical-code rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-xs text-muted-foreground">
              Ctrl K
            </kbd>
          </button>
        </div>

        <nav aria-label="Primary navigation" className="space-y-0.5">
          {visibleNav.map((item) => {
            const active = activeSection === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setActiveSection(item.id)
                  if (isMobileDrawer) setMobileNavOpen(false)
                }}
                className={cn(
                  "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-9",
                  active
                    ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                    : "font-medium text-sidebar-muted hover:bg-secondary/80 hover:text-sidebar-foreground"
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "shrink-0",
                      active
                        ? "text-sidebar-accent-foreground"
                        : "text-sidebar-muted"
                    )}
                  >
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && item.count > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                      active
                        ? "bg-brand-blue text-white"
                        : "bg-secondary text-muted-foreground"
                    )}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            )
          })}

          {/* Pharmacist Live Rx Queue Directly Inside Left Rail (Single Desktop Queue Owner) */}
          {activeRole === "PHARMACIST" && state.prescriptions.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <div className="mb-1.5 border-t border-sidebar-border" />
              <div className="flex items-center justify-between px-2 text-xs font-medium text-sidebar-muted">
                <span>Live queue</span>
                <span className="tabular-nums">{pendingRxCount} pending</span>
              </div>
              <div
                role="group"
                aria-label="Filter prescription queue"
                className="grid grid-cols-3 gap-1 px-0.5"
              >
                {(
                  [
                    { value: "ALL", label: "All" },
                    { value: "PENDING", label: "Pending" },
                    { value: "DISPENSED", label: "Done" },
                  ] as const
                ).map((opt) => {
                  const active = rxStatusFilter === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRxStatusFilter(opt.value)}
                      className={cn(
                        "min-h-8 cursor-pointer rounded-md px-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-7",
                        active
                          ? "bg-brand-blue font-semibold text-white"
                          : "bg-card/80 text-sidebar-muted hover:bg-card hover:text-sidebar-foreground"
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
              <div className="space-y-1">
                {sidebarPrescriptions.length === 0 ? (
                  <p className="px-2 py-2 text-xs text-sidebar-muted">
                    No prescriptions match this filter.
                  </p>
                ) : (
                  sidebarPrescriptions.map((rx) => {
                    const isSelected = rx.prescription_id === activePrescriptionId
                    const isHeld = Boolean(heldPrescriptions[rx.prescription_id])
                    const hasOverride = Boolean(rx.allergy_override_reason)
                    return (
                      <button
                        key={rx.prescription_id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setActivePrescriptionId(rx.prescription_id)
                          setActiveSection("pharmacist-queue")
                          if (isMobileDrawer) setMobileNavOpen(false)
                        }}
                        className={cn(
                          "flex min-h-11 w-full cursor-pointer flex-col gap-0.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-10",
                          isSelected
                            ? "border-primary/45 bg-sidebar-accent text-sidebar-accent-foreground"
                            : "border-transparent bg-card/70 text-sidebar-foreground hover:border-sidebar-border hover:bg-card"
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="clinical-code text-xs font-semibold whitespace-nowrap">
                            {rx.rx_code}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="min-w-0 truncate text-xs text-sidebar-muted">
                            {formatShortName(rx.patient_name)}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap",
                              rx.status === "DISPENSED"
                                ? "bg-clinical-emerald-soft text-clinical-emerald"
                                : isHeld
                                  ? "bg-clinical-amber-soft text-clinical-amber"
                                  : hasOverride
                                    ? "bg-clinical-danger-soft text-clinical-danger"
                                    : "bg-clinical-amber-soft text-clinical-amber"
                            )}
                          >
                            {rx.status === "DISPENSED"
                              ? "Dispensed"
                              : isHeld
                                ? "On hold"
                                : hasOverride
                                  ? "Override"
                                  : "Pending"}
                          </span>
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          )}

          <div className="pt-2.5">
            <div className="mb-2 border-t border-sidebar-border" />
            {isMobileDrawer && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    openAssistantDrawer()
                    setMobileNavOpen(false)
                  }}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-primary transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
                >
                  <LifebuoyIcon className="size-4 shrink-0" weight="bold" />
                  <span className="truncate">{assistantMeta.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTheme(resolvedTheme === "dark" ? "light" : "dark")
                    setMobileNavOpen(false)
                  }}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-normal text-sidebar-muted transition-colors hover:bg-secondary/80 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
                >
                  <SunIcon className="hidden size-4 shrink-0 dark:block" />
                  <MoonIcon className="size-4 shrink-0 dark:hidden" />
                  <span className="truncate">
                    {resolvedTheme === "dark" ? "Light display mode" : "Dark display mode"}
                  </span>
                </button>
              </>
            )}
            {activeRole === "PATIENT" && (
              <button
                type="button"
                onClick={() => {
                  openPdpaDialog()
                  if (isMobileDrawer) setMobileNavOpen(false)
                }}
                className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-normal text-sidebar-muted transition-colors hover:bg-secondary/80 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
              >
                <ShieldCheckIcon className="size-4 shrink-0 text-clinical-emerald" />
                <span className="truncate">Privacy &amp; consent</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setHelpOpen(true)
                if (isMobileDrawer) setMobileNavOpen(false)
              }}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-normal text-sidebar-muted transition-colors hover:bg-secondary/80 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
            >
              {activeRole === "PATIENT" ? (
                <>
                  <QuestionIcon className="size-4 shrink-0 text-sidebar-muted" />
                  <span className="truncate">Clinic locations &amp; help</span>
                </>
              ) : (
                <>
                  <MapPinIcon className="size-4 shrink-0 text-sidebar-muted" />
                  <span className="truncate">Branch directory</span>
                </>
              )}
            </button>
          </div>
        </nav>
      </div>

      {/* Bottom: Signed-in Identity + Quiet Allergy/Theme Controls + Quick Switcher + Sign Out */}
      <div className="space-y-2 border-t border-sidebar-border pt-3">
        <div className="flex items-center gap-2 rounded-lg px-1.5 py-1">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
            {displayInitials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-sidebar-foreground">
              {displayUserName}
            </p>
            <p className="truncate text-xs text-sidebar-muted">
              {roleName} · {displayBranchShort}
            </p>
          </div>
          {!isMobileDrawer && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0 cursor-pointer text-sidebar-muted hover:text-sidebar-foreground"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              aria-label="Toggle light or dark display theme"
            >
              <SunIcon className="hidden size-4 dark:block" />
              <MoonIcon className="size-4 dark:hidden" />
            </Button>
          )}
        </div>

        {activeRole === "PATIENT" &&
          activePatient &&
          activePatient.allergies.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveSection("patient-records")
                if (isMobileDrawer) setMobileNavOpen(false)
              }}
              title={activePatient.allergies
                .map((a) => `${a.allergen} (${a.reaction} · ${a.severity})`)
                .join("; ")}
              className={cn(
                "flex min-h-9 w-full cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
                hasSevereAllergy
                  ? "border-clinical-danger-border bg-clinical-danger-soft/75 text-clinical-danger hover:bg-clinical-danger-soft"
                  : "border-clinical-amber-border bg-clinical-amber-soft/75 text-clinical-amber hover:bg-clinical-amber-soft"
              )}
            >
              <ShieldWarningIcon className="size-3.5 shrink-0" weight="fill" />
              <span className="min-w-0 flex-1 truncate">
                Allergy:{" "}
                {activePatient.allergies[0].allergen.split("/")[0].trim()}
                {activePatient.allergies.length > 1
                  ? ` +${activePatient.allergies.length - 1}`
                  : ""}
              </span>
            </button>
          )}

        {hasMultipleAccounts && (
          <div className="space-y-0.5 rounded-lg border border-sidebar-border bg-card p-1.5">
            <p className="flex items-center justify-between px-2 pt-0.5 pb-0.5 text-xs font-medium text-muted-foreground">
              <span>Quick switch</span>
              <span className="tabular-nums">{signedInAccounts.length}</span>
            </p>
            {otherSignedInAccounts.map((acct) => {
              const isSwitching = switchingAccountId === acct.userId
              return (
                <button
                  key={acct.userId}
                  type="button"
                  disabled={switchingAccountId !== null}
                  onClick={() => {
                    if (isMobileDrawer) setMobileNavOpen(false)
                    void switchAccount(acct.userId)
                  }}
                  className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none disabled:opacity-60 sm:min-h-7.5"
                >
                  <span className="min-w-0 truncate font-medium text-foreground">
                    {isSwitching ? "Switching..." : ROLE_LABELS[acct.role]}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {acct.role === "PATIENT"
                      ? acct.fullName.split(" ")[0]
                      : formatShortName(acct.fullName)}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        <div className="space-y-1">
          {activeRole !== "PATIENT" && (
            <button
              type="button"
              onClick={() => {
                if (isMobileDrawer) setMobileNavOpen(false)
                openAddAccountDialog()
              }}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-primary transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8"
            >
              <UserPlusIcon className="size-3.5 shrink-0" />
              <span className="truncate">Add account</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (isMobileDrawer) setMobileNavOpen(false)
              void signOut("current")
            }}
            className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-sidebar-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
          >
            <SignOutIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">
              {hasMultipleAccounts ? `Sign out ${roleName}` : "Sign out"}
            </span>
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      <a
        href="#main-workspace"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-brand-blue focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:ring-2 focus:ring-ring focus:outline-none"
      >
        Skip to main content
      </a>

      {/* DESKTOP QUIET NEUTRAL SIDEBAR (232px) */}
      <aside className="no-print hidden border-r border-sidebar-border lg:sticky lg:top-0 lg:block lg:h-screen lg:w-[232px] lg:shrink-0">
        {renderRailContent(false)}
      </aside>

      {/* MOBILE / TABLET DRAWER */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent
          side="left"
          showCloseButton={true}
          className="h-dvh w-[272px] border-r border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>HealthPulse Navigation</SheetTitle>
          </SheetHeader>
          {renderRailContent(true)}
        </SheetContent>
      </Sheet>

      {/* WORKSPACE COLUMN */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* MOBILE / TABLET HEADER (< 1024px) */}
        <header className="no-print sticky top-0 z-40 flex h-14 items-center justify-between gap-1.5 border-b border-border bg-background/95 px-2 backdrop-blur-xs sm:px-4 lg:hidden">
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ListIcon className="size-5" />
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-blue text-white">
                <HeartbeatIcon className="size-3.5" weight="bold" />
              </div>
              <span className="text-[14px] font-semibold tracking-tight whitespace-nowrap text-foreground">
                HealthPulse
              </span>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-1">
            {activeRole === "PATIENT" && (
              <a
                href={`tel:${clinicSettings.emergency_contact.emergencyNumber}`}
                aria-label={`Emergency call ${clinicSettings.emergency_contact.emergencyNumber}`}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-clinical-danger-border bg-clinical-danger-soft px-2.5 text-xs font-semibold whitespace-nowrap text-clinical-danger focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <PhoneCallIcon className="size-3.5 shrink-0" weight="fill" />
                <span>{clinicSettings.emergency_contact.emergencyNumber}</span>
              </a>
            )}
            {activeRole === "PATIENT" &&
              activeSection !== "patient-records" &&
              activePatient &&
              activePatient.allergies.length > 0 && (
                <button
                  type="button"
                  aria-label={`Recorded allergies: ${activePatient.allergies.map((a) => a.allergen).join(", ")}. Open health records.`}
                  onClick={() => setActiveSection("patient-records")}
                  className={cn(
                    "hidden min-h-11 max-w-[200px] cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:inline-flex",
                    hasSevereAllergy
                      ? "border-clinical-danger-border bg-card text-clinical-danger hover:bg-clinical-danger-soft"
                      : "border-clinical-amber-border bg-card text-clinical-amber hover:bg-clinical-amber-soft"
                  )}
                >
                  <ShieldWarningIcon
                    className="size-3.5 shrink-0"
                    weight="fill"
                  />
                  <span className="truncate">
                    Allergy:{" "}
                    {activePatient.allergies[0].allergen.split("/")[0].trim()}
                  </span>
                  {activePatient.allergies.length > 1 && (
                    <span className="shrink-0 font-semibold tabular-nums">
                      +{activePatient.allergies.length - 1}
                    </span>
                  )}
                </button>
              )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "size-11 shrink-0 cursor-pointer",
                activeRole === "PATIENT" ? "hidden sm:inline-flex" : "inline-flex"
              )}
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              aria-label="Toggle light or dark display theme"
            >
              <SunIcon className="hidden size-4 dark:block" />
              <MoonIcon className="size-4 dark:hidden" />
            </Button>
            <button
              type="button"
              aria-label={`Open ${assistantMeta.name}`}
              onClick={openAssistantDrawer}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-primary hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:gap-1.5"
            >
              <LifebuoyIcon className="size-4 shrink-0" weight="bold" />
              <span className="sm:hidden">{assistantMeta.mobileLabel}</span>
              <span className="hidden sm:inline">
                {assistantMeta.shortLabel}
              </span>
            </button>
            <Menu.Root>
              <Menu.Trigger
                aria-label={`Account menu (${roleName})`}
                className="group inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 text-xs font-medium text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:px-2.5"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground sm:hidden">
                  {displayInitials}
                </span>
                <span
                  aria-hidden="true"
                  className="hidden size-1.5 shrink-0 rounded-full bg-clinical-emerald sm:inline-block"
                />
                <span className="hidden sm:inline">{roleName}</span>
                {hasMultipleAccounts && (
                  <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
                    · {signedInAccounts.length}
                  </span>
                )}
                <CaretDownIcon className="hidden size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[popup-open]:rotate-180 motion-reduce:transition-none sm:inline" />
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner align="end" sideOffset={6} className="z-50">
                  {renderAccountPopup()}
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </header>

        {/* MOBILE PATIENT PERSISTENT ALLERGY STRIP (< 640px) */}
        {activeRole === "PATIENT" &&
          activeSection !== "patient-records" &&
          activePatient &&
          activePatient.allergies.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveSection("patient-records")}
              className={cn(
                "no-print flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 border-b px-3.5 py-2 text-left text-xs font-medium sm:hidden",
                hasSevereAllergy
                  ? "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger"
                  : "border-clinical-amber-border bg-clinical-amber-soft text-clinical-amber"
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                <ShieldWarningIcon className="size-3.5 shrink-0" weight="fill" />
                <span className="truncate">
                  Allergy:{" "}
                  {activePatient.allergies
                    .map((a) => a.allergen.split("/")[0].trim())
                    .join(", ")}
                </span>
              </span>
              <span className="shrink-0 underline">View</span>
            </button>
          )}

        {/* SLIM DESKTOP TOP CONTEXT BAR (48px — Deduplicated from Sidebar) */}
        <header className="no-print sticky top-0 z-30 hidden h-12 items-center justify-between gap-4 border-b border-border bg-background/95 px-6 backdrop-blur-xs lg:flex">
          <div className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
            <span className="truncate font-medium text-foreground">
              {contextLabel}
            </span>
            {activeRole === "PATIENT" && activePatient && (
              <>
                <span aria-hidden="true" className="text-input">
                  ·
                </span>
                <span className="clinical-code shrink-0 rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {activePatient.mrn}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {activeRole === "PATIENT" && (
              <a
                href={`tel:${clinicSettings.emergency_contact.emergencyNumber}`}
                className="inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-full border border-clinical-danger-border bg-clinical-danger-soft px-2.5 text-xs font-semibold whitespace-nowrap text-clinical-danger transition-colors hover:bg-clinical-danger-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none"
              >
                <PhoneCallIcon className="size-3.5 shrink-0" weight="fill" />
                <span>
                  Emergency {clinicSettings.emergency_contact.emergencyNumber}
                </span>
              </a>
            )}

            <button
              type="button"
              onClick={openAssistantDrawer}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/45 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none"
            >
              <LifebuoyIcon
                className="size-3.5 shrink-0 text-primary"
                weight="bold"
              />
              <span>{assistantMeta.name}</span>
            </button>

            {/* Authenticated Multi-Account Switcher Menu (Real Server-Verified Sessions) */}
            <Menu.Root>
              <Menu.Trigger className="group inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-input-hover hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-clinical-emerald"
                />
                <span>{roleName}</span>
                {hasMultipleAccounts && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    · {signedInAccounts.length}
                  </span>
                )}
                <CaretDownIcon className="size-3.5 text-muted-foreground transition-transform group-data-[popup-open]:rotate-180 motion-reduce:transition-none" />
              </Menu.Trigger>

              <Menu.Portal>
                <Menu.Positioner align="end" sideOffset={6} className="z-50">
                  {renderAccountPopup()}
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </header>

        {/* COMPACT CLINICAL WORKSPACE CANVAS */}
        <main
          id="main-workspace"
          tabIndex={-1}
          className={cn(
            "mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-3.5 focus:outline-none sm:px-6 lg:px-6 lg:py-4",
            visibleNav.length > 1 && "pb-24 lg:pb-4"
          )}
        >
          <MotionReveal key={`${currentUser.userId}:${activeSection}`}>
            {activeRole === "PATIENT" &&
              activeSection === "patient-overview" &&
              activePatient && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h1 className="text-[19px] leading-tight font-semibold tracking-tight text-foreground">
                      Symptom check
                    </h1>
                    <p className="text-[13px] text-muted-foreground">
                      Non-diagnostic care guide · {network.shortName}{" "}
                      {network.regionShort}
                    </p>
                  </div>

                  <ClinicalTriagePanel
                    key={activePatient.patient_id}
                    patient={activePatient}
                    onOpenPdpa={openPdpaDialog}
                  />
                </div>
              )}

            {activeRole === "PATIENT" &&
              activeSection === "patient-booking" && <PatientAppointmentsView />}
            {activeRole === "PATIENT" &&
              activeSection === "patient-records" && <PatientRecordsView />}
            {activeRole === "PATIENT" &&
              activeSection === "patient-messages" && (
                <SecureMessagingView perspective="PATIENT" />
              )}
            {activeRole === "DOCTOR" &&
              activeSection === "doctor-workspace" && <DoctorWorkspaceView />}
            {activeRole === "DOCTOR" && activeSection === "doctor-messages" && (
              <SecureMessagingView perspective="DOCTOR" />
            )}
            {activeRole === "PHARMACIST" &&
              activeSection === "pharmacist-queue" && (
                <PharmacistQueueView
                  statusFilter={rxStatusFilter}
                  onStatusFilterChange={setRxStatusFilter}
                />
              )}
            {activeRole === "ADMIN" &&
              (activeSection === "admin-analytics" ||
                activeSection === "admin-schedules" ||
                activeSection === "admin-audit") && <AdminDashboardView />}
          </MotionReveal>
        </main>

        {/* MOBILE / TABLET THUMB-ZONE BOTTOM NAVIGATION BAR (< 1024px) */}
        {visibleNav.length > 1 && (
          <nav
            aria-label="Workspace sections"
            className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] backdrop-blur-xs lg:hidden"
          >
            <div
              className="mx-auto grid max-w-lg gap-1"
              style={{
                gridTemplateColumns: `repeat(${visibleNav.length}, minmax(0, 1fr))`,
              }}
            >
              {visibleNav.map((item) => {
                const active = activeSection === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveSection(item.id)}
                    className={cn(
                      "relative flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      active
                        ? "bg-accent font-semibold text-accent-foreground"
                        : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                    )}
                  >
                    <span className="relative">
                      {item.icon}
                      {item.count !== undefined && item.count > 0 && (
                        <span className="absolute -top-1.5 -right-3.5 flex min-w-4 items-center justify-center rounded-full bg-brand-blue px-1 text-xs leading-4 font-semibold text-white tabular-nums">
                          {item.count > 99 ? "99+" : item.count}
                        </span>
                      )}
                    </span>
                    <span className="max-w-full truncate">
                      {item.mobileLabel}
                    </span>
                  </button>
                )
              })}
            </div>
          </nav>
        )}
      </div>

      {/* ROLE-SCOPED KEYBOARD COMMAND PALETTE (Ctrl+K — Statically Imported for Instant Solid Render) */}
      <QuickCommandDialog
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        roleName={roleName}
        activeRole={activeRole}
        assistantName={assistantMeta.name}
        navItems={visibleNav.map((item) => ({
          id: item.id,
          label: item.label,
          icon: item.icon,
        }))}
        otherSignedInAccounts={otherSignedInAccounts}
        onSelectSection={setActiveSection}
        onSwitchAccount={(userId) => void switchAccount(userId)}
        onOpenAddAccount={openAddAccountDialog}
        onOpenAssistant={openAssistantDrawer}
        onOpenPdpa={openPdpaDialog}
        onOpenHelp={() => setHelpOpen(true)}
        onToggleTheme={() =>
          setTheme(resolvedTheme === "dark" ? "light" : "dark")
        }
        isDark={resolvedTheme === "dark"}
        onSignOut={() => void signOut()}
      />

      {/* PATIENT-ONLY PDPA CONSENT DIALOG */}
      {activeRole === "PATIENT" && activePatient && (
        <PdpaConsentDialog
          key={activePatient.patient_id}
          open={pdpaOpen}
          onOpenChange={setPdpaOpen}
          patient={activePatient}
        />
      )}

      {/* ADD ANOTHER ACCOUNT DIALOG (REAL AUTH + STAFF 2FA) */}
      <AddAccountDialog
        open={addAccountOpen}
        onOpenChange={setAddAccountOpen}
      />

      {/* ROLE-AWARE CLINICAL ASSISTANT DRAWER */}
      {assistantMounted && (
        <RoleAssistantDrawer
          key={`${currentUser.userId}:${activeRole}`}
          open={assistantOpen}
          onOpenChange={setAssistantOpen}
          onOpenPdpa={activeRole === "PATIENT" ? openPdpaDialog : undefined}
        />
      )}

      {/* ROLE-TAILORED CLINIC DIRECTORY & HELP DIALOG */}
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="pr-8">
              {activeRole === "PATIENT"
                ? `${network.shortName} ${network.regionShort} clinics`
                : `${network.shortName} branch directory`}
            </DialogTitle>
            <DialogDescription>
              {activeRole === "PATIENT"
                ? `All ${state.branches.length} branches share your health records under Malaysia PDPA 2010.`
                : "Direct branch reception lines, operating hours, and 24/7 hospital escalation for clinic staff."}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[56dvh] space-y-3 overflow-y-auto pr-1">
            <div className="divide-y divide-divider border-y border-divider">
              {state.branches.map((branch) => (
                <div key={branch.branch_id} className="space-y-1 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {branch.name}
                    </p>
                    <span className="clinical-code text-xs text-muted-foreground">
                      {branch.code}
                    </span>
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    {branch.address}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-0.5 text-[13px]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <a
                        href={`tel:${branch.phone.replace(/[^0-9+]/g, "")}`}
                        className="inline-flex min-h-11 items-center gap-1 rounded font-medium text-primary tabular-nums hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                      >
                        <PhoneCallIcon className="size-3.5" />
                        {branch.phone}
                      </a>
                      <span className="text-muted-foreground">
                        {branch.operating_hours}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Copy phone number for ${branch.name}`}
                      onClick={() => {
                        void navigator.clipboard?.writeText(branch.phone)
                        toast.success(`Copied ${branch.phone} (${branch.code}).`)
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface-subtle px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                    >
                      <CopyIcon className="size-3.5" />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-clinical-danger-border bg-clinical-danger-soft/65 p-3 text-[13px]">
              <WarningOctagonIcon
                className="mt-0.5 size-4 shrink-0 text-clinical-danger"
                weight="fill"
              />
              <div>
                <p className="font-semibold text-clinical-danger">
                  {activeRole === "PATIENT"
                    ? "Medical emergencies · 24/7"
                    : "24/7 Emergency Department Referral"}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {activeRole === "PATIENT" ? (
                    <>
                      For chest pain, breathing difficulty, or sudden weakness,
                      call{" "}
                    </>
                  ) : (
                    <>
                      For acute red-flag cases requiring ambulance or emergency
                      transfer, dial{" "}
                    </>
                  )}
                  <a
                    href={`tel:${clinicSettings.emergency_contact.emergencyNumber}`}
                    className="rounded font-semibold text-clinical-danger tabular-nums underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none"
                  >
                    {clinicSettings.emergency_contact.emergencyNumber}
                  </a>{" "}
                  or refer directly to{" "}
                  {clinicSettings.emergency_contact.hospitalName} (
                  {clinicSettings.emergency_contact.hospitalShort} ·{" "}
                  <a
                    href={`tel:${clinicSettings.emergency_contact.phone.replace(/[^0-9+]/g, "")}`}
                    className="rounded font-medium text-foreground tabular-nums underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {clinicSettings.emergency_contact.phone}
                  </a>
                  ).
                </p>
              </div>
            </div>

            {activeRole === "PATIENT" && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  Frequently asked questions
                </p>
                <div className="divide-y divide-divider rounded-lg border border-border bg-card">
                  <details className="group px-3.5 py-2.5 text-[13px]">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded font-medium text-foreground marker:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      <span>
                        How does symptom check protect my privacy (PDPA 2010)?
                      </span>
                      <CaretDownIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      Your NRIC, phone number, and email are hidden
                      automatically before screening. Change optional settings
                      anytime under Privacy &amp; consent.
                    </p>
                  </details>
                  <details className="group px-3.5 py-2.5 text-[13px]">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded font-medium text-foreground marker:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      <span>How do video consultations work?</span>
                      <CaretDownIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      Book any open slot under Appointments (
                      {dynamicFeeRangeLabel} upfront). Cancel free of charge (
                      {formatRM(clinicSettings.billing_policy.cancelFeeRm)}) in
                      one click before the visit starts.
                    </p>
                  </details>
                  <details className="group px-3.5 py-2.5 text-[13px]">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded font-medium text-foreground marker:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      <span>
                        Can I collect my prescription at another branch?
                      </span>
                      <CaretDownIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      Yes. Your e-prescription syncs across all{" "}
                      {state.branches.length} {network.shortName} clinics for
                      verified counter pickup.
                    </p>
                  </details>
                </div>
              </div>
            )}

            {activeRole !== "PATIENT" && (
              <div className="space-y-1.5 rounded-lg border border-border bg-surface-subtle/60 p-3 text-[13px]">
                <p className="font-semibold text-foreground">
                  Quick clinical SOP ({roleName})
                </p>
                <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground">
                  {activeRole === "DOCTOR" && (
                    <>
                      <li>
                        Review severe allergies and cross-branch BP history
                        before signing ICD-10 and e-Rx.
                      </li>
                      <li>
                        Hard-stop allergy alerts require either safe formulary
                        substitution or a documented clinical rationale.
                      </li>
                      <li>
                        Use Ctrl+K to jump quickly between consultations and
                        patient messages.
                      </li>
                    </>
                  )}
                  {activeRole === "PHARMACIST" && (
                    <>
                      <li>
                        Complete all 3 counter checks (identity, allergy/dose,
                        bilingual counseling) before confirming dispense.
                      </li>
                      <li>
                        Use Hold &amp; clarify to lock dispensing and notify the
                        prescribing doctor &amp; audit trail.
                      </li>
                      <li>
                        Print the BM/EN counseling slip directly from the right
                        pane (auto white-paper print mode).
                      </li>
                    </>
                  )}
                  {activeRole === "ADMIN" && (
                    <>
                      <li>
                        Monitor telemedicine share against the{" "}
                        {clinicSettings.kpi_targets.targetTeleconsultPct}%
                        network target across all {state.branches.length}{" "}
                        branches.
                      </li>
                      <li>
                        Pausing video bookings keeps already booked visits
                        scheduled while halting new video slots.
                      </li>
                      <li>
                        Audit logs are append-only under PDPA 2010 and can be
                        scanned for anomalies or exported as CSV.
                      </li>
                    </>
                  )}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="clinical"
              className="min-h-11 w-full sm:min-h-9 sm:w-auto"
              onClick={() => setHelpOpen(false)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
