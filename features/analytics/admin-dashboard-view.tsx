"use client"

import * as React from "react"
import {
  CopyIcon,
  DownloadSimpleIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import type {
  AdminAnomalyScanOutput,
  AdminExecutiveBriefOutput,
} from "@/lib/groq/clinical-assist-schemas"
import type { ClinicalAssistTelemetry } from "@/lib/groq/clinical-assist-service"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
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
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import {
  formatRM,
  formatShortTimestamp,
  roundPercentagesTo100,
} from "@/lib/format"
import type { AuditAction, UserRole } from "@/types/domain"

const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  VIEW_EMR: "EMR viewed",
  UPDATE_EMR: "EMR signed",
  CREATE_RX: "Prescription issued",
  DISPENSE_RX: "Medication dispensed",
  BOOK_APPT: "Visit booked",
  CANCEL_APPT: "Visit cancelled",
  RUN_TRIAGE: "Symptom check",
  UPDATE_PDPA_CONSENT: "Consent updated",
  EXPORT_REPORT: "Report exported",
  TOGGLE_SCHEDULE: "Schedule updated",
}

const ROLE_DISPLAY: Record<UserRole, { label: string; dot: string }> = {
  DOCTOR: { label: "Doctor", dot: "bg-primary" },
  PHARMACIST: { label: "Pharmacist", dot: "bg-clinical-emerald" },
  ADMIN: { label: "Clinic Admin", dot: "bg-foreground" },
  PATIENT: { label: "Patient", dot: "bg-muted-foreground" },
}

function formatAuditDetailText(raw: string, emergencyNumber: string): string {
  const consentMatch =
    /(?:PDPA\s*2010\s+|Privacy\s+(?:preferences|consent)\s+)?(?:consent\s+)?updated\s*\(Pre-[Tt]riage:\s*(Opt-In|Declined|On|Off),\s*Reminders:\s*(Opt-In|Declined|On|Off)\)/i.exec(
      raw
    )
  if (consentMatch) {
    const pre =
      /opt-in|on/i.test(consentMatch[1]) ? "On" : "Off"
    const rem =
      /opt-in|on/i.test(consentMatch[2]) ? "On" : "Off"
    return `Pre-triage: ${pre} · Reminders: ${rem}`
  }

  return raw
    .replace(/\s*with explicit PDPA\s*2010\s*consent\s*\([^)]*\)/gi, "")
    .replace(/\bPDPA\s*2010\s*/gi, "")
    .replace(/\bPDPA\s+/gi, "")
    .replace(/\b3-point\s+safety\s+checklist\s+and\s+/gi, "")
    .replace(/\b3-point\s+/gi, "")
    .replace(/\s*via GROQ_LIVE\b/gi, "")
    .replace(/\s*via LOCAL_FALLBACK\b/gi, "")
    .replace(/\s*via RED_FLAG_GUARD\b/gi, "")
    .replace(/\s*via automated screening\b/gi, "")
    .replace(/\b1 PII identifier\b/gi, "1 personal detail")
    .replace(/\b(\d+) PII identifiers\b/gi, "$1 personal details")
    .replace(/\b1 PII fields\b/g, "1 personal detail")
    .replace(/\b(\d+) PII fields\b/g, "$1 personal details")
    .replace(/\b1 clinical record\(s\)/g, "1 record")
    .replace(/\b(\d+) clinical record\(s\)/g, "$1 records")
    .replace(/\bclinical records reviewed\b/gi, "records reviewed")
    .replace(/\bLOW\b/g, "Routine")
    .replace(/\bMODERATE\b/g, "Moderate")
    .replace(/\bHIGH\b/g, "High priority")
    .replace(/\bEMERGENCY\b/g, `Emergency ${emergencyNumber}`)
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
}

/**
 * Clinic Admin Single-Glance Operations & Above-Fold Live Audit Dashboard
 * - 100% live PostgreSQL / Supabase operational metrics (zero hardcoded baselines)
 * - Compact 4-KPI strip + height-balanced Branch/Schedule middle row
 * - Append-only PDPA Audit Log with live search & role filters
 */
