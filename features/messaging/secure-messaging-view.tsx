"use client"

import * as React from "react"
import {
  LockKeyIcon,
  PaperPlaneRightIcon,
  PhoneCallIcon,
} from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import {
  formatShortName,
  formatShortTimestamp,
  getPersonInitials,
} from "@/lib/format"

const MSG_DRAFT_STORAGE_KEY = "healthpulse-msg-draft-v1"

export function SecureMessagingView({
  perspective,
}: {
  perspective: "PATIENT" | "DOCTOR"
}) {
  const {
    state,
    activePatientId,
    setActivePatientId,
    activeDoctorId,
    sendSecureMessage,
    markThreadRead,
  } = useHealthPulse()
  const [draft, setDraft] = React.useState("")
  const [selectedDoctorId, setSelectedDoctorId] = React.useState(activeDoctorId)
  const streamEndRef = React.useRef<HTMLDivElement | null>(null)

  const effectiveDoctorId =
    perspective === "PATIENT" ? selectedDoctorId : activeDoctorId
  const threadDraftKey = `${perspective}:${activePatientId}:${effectiveDoctorId}`

  const thread = state.messages.filter(
    (m) =>
      m.patient_id === activePatientId && m.doctor_id === effectiveDoctorId
  )
  const patient = state.patients.find((p) => p.patient_id === activePatientId)
  const doctor = state.doctors.find((d) => d.doctor_id === effectiveDoctorId)

  const otherName =
    perspective === "PATIENT"
      ? doctor?.full_name || "Doctor"
      : patient?.full_name || "Patient"
  const otherInitials = getPersonInitials(otherName)

  // F3: Clear unread badge as soon as the thread is opened or updated
  React.useEffect(() => {
    markThreadRead(activePatientId, effectiveDoctorId, perspective)
  }, [
    activePatientId,
    effectiveDoctorId,
    perspective,
    thread.length,
    markThreadRead,
  ])

  // F8: Restore unsent message draft per thread from sessionStorage
  React.useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(MSG_DRAFT_STORAGE_KEY)
      if (!raw) {
        setDraft("")
        return
      }
      const map = JSON.parse(raw) as Record<string, string>
      setDraft(typeof map[threadDraftKey] === "string" ? map[threadDraftKey] : "")
    } catch {
      setDraft("")
    }
  }, [threadDraftKey])

  const updateDraft = React.useCallback(
    (next: string | ((prev: string) => string)) => {
      setDraft((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next
        try {
          const raw = window.sessionStorage.getItem(MSG_DRAFT_STORAGE_KEY)
          const map = raw ? (JSON.parse(raw) as Record<string, string>) : {}
          if (resolved) {
            map[threadDraftKey] = resolved
          } else {
            delete map[threadDraftKey]
          }
          window.sessionStorage.setItem(
            MSG_DRAFT_STORAGE_KEY,
            JSON.stringify(map)
          )
        } catch {
          // Ignore sessionStorage errors
        }
        return resolved
      })
    },
    [threadDraftKey]
  )

  React.useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    streamEndRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "end",
    })
  }, [thread.length])

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.trim()) return
    sendSecureMessage({
      patientId: activePatientId,
      doctorId: effectiveDoctorId,
      senderRole: perspective,
      body: draft,
    })
    updateDraft("")
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.025em] text-foreground">
            Messages
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Care thread with {otherName}.
          </p>
        </div>

        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2.5 sm:gap-3">
          {perspective === "PATIENT" && (
            <div
              role="group"
              aria-label="Select clinic doctor thread"
              className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-secondary p-1"
            >
              {state.doctors.map((doc) => {
                const active = doc.doctor_id === selectedDoctorId
                const unreadCount = state.messages.filter(
                  (m) =>
                    m.patient_id === activePatientId &&
                    m.doctor_id === doc.doctor_id &&
                    m.sender_role === "DOCTOR" &&
                    !m.is_read
                ).length
                return (
                  <button
                    key={doc.doctor_id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedDoctorId(doc.doctor_id)}
                    className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                      active
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span>{formatShortName(doc.full_name)}</span>
                    {unreadCount > 0 && (
                      <span className="clinical-code rounded-full bg-primary px-1.5 py-0.5 text-xs leading-none font-semibold text-primary-foreground">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {perspective === "DOCTOR" && (
            <div
              role="group"
              aria-label="Select patient thread"
              className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-secondary p-1"
            >
              {state.patients.map((pt) => {
                const active = pt.patient_id === activePatientId
                const unreadCount = state.messages.filter(
                  (m) =>
                    m.patient_id === pt.patient_id &&
                    m.doctor_id === effectiveDoctorId &&
                    m.sender_role === "PATIENT" &&
                    !m.is_read
                ).length
                return (
                  <button
                    key={pt.patient_id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActivePatientId(pt.patient_id)}
                    className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                      active
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span>{formatShortName(pt.full_name)}</span>
                    {unreadCount > 0 && (
                      <span className="clinical-code rounded-full bg-primary px-1.5 py-0.5 text-xs leading-none font-semibold text-primary-foreground">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <LockKeyIcon className="size-3.5 text-clinical-emerald" />
            End-to-end encrypted
          </span>
        </div>
      </div>

      <Card className="gap-0 overflow-hidden p-0">
        {/* Thread Identity Strip */}
        <div className="flex items-center gap-3 border-b border-divider bg-card px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-foreground">
            {otherInitials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-foreground">
              {otherName}
            </p>
            <p className="text-[13px] text-muted-foreground">
              {perspective === "PATIENT" ? (
                doctor?.specialty
              ) : (
                <span className="clinical-code text-xs">{patient?.mrn}</span>
              )}
            </p>
          </div>
        </div>

        {/* Warm Paper Message Stream */}
        <div
          role="log"
          aria-live="polite"
          aria-label="Encrypted clinical message thread"
          className="min-h-[240px] max-h-[48dvh] space-y-4 overflow-y-auto bg-background px-3.5 py-4 sm:min-h-[280px] sm:max-h-[420px] sm:px-5 sm:py-5"
        >
          {thread.length === 0 ? (
            <div className="flex h-full min-h-[220px] items-center justify-center text-center text-sm text-muted-foreground">
              No messages with {otherName} yet. Start the conversation below.
            </div>
          ) : (
            thread.map((msg) => {
              const isOwn = msg.sender_role === perspective
              return (
                <div
                  key={msg.message_id}
                  className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}
                >
                  <span className="mb-1 px-1 text-xs text-muted-foreground">
                    {isOwn ? "You" : msg.sender_name} ·{" "}
                    <span className="clinical-code">
                      {formatShortTimestamp(msg.sent_at)}
                    </span>
                  </span>
                  <div
                    className={`max-w-[88%] break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[78%] sm:px-4 ${
                      isOwn
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-foreground"
                    }`}
                  >
                    {msg.body}
                  </div>
                </div>
              )
            })
          )}
          <div ref={streamEndRef} />
        </div>

        {/* Quick Replies & Composer */}
        <div className="space-y-3 border-t border-divider bg-card px-3.5 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Quick replies:
            </span>
            {(perspective === "PATIENT"
              ? [
                  "Confirming I will join my upcoming video consultation.",
                  "I would like to share my latest home blood pressure reading.",
                  "No side effects from my current medication.",
                ]
              : [
                  "Please continue your current daily dose and log morning blood pressure.",
                  "Your e-prescription has been sent to Harmoni Care Pharmacy for pickup.",
                  "Visit the nearest clinic immediately if dizziness or chest tightness occurs.",
                ]
            ).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  updateDraft((prev) =>
                    prev.trim() ? `${prev.trim()} ${preset}` : preset
                  )
                }
                className="min-h-11 cursor-pointer rounded-full border border-border bg-surface-subtle px-3 py-1.5 text-left text-xs font-normal text-foreground transition-colors hover:border-primary hover:bg-accent hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 sm:py-1"
              >
                {preset}
              </button>
            ))}
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-2.5">
            <Input
              id="secure-message-input"
              name="secureMessage"
              aria-label={
                perspective === "PATIENT"
                  ? "Follow-up message for your doctor"
                  : "Post-consultation care guidance for patient"
              }
              value={draft}
              onChange={(e) => updateDraft(e.target.value)}
              placeholder={
                perspective === "PATIENT"
                  ? "Type a follow-up question for your doctor..."
                  : "Send post-consultation care guidance to patient..."
              }
              className="h-11 flex-1 sm:h-10"
            />
            <Button
              type="submit"
              variant="clinical"
              className="min-h-11 sm:min-h-10"
              disabled={!draft.trim()}
            >
              Send
              <PaperPlaneRightIcon className="size-4" />
            </Button>
          </form>

          {perspective === "PATIENT" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground">
              <span>
                For routine follow-up questions only. For chest pain, breathing
                difficulty, or urgent emergencies, call emergency services
                immediately.
              </span>
              <a
                href="tel:999"
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-clinical-danger-border bg-clinical-danger-soft px-3 text-xs font-semibold text-clinical-danger transition-colors hover:bg-[#FAE6E6] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8"
              >
                <PhoneCallIcon className="size-3.5 shrink-0" weight="fill" />
                <span>Call 999</span>
              </a>
            </div>
          ) : (
            <p className="pt-0.5 text-xs text-muted-foreground">
              Encrypted clinician-to-patient follow-up thread · Recorded under
              Harmoni Care PDPA 2010 care logs.
            </p>
          )}
        </div>
      </Card>
    </div>
  )
}
