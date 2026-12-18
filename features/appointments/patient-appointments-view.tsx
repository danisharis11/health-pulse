"use client"

import * as React from "react"
import {
  BuildingsIcon,
  CalendarBlankIcon,
  CaretDownIcon,
  ClockIcon,
  MicrophoneIcon,
  MicrophoneSlashIcon,
  PhoneCallIcon,
  ShieldCheckIcon,
  VideoCameraIcon,
  VideoCameraSlashIcon,
  WarningCircleIcon,
  WarningOctagonIcon,
  XCircleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"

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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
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
import { useLocalMedia } from "@/hooks/use-local-media"
import { buildUpcomingMalaysiaDates, formatRM } from "@/lib/format"
import type { Appointment, ConsultationMode, Doctor } from "@/types/domain"

function formatFullBookingDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number)
  if (!y || !m || !d) return iso
  const dt = new Date(Date.UTC(y, m - 1, d, 4, 0, 0))
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt)
}

export function PatientAppointmentsView() {
  const {
    state,
    activePatientId,
    recommendedSpecialtyFilter,
    setRecommendedSpecialtyFilter,
    clearActiveEmergencyFlag,
    isSlotAvailable,
    bookAppointment,
    cancelAppointment,
  } = useHealthPulse()

  const bookingDates = React.useMemo(
    () =>
      buildUpcomingMalaysiaDates(4).map((d) => ({
        iso: d.iso,
        shortLabel: d.label,
        fullLabel: formatFullBookingDate(d.iso),
      })),
    []
  )

  const [selectedDate, setSelectedDate] = React.useState<string>(
    () => bookingDates[0]?.iso ?? ""
  )
  const [apptViewTab, setApptViewTab] = React.useState<"book" | "visits">(
    "book"
  )
  const [branchFilter, setBranchFilter] = React.useState<string>("ALL")
  const [modeFilter, setModeFilter] = React.useState<"ALL" | ConsultationMode>(
    "ALL"
  )
  const [bookingDoctor, setBookingDoctor] = React.useState<Doctor | null>(null)
  const [selectedSlot, setSelectedSlot] = React.useState<string>("")
  const [slotConflict, setSlotConflict] = React.useState<{
    doctor: Doctor
    takenSlot: string
    dateIso: string
    alternatives: string[]
  } | null>(null)
  const [selectedMode, setSelectedMode] =
    React.useState<ConsultationMode>("TELEMEDICINE")
  const [bookingReason, setBookingReason] = React.useState("")
  const [bookingSubmitting, setBookingSubmitting] = React.useState(false)
  const [cancelTarget, setCancelTarget] = React.useState<Appointment | null>(
    null
  )
  const [videoRoomAppt, setVideoRoomAppt] = React.useState<Appointment | null>(
    null
  )
  const [pastOpen, setPastOpen] = React.useState(false)
  const [patientMicOn, setPatientMicOn] = React.useState(true)
  const [patientCamOn, setPatientCamOn] = React.useState(true)
  const [audioCheckPassed, setAudioCheckPassed] = React.useState(false)
  const localMedia = useLocalMedia()
  const patientVideoRef = React.useRef<HTMLVideoElement | null>(null)

  React.useEffect(() => {
    if (videoRoomAppt) {
      void localMedia.start({ audio: true, video: true })
    } else {
      localMedia.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRoomAppt])

  React.useEffect(() => {
    const el = patientVideoRef.current
    if (el) {
      el.srcObject = localMedia.stream
    }
  }, [localMedia.stream])

  const latestTriage = state.triageAssessments.find(
    (t) =>
      t.patient_id === activePatientId &&
      !(t.red_flag_triggered && t.emergency_dismissed_at)
  )
  const activeEmergency = state.triageAssessments.some(
    (t) =>
      t.patient_id === activePatientId &&
      t.red_flag_triggered &&
      !t.emergency_dismissed_at
  )

  const patientAppointments = state.appointments.filter(
    (a) => a.patient_id === activePatientId
  )
  const activeAppointments = patientAppointments.filter(
    (a) => a.status === "BOOKED"
  )
  const pastAppointments = patientAppointments.filter(
    (a) => a.status !== "BOOKED"
  )

  const filteredDoctors = state.doctors.filter((doc) => {
    if (branchFilter !== "ALL" && doc.branch_id !== branchFilter) return false
    if (modeFilter === "TELEMEDICINE" && !doc.teleconsult_enabled) return false
    if (
      recommendedSpecialtyFilter &&
      doc.specialty !== recommendedSpecialtyFilter
    ) {
      return false
    }
    return true
  })

  const getBookedTimesForDoctor = (doc: Doctor, dateIso: string) => {
    const occupied = state.bookedSlots
    if (Array.isArray(occupied)) {
      return new Set(
        occupied
          .filter(
            (s) => s.doctor_id === doc.doctor_id && s.scheduled_date === dateIso
          )
          .map((s) => s.scheduled_time)
      )
    }
    return new Set(
      state.appointments
        .filter(
          (a) =>
            a.doctor_id === doc.doctor_id &&
            a.scheduled_date === dateIso &&
            a.status === "BOOKED"
        )
        .map((a) => a.scheduled_time)
    )
  }

  const getOpenSlotsForDoctor = (doc: Doctor, dateIso = selectedDate) => {
    const bookedTimes = getBookedTimesForDoctor(doc, dateIso)
    return doc.available_slots.filter((slot) => !bookedTimes.has(slot))
  }

  const getDateMeta = (iso: string) =>
    bookingDates.find((d) => d.iso === iso) ?? {
      iso,
      shortLabel: iso,
      fullLabel: formatFullBookingDate(iso),
    }

  const openBookingModal = (doctor: Doctor, slot: string) => {
    if (activeEmergency) {
      toast.error(
        "Online booking is paused due to an active 999 emergency alert. Call 999 or dismiss the alert above."
      )
      return
    }
    if (!isSlotAvailable(doctor.doctor_id, selectedDate, slot)) {
      const alternatives = getOpenSlotsForDoctor(doctor, selectedDate)
      setSlotConflict({
        doctor,
        takenSlot: slot,
        dateIso: selectedDate,
        alternatives,
      })
      toast.error(
        `${slot} on ${getDateMeta(selectedDate).shortLabel} is already booked. Choose an alternate open slot.`
      )
      return
    }
    setSlotConflict(null)
    setBookingDoctor(doctor)
    setSelectedSlot(slot)
    setSelectedMode(doctor.teleconsult_enabled ? "TELEMEDICINE" : "IN_CLINIC")
    setBookingReason(
      latestTriage && !latestTriage.red_flag_triggered
        ? `Pre-triage (${latestTriage.urgency_level}): ${latestTriage.symptom_chips.join(", ") || "Symptom review"}`
        : ""
    )
  }

  const handleConfirmBooking = async () => {
    if (!bookingDoctor || !selectedSlot || bookingSubmitting) return
    setBookingSubmitting(true)
    try {
      const booked = await bookAppointment({
        patientId: activePatientId,
        doctorId: bookingDoctor.doctor_id,
        branchId: bookingDoctor.branch_id,
        triageId: latestTriage?.triage_id ?? null,
        mode: selectedMode,
        scheduledDate: selectedDate,
        scheduledTime: selectedSlot,
        reason: bookingReason.trim() || "General clinic consultation",
      })
      if (!booked) {
        const alternatives = getOpenSlotsForDoctor(bookingDoctor, selectedDate)
        setSlotConflict({
          doctor: bookingDoctor,
          takenSlot: selectedSlot,
          dateIso: selectedDate,
          alternatives,
        })
        return
      }
      setSlotConflict(null)
      setBookingDoctor(null)
      setSelectedSlot("")
    } finally {
      setBookingSubmitting(false)
    }
  }

  const getBranchName = (id: string) =>
    state.branches.find((b) => b.branch_id === id)?.name || id
  const getDoctorName = (id: string) =>
    state.doctors.find((d) => d.doctor_id === id)?.full_name || id

  const nextUpcoming = activeAppointments[0] ?? null

  return (
    <div className="space-y-3.5">
      {/* Compact Single-Row Header + View Switcher (Reduces Vertical Scroll by ~50%) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="text-[19px] leading-tight font-semibold tracking-tight text-foreground">
            Appointments
          </h1>
          <p className="text-xs text-muted-foreground">
            Upfront RM consultation fees · RM 0.00 platform fee · Free 1-click
            cancellation
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Appointments view"
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={apptViewTab === "book"}
            onClick={() => setApptViewTab("book")}
            className={`min-h-9 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 ${
              apptViewTab === "book"
                ? "bg-card font-semibold text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Book a doctor ({filteredDoctors.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={apptViewTab === "visits"}
            onClick={() => setApptViewTab("visits")}
            className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 ${
              apptViewTab === "visits"
                ? "bg-card font-semibold text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>My visits</span>
            <span className="clinical-code rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground">
              {activeAppointments.length}
            </span>
          </button>
        </div>
      </div>

      {/* Cross-Page 999 Safety Guard */}
      {activeEmergency && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3.5 py-2.5"
        >
          <div className="flex items-start gap-2 text-clinical-danger">
            <WarningOctagonIcon
              className="mt-0.5 size-4.5 shrink-0"
              weight="fill"
            />
            <div>
              <p className="text-[13.5px] font-semibold">
                Online booking paused: Active 999 emergency alert
              </p>
              <p className="text-xs text-clinical-danger/90">
                Emergency symptoms detected (
                {latestTriage?.red_flag_reasons.join(", ")}). Call 999 or visit
                Hospital Sultanah Nora Ismail immediately.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="tel:999"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-destructive px-3 text-xs font-semibold text-white hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none"
            >
              <PhoneCallIcon className="size-3.5" weight="fill" />
              Call 999 now
            </a>
            <Button
              size="sm"
              variant="outline"
              onClick={() => clearActiveEmergencyFlag(activePatientId)}
            >
              Dismiss alert
            </Button>
          </div>
        </div>
      )}

      {/* Compact 1-Line Next Visit Strip on Book Tab (Keeps 1-Click Cancel Immediately Visible) */}
      {apptViewTab === "book" && nextUpcoming && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-2xs">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
            <Badge variant="verified">Next visit</Badge>
            <span className="font-semibold text-foreground">
              {getDoctorName(nextUpcoming.doctor_id)}
            </span>
            <span className="clinical-code text-muted-foreground">
              {getDateMeta(nextUpcoming.scheduled_date).shortLabel} ·{" "}
              {nextUpcoming.scheduled_time}
            </span>
            <span className="hidden text-muted-foreground sm:inline">
              {getBranchName(nextUpcoming.branch_id)} ·{" "}
              <span className="clinical-code font-medium text-foreground">
                {formatRM(nextUpcoming.fee_rm)}
              </span>
            </span>
            {activeAppointments.length > 1 && (
              <button
                type="button"
                onClick={() => setApptViewTab("visits")}
                className="cursor-pointer font-medium text-primary hover:underline"
              >
                +{activeAppointments.length - 1} more
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {nextUpcoming.mode === "TELEMEDICINE" && (
              <Button
                size="xs"
                variant="clinical"
                className="min-h-9 sm:min-h-7.5"
                onClick={() => {
                  setPatientMicOn(true)
                  setPatientCamOn(true)
                  setAudioCheckPassed(false)
                  setVideoRoomAppt(nextUpcoming)
                }}
              >
                <VideoCameraIcon className="size-3.5" />
                Join video
              </Button>
            )}
            <Button
              size="xs"
              variant="danger-outline"
              className="min-h-9 sm:min-h-7.5"
              onClick={() => setCancelTarget(nextUpcoming)}
            >
              <XCircleIcon className="size-3.5" />
              Cancel visit
            </Button>
          </div>
        </div>
      )}

      {/* TAB 2: MY VISITS LEDGER */}
      {apptViewTab === "visits" && (
        <section className="space-y-3">
          <Card size="sm" className="gap-0 overflow-hidden py-0">
            {activeAppointments.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm text-muted-foreground">
                <span>
                  No active upcoming visits. Pick a doctor and open time slot
                  with upfront RM pricing.
                </span>
                <Button
                  size="sm"
                  variant="clinical"
                  onClick={() => setApptViewTab("book")}
                >
                  Browse doctors
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-divider">
                {activeAppointments.map((appt) => (
                  <div
                    key={appt.appointment_id}
                    className="flex flex-col gap-2.5 px-4 py-3 md:flex-row md:items-center md:justify-between"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="clinical-code text-xs font-semibold text-foreground">
                          {getDateMeta(appt.scheduled_date).fullLabel} ·{" "}
                          {appt.scheduled_time}
                        </span>
                        <span className="text-border" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs font-medium text-muted-foreground">
                          {appt.mode === "TELEMEDICINE"
                            ? "Telemedicine video"
                            : "In-clinic visit"}
                        </span>
                        <Badge variant="verified">Confirmed</Badge>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[13.5px]">
                        <span className="font-semibold text-foreground">
                          {getDoctorName(appt.doctor_id)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {getBranchName(appt.branch_id)}
                        </span>
                        <span className="clinical-code text-xs font-semibold text-foreground">
                          {formatRM(appt.fee_rm)}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {appt.reason}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {appt.mode === "TELEMEDICINE" && (
                        <Button
                          size="sm"
                          variant="clinical"
                          className="min-h-10 sm:min-h-8.5"
                          onClick={() => {
                            setPatientMicOn(true)
                            setPatientCamOn(true)
                            setAudioCheckPassed(false)
                            setVideoRoomAppt(appt)
                          }}
                        >
                          <VideoCameraIcon className="size-4" />
                          Join video
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="danger-outline"
                        className="min-h-10 sm:min-h-8.5"
                        onClick={() => setCancelTarget(appt)}
                      >
                        <XCircleIcon className="size-4" />
                        Cancel visit
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {pastAppointments.length > 0 && (
              <div className="border-t border-divider bg-surface-subtle">
                <button
                  type="button"
                  aria-expanded={pastOpen}
                  onClick={() => setPastOpen((v) => !v)}
                  className="flex min-h-10 w-full cursor-pointer items-center justify-between px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                >
                  <span>
                    Past &amp; cancelled visits ({pastAppointments.length})
                  </span>
                  <CaretDownIcon
                    className={`size-3.5 transition-transform ${
                      pastOpen ? "rotate-180" : ""
                    }`}
                    weight="bold"
                  />
                </button>

                {pastOpen && (
                  <div className="divide-y divide-divider border-t border-divider bg-card">
                    {pastAppointments.map((appt) => (
                      <div
                        key={appt.appointment_id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground"
                      >
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span className="font-semibold text-foreground">
                            {getDoctorName(appt.doctor_id)}
                          </span>
                          <span className="clinical-code">
                            {appt.scheduled_date} · {appt.scheduled_time}
                          </span>
                          <span>{getBranchName(appt.branch_id)}</span>
                        </div>
                        <Badge
                          variant={
                            appt.status === "COMPLETED"
                              ? "routine"
                              : "destructive"
                          }
                        >
                          {appt.status === "COMPLETED"
                            ? "Completed"
                            : "Cancelled"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </section>
      )}

      {/* TAB 1: 3-BRANCH HARMONI CARE DOCTOR DIRECTORY (1-Row Toolbar + Compact 4-Slot Cards) */}
      {apptViewTab === "book" && (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-2xs">
          {/* Date Picker Strip */}
          <div className="relative min-w-0 flex-1">
            <div
              role="group"
              aria-label="Select appointment date"
              className="flex items-center gap-1.5 overflow-x-auto pr-6 sm:pr-0"
            >
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
                <CalendarBlankIcon className="size-3.5" />
                Date:
              </span>
              {bookingDates.map((d) => {
                const active = selectedDate === d.iso
                return (
                  <button
                    key={d.iso}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedDate(d.iso)
                      setSlotConflict(null)
                    }}
                    className={`min-h-9 shrink-0 cursor-pointer rounded-full border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                      active
                        ? "border-primary/45 bg-accent font-semibold text-accent-foreground"
                        : "border-border bg-surface-subtle text-muted-foreground hover:border-input hover:text-foreground"
                    }`}
                  >
                    {d.shortLabel}
                  </button>
                )
              })}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-card to-transparent sm:hidden"
            />
          </div>

          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring sm:w-auto"
            >
              <option value="ALL">All 3 Batu Pahat branches</option>
              {state.branches.map((b) => (
                <option key={b.branch_id} value={b.branch_id}>
                  {b.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by visit mode"
              value={modeFilter}
              onChange={(e) =>
                setModeFilter(e.target.value as "ALL" | ConsultationMode)
              }
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring sm:w-auto"
            >
              <option value="ALL">Telemedicine &amp; In-Clinic</option>
              <option value="TELEMEDICINE">Telemedicine video only</option>
              <option value="IN_CLINIC">In-Clinic visit</option>
            </select>
          </div>
        </div>

        {/* Contextual Triage Specialty Filter Banner */}
        {recommendedSpecialtyFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle px-3.5 py-2 text-xs">
            <span className="text-foreground">
              Filtered from your symptom check:{" "}
              <strong className="font-semibold text-primary">
                {recommendedSpecialtyFilter}
              </strong>
            </span>
            <Button
              size="xs"
              variant="outline"
              onClick={() => setRecommendedSpecialtyFilter(null)}
            >
              Show all 3 clinics
            </Button>
          </div>
        )}

        {/* UC-02 Alternative Flow 8a: Slot Unavailable Recovery Banner */}
        {slotConflict && !bookingDoctor && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-clinical-amber-border bg-clinical-amber-soft px-3.5 py-2.5 text-xs text-clinical-amber"
          >
            <div className="flex items-start gap-2">
              <WarningCircleIcon
                className="mt-0.5 size-4 shrink-0"
                weight="fill"
              />
              <div>
                <p className="font-semibold">
                  Slot unavailable ({slotConflict.takenSlot} ·{" "}
                  {getDateMeta(slotConflict.dateIso).shortLabel})
                </p>
                <p className="text-foreground/90">
                  {slotConflict.doctor.full_name}&apos;s{" "}
                  <span className="clinical-code">{slotConflict.takenSlot}</span>{" "}
                  slot is already booked.{" "}
                  {slotConflict.alternatives.length > 0
                    ? "Pick another open time:"
                    : "Try selecting another date above."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {slotConflict.alternatives.map((alt) => (
                <Button
                  key={alt}
                  size="xs"
                  variant="clinical"
                  onClick={() => openBookingModal(slotConflict.doctor, alt)}
                >
                  {alt}
                </Button>
              ))}
              <Button
                size="xs"
                variant="outline"
                onClick={() => setSlotConflict(null)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {filteredDoctors.length === 0 ? (
          <Card size="sm">
            <CardContent className="flex flex-col items-center justify-center gap-2 py-6 text-center">
              <p className="text-sm font-semibold text-foreground">
                No matching doctors available for this filter
              </p>
              <p className="max-w-md text-xs text-muted-foreground">
                Telemedicine sessions may currently be paused for this branch.
                Switch to In-Clinic visits or view all 3 Batu Pahat branches.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setBranchFilter("ALL")
                  setModeFilter("ALL")
                  setRecommendedSpecialtyFilter(null)
                }}
              >
                Show all branches &amp; modes
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {filteredDoctors.map((doc) => {
              const branch = state.branches.find(
                (b) => b.branch_id === doc.branch_id
              )
              const bookedTimes = getBookedTimesForDoctor(doc, selectedDate)
              const openSlots = getOpenSlotsForDoctor(doc, selectedDate)
              const dateMeta = getDateMeta(selectedDate)
              return (
                <Card
                  key={doc.doctor_id}
                  size="sm"
                  interactive
                  className="justify-between"
                >
                  <CardContent className="flex flex-1 flex-col justify-between gap-2.5">
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[14.5px] font-semibold text-foreground">
                          {doc.full_name}
                        </p>
                        <span className="clinical-code shrink-0 text-sm font-semibold text-foreground">
                          {formatRM(doc.consult_fee_rm)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                        <span className="font-medium text-primary">
                          {doc.specialty}
                        </span>
                        <span className="text-muted-foreground">
                          RM 0.00 platform fee
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-0.5 text-xs text-muted-foreground">
                        <span className="flex min-w-0 items-center gap-1 truncate">
                          <BuildingsIcon className="size-3.5 shrink-0" />
                          <span className="truncate">{branch?.name}</span>
                        </span>
                        <span className="rounded bg-secondary px-1.5 py-0.5 font-medium text-foreground">
                          {doc.teleconsult_enabled ? "Video & Clinic" : "Clinic"}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-divider pt-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1 tabular-nums">
                          <ClockIcon className="size-3.5 shrink-0 text-primary" />
                          Next:{" "}
                          <strong className="clinical-code font-semibold text-foreground">
                            {openSlots[0] || "Full"}
                          </strong>
                        </span>
                        <span>
                          {dateMeta.shortLabel} ·{" "}
                          <span className="clinical-code">{doc.mmc_reg_no}</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {doc.available_slots.map((slot) => {
                          const taken = bookedTimes.has(slot)
                          return (
                            <button
                              key={slot}
                              type="button"
                              aria-label={
                                taken
                                  ? `${slot} already booked with ${doc.full_name}`
                                  : `Book ${slot} with ${doc.full_name}`
                              }
                              onClick={() => openBookingModal(doc, slot)}
                              className={`clinical-code min-h-10 cursor-pointer rounded-md border px-1.5 text-center text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                                taken
                                  ? "border-dashed border-border bg-surface-subtle text-muted-foreground line-through hover:border-clinical-amber-border hover:text-clinical-amber"
                                  : "border-input bg-background text-foreground hover:border-primary hover:bg-accent hover:text-accent-foreground"
                              }`}
                            >
                              {slot}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </section>
      )}

      {/* Patient Video Consultation Room Dialog (100% Authentic Patient Controls) */}
      <Dialog
        open={Boolean(videoRoomAppt)}
        onOpenChange={(open) => {
          if (!open) {
            setVideoRoomAppt(null)
            setAudioCheckPassed(false)
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Encrypted video consultation room</DialogTitle>
            <DialogDescription>
              {videoRoomAppt
                ? `${getDoctorName(videoRoomAppt.doctor_id)} · ${getDateMeta(videoRoomAppt.scheduled_date).fullLabel} · ${videoRoomAppt.scheduled_time} · ${getBranchName(videoRoomAppt.branch_id)}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {videoRoomAppt && (
            <div className="space-y-3.5">
              <div className="overflow-hidden rounded-xl border border-border bg-[#121717] p-4 text-center text-white">
                {localMedia.status === "active" && patientCamOn ? (
                  <div className="relative mx-auto aspect-video w-full overflow-hidden rounded-lg bg-black">
                    <video
                      ref={patientVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="size-full scale-x-[-1] object-cover"
                    />
                    <span className="clinical-code absolute bottom-2 left-2 rounded bg-black/75 px-2 py-0.5 text-xs text-white">
                      Live camera preview · {patientMicOn ? "Mic live" : "Muted"}
                    </span>
                  </div>
                ) : (
                  <div className="py-5">
                    <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-brand-blue text-base font-bold text-white ring-4 ring-white/10">
                      DR
                    </div>
                    <p className="mt-3 text-base font-semibold text-white">
                      {getDoctorName(videoRoomAppt.doctor_id)}
                    </p>
                    <p className="mt-1 text-[13px] text-white/75">
                      {localMedia.status === "requesting"
                        ? "Requesting camera & microphone permission..."
                        : localMedia.errorMessage
                          ? localMedia.errorMessage
                          : !patientCamOn
                            ? "Camera turned off · Audio waiting room active"
                            : "Encrypted waiting room · Your doctor will admit you shortly"}
                    </p>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <Button
                    size="sm"
                    variant="subtle"
                    className="min-h-10 sm:min-h-8.5"
                    onClick={() => {
                      const next = !patientMicOn
                      setPatientMicOn(next)
                      localMedia.setMicEnabled(next)
                    }}
                  >
                    {patientMicOn ? (
                      <MicrophoneIcon className="size-4" />
                    ) : (
                      <MicrophoneSlashIcon className="size-4 text-destructive" />
                    )}
                    {patientMicOn ? "Mic on" : "Muted"}
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    className="min-h-10 sm:min-h-8.5"
                    onClick={() => {
                      const next = !patientCamOn
                      setPatientCamOn(next)
                      localMedia.setCamEnabled(next)
                    }}
                  >
                    {patientCamOn ? (
                      <VideoCameraIcon className="size-4" />
                    ) : (
                      <VideoCameraSlashIcon className="size-4 text-destructive" />
                    )}
                    {patientCamOn ? "Camera on" : "Camera off"}
                  </Button>
                </div>
              </div>

              <div className="flex items-center gap-2.5 rounded-md border border-clinical-emerald-border bg-clinical-emerald-soft px-3.5 py-2.5 text-[13px] text-clinical-emerald">
                <ShieldCheckIcon className="size-4 shrink-0" weight="fill" />
                <span>
                  {audioCheckPassed
                    ? "Camera & microphone hardware check passed. Stay on this screen while your doctor connects."
                    : "Your anonymized pre-triage summary is shared securely with your doctor for this consultation."}
                </span>
              </div>
            </div>
          )}

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Button
              variant="outline"
              className="min-h-11 w-full sm:min-h-9.5 sm:w-auto"
              onClick={async () => {
                const ok = await localMedia.start({ audio: true, video: true })
                if (ok) {
                  setAudioCheckPassed(true)
                  toast.success("Live camera and microphone verified.")
                } else {
                  toast.error(
                    localMedia.errorMessage ||
                      "Could not access camera or microphone on this device."
                  )
                }
              }}
            >
              Test camera &amp; mic
            </Button>
            <Button
              variant="clinical"
              className="min-h-11 w-full sm:min-h-9.5 sm:w-auto"
              onClick={() => setVideoRoomAppt(null)}
            >
              Leave room
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transparent Booking Summary Confirmation Dialog */}
      <Dialog
        open={Boolean(bookingDoctor)}
        onOpenChange={(open) => {
          if (!open) {
            setBookingDoctor(null)
            setSlotConflict(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm appointment &amp; fee breakdown</DialogTitle>
            <DialogDescription>
              Review your date, mode, and upfront RM fee. Free cancellation
              anytime (RM 0.00 fee).
            </DialogDescription>
          </DialogHeader>

          {bookingDoctor && (
            <div className="max-h-[58dvh] space-y-4 overflow-y-auto pr-0.5">
              <div className="rounded-md border border-border bg-surface-subtle p-3.5">
                <p className="text-[15px] font-semibold text-foreground">
                  {bookingDoctor.full_name}
                </p>
                <p className="text-[13px] font-medium text-primary">
                  {bookingDoctor.specialty}
                </p>
                <p className="clinical-code mt-1 text-xs text-muted-foreground">
                  {getDateMeta(selectedDate).fullLabel} · {selectedSlot} ·{" "}
                  {getBranchName(bookingDoctor.branch_id)}
                </p>
              </div>

              {slotConflict && (
                <div
                  role="alert"
                  className="space-y-2 rounded-md border border-clinical-amber-border bg-clinical-amber-soft px-3.5 py-2.5 text-[13px] text-clinical-amber"
                >
                  <p className="font-semibold">
                    {slotConflict.takenSlot} is no longer available.
                  </p>
                  {slotConflict.alternatives.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {slotConflict.alternatives.map((alt) => (
                        <Button
                          key={alt}
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setSelectedSlot(alt)
                            setSlotConflict(null)
                          }}
                        >
                          Switch to {alt}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-[13px] font-medium text-foreground">
                  Visit mode
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5">
                  <button
                    type="button"
                    aria-pressed={selectedMode === "TELEMEDICINE"}
                    disabled={!bookingDoctor.teleconsult_enabled}
                    onClick={() => setSelectedMode("TELEMEDICINE")}
                    className={`cursor-pointer rounded-md border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none disabled:opacity-50 ${
                      selectedMode === "TELEMEDICINE"
                        ? "border-primary bg-accent text-foreground"
                        : "border-input bg-card text-foreground hover:bg-surface-subtle"
                    }`}
                  >
                    <p className="text-[13px] font-semibold">
                      Telemedicine video
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Encrypted remote consult
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-pressed={selectedMode === "IN_CLINIC"}
                    onClick={() => setSelectedMode("IN_CLINIC")}
                    className={`cursor-pointer rounded-md border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none ${
                      selectedMode === "IN_CLINIC"
                        ? "border-primary bg-accent text-foreground"
                        : "border-input bg-card text-foreground hover:bg-surface-subtle"
                    }`}
                  >
                    <p className="text-[13px] font-semibold">In-Clinic visit</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Visit branch counter
                    </p>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="booking-reason"
                  className="block text-[13px] font-medium text-foreground"
                >
                  Visit reason
                </label>
                <Input
                  id="booking-reason"
                  value={bookingReason}
                  onChange={(e) => setBookingReason(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 border-t border-divider pt-3 text-sm tabular-nums">
                <div className="flex justify-between text-muted-foreground">
                  <span>Doctor consultation fee</span>
                  <span className="clinical-code font-medium text-foreground">
                    {formatRM(bookingDoctor.consult_fee_rm)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Platform / booking service fee</span>
                  <span className="clinical-code font-medium text-clinical-emerald">
                    RM 0.00
                  </span>
                </div>
                <div className="flex justify-between border-t border-divider pt-2 text-[15px] font-semibold text-foreground">
                  <span>Total payable (no hidden fees)</span>
                  <span className="clinical-code">
                    {formatRM(bookingDoctor.consult_fee_rm)}
                  </span>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              className="min-h-11 w-full sm:min-h-9.5 sm:w-auto"
              onClick={() => setBookingDoctor(null)}
            >
              Back
            </Button>
            <Button
              variant="clinical"
              className="min-h-11 w-full sm:min-h-9.5 sm:w-auto"
              onClick={handleConfirmBooking}
            >
              Confirm booking
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Neutral Ethical 1-Click Cancel Confirmation AlertDialog */}
      <AlertDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this appointment?</AlertDialogTitle>
            <AlertDialogDescription>
              Your{" "}
              <strong className="clinical-code text-foreground">
                {cancelTarget?.scheduled_time}
              </strong>{" "}
              slot with{" "}
              <strong className="text-foreground">
                {cancelTarget ? getDoctorName(cancelTarget.doctor_id) : ""}
              </strong>{" "}
              will be cancelled immediately with{" "}
              <strong className="text-clinical-emerald">RM 0.00</strong>{" "}
              cancellation fee. You can rebook at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep appointment</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (cancelTarget) {
                  cancelAppointment(cancelTarget.appointment_id)
                  setCancelTarget(null)
                }
              }}
            >
              Confirm cancellation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
