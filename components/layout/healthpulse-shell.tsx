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
  ChatTeardropTextIcon,
  CheckIcon,
  FileTextIcon,
  HeartbeatIcon,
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
} from "@phosphor-icons/react"
import { cn } from "cn"

import { AuthLandingView } from "@/components/auth/auth-landing-view"
import { MotionReveal } from "@/components/shared/motion-reveal"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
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
import { ClinicalTriagePanel } from "@/features/triage/clinical-triage-panel"
import {
  useHealthPulse,
  type WorkspaceSection,
} from "@/hooks/use-healthpulse"
import { ROLE_ASSISTANT_META } from "@/lib/groq/assistant-policy"
import { formatRM, formatShortName, getPersonInitials } from "@/lib/format"
import type { UserRole } from "@/types/domain"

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

const PdpaConsentDialog = dynamic(
  () =>
    import("@/components/shared/pdpa-consent-dialog").then(
      (mod) => mod.PdpaConsentDialog
    ),
  { ssr: false }
)
const AddAccountDialog = dynamic(
  () =>
    import("@/components/auth/add-account-dialog").then(
      (mod) => mod.AddAccountDialog
    ),
  { ssr: false }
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
    setActiveSection,
    switchAccount,
    signOut,
  } = useHealthPulse()

  const [cmdOpen, setCmdOpen] = React.useState(false)
  const [pdpaOpen, setPdpaOpen] = React.useState(false)
  const [addAccountOpen, setAddAccountOpen] = React.useState(false)
  const [addAccountMounted, setAddAccountMounted] = React.useState(false)
  const [helpOpen, setHelpOpen] = React.useState(false)
  const [assistantOpen, setAssistantOpen] = React.useState(false)
  const [pdpaMounted, setPdpaMounted] = React.useState(false)
  const [assistantMounted, setAssistantMounted] = React.useState(false)
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false)
  const activeMobileSubTabRef = React.useRef<HTMLButtonElement | null>(null)

  const openAddAccountDialog = React.useCallback(() => {
    setAddAccountMounted(true)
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
    setPdpaMounted(true)
    setPdpaOpen(true)
  }, [])

  const openAssistantDrawer = React.useCallback(() => {
    setAssistantMounted(true)
    setAssistantOpen(true)
  }, [])

  React.useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    activeMobileSubTabRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      inline: "nearest",
      block: "nearest",
    })
  }, [activeSection])

  const supportsQuickNav =
    activeRole === "PATIENT" || activeRole === "DOCTOR"

  React.useEffect(() => {
    if (!currentUser || !supportsQuickNav) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setCmdOpen((open) => !open)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [currentUser, supportsQuickNav])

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
        mobileLabel: "Appointments",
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
        label: "Branch operations",
        mobileLabel: "Operations",
        icon: <BuildingsIcon className="size-4" />,
      },
    ],
  }

  const findBranch = (branchId?: string) =>
    state.branches.find((b) => b.branch_id === branchId) ?? state.branches[0]

  const userBranch = findBranch(currentUser.branchId)
  const roleName = ROLE_LABELS[activeRole]
  const assistantMeta = ROLE_ASSISTANT_META[activeRole]
  const contextLabel =
    activeRole === "PATIENT"
      ? userBranch?.name.replace(" (HQ)", "") ?? "Harmoni Care Clinic"
      : activeRole === "DOCTOR"
        ? `${activeDoctor?.specialty.split("&")[0]?.trim() ?? "Clinical Care"} · ${userBranch?.code ?? "BP"}`
        : activeRole === "PHARMACIST"
          ? `Pharmacy · ${userBranch?.code ?? "BP"}`
          : `Batu Pahat Network · ${state.branches.length} Branches`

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
      className="w-72 space-y-1 rounded-xl border border-border bg-popover p-1.5 shadow-[0_12px_32px_-8px_rgba(7,19,34,0.22)] outline-none"
    >
      <div className="flex items-center gap-2.5 px-2 py-1.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-primary">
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
          onClick={openAddAccountDialog}
          className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium text-primary transition-colors outline-none data-[highlighted]:bg-accent/60 sm:min-h-8.5"
        >
          <UserPlusIcon className="size-3.5 shrink-0" weight="bold" />
          <span>Sign in another account</span>
        </Menu.Item>
        {activeRole === "PATIENT" && (
          <Menu.Item
            onClick={openPdpaDialog}
            className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground transition-colors outline-none data-[highlighted]:bg-surface-subtle sm:min-h-8.5"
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
                Harmoni Care
              </div>
            </div>
          </button>
        </div>

        {supportsQuickNav && (
          <div className="px-0.5">
            <button
              type="button"
              onClick={() => {
                setCmdOpen(true)
                if (isMobileDrawer) setMobileNavOpen(false)
              }}
              aria-label="Quick search (Ctrl K)"
              className="flex h-8.5 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-sidebar-border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:border-input-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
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
        )}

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
                  "flex min-h-10 w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-9",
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
                      "clinical-code rounded-full px-1.5 py-0.5 text-xs font-semibold",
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

          <div className="pt-2.5">
            <div className="mb-2 border-t border-sidebar-border" />
            <button
              type="button"
              onClick={() => {
                openAssistantDrawer()
                if (isMobileDrawer) setMobileNavOpen(false)
              }}
              className="flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-primary transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
            >
              <ChatTeardropTextIcon className="size-4 shrink-0" weight="bold" />
              <span className="truncate">{assistantMeta.name}</span>
            </button>
            {activeRole === "PATIENT" && (
              <button
                type="button"
                onClick={() => {
                  openPdpaDialog()
                  if (isMobileDrawer) setMobileNavOpen(false)
                }}
                className="flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-normal text-sidebar-muted transition-colors hover:bg-secondary/80 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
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
              className="flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-normal text-sidebar-muted transition-colors hover:bg-secondary/80 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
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

      {/* Bottom: Signed-in Identity + Quick Multi-Account Switcher + Sign Out */}
      <div className="space-y-2 border-t border-sidebar-border pt-3">
        <div className="flex items-center gap-2.5 rounded-lg px-1.5 py-1">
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
        </div>

        {hasMultipleAccounts && (
          <div className="space-y-0.5 rounded-lg border border-sidebar-border bg-card p-1.5">
            <p className="px-2 pt-0.5 pb-0.5 text-xs font-medium text-muted-foreground">
              Quick switch ({signedInAccounts.length})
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
          <button
            type="button"
            onClick={() => {
              if (isMobileDrawer) setMobileNavOpen(false)
              openAddAccountDialog()
            }}
            className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-primary transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8"
          >
            <UserPlusIcon className="size-3.5 shrink-0" />
            <span className="truncate">Add account</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (isMobileDrawer) setMobileNavOpen(false)
              void signOut("current")
            }}
            className="flex min-h-9.5 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-sidebar-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:min-h-8.5"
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

          <div className="flex min-w-0 items-center gap-1.5">
            {activeRole === "PATIENT" &&
              activeSection !== "patient-records" &&
              activePatient &&
              activePatient.allergies.length > 0 && (
                <button
                  type="button"
                  aria-label={`Recorded allergies: ${activePatient.allergies.map((a) => a.allergen).join(", ")}. Open health records.`}
                  onClick={() => setActiveSection("patient-records")}
                  className={cn(
                    "inline-flex min-h-11 max-w-[112px] cursor-pointer items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:max-w-[260px] sm:px-2.5",
                    hasSevereAllergy
                      ? "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger"
                      : "border-clinical-amber-border bg-clinical-amber-soft text-clinical-amber"
                  )}
                >
                  <ShieldWarningIcon
                    className="size-3.5 shrink-0"
                    weight="fill"
                  />
                  <span className="truncate">
                    <span className="hidden sm:inline">Allergy: </span>
                    {activePatient.allergies[0].allergen.split("/")[0].trim()}
                  </span>
                  {activePatient.allergies.length > 1 && (
                    <span className="clinical-code shrink-0 font-semibold">
                      +{activePatient.allergies.length - 1}
                    </span>
                  )}
                </button>
              )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-10 shrink-0 cursor-pointer"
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
              className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-primary hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-10 sm:w-auto sm:px-2.5"
            >
              <ChatTeardropTextIcon className="size-4 shrink-0" weight="bold" />
              <span className="hidden sm:inline">
                {assistantMeta.shortLabel}
              </span>
            </button>
            <Menu.Root>
              <Menu.Trigger
                aria-label={`Account menu (${roleName})`}
                className="group hidden min-h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:inline-flex"
              >
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rounded-full bg-clinical-emerald"
                />
                <span>{roleName}</span>
                {hasMultipleAccounts && (
                  <span className="clinical-code text-xs text-muted-foreground">
                    ({signedInAccounts.length})
                  </span>
                )}
                <CaretDownIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[popup-open]:rotate-180 motion-reduce:transition-none" />
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner align="end" sideOffset={6} className="z-50">
                  {renderAccountPopup()}
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </header>

        {/* MOBILE / TABLET ROLE CONTEXT STRIP */}
        {activeRole !== "PATIENT" && (
          <div className="no-print flex items-center justify-between gap-2 border-b border-divider bg-surface-subtle px-3.5 py-2 text-xs lg:hidden">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 font-semibold whitespace-nowrap text-foreground">
                {roleName}
              </span>
              <span aria-hidden="true" className="shrink-0 text-input">
                ·
              </span>
              <span className="min-w-0 truncate text-muted-foreground">
                {contextLabel}
              </span>
            </div>
            <span className="clinical-code shrink-0 whitespace-nowrap text-clinical-emerald">
              Signed in
            </span>
          </div>
        )}

        {/* MOBILE / TABLET SECTION SUB-TABS */}
        {visibleNav.length > 1 && (
          <div className="no-print border-b border-border bg-card lg:hidden">
            <nav
              aria-label="Workspace sections"
              className="flex items-center justify-start gap-1 overflow-x-auto px-2 py-2 sm:gap-2 sm:px-5"
            >
              {visibleNav.map((item) => {
                const active = activeSection === item.id
                return (
                  <button
                    key={item.id}
                    ref={active ? activeMobileSubTabRef : null}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveSection(item.id)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:px-3",
                      active
                        ? "bg-brand-blue font-semibold text-white"
                        : "bg-secondary text-secondary-foreground hover:bg-secondary-hover"
                    )}
                  >
                    <span>{item.mobileLabel}</span>
                    {item.count !== undefined && item.count > 0 && (
                      <span className="clinical-code text-xs opacity-90">
                        {item.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </nav>
          </div>
        )}

        {/* SLIM DESKTOP TOP CONTEXT BAR (48px) */}
        <header className="no-print sticky top-0 z-30 hidden h-12 items-center justify-between gap-4 border-b border-border bg-background/95 px-6 backdrop-blur-xs lg:flex">
          <div className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
            <span className="truncate font-semibold text-foreground">
              {visibleNav.find((n) => n.id === activeSection)?.label ??
                contextLabel}
            </span>
            <span aria-hidden="true" className="text-input">
              /
            </span>
            <span className="truncate text-muted-foreground">
              {contextLabel}
            </span>
            <span aria-hidden="true" className="text-input">
              ·
            </span>
            <span className="truncate font-medium text-foreground">
              {displayUserName}
            </span>
            {activeRole === "PATIENT" && activePatient && (
              <span className="clinical-code shrink-0 rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                {activePatient.mrn}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {activeRole === "PATIENT" &&
              activeSection !== "patient-records" &&
              activePatient &&
              activePatient.allergies.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveSection("patient-records")}
                  title={activePatient.allergies
                    .map(
                      (a) => `${a.allergen} (${a.reaction} · ${a.severity})`
                    )
                    .join("; ")}
                  className={cn(
                    "inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none",
                    hasSevereAllergy
                      ? "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger hover:bg-clinical-danger-hover"
                      : "border-clinical-amber-border bg-clinical-amber-soft text-clinical-amber"
                  )}
                >
                  <ShieldWarningIcon
                    className="size-3.5 shrink-0"
                    weight="fill"
                  />
                  <span>
                    Allergy:{" "}
                    {activePatient.allergies[0].allergen.split("/")[0].trim()}
                    {activePatient.allergies.length > 1
                      ? ` +${activePatient.allergies.length - 1}`
                      : ""}
                  </span>
                </button>
              )}

            <button
              type="button"
              onClick={openAssistantDrawer}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/45 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none"
            >
              <ChatTeardropTextIcon
                className="size-3.5 shrink-0 text-primary"
                weight="bold"
              />
              <span>{assistantMeta.name}</span>
            </button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7.5 shrink-0 cursor-pointer"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              aria-label="Toggle light or dark display theme"
            >
              <SunIcon className="hidden size-4 dark:block" />
              <MoonIcon className="size-4 dark:hidden" />
            </Button>

            {/* Authenticated Multi-Account Switcher Menu (Real Server-Verified Sessions) */}
            <Menu.Root>
              <Menu.Trigger className="group inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-input-hover hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-clinical-emerald"
                />
                <span>{roleName}</span>
                {hasMultipleAccounts && (
                  <span className="clinical-code text-xs text-muted-foreground">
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
          className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-3.5 focus:outline-none sm:px-6 lg:px-6 lg:py-4"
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
                    <p className="text-xs text-muted-foreground">
                      Anonymized pre-consultation guidance · Personal details
                      stripped server-side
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
              activeSection === "pharmacist-queue" && <PharmacistQueueView />}
            {activeRole === "ADMIN" && activeSection === "admin-analytics" && (
              <AdminDashboardView />
            )}
          </MotionReveal>
        </main>
      </div>

      {/* ROLE-SCOPED KEYBOARD COMMAND PALETTE (Ctrl+K — Multi-View Roles) */}
      {supportsQuickNav && (
        <CommandDialog open={cmdOpen} onOpenChange={setCmdOpen}>
          <Command>
            <CommandInput placeholder="Jump to a section..." />
            <CommandList>
              <CommandEmpty>No matching section found.</CommandEmpty>
              <CommandGroup heading={`${roleName} navigation`}>
                {visibleNav.map((item) => (
                  <CommandItem
                    key={item.id}
                    onSelect={() => {
                      setActiveSection(item.id)
                      setCmdOpen(false)
                    }}
                  >
                    <span className="text-primary">{item.icon}</span>
                    <span>{item.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
              {hasMultipleAccounts && (
                <CommandGroup heading="Switch signed-in account">
                  {otherSignedInAccounts.map((acct) => (
                    <CommandItem
                      key={acct.userId}
                      onSelect={() => {
                        setCmdOpen(false)
                        void switchAccount(acct.userId)
                      }}
                    >
                      <ArrowsLeftRightIcon className="size-4 text-primary" />
                      <span>
                        Switch to{" "}
                        {acct.role === "PATIENT"
                          ? acct.fullName
                          : formatShortName(acct.fullName)}{" "}
                        ({ROLE_LABELS[acct.role]})
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandGroup heading="Account">
                <CommandItem
                  onSelect={() => {
                    setCmdOpen(false)
                    openAddAccountDialog()
                  }}
                >
                  <UserPlusIcon className="size-4 text-primary" />
                  <span>Sign in another account</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    openAssistantDrawer()
                    setCmdOpen(false)
                  }}
                >
                  <ChatTeardropTextIcon className="size-4 text-primary" />
                  <span>Open {assistantMeta.name}</span>
                </CommandItem>
                {activeRole === "PATIENT" && (
                  <CommandItem
                    onSelect={() => {
                      openPdpaDialog()
                      setCmdOpen(false)
                    }}
                  >
                    <ShieldCheckIcon className="size-4 text-clinical-emerald" />
                    <span>Privacy &amp; PDPA preferences</span>
                  </CommandItem>
                )}
                <CommandItem
                  onSelect={() => {
                    setHelpOpen(true)
                    setCmdOpen(false)
                  }}
                >
                  {activeRole === "PATIENT" ? (
                    <>
                      <QuestionIcon className="size-4 text-muted-foreground" />
                      <span>Clinic locations &amp; help</span>
                    </>
                  ) : (
                    <>
                      <MapPinIcon className="size-4 text-muted-foreground" />
                      <span>Branch directory</span>
                    </>
                  )}
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    setCmdOpen(false)
                    void signOut()
                  }}
                >
                  <SignOutIcon className="size-4 text-clinical-danger" />
                  <span>Sign out</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
            <div className="flex items-center justify-between border-t border-border bg-surface-subtle px-3.5 py-2 text-xs text-muted-foreground">
              <span>↑↓ Move · ↵ Open · Esc Close</span>
              <span>Harmoni Care · Batu Pahat</span>
            </div>
          </Command>
        </CommandDialog>
      )}

      {/* PATIENT-ONLY PDPA CONSENT DIALOG */}
      {pdpaMounted && activeRole === "PATIENT" && activePatient && (
        <PdpaConsentDialog
          key={activePatient.patient_id}
          open={pdpaOpen}
          onOpenChange={setPdpaOpen}
          patient={activePatient}
        />
      )}

      {/* ADD ANOTHER ACCOUNT DIALOG (REAL AUTH + STAFF 2FA) */}
      {addAccountMounted && (
        <AddAccountDialog
          open={addAccountOpen}
          onOpenChange={setAddAccountOpen}
        />
      )}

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
            <DialogTitle className="flex items-center gap-2 pr-8">
              <MapPinIcon className="size-4.5 text-primary" weight="bold" />
              {activeRole === "PATIENT"
                ? "Harmoni Care Batu Pahat clinics"
                : "Harmoni Care branch directory"}
            </DialogTitle>
            <DialogDescription>
              {activeRole === "PATIENT"
                ? "All 3 branches share your health records securely under Malaysia PDPA 2010. Contact any clinic directly for urgent desk guidance."
                : "Direct branch reception lines, operating hours, and 24/7 hospital emergency escalation for Batu Pahat clinic staff."}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[56dvh] space-y-3 overflow-y-auto pr-1">
            <div className="divide-y divide-divider rounded-lg border border-border bg-card">
              {state.branches.map((branch) => (
                <div key={branch.branch_id} className="space-y-1 p-3.5">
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
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
                    <a
                      href={`tel:${branch.phone.replace(/[^0-9+]/g, "")}`}
                      className="clinical-code inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <PhoneCallIcon className="size-3.5" />
                      {branch.phone}
                    </a>
                    <span className="text-muted-foreground">
                      {branch.operating_hours}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3.5 py-2.5 text-[13px] text-clinical-danger">
              <p className="font-semibold">
                {activeRole === "PATIENT"
                  ? "Medical emergencies (24/7)"
                  : "24/7 Emergency Department Referral"}
              </p>
              <p className="mt-0.5 text-foreground">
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
                  className="clinical-code rounded font-semibold underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none"
                >
                  {clinicSettings.emergency_contact.emergencyNumber}
                </a>{" "}
                or refer directly to{" "}
                {clinicSettings.emergency_contact.hospitalName} (
                {clinicSettings.emergency_contact.hospitalShort} ·{" "}
                <span className="clinical-code">
                  {clinicSettings.emergency_contact.phone}
                </span>
                ).
              </p>
            </div>

            {activeRole === "PATIENT" && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  Frequently asked questions
                </p>
                <div className="divide-y divide-divider rounded-lg border border-border bg-card">
                  <details className="group px-3.5 py-2.5 text-[13px]">
                    <summary className="cursor-pointer list-none font-medium text-foreground marker:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      How does symptom check protect my privacy (PDPA 2010)?
                    </summary>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      MyKad numbers, phone numbers, and emails are automatically
                      redacted before any symptom text is processed. You can
                      change optional screening or reminder permissions anytime
                      under Privacy &amp; consent.
                    </p>
                  </details>
                  <details className="group px-3.5 py-2.5 text-[13px]">
                    <summary className="cursor-pointer list-none font-medium text-foreground marker:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      How do video consultations work?
                    </summary>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      Book any available slot under Appointments (
                      {dynamicFeeRangeLabel} upfront, depending on specialist).
                      You can cancel free of charge (RM 0.00) in one click
                      before the visit starts.
                    </p>
                  </details>
                  <details className="group px-3.5 py-2.5 text-[13px]">
                    <summary className="cursor-pointer list-none font-medium text-foreground marker:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      Can I collect my prescription at another Harmoni Care
                      branch?
                    </summary>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      Yes. Your doctor&apos;s digital e-prescription is shared
                      across Parit Raja, Batu Pahat Town, and Sri Gading clinics
                      so our pharmacists can verify allergies and prepare pickup
                      at your preferred branch.
                    </p>
                  </details>
                </div>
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
