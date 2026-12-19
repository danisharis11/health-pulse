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
import { NativeSelect } from "@/components/ui/native-select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import { useLocalMedia } from "@/hooks/use-local-media"
import {
  buildUpcomingMalaysiaDates,
  formatBranchShort,
  formatRM,
  formatShortName,
  getMalaysiaTodayIso,
  getPersonInitials,
} from "@/lib/format"
import type { Appointment, ConsultationMode, Doctor } from "@/types/domain"

function parseSlotMinutes(slot: string): number | null {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(slot.trim())
  if (!m) return null
  let hour = Number(m[1]) % 12
  const min = Number(m[2])
  if (m[3].toUpperCase() === "PM") hour += 12
  return hour * 60 + min
}

function getMalaysiaNowMinutes(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date())
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0)
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0)
  return h * 60 + m
}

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
    clinicSettings,
    activePatientId,
    recommendedSpecialtyFilter,
    setRecommendedSpecialtyFilter,
    pendingBookingIntent,
    setPendingBookingIntent,
    clearActiveEmergencyFlag,
    isSlotAvailable,
    bookAppointment,
    rescheduleAppointment,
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

  const todayIso = bookingDates[0]?.iso ?? getMalaysiaTodayIso()
  const nowMinutesMyt = React.useMemo(() => getMalaysiaNowMinutes(), [])

  const isSlotElapsed = React.useCallback(
    (slot: string, dateIso: string): boolean => {
      if (dateIso !== todayIso) return false
      const slotMin = parseSlotMinutes(slot)
      if (slotMin === null) return false
      return slotMin <= nowMinutesMyt + 15
    },
    [todayIso, nowMinutesMyt]
  )

  const [branchFilter, setBranchFilter] = React.useState<string>(() =>
    pendingBookingIntent?.doctorId
      ? "ALL"
      : (pendingBookingIntent?.branchId ?? "ALL")
  )
  const [doctorFilter, setDoctorFilter] = React.useState<string | null>(
    () => pendingBookingIntent?.doctorId ?? null
  )
  const [modeFilter, setModeFilter] = React.useState<"ALL" | ConsultationMode>(
    () => pendingBookingIntent?.mode ?? "ALL"
  )
  const [mobileFiltersOpen, setMobileFiltersOpen] = React.useState(false)
  const [rescheduleTarget, setRescheduleTarget] =
    React.useState<Appointment | null>(() =>
      pendingBookingIntent?.rescheduleAppointmentId
        ? (state.appointments.find(
            (a) =>
              a.appointment_id === pendingBookingIntent.rescheduleAppointmentId
          ) ?? null)
        : null
    )
  const [selectedDate, setSelectedDate] = React.useState<string>(() => {
    const initialDocs = state.doctors.filter((doc) => {
      if (
        pendingBookingIntent?.doctorId &&
        doc.doctor_id !== pendingBookingIntent.doctorId
      ) {
        return false
      }
      if (
        !pendingBookingIntent?.doctorId &&
        pendingBookingIntent?.branchId &&
        doc.branch_id !== pendingBookingIntent.branchId
      ) {
        return false
      }
      return true
    })
    const pool = initialDocs.length > 0 ? initialDocs : state.doctors
    const anyFutureToday = pool.some((doc) =>
      doc.available_slots.some((slot) => {
        const slotMin = parseSlotMinutes(slot)
        return slotMin !== null && slotMin > getMalaysiaNowMinutes() + 15
      })
    )
    return anyFutureToday
      ? (bookingDates[0]?.iso ?? todayIso)
      : (bookingDates[1]?.iso ?? bookingDates[0]?.iso ?? todayIso)
  })
  const [apptViewTab, setApptViewTab] = React.useState<"book" | "visits">(
    "book"
  )
  const [activeRequestBanner, setActiveRequestBanner] = React.useState<{
    label: string
    reason: string
    doctorId?: string
  } | null>(() =>
    pendingBookingIntent
      ? {
          label: pendingBookingIntent.label,
          reason: pendingBookingIntent.reason,
          doctorId: pendingBookingIntent.doctorId,
        }
      : null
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
  const dateStripRef = React.useRef<HTMLDivElement | null>(null)
  const [canScrollDatesRight, setCanScrollDatesRight] = React.useState(false)

  const syncDateScrollFade = React.useCallback(() => {
    const el = dateStripRef.current
    if (!el) return
    setCanScrollDatesRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [])

  React.useEffect(() => {
    syncDateScrollFade()
    window.addEventListener("resize", syncDateScrollFade)
    return () => window.removeEventListener("resize", syncDateScrollFade)
  }, [syncDateScrollFade])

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
    (a) => a.status === "BOOKED" || a.status === "IN_PROGRESS"
  )
  const pastAppointments = patientAppointments.filter(
    (a) => a.status !== "BOOKED" && a.status !== "IN_PROGRESS"
  )

  const filteredDoctors = state.doctors.filter((doc) => {
    if (doctorFilter && doc.doctor_id !== doctorFilter) return false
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
    return doc.available_slots.filter(
      (slot) => !bookedTimes.has(slot) && !isSlotElapsed(slot, dateIso)
    )
  }

  const getDateMeta = (iso: string) =>
    bookingDates.find((d) => d.iso === iso) ?? {
      iso,
      shortLabel: iso,
      fullLabel: formatFullBookingDate(iso),
    }

  React.useEffect(() => {
    if (pendingBookingIntent) {
      setPendingBookingIntent(null)
    }
  }, [pendingBookingIntent, setPendingBookingIntent])

  const findFirstOpenDateForDoctors = (docs: Doctor[]): string => {
    for (const d of bookingDates) {
      const hasAny = docs.some(
        (doc) => getOpenSlotsForDoctor(doc, d.iso).length > 0
      )
      if (hasAny) return d.iso
    }
    return bookingDates[1]?.iso ?? bookingDates[0]?.iso ?? todayIso
  }

  const startReschedule = (appt: Appointment) => {
    setRescheduleTarget(appt)
    setDoctorFilter(appt.doctor_id)
    setBranchFilter("ALL")
    setModeFilter(appt.mode)
    setActiveRequestBanner(null)
    setRecommendedSpecialtyFilter(null)
    setApptViewTab("book")
    const matchingDocs = state.doctors.filter(
      (d) => d.doctor_id === appt.doctor_id
    )
    const nextOpenDate = findFirstOpenDateForDoctors(
      matchingDocs.length > 0 ? matchingDocs : state.doctors
    )
    setSelectedDate(nextOpenDate)
    toast.info(
      "Choose an open slot below. Your current visit stays kept until confirmed."
    )
  }

  const openBookingModal = (doctor: Doctor, slot: string) => {
    toast.dismiss()
    if (activeEmergency) {
      toast.error(
        `Online booking is paused due to an active ${clinicSettings.emergency_contact.emergencyNumber} emergency alert. Call ${clinicSettings.emergency_contact.emergencyNumber} or dismiss the alert above.`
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
    setSelectedMode(
      rescheduleTarget
        ? rescheduleTarget.mode === "TELEMEDICINE" && doctor.teleconsult_enabled
          ? "TELEMEDICINE"
          : "IN_CLINIC"
        : modeFilter === "IN_CLINIC" || !doctor.teleconsult_enabled
          ? "IN_CLINIC"
          : "TELEMEDICINE"
    )
    setBookingReason(
      rescheduleTarget
        ? rescheduleTarget.reason
        : activeRequestBanner
          ? activeRequestBanner.reason
          : latestTriage && !latestTriage.red_flag_triggered
            ? `${latestTriage.symptom_chips.join(", ") || "Symptom review"} (${latestTriage.urgency_level.charAt(0) + latestTriage.urgency_level.slice(1).toLowerCase()} priority check)`
            : ""
    )
  }

  const handleConfirmBooking = async () => {
    if (!bookingDoctor || !selectedSlot || bookingSubmitting) return
    setBookingSubmitting(true)
    try {
      const booked = rescheduleTarget
        ? await rescheduleAppointment({
            oldAppointmentId: rescheduleTarget.appointment_id,
            doctorId: bookingDoctor.doctor_id,
            triageId:
              rescheduleTarget.triage_id ?? latestTriage?.triage_id ?? null,
            mode: selectedMode,
            scheduledDate: selectedDate,
            scheduledTime: selectedSlot,
            reason: bookingReason.trim() || rescheduleTarget.reason,
          })
        : await bookAppointment({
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
      setRescheduleTarget(null)
      setActiveRequestBanner(null)
      setApptViewTab("visits")
    } finally {
      setBookingSubmitting(false)
    }
  }

  const getBranchName = (id: string) =>
    state.branches.find((b) => b.branch_id === id)?.name || id
  const getDoctorName = (id: string) =>
    state.doctors.find((d) => d.doctor_id === id)?.full_name || id

  const upcomingAppointments = activeAppointments.filter(
    (a) => a.scheduled_date >= todayIso
  )
  const pastBookedAppointments = activeAppointments.filter(
    (a) => a.scheduled_date < todayIso
  )
  const nextUpcoming =
    upcomingAppointments[0] ?? pastBookedAppointments[0] ?? null
  const isNextUpcomingPast = Boolean(
    nextUpcoming && nextUpcoming.scheduled_date < todayIso
  )

  return (
    <Tabs
      value={apptViewTab}
      onValueChange={(v) => setApptViewTab(v as "book" | "visits")}
      className="gap-3.5"
    >
      {/* Compact Single-Row Header + Editorial Line Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-2.5 border-b border-divider pb-2">
        <h1 className="text-[19px] leading-tight font-semibold tracking-tight text-foreground">
          Appointments
        </h1>

        <TabsList variant="line" className="gap-5">
          <TabsTrigger value="book" className="gap-1.5 px-1 text-[13.5px]">
            <span>Book a doctor</span>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {filteredDoctors.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="visits" className="gap-1.5 px-1 text-[13.5px]">
            <span>My visits</span>
            <span className="rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground tabular-nums">
              {activeAppointments.length}
            </span>
          </TabsTrigger>
        </TabsList>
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
                {latestTriage?.red_flag_reasons.join(", ")}). Call{" "}
                {clinicSettings.emergency_contact.emergencyNumber} or visit{" "}
                {clinicSettings.emergency_contact.hospitalName} immediately.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`tel:${clinicSettings.emergency_contact.emergencyNumber}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-destructive px-3 text-xs font-semibold text-white hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8.5"
            >
              <PhoneCallIcon className="size-3.5" weight="fill" />
              Call {clinicSettings.emergency_contact.emergencyNumber} now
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

      {/* Baymard Reschedule Mode Banner: Keeps Original Visit Visible Until New Slot Is Confirmed */}
      {apptViewTab === "book" && rescheduleTarget && (
        <div
          role="region"
          aria-label="Active reschedule selection"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/45 bg-accent/65 px-3.5 py-2.5 text-[13px]"
        >
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-foreground">
              Rescheduling visit with {getDoctorName(rescheduleTarget.doctor_id)}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              Current slot kept until confirmed:{" "}
              {getDateMeta(rescheduleTarget.scheduled_date).fullLabel} ·{" "}
              {rescheduleTarget.scheduled_time} ·{" "}
              {formatRM(clinicSettings.billing_policy.rescheduleFeeRm)}{" "}
              reschedule fee
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {doctorFilter && (
              <Button
                size="sm"
                variant="outline"
                className="min-h-11 sm:min-h-8"
                onClick={() => setDoctorFilter(null)}
              >
                All doctors
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 sm:min-h-8"
              onClick={() => {
                setRescheduleTarget(null)
                setDoctorFilter(null)
                setBranchFilter("ALL")
                setModeFilter("ALL")
              }}
            >
              Keep current visit
            </Button>
          </div>
        </div>
      )}

      {/* Compact 1-Line Next Visit Strip on Book Tab (Hidden while Reschedule Banner Is Active) */}
      {apptViewTab === "book" && nextUpcoming && !rescheduleTarget && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2 shadow-2xs">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px]">
            <Badge
              variant={
                nextUpcoming.status === "IN_PROGRESS"
                  ? "verified"
                  : isNextUpcomingPast
                    ? "pending"
                    : "verified"
              }
            >
              {nextUpcoming.status === "IN_PROGRESS"
                ? "In progress"
                : isNextUpcomingPast
                  ? "Date passed"
                  : "Next visit"}
            </Badge>
            <span className="font-semibold text-foreground">
              {getDoctorName(nextUpcoming.doctor_id)}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {getDateMeta(nextUpcoming.scheduled_date).fullLabel} ·{" "}
              {nextUpcoming.scheduled_time}
            </span>
            <span className="hidden text-muted-foreground sm:inline">
              {formatBranchShort(getBranchName(nextUpcoming.branch_id))} ·{" "}
              <span className="clinical-code font-medium text-foreground">
                {formatRM(nextUpcoming.fee_rm)}
              </span>
            </span>
            {activeAppointments.length > 1 && (
              <button
                type="button"
                onClick={() => setApptViewTab("visits")}
                className="inline-flex min-h-11 cursor-pointer items-center rounded font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
              >
                +{activeAppointments.length - 1} more
              </button>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {!isNextUpcomingPast && nextUpcoming.mode === "TELEMEDICINE" && (
              <Button
                size="xs"
                variant="clinical"
                className="min-h-11 sm:min-h-8"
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
              variant={isNextUpcomingPast ? "clinical" : "outline"}
              className="min-h-11 sm:min-h-8"
              onClick={() => startReschedule(nextUpcoming)}
            >
              {isNextUpcomingPast ? "Book new time" : "Reschedule"}
            </Button>
            <Button
              size="xs"
              variant="danger-outline"
              className="min-h-11 sm:min-h-8"
              onClick={() => setCancelTarget(nextUpcoming)}
            >
              Cancel visit
            </Button>
          </div>
        </div>
      )}

      {/* TAB 2: MY VISITS LEDGER */}
      <TabsContent value="visits" className="mt-0 space-y-3">
          <Card size="sm" className="gap-0 overflow-hidden py-0">
            {activeAppointments.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm text-muted-foreground">
                <span>
                  No upcoming visits. Pick a doctor and open time slot below.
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
                {activeAppointments.map((appt) => {
                  const isPastBooked = appt.scheduled_date < todayIso
                  return (
                    <div
                      key={appt.appointment_id}
                      className="flex flex-col gap-2.5 px-4 py-3 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-foreground tabular-nums">
                            {getDateMeta(appt.scheduled_date).fullLabel} ·{" "}
                            {appt.scheduled_time}
                          </span>
                          <span className="text-border" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[13px] font-medium text-muted-foreground">
                            {appt.mode === "TELEMEDICINE"
                              ? "Telemedicine video"
                              : "In-clinic visit"}
                          </span>
                          <Badge variant={isPastBooked ? "pending" : "verified"}>
                            {isPastBooked ? "Date passed" : "Confirmed"}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[13.5px]">
                          <span className="font-semibold text-foreground">
                            {getDoctorName(appt.doctor_id)}
                          </span>
                          <span className="text-[13px] text-muted-foreground">
                            {formatBranchShort(getBranchName(appt.branch_id))}
                          </span>
                          <span className="clinical-code text-[13px] font-semibold text-foreground">
                            {formatRM(appt.fee_rm)}
                          </span>
                        </div>
                        <p className="text-[13px] text-muted-foreground">
                          {appt.reason}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {!isPastBooked && appt.mode === "TELEMEDICINE" && (
                          <Button
                            size="sm"
                            variant="clinical"
                            className="min-h-11 sm:min-h-8.5"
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
                          variant={isPastBooked ? "clinical" : "outline"}
                          className="min-h-11 sm:min-h-8.5"
                          onClick={() => startReschedule(appt)}
                        >
                          {isPastBooked ? "Book new time" : "Reschedule"}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger-outline"
                          className="min-h-11 sm:min-h-8.5"
                          onClick={() => setCancelTarget(appt)}
                        >
                          Cancel visit
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {pastAppointments.length > 0 && (
              <div className="border-t border-divider bg-surface-subtle">
                <button
                  type="button"
                  aria-expanded={pastOpen}
                  onClick={() => setPastOpen((v) => !v)}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-between px-4 py-2 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:min-h-10"
                >
                  <span className="flex items-center gap-1.5">
                    <span>Past &amp; cancelled visits</span>
                    <span className="tabular-nums">
                      {pastAppointments.length}
                    </span>
                  </span>
                  <CaretDownIcon
                    className={`size-3.5 transition-transform motion-reduce:transition-none ${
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
                          <span className="tabular-nums">
                            {getDateMeta(appt.scheduled_date).fullLabel} ·{" "}
                            {appt.scheduled_time}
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
      </TabsContent>

      {/* TAB 1: MULTI-BRANCH DOCTOR DIRECTORY */}
      <TabsContent value="book" className="mt-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-2.5">
          {/* Date Picker Strip + Compact Mobile Filter Toggle */}
          <div className="flex w-full min-w-0 items-center gap-2 sm:flex-1">
            <div className="relative min-w-0 flex-1">
              <div
                ref={dateStripRef}
                onScroll={syncDateScrollFade}
                role="group"
                aria-label="Select appointment date"
                className="flex items-center gap-1.5 overflow-x-auto pr-2 sm:pr-0"
              >
                <span className="inline-flex shrink-0 items-center text-muted-foreground">
                  <CalendarBlankIcon className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">Date</span>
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
                      className={`min-h-11 shrink-0 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                        active
                          ? "border-primary/45 bg-accent font-semibold text-accent-foreground"
                          : "border-border bg-card text-muted-foreground hover:border-input hover:text-foreground"
                      }`}
                    >
                      {d.shortLabel}
                    </button>
                  )
                })}
              </div>
              {canScrollDatesRight && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-background to-transparent sm:hidden"
                />
              )}
            </div>

            <button
              type="button"
              aria-expanded={mobileFiltersOpen}
              onClick={() => setMobileFiltersOpen((v) => !v)}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-border bg-surface-subtle px-2.5 text-xs font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:hidden"
            >
              <span>Filter</span>
              {(modeFilter !== "ALL" || branchFilter !== "ALL") && (
                <span className="size-1.5 rounded-full bg-primary" />
              )}
              <CaretDownIcon
                className={`size-3 transition-transform motion-reduce:transition-none ${
                  mobileFiltersOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          <div
            className={`w-full shrink-0 flex-col gap-2 sm:flex sm:w-auto sm:flex-row sm:items-center ${
              mobileFiltersOpen ? "flex pt-1 sm:pt-0" : "hidden"
            }`}
          >
            <div
              role="group"
              aria-label="Filter by visit mode"
              className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-secondary p-0.5"
            >
              {(
                [
                  { value: "ALL", label: "All modes" },
                  { value: "TELEMEDICINE", label: "Video" },
                  { value: "IN_CLINIC", label: "In-Clinic" },
                ] as const
              ).map((opt) => {
                const active = modeFilter === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setModeFilter(opt.value)}
                    className={`min-h-11 flex-1 cursor-pointer rounded-md border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7.5 sm:flex-none ${
                      active
                        ? "border-surface-elevated-border bg-surface-elevated font-semibold text-foreground shadow-2xs"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            <NativeSelect
              id="booking-branch-filter"
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value)
                setDoctorFilter(null)
              }}
              wrapperClassName="w-full sm:w-auto"
              className="h-11 bg-background text-[13px] font-medium sm:h-8.5"
            >
              <option value="ALL">
                All {state.branches.length} clinic branches
              </option>
              {state.branches.map((b) => (
                <option key={b.branch_id} value={b.branch_id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        {/* Preserved Prescription Refill / Follow-Up Request Handoff Banner */}
        {activeRequestBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-border bg-accent/65 px-3.5 py-2 text-[13px]">
            <span className="text-foreground">
              <strong className="font-semibold text-primary">
                {activeRequestBanner.label}
              </strong>{" "}
              — choose any open slot below; reason will be pre-filled for your doctor.
            </span>
            <Button
              size="xs"
              variant="outline"
              className="min-h-11 sm:min-h-7.5"
              onClick={() => {
                setActiveRequestBanner(null)
                setDoctorFilter(null)
                setBranchFilter("ALL")
                setModeFilter("ALL")
              }}
            >
              Show all clinics
            </Button>
          </div>
        )}

        {/* Contextual Triage Specialty Filter Banner */}
        {recommendedSpecialtyFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-border bg-accent/60 px-3.5 py-2 text-[13px]">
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
              Show all {state.branches.length} clinics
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
                Switch to In-Clinic visits or view all {state.branches.length}{" "}
                {clinicSettings.network_profile.regionShort} clinics.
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
              const nextAvailableDate =
                openSlots.length === 0
                  ? bookingDates.find(
                      (d) =>
                        d.iso !== selectedDate &&
                        getOpenSlotsForDoctor(doc, d.iso).length > 0
                    )
                  : undefined
              return (
                <Card
                  key={doc.doctor_id}
                  size="sm"
                  className="justify-between"
                >
                  <CardContent className="flex flex-1 flex-col justify-between gap-2.5">
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground"
                          >
                            {getPersonInitials(doc.full_name)}
                          </span>
                          <div className="min-w-0">
                            <p
                              title={doc.full_name}
                              className="truncate text-[14.5px] font-semibold text-foreground"
                            >
                              {formatShortName(doc.full_name)}
                            </p>
                            <p className="text-[13px] leading-snug font-medium text-primary">
                              {doc.specialty}
                            </p>
                          </div>
                        </div>
                        <span className="clinical-code shrink-0 text-sm font-semibold text-foreground">
                          {formatRM(doc.consult_fee_rm)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[13px] text-muted-foreground">
                        <span className="flex min-w-0 items-center gap-1 truncate">
                          <BuildingsIcon className="size-3.5 shrink-0" />
                          <span className="truncate">
                            {formatBranchShort(branch?.name)}
                          </span>
                        </span>
                        {!doc.teleconsult_enabled && (
                          <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-foreground">
                            In-Clinic only
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-divider pt-2.5">
                      <div className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
                        <span className="flex items-center gap-1 tabular-nums">
                          <ClockIcon className="size-3.5 shrink-0 text-primary" />
                          Next:{" "}
                          <strong className="font-semibold text-foreground tabular-nums">
                            {openSlots[0] || "None left"}
                          </strong>
                        </span>
                      </div>
                      {openSlots.length === 0 && nextAvailableDate ? (
                        <button
                          type="button"
                          onClick={() => setSelectedDate(nextAvailableDate.iso)}
                          className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-md border border-input bg-surface-subtle px-3 py-2 text-[13px] font-medium text-foreground transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-10"
                        >
                          <span>No slots left on {dateMeta.shortLabel}</span>
                          <span className="font-semibold text-primary">
                            View {nextAvailableDate.shortLabel} &rarr;
                          </span>
                        </button>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5">
                          {doc.available_slots.map((slot) => {
                            const taken = bookedTimes.has(slot)
                            const elapsed =
                              !taken && isSlotElapsed(slot, selectedDate)
                            const unavailable = taken || elapsed
                            return (
                              <button
                                key={slot}
                                type="button"
                                disabled={unavailable}
                                aria-label={
                                  taken
                                    ? `${slot} unavailable (booked)`
                                    : elapsed
                                      ? `${slot} has already passed today`
                                      : `Book ${slot} with ${doc.full_name}`
                                }
                                title={
                                  taken
                                    ? "Slot already booked"
                                    : elapsed
                                      ? "Time has passed today"
                                      : undefined
                                }
                                onClick={() => openBookingModal(doc, slot)}
                                className={`min-h-11 rounded-md border px-2 text-center text-[13px] font-medium whitespace-nowrap tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8.5 ${
                                  taken
                                    ? "cursor-not-allowed border-dashed border-border bg-surface-subtle text-muted-foreground line-through opacity-75"
                                    : elapsed
                                      ? "cursor-not-allowed border-border/60 bg-surface-subtle/50 text-muted-foreground/70"
                                      : "cursor-pointer border-input bg-background text-foreground hover:border-primary hover:bg-accent hover:text-accent-foreground"
                                }`}
                              >
                                {taken ? (
                                  <span>{slot} · Booked</span>
                                ) : elapsed ? (
                                  <span>{slot} · Passed</span>
                                ) : (
                                  slot
                                )}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </TabsContent>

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
            <DialogTitle>Video consultation</DialogTitle>
            <DialogDescription>
              {videoRoomAppt
                ? `${getDoctorName(videoRoomAppt.doctor_id)} · ${getDateMeta(videoRoomAppt.scheduled_date).fullLabel} · ${videoRoomAppt.scheduled_time} · ${getBranchName(videoRoomAppt.branch_id)}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {videoRoomAppt && (
            <div className="space-y-3.5">
              <div className="overflow-hidden rounded-xl border border-border bg-surface-video p-4 text-center text-white">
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
                      {getPersonInitials(getDoctorName(videoRoomAppt.doctor_id))}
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
                            : "Waiting room · Your doctor will admit you shortly"}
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
                      <MicrophoneSlashIcon className="size-4 text-clinical-danger" />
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
                      <VideoCameraSlashIcon className="size-4 text-clinical-danger" />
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
              variant="danger-outline"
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
            <DialogTitle>
              {rescheduleTarget
                ? "Confirm rescheduled visit"
                : "Confirm appointment & fee breakdown"}
            </DialogTitle>
            <DialogDescription>
              {rescheduleTarget
                ? `Your current slot stays protected until you confirm. Free reschedule (${formatRM(clinicSettings.billing_policy.rescheduleFeeRm)} fee).`
                : `Review your date, mode, and clinic fee. Free cancellation anytime (${formatRM(clinicSettings.billing_policy.cancelFeeRm)} fee).`}
            </DialogDescription>
          </DialogHeader>

          {bookingDoctor && (
            <div className="max-h-[58dvh] space-y-4 overflow-y-auto pr-0.5">
              {rescheduleTarget && (
                <div className="divide-y divide-divider rounded-lg border border-border bg-surface-subtle/75 text-[13px] tabular-nums">
                  <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Replacing current slot
                    </span>
                    <span className="text-right text-muted-foreground line-through">
                      {getDateMeta(rescheduleTarget.scheduled_date).fullLabel} ·{" "}
                      {rescheduleTarget.scheduled_time}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                    <span className="text-xs font-semibold text-primary">
                      New confirmed slot
                    </span>
                    <span className="text-right font-semibold text-foreground">
                      {getDateMeta(selectedDate).fullLabel} · {selectedSlot}
                    </span>
                  </div>
                </div>
              )}

              <div className="border-b border-divider pb-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[15px] font-semibold text-foreground">
                    {bookingDoctor.full_name}
                  </p>
                  <span className="clinical-code shrink-0 text-xs text-muted-foreground">
                    {bookingDoctor.mmc_reg_no}
                  </span>
                </div>
                <p className="text-[13px] font-medium text-primary">
                  {bookingDoctor.specialty}
                </p>
                <p className="mt-1 text-[13px] text-muted-foreground tabular-nums">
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
                      Video call from home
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
                  className="h-11 sm:h-10"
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
                  <span>
                    {rescheduleTarget ? "Reschedule fee" : "Booking fee"}
                  </span>
                  <span className="clinical-code font-medium text-clinical-emerald">
                    {formatRM(
                      rescheduleTarget
                        ? clinicSettings.billing_policy.rescheduleFeeRm
                        : clinicSettings.billing_policy.platformFeeRm
                    )}
                  </span>
                </div>
                <div className="flex justify-between border-t border-divider pt-2 text-[15px] font-semibold text-foreground">
                  <span>Total</span>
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
              disabled={bookingSubmitting}
              onClick={() => setBookingDoctor(null)}
            >
              Back
            </Button>
            <Button
              variant="clinical"
              className="min-h-11 w-full sm:min-h-9.5 sm:w-auto"
              disabled={bookingSubmitting}
              onClick={handleConfirmBooking}
            >
              {bookingSubmitting
                ? "Confirming..."
                : rescheduleTarget
                  ? "Confirm rescheduled visit"
                  : "Confirm booking"}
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
              <strong className="font-semibold text-foreground tabular-nums">
                {cancelTarget?.scheduled_time}
              </strong>{" "}
              slot with{" "}
              <strong className="text-foreground">
                {cancelTarget ? getDoctorName(cancelTarget.doctor_id) : ""}
              </strong>{" "}
              will be cancelled immediately with{" "}
              <strong className="text-clinical-emerald">
                {formatRM(clinicSettings.billing_policy.cancelFeeRm)}
              </strong>{" "}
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
    </Tabs>
  )
}
