"use client"

import * as React from "react"
import {
  CopyIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
  XIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

import type {
  AdminAnomalyScanOutput,
  AdminExecutiveBriefOutput,
} from "@/lib/groq/clinical-assist-schemas"
import type { ClinicalAssistTelemetry } from "@/lib/groq/clinical-assist-service"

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
import { useHealthPulse } from "@/hooks/use-healthpulse"
import {
  formatRM,
  formatShortTimestamp,
  roundPercentagesTo100,
} from "@/lib/format"
import type { UserRole } from "@/types/domain"

const ROLE_DISPLAY: Record<UserRole, { label: string; dot: string }> = {
  DOCTOR: { label: "Doctor", dot: "bg-primary" },
  PHARMACIST: { label: "Pharmacist", dot: "bg-clinical-emerald" },
  ADMIN: { label: "Clinic Admin", dot: "bg-foreground" },
  PATIENT: { label: "Patient", dot: "bg-muted-foreground" },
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
    toggleDoctorTeleconsult,
    recordReportExport,
    handleSessionExpired,
  } = useHealthPulse()
  const [branchFilter, setBranchFilter] = React.useState<string>("ALL")
  const [auditSearch, setAuditSearch] = React.useState("")
  const [auditRoleFilter, setAuditRoleFilter] = React.useState<
    "ALL" | UserRole
  >("ALL")
  const [showAllAudits, setShowAllAudits] = React.useState(false)
  const [adminTab, setAdminTab] = React.useState<
    "overview" | "schedules" | "audit"
  >("overview")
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

  const filteredPatients = state.patients.filter((p) =>
    branchFilter === "ALL" ? true : p.primary_branch_id === branchFilter
  )
  const filteredAppts = state.appointments.filter((a) =>
    branchFilter === "ALL" ? true : a.branch_id === branchFilter
  )
  const filteredRx = state.prescriptions.filter((p) =>
    branchFilter === "ALL" ? true : p.branch_id === branchFilter
  )
  const filteredAudits = state.auditLogs.filter((l) =>
    branchFilter === "ALL" ? true : l.branch_id === branchFilter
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
      color: "var(--clinical-amber)",
    },
    {
      label: "High",
      fullLabel: "High (Priority)",
      count: filteredTriageAssessments.filter((t) => t.urgency_level === "HIGH")
        .length,
      color: "var(--brand-blue)",
    },
    {
      label: "999",
      fullLabel: "Emergency (999 Guard)",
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

  const getBranchCode = (id: string) =>
    state.branches.find((b) => b.branch_id === id)?.code || id

  const visibleAuditRows = filteredAudits.filter((log) => {
    if (auditRoleFilter !== "ALL" && log.actor_role !== auditRoleFilter) {
      return false
    }
    const q = auditSearch.trim().toLowerCase()
    if (!q) return true
    return (
      log.actor_name.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      log.details.toLowerCase().includes(q) ||
      getBranchCode(log.branch_id).toLowerCase().includes(q)
    )
  })
  const renderedAudits = showAllAudits
    ? visibleAuditRows
    : visibleAuditRows.slice(0, 12)

  const handleExportCsv = () => {
    const branchLabel =
      branchFilter === "ALL"
        ? "All 3 Batu Pahat Branches"
        : state.branches.find((b) => b.branch_id === branchFilter)?.name ||
          branchFilter

    const headers = [
      "AuditID",
      "Timestamp",
      "Actor",
      "Role",
      "BranchID",
      "Action",
      "Entity",
      "TargetID",
      "Details",
    ]
    const rows = filteredAudits.map((log) => [
      log.audit_id,
      log.created_at,
      `"${log.actor_name}"`,
      log.actor_role,
      log.branch_id,
      log.action,
      log.target_entity,
      log.target_id,
      `"${log.details.replace(/"/g, '""')}"`,
    ])

    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.setAttribute("download", "harmoni-care-monthly-analytics.csv")
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)

    recordReportExport(branchLabel)
    toast.success("Automated monthly CSV report generated (< 1 second).")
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
      toast.success("PDPA & operations anomaly scan complete.")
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
          ? "All 3 Batu Pahat Branches"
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
          targetTeleconsultPct: 35,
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
      toast.success(
        `3-branch executive brief generated (${json.telemetry.latencyMs} ms).`
      )
    } catch {
      toast.error("Unable to generate executive brief right now.")
    } finally {
      setLoadingBrief(false)
    }
  }

  return (
    <div className="space-y-3.5">
      {/* 1. COMPACT SINGLE-ROW EXECUTIVE HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 xl:flex-nowrap">
        <div className="min-w-0">
          <h1 className="truncate text-[19px] leading-tight font-semibold tracking-tight text-foreground">
            Branch operations
          </h1>
          <p className="text-xs text-pretty text-muted-foreground">
            Harmoni Care Batu Pahat · Live clinic activity across{" "}
            {state.branches.length}&nbsp;branches.
          </p>
        </div>

        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2 xl:shrink-0 xl:flex-nowrap">
          <select
            id="admin-branch-filter"
            name="branchFilter"
            aria-label="Filter admin analytics by branch"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="h-9.5 w-full max-w-full min-w-0 truncate rounded-md border border-input bg-card px-2.5 text-xs font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring sm:h-8.5 sm:w-auto"
          >
            <option value="ALL">All 3 Batu Pahat branches</option>
            {state.branches.map((b) => (
              <option key={b.branch_id} value={b.branch_id}>
                {b.code} — {b.name}
              </option>
            ))}
          </select>

          <Button
            size="sm"
            variant="outline"
            className="min-h-9.5 sm:min-h-8.5"
            disabled={loadingAnomaly}
            onClick={() => void handleRunAnomalyScan()}
          >
            <ShieldCheckIcon className="size-4 text-primary" />
            {loadingAnomaly ? "Scanning..." : "Scan anomalies"}
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="min-h-9.5 sm:min-h-8.5"
            disabled={loadingBrief}
            onClick={handleGenerateExecutiveBrief}
          >
            <FileTextIcon className="size-4 text-primary" />
            {loadingBrief ? "Compiling..." : "Executive brief"}
          </Button>

          <Button
            size="sm"
            variant="clinical"
            className="min-h-9.5 sm:min-h-8.5"
            onClick={handleExportCsv}
          >
            <DownloadSimpleIcon className="size-4" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* 2. COMPACT HAIRLINE 4-KPI LEDGER STRIP */}
      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card shadow-2xs [&>*]:min-w-0 [&>*]:border-divider [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t lg:grid-cols-4 lg:[&>*]:border-t-0 lg:[&>*:not(:first-child)]:border-l">
        <div className="px-3.5 py-2.5">
          <p className="text-xs font-medium text-muted-foreground">
            Registered patients
          </p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="clinical-code text-lg font-semibold text-foreground">
              {livePatientCount.toLocaleString("en-MY")}
            </span>
            <span className="shrink-0 whitespace-nowrap text-xs text-clinical-emerald">
              Live
            </span>
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <p className="text-xs font-medium text-muted-foreground">
            Video consultations
          </p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {activeApptCount > 0 ? (
              <>
                <span className="clinical-code text-lg font-semibold text-foreground">
                  {teleconsultPct}%
                </span>
                <span className="clinical-code text-xs text-muted-foreground">
                  ({teleconsultCount}/{activeApptCount} · Target &ge;35%)
                </span>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">
                No live visits · Target &ge;35%
              </span>
            )}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <p className="text-xs font-medium text-muted-foreground">
            Prescriptions dispensed
          </p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="clinical-code text-lg font-semibold text-foreground">
              {dispensedCount}
              <span className="text-sm font-normal text-muted-foreground">
                /{dispensedCount + pendingCount}
              </span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
              {pendingCount} pending
            </span>
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <p className="text-xs font-medium text-muted-foreground">
            Audit events
          </p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="clinical-code text-lg font-semibold text-foreground">
              {filteredAudits.length}
            </span>
            <span className="shrink-0 whitespace-nowrap text-xs text-clinical-emerald">
              Append-only
            </span>
          </div>
        </div>
      </div>

      {/* 3. SEGMENTED OPERATIONS TAB BAR (Eliminates 1,600px Vertical Stack) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Admin workspace views"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === "overview"}
            onClick={() => setAdminTab("overview")}
            className={`min-h-9 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 ${
              adminTab === "overview"
                ? "bg-card font-semibold text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === "schedules"}
            onClick={() => setAdminTab("schedules")}
            className={`min-h-9 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 ${
              adminTab === "schedules"
                ? "bg-card font-semibold text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Doctor schedules ({filteredDoctors.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === "audit"}
            onClick={() => setAdminTab("audit")}
            className={`min-h-9 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 ${
              adminTab === "audit"
                ? "bg-card font-semibold text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Audit logs ({visibleAuditRows.length})
          </button>
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs text-clinical-emerald">
          <ShieldCheckIcon className="size-3.5" />
          PDPA append-only ledger active
        </span>
      </div>

      {/* TAB 1: OVERVIEW (Visits by Branch + Triage Priority) */}
      {adminTab === "overview" && (
        <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-2xs xl:grid-cols-12 xl:divide-x xl:divide-divider">
          <div className="flex min-w-0 flex-col xl:col-span-7">
            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3 sm:px-5">
              <h2 className="text-[14.5px] font-semibold text-foreground">
                Visits by branch ({totalBranchVisits} live)
              </h2>
              <span className="clinical-code shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                {state.branches.length} branches
              </span>
            </div>
            <div className="space-y-3.5 px-4 py-4 sm:px-5">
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
                      <span className="clinical-code shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground">
                        {row.dailyConsults}{" "}
                        {row.dailyConsults === 1 ? "visit" : "visits"}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-brand-blue transition-all duration-300 motion-reduce:transition-none"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="flex min-w-0 flex-col border-t border-divider xl:col-span-5 xl:border-t-0">
            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3 sm:px-5">
              <h2 className="text-[14.5px] font-semibold text-foreground">
                Triage priority mix
              </h2>
              <span className="clinical-code shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                {totalTriage} screened
              </span>
            </div>
            <div className="flex flex-1 flex-col justify-between gap-4 px-4 py-4 sm:px-5">
              <div className="space-y-3">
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
                        className="h-full transition-all duration-300 motion-reduce:transition-none"
                      />
                    )
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {triageBreakdown.map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between rounded-lg border border-divider bg-surface-subtle px-3 py-2 text-xs"
                    >
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.label}
                      </span>
                      <span className="clinical-code font-semibold text-foreground">
                        {item.pct}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-divider pt-3 text-xs text-muted-foreground">
                <span>
                  {filteredDoctors.filter((d) => d.teleconsult_enabled).length}/
                  {filteredDoctors.length} doctors open for video
                </span>
                <button
                  type="button"
                  onClick={() => setAdminTab("schedules")}
                  className="cursor-pointer font-medium text-primary hover:underline"
                >
                  Manage schedules
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DOCTOR VIDEO AVAILABILITY SCHEDULES */}
      {adminTab === "schedules" && (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
          <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3 sm:px-5">
            <h2 className="text-[14.5px] font-semibold text-foreground">
              Doctor video availability
            </h2>
            <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
              Live schedule controls
            </span>
          </div>

          {/* Mobile Stacked Doctor Availability List (Zero Table Clipping < sm) */}
          <div className="divide-y divide-divider px-4 sm:hidden">
            {filteredDoctors.map((doc) => (
              <div
                key={doc.doctor_id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {doc.full_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {doc.specialty} ·{" "}
                    <span className="clinical-code">
                      {getBranchCode(doc.branch_id)}
                    </span>{" "}
                    ·{" "}
                    <span className="clinical-code font-medium text-foreground">
                      {formatRM(doc.consult_fee_rm)}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Switch
                    checked={doc.teleconsult_enabled}
                    onCheckedChange={() =>
                      toggleDoctorTeleconsult(doc.doctor_id)
                    }
                    aria-label={`Toggle teleconsult for ${doc.full_name}`}
                  />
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
            ))}
          </div>

          {/* Desktop & Tablet Availability Table */}
          <div className="hidden sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8.5">Doctor</TableHead>
                  <TableHead className="h-8.5">Branch</TableHead>
                  <TableHead className="h-8.5">Fee</TableHead>
                  <TableHead className="h-8.5">Video</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDoctors.map((doc) => (
                  <TableRow key={doc.doctor_id}>
                    <TableCell className="py-2.5">
                      <p className="font-medium text-foreground">
                        {doc.full_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {doc.specialty}
                      </p>
                    </TableCell>
                    <TableCell className="clinical-code py-2.5 text-xs text-muted-foreground">
                      {getBranchCode(doc.branch_id)}
                    </TableCell>
                    <TableCell className="clinical-code py-2.5 text-xs font-medium whitespace-nowrap text-foreground">
                      {formatRM(doc.consult_fee_rm)}
                    </TableCell>
                    <TableCell className="py-2.5">
                      <div className="inline-flex items-center gap-2">
                        <Switch
                          checked={doc.teleconsult_enabled}
                          onCheckedChange={() =>
                            toggleDoctorTeleconsult(doc.doctor_id)
                          }
                          aria-label={`Toggle teleconsult for ${doc.full_name}`}
                        />
                        <span
                          className={`text-xs font-medium ${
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
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* TAB 3: LIVE IMMUTABLE CLINICAL & SECURITY AUDIT LOG */}
      {adminTab === "audit" && (
      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-[15px] font-semibold text-foreground">
              Activity &amp; audit log ({visibleAuditRows.length})
            </h2>
            <span className="text-[13px] text-muted-foreground">
              Triage, booking, cancellation, EMR sign-off, and dispensing
            </span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-clinical-emerald">
            <ShieldCheckIcon className="size-3.5" />
            PDPA append-only
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-divider bg-surface-subtle/60 px-4 py-2.5 sm:px-5">
          <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
            <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="admin-audit-search"
              name="auditSearch"
              aria-label="Search audit log"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search actor, action, or details..."
              className="h-10 bg-card pr-9 pl-8 text-[13px] sm:h-9"
            />
            {auditSearch && (
              <button
                type="button"
                aria-label="Clear audit search"
                onClick={() => setAuditSearch("")}
                className="absolute top-1/2 right-1.5 inline-flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </div>
          <select
            id="admin-audit-role-filter"
            name="auditRoleFilter"
            aria-label="Filter audit log by role"
            value={auditRoleFilter}
            onChange={(e) =>
              setAuditRoleFilter(e.target.value as "ALL" | UserRole)
            }
            className="h-10 w-full rounded-md border border-input bg-card px-3 text-[13px] font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 sm:h-9 sm:w-auto"
          >
            <option value="ALL">All roles</option>
            <option value="PATIENT">Patient</option>
            <option value="DOCTOR">Doctor</option>
            <option value="PHARMACIST">Pharmacist</option>
            <option value="ADMIN">Clinic Admin</option>
          </select>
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
                onClick={() => {
                  setAuditSearch("")
                  setAuditRoleFilter("ALL")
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
                    <span className="clinical-code inline-block rounded bg-secondary px-2 py-0.5 text-xs font-medium text-foreground">
                      {log.action}
                    </span>
                    <time className="clinical-code text-xs whitespace-nowrap text-muted-foreground">
                      {formatShortTimestamp(log.created_at)}
                    </time>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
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
                    <span className="clinical-code text-muted-foreground">
                      {getBranchCode(log.branch_id)}
                    </span>
                  </div>
                  <p className="text-[13px] leading-snug text-muted-foreground">
                    {log.details}
                  </p>
                </div>
              )
            })
          )}
        </div>

        {/* Desktop 6-Column Audit Ledger (>= xl, Viewport-Bounded Internal Scroll) */}
        <div className="hidden xl:block xl:max-h-[calc(100dvh-21.5rem)] xl:overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-8.5">Time</TableHead>
                <TableHead className="h-8.5">Actor</TableHead>
                <TableHead className="h-8.5">Role</TableHead>
                <TableHead className="h-8.5">Branch</TableHead>
                <TableHead className="h-8.5">Action</TableHead>
                <TableHead className="h-8.5">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {renderedAudits.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-7 text-center">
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
                  return (
                    <TableRow key={log.audit_id}>
                      <TableCell className="clinical-code py-2 text-xs whitespace-nowrap text-muted-foreground">
                        {formatShortTimestamp(log.created_at)}
                      </TableCell>
                      <TableCell className="py-2 font-medium whitespace-nowrap text-foreground">
                        {log.actor_name}
                      </TableCell>
                      <TableCell className="py-2">
                        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap text-foreground">
                          <span
                            className={`size-2 rounded-full ${roleMeta.dot}`}
                          />
                          {roleMeta.label}
                        </span>
                      </TableCell>
                      <TableCell className="clinical-code py-2 text-xs font-medium text-muted-foreground">
                        {getBranchCode(log.branch_id)}
                      </TableCell>
                      <TableCell className="py-2">
                        <span className="clinical-code inline-block rounded bg-secondary px-2 py-0.5 text-xs font-medium text-foreground">
                          {log.action}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-md py-2 text-[13px] leading-snug text-muted-foreground">
                        {log.details}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {visibleAuditRows.length > 12 && (
          <div className="flex items-center justify-between border-t border-divider bg-surface-subtle px-5 py-2.5 text-xs text-muted-foreground">
            <span>
              Showing {renderedAudits.length} of {visibleAuditRows.length} events
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowAllAudits((v) => !v)}
            >
              {showAllAudits
                ? "Show latest 12"
                : `Show all (${visibleAuditRows.length})`}
            </Button>
          </div>
        )}
      </Card>
      )}

      {/* ZERO-JUMP 3-BRANCH EXECUTIVE BRIEF DIALOG */}
      <Dialog open={briefDialogOpen} onOpenChange={setBriefDialogOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>3-branch executive operations brief</DialogTitle>
            <DialogDescription>
              {loadingBrief
                ? "Compiling aggregated clinic KPIs across Batu Pahat branches..."
                : execBrief
                  ? execBrief.data.executiveHeadline
                  : "Aggregated operational summary · Zero patient identifiers included."}
            </DialogDescription>
          </DialogHeader>

          {loadingBrief ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="space-y-2 rounded-lg border border-border bg-background p-4"
                >
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                </div>
              ))}
            </div>
          ) : execBrief ? (
            <div className="max-h-[55dvh] space-y-3 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-5 rounded-lg border border-border bg-background p-4 md:grid-cols-3 md:divide-x md:divide-border">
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
              <p className="clinical-code text-xs text-muted-foreground">
                Aggregated KPIs only · Zero PII · Compiled in{" "}
                {execBrief.telemetry.latencyMs} ms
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
            <DialogTitle className="flex items-center gap-2 pr-8">
              <ShieldCheckIcon className="size-4.5 text-primary" weight="bold" />
              Operations &amp; PDPA governance scan
            </DialogTitle>
            <DialogDescription>
              {loadingAnomaly
                ? "Scanning live 3-branch aggregates and audit event patterns..."
                : anomalyScan
                  ? anomalyScan.headline
                  : "Zero-PHI operational and clinical governance check across Batu Pahat clinics."}
            </DialogDescription>
          </DialogHeader>

          {loadingAnomaly ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="space-y-1.5 rounded-lg border border-border bg-background p-3.5"
                >
                  <Skeleton className="h-3.5 w-36" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-3.5 w-4/5" />
                </div>
              ))}
            </div>
          ) : anomalyScan ? (
            <div className="max-h-[55dvh] space-y-2.5 overflow-y-auto pr-1">
              {anomalyScan.anomalies.map((item) => (
                <div
                  key={`${item.area}-${item.observation.slice(0, 16)}`}
                  className={`space-y-1 rounded-lg border p-3.5 text-sm ${
                    item.severity === "HIGH"
                      ? "border-clinical-danger-border bg-clinical-danger-soft"
                      : item.severity === "MEDIUM"
                        ? "border-clinical-amber-border bg-clinical-amber-soft"
                        : "border-border bg-surface-subtle"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-semibold text-foreground">
                      {item.area}
                    </span>
                    <span
                      className={`clinical-code text-xs font-semibold ${
                        item.severity === "HIGH"
                          ? "text-clinical-danger"
                          : item.severity === "MEDIUM"
                            ? "text-clinical-amber"
                            : "text-clinical-emerald"
                      }`}
                    >
                      {item.severity}
                    </span>
                  </div>
                  <p className="text-[13.5px] leading-snug text-foreground/90">
                    {item.observation}
                  </p>
                  <p className="text-xs leading-snug text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      Next step:
                    </strong>{" "}
                    {item.recommendedAction}
                  </p>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Aggregated branch metrics &amp; audit counts only · Zero patient
                identifiers processed under PDPA 2010.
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
    </div>
  )
}