export function AdminDashboardView() {
  const {
    state,
    clinicSettings,
    heldPrescriptions,
    activeSection,
    setActiveSection,
    toggleDoctorTeleconsult,
    recordReportExport,
    handleSessionExpired,
  } = useHealthPulse()
  const targetTeleconsultPct = clinicSettings.kpi_targets.targetTeleconsultPct
  const network = clinicSettings.network_profile
  const emergencyNumber = clinicSettings.emergency_contact.emergencyNumber
  const [branchFilter, setBranchFilter] = React.useState<string>("ALL")
  const [auditSearch, setAuditSearch] = React.useState("")
  const [auditRoleFilter, setAuditRoleFilter] = React.useState<
    "ALL" | UserRole
  >("ALL")
  const [auditActionFilter, setAuditActionFilter] = React.useState<
    "ALL" | AuditAction
  >("ALL")
  const [pauseConfirmDoctor, setPauseConfirmDoctor] = React.useState<{
    doctorId: string
    fullName: string
    bookedVideoCount: number
  } | null>(null)
  const [showAllAudits, setShowAllAudits] = React.useState(false)
  const adminTab: "overview" | "schedules" | "audit" =
    activeSection === "admin-schedules"
      ? "schedules"
      : activeSection === "admin-audit"
        ? "audit"
        : "overview"
  const setAdminTab = (tab: "overview" | "schedules" | "audit") => {
    setActiveSection(
      tab === "schedules"
        ? "admin-schedules"
        : tab === "audit"
          ? "admin-audit"
          : "admin-analytics"
    )
  }
  const [briefDialogOpen, setBriefDialogOpen] = React.useState(false)
  const [loadingBrief, setLoadingBrief] = React.useState(false)
  const [execBrief, setExecBrief] = React.useState<{
    data: AdminExecutiveBriefOutput
    telemetry: ClinicalAssistTelemetry
  } | null>(null)
  const [anomalyDialogOpen, setAnomalyDialogOpen] = React.useState(false)
  const [loadingAnomaly, setLoadingAnomaly] = React.useState(false)
  const [anomalyScan, setAnomalyScan] =
    React.useState<AdminAnomalyScanOutput | null>(null)

  const filteredPatients = React.useMemo(
    () =>
      state.patients.filter((p) =>
        branchFilter === "ALL" ? true : p.primary_branch_id === branchFilter
      ),
    [state.patients, branchFilter]
  )
  const filteredAppts = React.useMemo(
    () =>
      state.appointments.filter((a) =>
        branchFilter === "ALL" ? true : a.branch_id === branchFilter
      ),
    [state.appointments, branchFilter]
  )
  const filteredRx = React.useMemo(
    () =>
      state.prescriptions.filter((p) =>
        branchFilter === "ALL" ? true : p.branch_id === branchFilter
      ),
    [state.prescriptions, branchFilter]
  )
  const filteredAudits = React.useMemo(
    () =>
      state.auditLogs.filter((l) =>
        branchFilter === "ALL" ? true : l.branch_id === branchFilter
      ),
    [state.auditLogs, branchFilter]
  )

  const teleconsultCount = filteredAppts.filter(
    (a) => a.mode === "TELEMEDICINE" && a.status !== "CANCELLED"
  ).length
  const activeApptCount = filteredAppts.filter(
    (a) => a.status !== "CANCELLED"
  ).length
  const teleconsultPct =
    activeApptCount > 0
      ? Math.round((teleconsultCount / activeApptCount) * 100)
      : 0

  const dispensedCount = filteredRx.filter(
    (r) => r.status === "DISPENSED"
  ).length
  const pendingCount = filteredRx.filter((r) => r.status === "PENDING").length

  const filteredBranches = state.branches.filter((b) =>
    branchFilter === "ALL" ? true : b.branch_id === branchFilter
  )
  const filteredDoctors = state.doctors.filter((d) =>
    branchFilter === "ALL" ? true : d.branch_id === branchFilter
  )
  const livePatientCount = filteredPatients.length

  const rawBranchCounts = filteredBranches.map((b) => ({
    branch: b,
    visitCount: state.appointments.filter(
      (a) => a.branch_id === b.branch_id && a.status !== "CANCELLED"
    ).length,
  }))
  const maxBranchVisits = Math.max(
    1,
    ...rawBranchCounts.map((row) => row.visitCount)
  )
  const branchDistribution = rawBranchCounts.map((row) => ({
    branch: row.branch,
    dailyConsults: row.visitCount,
    maxRef: maxBranchVisits,
  }))

  const filteredTriageAssessments = state.triageAssessments.filter((t) => {
    if (branchFilter === "ALL") return true
    const pt = state.patients.find((p) => p.patient_id === t.patient_id)
    return pt?.primary_branch_id === branchFilter
  })

  const triageCounts = [
    {
      label: "Routine",
      fullLabel: "Low (Routine)",
      count: filteredTriageAssessments.filter((t) => t.urgency_level === "LOW")
        .length,
      color: "var(--clinical-emerald)",
    },
    {
      label: "Moderate",
      fullLabel: "Moderate",
      count: filteredTriageAssessments.filter(
        (t) => t.urgency_level === "MODERATE"
      ).length,
      color: "var(--clinical-amber-chart)",
    },
    {
      label: "High",
      fullLabel: "High (Priority)",
      count: filteredTriageAssessments.filter((t) => t.urgency_level === "HIGH")
        .length,
      color: "var(--clinical-high)",
    },
    {
      label: `Emergency (${emergencyNumber})`,
      fullLabel: `Emergency (${emergencyNumber} Guard)`,
      count: filteredTriageAssessments.filter(
        (t) => t.urgency_level === "EMERGENCY"
      ).length,
      color: "var(--destructive)",
    },
  ]

  const triageRoundedPcts = roundPercentagesTo100(
    triageCounts.map((item) => item.count)
  )
  const triageBreakdown = triageCounts.map((item, idx) => ({
    ...item,
    pct: triageRoundedPcts[idx] ?? 0,
  }))

  const totalTriage = triageBreakdown.reduce((sum, x) => sum + x.count, 0)
  const totalBranchVisits = branchDistribution.reduce(
    (sum, row) => sum + row.dailyConsults,
    0
  )

  const getBranchCode = React.useCallback(
    (id: string) => state.branches.find((b) => b.branch_id === id)?.code || id,
    [state.branches]
  )

  const visibleAuditRows = React.useMemo(() => {
    const q = auditSearch.trim().toLowerCase()
    return filteredAudits.filter((log) => {
      if (auditRoleFilter !== "ALL" && log.actor_role !== auditRoleFilter) {
        return false
      }
      if (auditActionFilter !== "ALL" && log.action !== auditActionFilter) {
        return false
      }
      if (!q) return true
      const actionLabel = (AUDIT_ACTION_LABELS[log.action] ?? "").toLowerCase()
      const roleLabel = (ROLE_DISPLAY[log.actor_role]?.label ?? "").toLowerCase()
      return (
        log.actor_name.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        actionLabel.includes(q) ||
        roleLabel.includes(q) ||
        formatAuditDetailText(log.details, emergencyNumber)
          .toLowerCase()
          .includes(q) ||
        log.details.toLowerCase().includes(q) ||
        getBranchCode(log.branch_id).toLowerCase().includes(q)
      )
    })
  }, [
    filteredAudits,
    auditRoleFilter,
    auditActionFilter,
    auditSearch,
    emergencyNumber,
    getBranchCode,
  ])

  const renderedAudits = React.useMemo(
    () => (showAllAudits ? visibleAuditRows : visibleAuditRows.slice(0, 8)),
    [showAllAudits, visibleAuditRows]
  )

  const recentOverviewAudits = React.useMemo(() => {
    const unique: typeof filteredAudits = []
    for (const log of filteredAudits) {
      const prev = unique[unique.length - 1]
      if (
        prev &&
        prev.actor_name === log.actor_name &&
        prev.action === log.action
      ) {
        continue
      }
      unique.push(log)
      if (unique.length >= 3) break
    }
    return unique
  }, [filteredAudits])

  const requestToggleDoctorSchedule = (
    doctorId: string,
    fullName: string,
    currentlyEnabled: boolean,
    bookedVideoCount: number
  ) => {
    if (currentlyEnabled && bookedVideoCount > 0) {
      setPauseConfirmDoctor({ doctorId, fullName, bookedVideoCount })
      return
    }
    toggleDoctorTeleconsult(doctorId)
  }

  const downloadCsvFile = (filename: string, csvContent: string) => {
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.setAttribute("download", filename)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const networkSlug =
    network.shortName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "clinic"

  // F11: True Monthly Branch Analytics KPI CSV (Matches BIT10103 ROI Target)
  const handleExportMonthlyKpiCsv = () => {
    const branchLabel =
      branchFilter === "ALL"
        ? `All ${state.branches.length} ${network.regionShort} Branches`
        : state.branches.find((b) => b.branch_id === branchFilter)?.name ||
          branchFilter

    const headers = [
      "BranchCode",
      "BranchName",
      "RegisteredPatients",
      "ActiveVisits",
      "TelemedicineVisits",
      "TelemedicineSharePct",
      "TargetSharePct",
      "RxDispensed",
      "RxPending",
      "HighOrEmergencyTriage",
      "AuditEvents",
    ]
    const rows = filteredBranches.map((b) => {
      const bPatients = state.patients.filter(
        (p) => p.primary_branch_id === b.branch_id
      )
      const bPatientIds = new Set(bPatients.map((p) => p.patient_id))
      const bVisits = state.appointments.filter(
        (a) => a.branch_id === b.branch_id && a.status !== "CANCELLED"
      )
      const bTele = bVisits.filter((a) => a.mode === "TELEMEDICINE").length
      const bShare =
        bVisits.length > 0 ? Math.round((bTele / bVisits.length) * 100) : 0
      const bRx = state.prescriptions.filter((p) => p.branch_id === b.branch_id)
      const bHighTriage = state.triageAssessments.filter(
        (t) =>
          bPatientIds.has(t.patient_id) &&
          (t.urgency_level === "HIGH" || t.urgency_level === "EMERGENCY")
      ).length
      const bAudits = state.auditLogs.filter(
        (l) => l.branch_id === b.branch_id
      ).length
      return [
        b.code,
        `"${b.name}"`,
        bPatients.length,
        bVisits.length,
        bTele,
        bShare,
        targetTeleconsultPct,
        bRx.filter((r) => r.status === "DISPENSED").length,
        bRx.filter((r) => r.status === "PENDING").length,
        bHighTriage,
        bAudits,
      ]
    })

    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n")
    downloadCsvFile(`${networkSlug}-monthly-analytics.csv`, csv)
    recordReportExport(`${branchLabel} (Monthly KPI Report)`)
    toast.success("Monthly branch KPI report exported.")
  }

  // F11: Dedicated Filtered Audit CSV inside Audit Logs Tab
  const handleExportAuditCsv = () => {
    const branchLabel =
      branchFilter === "ALL"
        ? `All ${state.branches.length} ${network.regionShort} Branches`
        : state.branches.find((b) => b.branch_id === branchFilter)?.name ||
          branchFilter
    const headers = [
      "AuditID",
      "Timestamp",
      "Actor",
      "Role",
      "BranchCode",
      "Action",
      "Entity",
      "TargetID",
      "Details",
    ]
    const rows = visibleAuditRows.map((log) => [
      log.audit_id,
      log.created_at,
      `"${log.actor_name}"`,
      log.actor_role,
      getBranchCode(log.branch_id),
      log.action,
      log.target_entity,
      log.target_id,
      `"${log.details.replace(/"/g, '""')}"`,
    ])
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n")
    downloadCsvFile(`${networkSlug}-audit-log.csv`, csv)
    recordReportExport(`${branchLabel} (Filtered Audit Log)`)
    toast.success(
      `Exported ${visibleAuditRows.length} filtered audit ${visibleAuditRows.length === 1 ? "event" : "events"} to CSV.`
    )
  }

  const handleRunAnomalyScan = async () => {
    setAnomalyDialogOpen(true)
    setLoadingAnomaly(true)
    try {
      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin-anomaly-scan",
          branchId: branchFilter,
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      if (!res.ok) throw new Error("Anomaly scan failed")
      const json = (await res.json()) as {
        data: AdminAnomalyScanOutput
      }
      setAnomalyScan(json.data)
      toast.success("Operations anomaly scan complete.")
    } catch {
      toast.error("Unable to run anomaly scan right now.")
    } finally {
      setLoadingAnomaly(false)
    }
  }

  const handleGenerateExecutiveBrief = async () => {
    setBriefDialogOpen(true)
    setLoadingBrief(true)
    try {
      const branchScopeLabel =
        branchFilter === "ALL"
          ? `All ${state.branches.length} ${network.regionShort} Branches`
          : state.branches.find((b) => b.branch_id === branchFilter)?.name ||
            branchFilter

      const res = await fetch("/api/clinical-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin-executive-brief",
          branchId: branchFilter,
          branchScopeLabel,
          branchVolumes: branchDistribution.map((row) => ({
            code: row.branch.code,
            name: row.branch.name,
            dailyConsults: row.dailyConsults,
          })),
          teleconsultSharePct: teleconsultPct,
          targetTeleconsultPct,
          dispensedCount,
          pendingCount,
          triageDistribution: triageBreakdown.map((item) => ({
            label: item.fullLabel,
            pct: item.pct,
          })),
          auditEventCount: filteredAudits.length,
        }),
      })
      if (res.status === 401) {
        handleSessionExpired()
        return
      }
      if (!res.ok) throw new Error("Executive brief request failed")
      const json = (await res.json()) as {
        data: AdminExecutiveBriefOutput
        telemetry: ClinicalAssistTelemetry
      }
      setExecBrief(json)
      toast.success("Branch executive brief generated.")
    } catch {
      toast.error("Unable to generate executive brief right now.")
    } finally {
      setLoadingBrief(false)
    }
  }

  return (
    <Tabs
      value={adminTab}
      onValueChange={(v) =>
        setAdminTab(v as "overview" | "schedules" | "audit")
      }
      className="gap-3.5"
    >
      {/* 1. COMPACT SINGLE-ROW EXECUTIVE HEADER (Scoped Per Active Tab — Zero 1280px Clipping) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 2xl:flex-nowrap">
        <div className="min-w-0">
          <h1 className="text-[19px] leading-tight font-semibold tracking-tight text-foreground">
            {adminTab === "schedules"
              ? "Doctor schedules"
              : adminTab === "audit"
                ? "Audit logs"
                : "Branch operations"}
          </h1>
          {adminTab !== "overview" && (
            <p className="text-[13px] text-muted-foreground tabular-nums">
              {adminTab === "schedules"
                ? `${filteredDoctors.filter((d) => d.teleconsult_enabled).length}/${filteredDoctors.length} open for video`
                : `${visibleAuditRows.length} ${visibleAuditRows.length === 1 ? "entry" : "entries"}`}
            </p>
          )}
        </div>

        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
          <NativeSelect
            id="admin-branch-filter"
            name="branchFilter"
            aria-label="Filter admin analytics by branch"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            wrapperClassName="w-full max-w-full min-w-0 sm:w-auto"
            className="h-11 truncate text-[13px] font-medium sm:h-8.5"
          >
            <option value="ALL">
              All {state.branches.length} clinic branches
            </option>
            {state.branches.map((b) => (
              <option key={b.branch_id} value={b.branch_id}>
                {b.code} — {b.name}
              </option>
            ))}
          </NativeSelect>

          {adminTab === "overview" && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11 sm:min-h-8.5"
                disabled={loadingBrief}
                onClick={handleGenerateExecutiveBrief}
              >
                {loadingBrief ? "Compiling..." : "Executive brief"}
              </Button>

              <Button
                size="sm"
                variant="clinical"
                className="min-h-11 sm:min-h-8.5"
                onClick={handleExportMonthlyKpiCsv}
              >
                <DownloadSimpleIcon className="size-4" />
                Export report
              </Button>
            </>
          )}

          {adminTab === "audit" && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11 sm:min-h-8.5"
                disabled={loadingAnomaly}
                onClick={() => void handleRunAnomalyScan()}
              >
                {loadingAnomaly ? "Scanning..." : "Scan anomalies"}
              </Button>

              <Button
                size="sm"
                variant="clinical"
                className="min-h-11 sm:min-h-8.5"
                onClick={handleExportAuditCsv}
              >
                <DownloadSimpleIcon className="size-4" />
                Export CSV
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 2. COMPACT HAIRLINE 4-KPI LEDGER STRIP (Zero Filler Tags) */}
      {adminTab === "overview" && (
        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card shadow-2xs [&>*]:min-w-0 [&>*]:border-divider [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t lg:grid-cols-4 lg:[&>*]:border-t-0 lg:[&>*:not(:first-child)]:border-l">
          <div className="px-3.5 py-2.5">
            <p className="text-[13px] font-medium text-muted-foreground">
              Registered patients
            </p>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {livePatientCount.toLocaleString("en-MY")}
              </span>
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <p className="text-[13px] font-medium text-muted-foreground">
              Video consultations
            </p>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              {activeApptCount > 0 ? (
                <>
                  <span className="text-lg font-semibold tracking-tight text-foreground tabular-nums">
                    {teleconsultPct}%
                  </span>
                  <span className="text-[13px] text-muted-foreground tabular-nums">
                    {teleconsultCount}/{activeApptCount} · Target &ge;
                    {targetTeleconsultPct}%
                  </span>
                </>
              ) : (
                <span className="text-[13px] text-muted-foreground">
                  No visits · Target &ge;{targetTeleconsultPct}%
                </span>
              )}
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <p className="text-[13px] font-medium text-muted-foreground">
              Prescriptions dispensed
            </p>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {dispensedCount}
                <span className="text-sm font-normal text-muted-foreground">
                  /{dispensedCount + pendingCount}
                </span>
              </span>
              <span className="shrink-0 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                {pendingCount} pending
              </span>
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <p className="text-[13px] font-medium text-muted-foreground">
              Audit events
            </p>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {filteredAudits.length}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: OVERVIEW (Row 2: Visits + Triage Mix | Row 3: Recent Audit Activity + Branch Coverage) */}
      <TabsContent value="overview" className="mt-0 space-y-3.5">
        <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs xl:grid-cols-12 xl:divide-x xl:divide-divider">
          <div className="flex min-w-0 flex-col xl:col-span-7">
            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2.5 sm:px-5">
              <h2 className="text-[14.5px] font-semibold text-foreground">
                Visits by branch
              </h2>
              <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                {totalBranchVisits}{" "}
                {totalBranchVisits === 1 ? "visit" : "visits"}
              </span>
            </div>
            <div className="space-y-3 px-4 py-3.5 sm:px-5">
              {branchDistribution.map((row) => {
                const widthPct =
                  row.dailyConsults > 0
                    ? Math.max(
                        12,
                        Math.min(
                          100,
                          Math.round((row.dailyConsults / row.maxRef) * 100)
                        )
                      )
                    : 0
                return (
                  <div key={row.branch.branch_id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-[13px]">
                      <span className="truncate font-medium text-foreground">
                        <span className="clinical-code mr-1.5 text-xs text-muted-foreground">
                          {row.branch.code}
                        </span>
                        {row.branch.name}
                      </span>
                      <span className="shrink-0 text-[13px] font-medium whitespace-nowrap text-muted-foreground tabular-nums">
                        {row.dailyConsults}{" "}
                        {row.dailyConsults === 1 ? "visit" : "visits"}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-brand-blue transition-[width] duration-300 motion-reduce:transition-none"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="flex min-w-0 flex-col border-t border-divider xl:col-span-5 xl:border-t-0">
            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2.5 sm:px-5">
              <h2 className="text-[14.5px] font-semibold text-foreground">
                Triage priority mix
              </h2>
              <span className="shrink-0 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                {totalTriage} screened
              </span>
            </div>
            <div className="flex flex-1 flex-col justify-center gap-4 px-4 py-4 sm:px-5">
              <div className="space-y-3.5">
                <div
                  role="img"
                  aria-label={`Pre-triage urgency distribution: ${triageBreakdown
                    .map((i) => `${i.label} ${i.pct}%`)
                    .join(", ")}`}
                  className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-secondary"
                >
                  {triageBreakdown.map((item) => {
                    const widthPct = item.pct > 0 ? Math.max(2, item.pct) : 0
                    return (
                      <div
                        key={item.label}
                        title={`${item.fullLabel}: ${item.pct}%`}
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: item.color,
                        }}
                        className="h-full transition-[width] duration-300 motion-reduce:transition-none"
                      />
                    )
                  })}
                </div>

                <div className="grid grid-cols-2 gap-x-6">
                  {triageBreakdown.map((item, idx) => (
                    <div
                      key={item.label}
                      className={`flex items-center justify-between py-2 text-[13px] ${
                        idx < 2 ? "border-b border-divider" : ""
                      }`}
                    >
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.label}
                      </span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {item.pct}%{" "}
                        <span className="font-normal text-muted-foreground">
                          ({item.count})
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Row 3: Purposeful Operational Context — Deduplicated Recent Activity + Pharmacy & Video Coverage */}
        <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs xl:grid-cols-12 xl:divide-x xl:divide-divider">
          <div className="flex min-w-0 flex-col xl:col-span-7">
            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2.5 sm:px-5">
              <h2 className="text-[14.5px] font-semibold text-foreground">
                Recent activity
              </h2>
              <button
                type="button"
                onClick={() => setAdminTab("audit")}
                className="inline-flex min-h-11 cursor-pointer items-center rounded text-[13px] font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
              >
                View all {filteredAudits.length}
              </button>
            </div>
            <div className="divide-y divide-divider px-4 sm:px-5">
              {recentOverviewAudits.map((log) => {
                const roleMeta = ROLE_DISPLAY[log.actor_role]
                return (
                  <div
                    key={log.audit_id}
                    className="flex items-baseline justify-between gap-3 py-2.5 text-[13px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <span
                            className={`size-1.5 shrink-0 rounded-full ${roleMeta.dot}`}
                          />
                          {log.actor_name}
                        </span>
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-foreground">
                          {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                        </span>
                        <span className="clinical-code text-xs text-muted-foreground">
                          {getBranchCode(log.branch_id)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                        {formatAuditDetailText(log.details, emergencyNumber)}
                      </p>
                    </div>
                    <time className="shrink-0 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatShortTimestamp(log.created_at)}
                    </time>
                  </div>
                )
              })}
              {filteredAudits.length === 0 && (
                <p className="py-5 text-center text-[13px] text-muted-foreground">
                  No activity recorded for this branch yet.
                </p>
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-col justify-between border-t border-divider xl:col-span-5 xl:border-t-0">
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2.5 sm:px-5">
                <h2 className="text-[14.5px] font-semibold text-foreground">
                  Pharmacy &amp; video coverage
                </h2>
                <span className="text-[13px] text-muted-foreground tabular-nums">
                  {pendingCount} pending Rx
                </span>
              </div>
              <div className="divide-y divide-divider px-4 sm:px-5">
                {(() => {
                  const openRxs = filteredRx.filter(
                    (r) => r.status !== "DISPENSED"
                  )
                  if (openRxs.length === 0) {
                    return (
                      <p className="py-4 text-[13px] text-muted-foreground">
                        All {dispensedCount} prescriptions dispensed.
                      </p>
                    )
                  }
                  return openRxs.slice(0, 3).map((rx) => {
                    const hold = heldPrescriptions[rx.prescription_id]
                    return (
                      <div
                        key={rx.prescription_id}
                        className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">
                            <span className="clinical-code">{rx.rx_code}</span>{" "}
                            · {rx.items.length}{" "}
                            {rx.items.length === 1 ? "item" : "items"}
                          </p>
                          <p className="truncate text-[13px] text-muted-foreground">
                            <span className="clinical-code text-xs">
                              {getBranchCode(rx.branch_id)}
                            </span>{" "}
                            · {rx.doctor_name}
                            {hold ? ` · Hold: ${hold.reason}` : ""}
                          </p>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${
                            hold
                              ? "bg-clinical-danger-soft text-clinical-danger"
                              : "bg-clinical-amber-soft text-clinical-amber"
                          }`}
                        >
                          {hold ? "On hold" : "Pending"}
                        </span>
                      </div>
                    )
                  })
                })()}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-divider bg-surface-subtle/45 px-4 py-2.5 text-[13px] text-muted-foreground sm:px-5">
              <span className="tabular-nums">
                {filteredDoctors.filter((d) => d.teleconsult_enabled).length}/
                {filteredDoctors.length} doctors open for video
              </span>
              <button
                type="button"
                onClick={() => setAdminTab("schedules")}
                className="inline-flex min-h-11 cursor-pointer items-center rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
              >
                Manage schedules
              </button>
            </div>
          </div>
        </div>
      </TabsContent>

      {/* TAB 2: DOCTOR VIDEO AVAILABILITY SCHEDULES */}
      <TabsContent value="schedules" className="mt-0 space-y-3.5">
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
          {/* Mobile Stacked Doctor Availability List (Zero Table Clipping < sm) */}
          <div className="divide-y divide-divider px-4 sm:hidden">
            {filteredDoctors.map((doc) => {
              const bookedVideoCount = state.appointments.filter(
                (a) =>
                  a.doctor_id === doc.doctor_id &&
                  a.mode === "TELEMEDICINE" &&
                  (a.status === "BOOKED" || a.status === "IN_PROGRESS")
              ).length
              return (
              <div
                key={doc.doctor_id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {doc.full_name}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {doc.specialty} ·{" "}
                    <span className="clinical-code text-xs">
                      {getBranchCode(doc.branch_id)}
                    </span>{" "}
                    ·{" "}
                    <span className="clinical-code text-xs font-medium text-foreground">
                      {formatRM(doc.consult_fee_rm)}
                    </span>
                  </p>
                </div>
                <div className="flex min-h-11 shrink-0 items-center gap-2">
                  <div className="flex min-h-11 min-w-11 items-center justify-center">
                    <Switch
                      checked={doc.teleconsult_enabled}
                      onCheckedChange={() =>
                        requestToggleDoctorSchedule(
                          doc.doctor_id,
                          doc.full_name,
                          doc.teleconsult_enabled,
                          bookedVideoCount
                        )
                      }
                      aria-label={`Toggle teleconsult for ${doc.full_name}`}
                    />
                  </div>
                  <span
                    className={`w-11 text-right text-xs font-medium ${
                      doc.teleconsult_enabled
                        ? "text-clinical-emerald"
                        : "text-muted-foreground"
                    }`}
                  >
                    {doc.teleconsult_enabled ? "Open" : "Paused"}
                  </span>
                </div>
              </div>
              )
            })}
          </div>

          {/* Desktop & Tablet Availability Table (Balanced Column Proportions & Edge Alignment) */}
          <div className="hidden sm:block">
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="h-9 w-[34%] pl-5">Doctor</TableHead>
                  <TableHead className="h-9 w-[24%]">Clinic branch</TableHead>
                  <TableHead className="h-9 w-[12%]">Fee</TableHead>
                  <TableHead className="h-9 w-[14%]">Daily slots</TableHead>
                  <TableHead className="h-9 w-[16%] pr-5 text-right">
                    Video status
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDoctors.map((doc) => {
                  const branch = state.branches.find(
                    (b) => b.branch_id === doc.branch_id
                  )
                  const bookedVideoCount = state.appointments.filter(
                    (a) =>
                      a.doctor_id === doc.doctor_id &&
                      a.mode === "TELEMEDICINE" &&
                      (a.status === "BOOKED" || a.status === "IN_PROGRESS")
                  ).length
                  return (
                  <TableRow key={doc.doctor_id}>
                    <TableCell className="py-3 pl-5">
                      <p className="truncate font-medium text-foreground">
                        {doc.full_name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {doc.specialty}
                      </p>
                    </TableCell>
                    <TableCell className="py-3">
                      <p className="truncate text-[13px] text-foreground">
                        {branch?.name ?? doc.branch_id}
                      </p>
                      <p className="clinical-code text-xs text-muted-foreground">
                        {getBranchCode(doc.branch_id)}
                      </p>
                    </TableCell>
                    <TableCell className="clinical-code py-3 text-[13px] font-medium whitespace-nowrap text-foreground">
                      {formatRM(doc.consult_fee_rm)}
                    </TableCell>
                    <TableCell className="py-3 text-[13px] text-muted-foreground tabular-nums">
                      <span className="font-medium text-foreground">
                        {doc.available_slots.length} slots
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {bookedVideoCount} booked
                      </span>
                    </TableCell>
                    <TableCell className="py-3 pr-5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Switch
                          checked={doc.teleconsult_enabled}
                          onCheckedChange={() =>
                            requestToggleDoctorSchedule(
                              doc.doctor_id,
                              doc.full_name,
                              doc.teleconsult_enabled,
                              bookedVideoCount
                            )
                          }
                          aria-label={`Toggle teleconsult for ${doc.full_name}`}
                        />
                        <span
                          className={`w-12 text-left text-xs font-medium ${
                            doc.teleconsult_enabled
                              ? "text-clinical-emerald"
                              : "text-muted-foreground"
                          }`}
                        >
                          {doc.teleconsult_enabled ? "Open" : "Paused"}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </div>

        {/* Live Branch Operating Roster (Pulled Dynamically From Clinic Branches) */}
        <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs md:grid-cols-3 md:divide-x md:divide-divider">
          {(branchFilter === "ALL"
            ? state.branches
            : state.branches.filter((b) => b.branch_id === branchFilter)
          ).map((branch) => {
            const branchDocs = state.doctors.filter(
              (d) => d.branch_id === branch.branch_id
            )
            const openVideoDocs = branchDocs.filter(
              (d) => d.teleconsult_enabled
            ).length
            return (
              <div
                key={branch.branch_id}
                className="space-y-1.5 border-t border-divider px-5 py-3.5 first:border-t-0 md:border-t-0"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-[13.5px] font-semibold text-foreground">
                    {branch.name}
                  </p>
                  <span className="clinical-code shrink-0 text-xs text-muted-foreground">
                    {branch.code}
                  </span>
                </div>
                <p className="text-[13px] text-muted-foreground tabular-nums">
                  {branch.operating_hours} · {branch.phone}
                </p>
                <p className="text-xs font-medium text-clinical-emerald tabular-nums">
                  {openVideoDocs}/{branchDocs.length} video consultations open
                </p>
              </div>
            )
          })}
        </div>
      </TabsContent>

      {/* TAB 3: LIVE CLINICAL & SECURITY AUDIT LOG */}
      <TabsContent value="audit" className="mt-0">
      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-divider bg-surface-subtle/60 px-4 py-2.5 sm:px-5">
          <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
            <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="admin-audit-search"
              name="auditSearch"
              aria-label="Search audit log"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search actor, action (e.g. EMR viewed), or details..."
              className="h-11 bg-card pr-10 pl-8 text-[13px] sm:h-9"
            />
            {auditSearch && (
              <button
                type="button"
                aria-label="Clear audit search"
                onClick={() => setAuditSearch("")}
                className="absolute top-1/2 right-0.5 inline-flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:right-1.5 sm:size-7"
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </div>
          <NativeSelect
            id="admin-audit-role-filter"
            name="auditRoleFilter"
            aria-label="Filter audit log by role"
            value={auditRoleFilter}
            onChange={(e) =>
              setAuditRoleFilter(e.target.value as "ALL" | UserRole)
            }
            wrapperClassName="w-full sm:w-auto"
            className="h-11 text-[13px] font-medium sm:h-9"
          >
            <option value="ALL">All roles</option>
            <option value="PATIENT">Patient</option>
            <option value="DOCTOR">Doctor</option>
            <option value="PHARMACIST">Pharmacist</option>
            <option value="ADMIN">Clinic Admin</option>
          </NativeSelect>
          <NativeSelect
            id="admin-audit-action-filter"
            name="auditActionFilter"
            aria-label="Filter audit log by action"
            value={auditActionFilter}
            onChange={(e) =>
              setAuditActionFilter(e.target.value as "ALL" | AuditAction)
            }
            wrapperClassName="w-full sm:w-auto"
            className="h-11 text-[13px] font-medium sm:h-9"
          >
            <option value="ALL">All actions</option>
            {(Object.entries(AUDIT_ACTION_LABELS) as Array<[AuditAction, string]>).map(
              ([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              )
            )}
          </NativeSelect>
        </div>

        {/* Mobile & Tablet Stacked Audit Cards (Zero Horizontal Scroll < xl) */}
        <div className="divide-y divide-divider xl:hidden">
          {renderedAudits.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-5 py-7 text-center">
              <p className="text-sm text-muted-foreground">
                No audit events match your current filters.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11 sm:min-h-8.5"
                onClick={() => {
                  setAuditSearch("")
                  setAuditRoleFilter("ALL")
                  setAuditActionFilter("ALL")
                  setBranchFilter("ALL")
                }}
              >
                Reset filters
              </Button>
            </div>
          ) : (
            renderedAudits.map((log) => {
              const roleMeta = ROLE_DISPLAY[log.actor_role]
              return (
                <div key={log.audit_id} className="space-y-1.5 px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-block rounded bg-secondary px-2 py-0.5 text-xs font-medium text-foreground">
                      {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                    </span>
                    <time className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatShortTimestamp(log.created_at)}
                    </time>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                    <span className="font-medium text-foreground">
                      {log.actor_name}
                    </span>
                    <span aria-hidden="true" className="text-input">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-foreground">
                      <span
                        className={`size-2 rounded-full ${roleMeta.dot}`}
                      />
                      {roleMeta.label}
                    </span>
                    <span aria-hidden="true" className="text-input">
                      ·
                    </span>
                    <span className="clinical-code text-xs text-muted-foreground">
                      {getBranchCode(log.branch_id)}
                    </span>
                  </div>
                  <p className="text-[13px] leading-snug text-muted-foreground">
                    {formatAuditDetailText(log.details, emergencyNumber)}
                  </p>
                </div>
              )
            })
          )}
        </div>

        {/* Desktop 5-Column Audit Ledger (>= xl — Single-Line Rows, Zero 1280px Inner Overflow) */}
        <div
          className={`hidden xl:block ${showAllAudits ? "xl:max-h-[calc(100dvh-20.5rem)] xl:overflow-y-auto" : ""}`}
        >
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="h-9 w-[144px] pl-5">Time</TableHead>
                <TableHead className="h-9 w-[280px]">Actor</TableHead>
                <TableHead className="h-9 w-[74px]">Branch</TableHead>
                <TableHead className="h-9 w-[136px]">Action</TableHead>
                <TableHead className="h-9 pr-5">Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {renderedAudits.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-7 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <p className="text-sm text-muted-foreground">
                        No audit events match your current filters.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAuditSearch("")
                          setAuditRoleFilter("ALL")
                          setAuditActionFilter("ALL")
                          setBranchFilter("ALL")
                        }}
                      >
                        Reset filters
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                renderedAudits.map((log) => {
                  const roleMeta = ROLE_DISPLAY[log.actor_role]
                  const summaryText = formatAuditDetailText(
                    log.details,
                    emergencyNumber
                  )
                  return (
                    <TableRow key={log.audit_id}>
                      <TableCell className="py-2 pl-5 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatShortTimestamp(log.created_at)}
                      </TableCell>
                      <TableCell className="truncate py-2">
                        <span className="inline-flex max-w-full items-center gap-1.5 text-[13px] font-medium text-foreground">
                          <span
                            className={`size-1.5 shrink-0 rounded-full ${roleMeta.dot}`}
                          />
                          <span className="truncate">{log.actor_name}</span>
                          <span className="shrink-0 font-normal text-muted-foreground">
                            · {roleMeta.label}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="clinical-code py-2 text-[13px] text-muted-foreground">
                        {getBranchCode(log.branch_id)}
                      </TableCell>
                      <TableCell className="py-2">
                        <span className="inline-block rounded bg-secondary px-2 py-0.5 text-xs font-medium whitespace-nowrap text-foreground">
                          {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                        </span>
                      </TableCell>
                      <TableCell
                        title={summaryText}
                        className="truncate py-2 pr-5 text-[13px] text-muted-foreground"
                      >
                        {summaryText}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {visibleAuditRows.length > 8 && (
          <div className="flex items-center justify-between border-t border-divider bg-surface-subtle px-5 py-2.5 text-[13px] text-muted-foreground">
            <span className="tabular-nums">
              Showing {renderedAudits.length} of {visibleAuditRows.length} events
            </span>
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 sm:min-h-8.5"
              onClick={() => setShowAllAudits((v) => !v)}
            >
              {showAllAudits
                ? "Show latest 8"
                : `Show all ${visibleAuditRows.length}`}
            </Button>
          </div>
        )}
      </Card>
      </TabsContent>

      {/* ZERO-JUMP MULTI-BRANCH EXECUTIVE BRIEF DIALOG */}
      <Dialog open={briefDialogOpen} onOpenChange={setBriefDialogOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {state.branches.length}-branch executive operations brief
            </DialogTitle>
            <DialogDescription>
              {loadingBrief
                ? `Compiling aggregated clinic KPIs across ${network.regionShort} branches...`
                : execBrief
                  ? execBrief.data.executiveHeadline
                  : "Aggregated operational summary · Zero patient identifiers included."}
            </DialogDescription>
          </DialogHeader>

          {loadingBrief ? (
            <div className="grid grid-cols-1 gap-4 border-y border-divider py-4 md:grid-cols-3 md:divide-x md:divide-divider">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="space-y-2 first:md:pl-0 md:pl-4"
                >
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                </div>
              ))}
            </div>
          ) : execBrief ? (
            <div className="max-h-[55dvh] space-y-3 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-5 border-y border-divider py-4 md:grid-cols-3 md:divide-x md:divide-divider">
                {execBrief.data.insights.map((ins) => (
                  <div
                    key={ins.category}
                    className="space-y-1.5 first:md:pl-0 md:pl-5"
                  >
                    <p className="text-[13px] font-semibold text-primary">
                      {ins.category}
                    </p>
                    <p className="text-sm leading-relaxed text-foreground">
                      {ins.finding}
                    </p>
                    <p className="text-[13px] leading-snug text-muted-foreground">
                      <strong className="font-semibold text-foreground">
                        Action:
                      </strong>{" "}
                      {ins.action}
                    </p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Aggregated branch totals only · No patient names or NRIC
                included.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Unable to compile brief right now. Please try again.
            </p>
          )}

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:flex-wrap">
            {execBrief && !loadingBrief && (
              <Button
                variant="outline"
                className="min-h-11 w-full sm:min-h-9 sm:w-auto"
                onClick={() => {
                  const txt = [
                    execBrief.data.executiveHeadline,
                    ...execBrief.data.insights.map(
                      (ins) =>
                        `- ${ins.category}: ${ins.finding} Action: ${ins.action}`
                    ),
                  ].join("\n")
                  void navigator.clipboard?.writeText(txt)
                  toast.success("Executive brief copied to clipboard.")
                }}
              >
                <CopyIcon className="size-4" weight="bold" />
                Copy brief
              </Button>
            )}
            <Button
              variant="clinical"
              className="min-h-11 w-full sm:min-h-9 sm:w-auto"
              onClick={() => setBriefDialogOpen(false)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ZERO-PHI PDPA & OPERATIONS ANOMALY SCANNER DIALOG */}
      <Dialog open={anomalyDialogOpen} onOpenChange={setAnomalyDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="pr-8">
              Operations &amp; governance scan
            </DialogTitle>
            <DialogDescription>
              {loadingAnomaly
                ? `Scanning ${state.branches.length}-branch aggregates and audit patterns...`
                : anomalyScan
                  ? anomalyScan.headline
                  : `Aggregated operational check across ${network.regionShort} clinics.`}
            </DialogDescription>
          </DialogHeader>

          {loadingAnomaly ? (
            <div className="divide-y divide-divider border-y border-divider">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-1.5 py-3">
                  <Skeleton className="h-3.5 w-36" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-3.5 w-4/5" />
                </div>
              ))}
            </div>
          ) : anomalyScan ? (
            <div className="max-h-[55dvh] space-y-3 overflow-y-auto pr-1">
              <div className="divide-y divide-divider border-y border-divider">
                {anomalyScan.anomalies.map((item) => (
                  <div
                    key={`${item.area}-${item.observation.slice(0, 16)}`}
                    className="space-y-1 py-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-foreground">
                        {item.area}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          item.severity === "HIGH"
                            ? "bg-clinical-danger-soft text-clinical-danger"
                            : item.severity === "MEDIUM"
                              ? "bg-clinical-amber-soft text-clinical-amber"
                              : "bg-clinical-emerald-soft text-clinical-emerald"
                        }`}
                      >
                        {item.severity}
                      </span>
                    </div>
                    <p className="text-[13.5px] leading-snug text-foreground/90">
                      {item.observation}
                    </p>
                    <p className="text-[13px] leading-snug text-muted-foreground">
                      <strong className="font-medium text-foreground">
                        Next step:
                      </strong>{" "}
                      {item.recommendedAction}
                    </p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Aggregated branch metrics &amp; audit counts only · No patient
                identifiers included.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Unable to complete scan right now. Please try again.
            </p>
          )}

          <DialogFooter>
            <Button
              variant="clinical"
              className="min-h-11 w-full sm:min-h-9 sm:w-auto"
              onClick={() => setAnomalyDialogOpen(false)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Guard When Pausing a Doctor With Existing Booked Video Visits */}
      <AlertDialog
        open={Boolean(pauseConfirmDoctor)}
        onOpenChange={(open) => {
          if (!open) setPauseConfirmDoctor(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pause new video bookings?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong className="text-foreground">
                {pauseConfirmDoctor?.fullName}
              </strong>{" "}
              currently has{" "}
              <strong className="text-foreground tabular-nums">
                {pauseConfirmDoctor?.bookedVideoCount}{" "}
                {pauseConfirmDoctor?.bookedVideoCount === 1
                  ? "existing video visit"
                  : "existing video visits"}
              </strong>{" "}
              booked. Existing consultations remain scheduled; only new video
              bookings will be paused.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep open</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pauseConfirmDoctor) {
                  toggleDoctorTeleconsult(pauseConfirmDoctor.doctorId)
                  setPauseConfirmDoctor(null)
                }
              }}
            >
              Pause new video slots
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  )
}
