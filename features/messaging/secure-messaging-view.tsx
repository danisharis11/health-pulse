"use client"

import * as React from "react"
import {
  CheckCircleIcon,
  LockKeyIcon,
  PaperPlaneRightIcon,
  PhoneCallIcon,
  ShieldWarningIcon,
  WarningOctagonIcon,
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
import { evaluateEmergencyRedFlags } from "@/lib/groq/red-flag-guard"

const MSG_DRAFT_STORAGE_KEY = "healthpulse-msg-draft-v1"

export function SecureMessagingView({
  perspective,
}: {
  perspective: "PATIENT" | "DOCTOR"
}) {
  const {
    state,
    clinicSettings,
    activePatientId,
    setActivePatientId,
    activeDoctorId,
    pendingMessageIntent,
    setPendingMessageIntent,
    sendSecureMessage,
    markThreadRead,
  } = useHealthPulse()
  const [draftsByThread, setDraftsByThread] = React.useState<
    Record<string, string>
  >(() => {
    let base: Record<string, string> = {}
    if (typeof window !== "undefined") {
      try {
        const raw = window.sessionStorage.getItem(MSG_DRAFT_STORAGE_KEY)
        if (raw) base = JSON.parse(raw) as Record<string, string>
      } catch {
        // Ignore sessionStorage errors
      }
    }
    if (perspective === "PATIENT" && pendingMessageIntent?.draft) {
      const targetKey = `PATIENT:${activePatientId}:${pendingMessageIntent.doctorId}`
      base = { ...base, [targetKey]: pendingMessageIntent.draft }
    }
    return base
  })
  const [selectedDoctorId, setSelectedDoctorId] = React.useState(() =>
    perspective === "PATIENT" && pendingMessageIntent
      ? pendingMessageIntent.doctorId
      : activeDoctorId
  )
  const [sendingBody, setSendingBody] = React.useState<string | null>(null)
  const [patientQuery, setPatientQuery] = React.useState("")
  const streamEndRef = React.useRef<HTMLDivElement | null>(null)

  const effectiveDoctorId =
    perspective === "PATIENT" ? selectedDoctorId : activeDoctorId
  const threadDraftKey = `${perspective}:${activePatientId}:${effectiveDoctorId}`
  const draft = draftsByThread[threadDraftKey] ?? ""

  const draftRedFlag = React.useMemo(
    () =>
      perspective === "PATIENT" && draft.trim().length > 3
        ? evaluateEmergencyRedFlags(draft, [])
        : { triggered: false, matchedFlags: [] as string[] },
    [perspective, draft]
  )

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

  // Clear one-shot handoff intent after initial mount consumption
  React.useEffect(() => {
    if (perspective === "PATIENT" && pendingMessageIntent) {
      setPendingMessageIntent(null)
    }
  }, [perspective, pendingMessageIntent, setPendingMessageIntent])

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

  const updateDraft = React.useCallback(
    (next: string | ((prev: string) => string)) => {
      setDraftsByThread((prevMap) => {
        const current = prevMap[threadDraftKey] ?? ""
        const resolved = typeof next === "function" ? next(current) : next
        const nextMap = { ...prevMap }
        if (resolved) {
          nextMap[threadDraftKey] = resolved
        } else {
          delete nextMap[threadDraftKey]
        }
        try {
          window.sessionStorage.setItem(
            MSG_DRAFT_STORAGE_KEY,
            JSON.stringify(nextMap)
          )
        } catch {
          // Ignore sessionStorage errors
        }
        return nextMap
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

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = draft.trim()
    if (!body || sendingBody) return
    setSendingBody(body)
    updateDraft("")
    const ok = await sendSecureMessage({
      patientId: activePatientId,
      doctorId: effectiveDoctorId,
      senderRole: perspective,
      body,
    })
    setSendingBody(null)
    if (!ok) {
      updateDraft(body)
    }
  }

  const quickReplies =
    perspective === "PATIENT"
      ? [
          {
            label: "Confirm video call",
            text: "Confirming I will join my upcoming video consultation.",
          },
          {
            label: "Share home BP",
            text: "I would like to share my latest home blood pressure reading.",
          },
          {
            label: "No side effects",
            text: "No side effects from my current medication.",
          },
        ]
      : [
          {
            label: "Continue daily dose",
            text: "Please continue your current daily dose and log morning blood pressure.",
          },
          {
            label: "Prescription ready",
            text: `Your prescription has been sent to ${clinicSettings.network_profile.pharmacyName} for pickup.`,
          },
          {
            label: "Seek clinic if dizzy",
            text: "Visit the nearest clinic immediately if dizziness or chest tightness occurs.",
          },
        ]

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3 lg:h-[calc(100dvh-5.5rem)] lg:min-h-[500px]">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
        <h1 className="text-[19px] leading-tight font-semibold tracking-tight text-foreground">
          Messages
        </h1>

        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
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
                    className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                      active
                        ? "border-surface-elevated-border bg-surface-elevated font-semibold text-foreground shadow-2xs"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span>{formatShortName(doc.full_name)}</span>
                    {unreadCount > 0 && (
                      <span className="rounded-full bg-brand-blue px-1.5 py-0.5 text-xs leading-none font-semibold text-white tabular-nums">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {perspective === "DOCTOR" && (
            <>
              {state.patients.length >= 4 && (
                <Input
                  value={patientQuery}
                  onChange={(e) => setPatientQuery(e.target.value)}
                  aria-label="Filter patient threads"
                  placeholder="Filter patient..."
                  className="h-11 w-40 text-[13px] sm:h-8.5"
                />
              )}
              <div
                role="group"
                aria-label="Select patient thread"
                className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-secondary p-1"
              >
                {state.patients
                  .filter((pt) => {
                    const q = patientQuery.trim().toLowerCase()
                    if (!q) return true
                    return (
                      pt.full_name.toLowerCase().includes(q) ||
                      pt.mrn.toLowerCase().includes(q)
                    )
                  })
                  .map((pt) => {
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
                        className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8 ${
                          active
                            ? "border-surface-elevated-border bg-surface-elevated font-semibold text-foreground shadow-2xs"
                            : "border-transparent text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <span>{formatShortName(pt.full_name)}</span>
                        {unreadCount > 0 && (
                          <span className="rounded-full bg-brand-blue px-1.5 py-0.5 text-xs leading-none font-semibold text-white tabular-nums">
                            {unreadCount}
                          </span>
                        )}
                      </button>
                    )
                  })}
              </div>
            </>
          )}
        </div>
      </div>

      <Card className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden p-0">
        {/* Thread Identity Strip (With Persistent Patient Allergy Visibility for Doctors — F5) */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-divider bg-card px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-foreground">
              {otherInitials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {otherName}
              </p>
              <p className="text-[13px] text-muted-foreground">
                {perspective === "PATIENT" ? (
                  doctor?.specialty
                ) : (
                  <span>
                    <span className="clinical-code text-xs">{patient?.mrn}</span>{" "}
                    ·{" "}
                    <span className="tabular-nums">
                      {patient?.age}y {patient?.gender}
                    </span>
                  </span>
                )}
              </p>
            </div>
          </div>

          {perspective === "DOCTOR" && patient && (
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                patient.allergies.length > 0
                  ? "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger"
                  : "border-clinical-emerald-border bg-clinical-emerald-soft text-clinical-emerald"
              }`}
            >
              {patient.allergies.length > 0 ? (
                <>
                  <ShieldWarningIcon
                    className="size-3.5 shrink-0"
                    weight="fill"
                  />
                  <span>
                    Allergy:{" "}
                    {patient.allergies.map((a) => a.allergen).join(", ")}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircleIcon
                    className="size-3.5 shrink-0"
                    weight="fill"
                  />
                  <span>No known drug allergies</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Message Stream (Compact Mobile Height Ensures Composer + 999 Notice Stay Above Bottom Nav) */}
        <div
          role="log"
          aria-live="polite"
          aria-label="Encrypted clinical message thread"
          className="max-h-[28dvh] min-h-[140px] flex-1 space-y-3 overflow-y-auto bg-background px-3.5 py-3 sm:px-5 lg:max-h-none lg:min-h-0"
        >
          {thread.length === 0 && !sendingBody ? (
            <div className="flex h-full min-h-[140px] items-center justify-center text-center text-sm text-muted-foreground">
              No messages with {otherName} yet. Start the conversation below.
            </div>
          ) : (
            <>
              {thread.map((msg, idx) => {
                const isOwn = msg.sender_role === perspective
                const isLatestOwn =
                  isOwn &&
                  !thread
                    .slice(idx + 1)
                    .some((later) => later.sender_role === perspective)
                return (
                  <div
                    key={msg.message_id}
                    className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}
                  >
                    <span className="mb-1 px-1 text-xs text-muted-foreground tabular-nums">
                      {isOwn ? "You" : msg.sender_name} ·{" "}
                      <span className="whitespace-nowrap">
                        {formatShortTimestamp(msg.sent_at)}
                      </span>
                    </span>
                    <div
                      className={`max-w-[88%] break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed sm:max-w-[78%] sm:px-4 ${
                        isOwn
                          ? "bg-brand-blue text-white"
                          : "bg-secondary text-foreground"
                      }`}
                    >
                      {msg.body}
                    </div>
                    {isLatestOwn && (
                      <span className="mt-0.5 px-1 text-xs text-muted-foreground">
                        {msg.is_read ? "Read" : "Sent"}
                      </span>
                    )}
                  </div>
                )
              })}
              {sendingBody && (
                <div className="flex flex-col items-end opacity-75">
                  <span className="mb-1 px-1 text-xs text-muted-foreground">
                    You · Sending...
                  </span>
                  <div className="max-w-[88%] break-words rounded-2xl bg-brand-blue px-3.5 py-2 text-sm leading-relaxed text-white sm:max-w-[78%] sm:px-4">
                    {sendingBody}
                  </div>
                </div>
              )}
            </>
          )}
          <div ref={streamEndRef} />
        </div>

        {/* Quick Replies, 999 Emergency Draft Intercept & Pinned Composer */}
        <div className="shrink-0 space-y-2 border-t border-divider bg-card px-3.5 py-2.5 sm:px-4 sm:py-3">
          {draftRedFlag.triggered && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3 py-2 text-xs text-clinical-danger"
            >
              <span className="flex items-center gap-1.5 font-semibold">
                <WarningOctagonIcon className="size-4 shrink-0" weight="fill" />
                Emergency warning signs ({draftRedFlag.matchedFlags.join(", ")}). Do
                not wait for a message reply.
              </span>
              <a
                href={`tel:${clinicSettings.emergency_contact.emergencyNumber}`}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md bg-destructive px-2.5 text-xs font-semibold text-white hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
              >
                <PhoneCallIcon className="size-3.5" weight="fill" />
                Call {clinicSettings.emergency_contact.emergencyNumber} now
              </a>
            </div>
          )}

          <div className="relative">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-6 sm:pr-0">
              <span className="shrink-0 text-[13px] font-medium text-muted-foreground">
                Quick replies:
              </span>
              {quickReplies.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    updateDraft((prev) =>
                      prev.trim() ? `${prev.trim()} ${preset.text}` : preset.text
                    )
                  }
                  className="min-h-11 shrink-0 cursor-pointer rounded-full border border-border bg-surface-subtle px-3 py-1 text-left text-[13px] font-medium whitespace-nowrap text-foreground transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-card to-transparent sm:hidden"
            />
          </div>

          <form
            onSubmit={(e) => void handleSend(e)}
            className="flex items-center gap-2.5"
          >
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
                  ? `Message ${formatShortName(otherName)}...`
                  : "Send post-consultation care guidance..."
              }
              className="h-11 flex-1 sm:h-10"
            />
            <Button
              type="submit"
              variant="clinical"
              className="min-h-11 sm:min-h-10"
              disabled={!draft.trim() || Boolean(sendingBody)}
            >
              {sendingBody ? "Sending..." : "Send"}
              <PaperPlaneRightIcon className="size-4" />
            </Button>
          </form>

          {perspective === "PATIENT" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground sm:text-[13px]">
              <span className="inline-flex items-center gap-1.5">
                <LockKeyIcon
                  className="size-3.5 shrink-0 text-clinical-emerald"
                  aria-hidden="true"
                />
                <span>
                  Encrypted PDPA thread · Routine follow-up only. For
                  emergencies, call{" "}
                  {clinicSettings.emergency_contact.emergencyNumber}.
                </span>
              </span>
              <a
                href={`tel:${clinicSettings.emergency_contact.emergencyNumber}`}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-clinical-danger-border bg-clinical-danger-soft px-3 text-xs font-semibold text-clinical-danger transition-colors hover:bg-clinical-danger-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none sm:hidden"
              >
                <PhoneCallIcon className="size-3.5 shrink-0" weight="fill" />
                <span>
                  Call {clinicSettings.emergency_contact.emergencyNumber}
                </span>
              </a>
            </div>
          ) : (
            <p className="inline-flex items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
              <LockKeyIcon
                className="size-3.5 shrink-0 text-clinical-emerald"
                aria-hidden="true"
              />
              <span>
                TLS &amp; PDPA 2010 encrypted clinician thread ·{" "}
                {clinicSettings.network_profile.shortName} care logs.
              </span>
            </p>
          )}
        </div>
      </Card>
    </div>
  )
}
