"use client"

import * as React from "react"
import {
  ArrowCounterClockwiseIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  LifebuoyIcon,
  PaperPlaneRightIcon,
  PhoneCallIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { useHealthPulse } from "@/hooks/use-healthpulse"
import {
  getRoleStarterPrompts,
  ROLE_ASSISTANT_META,
} from "@/lib/groq/assistant-policy"
import type { AssistantHighlight } from "@/lib/groq/assistant-service"

interface ChatEntry {
  id: string
  role: "user" | "assistant"
  content: string
  highlights?: AssistantHighlight[]
  status?: "OK" | "FILTERED" | "EMERGENCY"
  piiScrubbedCount?: number
  suggestedFollowUps?: string[]
}

/**
 * XSS-safe inline rich-text formatter supporting **bold** and `inline code`.
 */
function renderInlineFormatting(text: string, keyPrefix: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong
          key={`${keyPrefix}-b-${idx}`}
          className="font-semibold text-foreground"
        >
          {part.slice(2, -2)}
        </strong>
      )
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="clinical-code rounded bg-secondary px-1 py-0.5 text-xs font-medium text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>
  })
}

/**
 * Structured block renderer: turns headings, bullet lists, numbered lists, and
 * paragraphs into clean editorial typography (zero raw `- ` markdown clutter).
 */
function FormattedAssistantBody({ content }: { content: string }) {
  // Normalize any accidental inline bullets (". - Item") onto clean separate lines
  const normalized = content
    .replace(/([.!?])\s+-\s+(?=[A-Z0-9*`])/g, "$1\n- ")
    .replace(/(:)\s+-\s+/g, "$1\n- ")

  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l, i, arr) => !(l.trim() === "" && arr[i - 1]?.trim() === ""))

  const blocks: React.ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const trimmed = lines[i].trim()
    if (!trimmed) {
      i += 1
      continue
    }

    // Markdown heading (### Title or ## Title)
    const headingMatch = /^#{1,3}\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      blocks.push(
        <p
          key={`h-${i}`}
          className="pt-1 text-[13px] font-semibold text-foreground"
        >
          {renderInlineFormatting(headingMatch[1], `h-${i}`)}
        </p>
      )
      i += 1
      continue
    }

    // Bullet list (- item / • item / * item)
    if (/^[-•*]\s+/.test(trimmed)) {
      const items: string[] = []
      const startIdx = i
      while (i < lines.length && /^[-•*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-•*]\s+/, ""))
        i += 1
      }
      blocks.push(
        <ul key={`ul-${startIdx}`} className="space-y-1.5">
          {items.map((item, j) => (
            <li
              key={`li-${startIdx}-${j}`}
              className="flex items-start gap-2 text-[13.5px] leading-relaxed text-foreground/95"
            >
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-primary"
              />
              <span className="min-w-0 flex-1">
                {renderInlineFormatting(item, `ul-${startIdx}-${j}`)}
              </span>
            </li>
          ))}
        </ul>
      )
      continue
    }

    // Numbered list (1. item)
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = []
      const startIdx = i
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ""))
        i += 1
      }
      blocks.push(
        <ol key={`ol-${startIdx}`} className="space-y-1.5">
          {items.map((item, j) => (
            <li
              key={`oli-${startIdx}-${j}`}
              className="flex items-start gap-2 text-[13.5px] leading-relaxed text-foreground/95"
            >
              <span className="mt-0.5 shrink-0 text-xs font-semibold text-primary tabular-nums">
                {j + 1}.
              </span>
              <span className="min-w-0 flex-1">
                {renderInlineFormatting(item, `ol-${startIdx}-${j}`)}
              </span>
            </li>
          ))}
        </ol>
      )
      continue
    }

    // Standard paragraph
    blocks.push(
      <p
        key={`p-${i}`}
        className="text-[13.5px] leading-relaxed text-foreground/95"
      >
        {renderInlineFormatting(trimmed, `p-${i}`)}
      </p>
    )
    i += 1
  }

  return <div className="space-y-2 break-words">{blocks}</div>
}

export function RoleAssistantDrawer({
  open,
  onOpenChange,
  onOpenPdpa,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenPdpa?: () => void
}) {
  const {
    state,
    clinicSettings,
    activeRole,
    activePatientId,
    activePrescriptionId,
    setActiveSection,
    handleSessionExpired,
  } = useHealthPulse()

  const meta = ROLE_ASSISTANT_META[activeRole]
  const starterPrompts = React.useMemo(
    () => getRoleStarterPrompts(activeRole, clinicSettings),
    [activeRole, clinicSettings]
  )
  const [messages, setMessages] = React.useState<ChatEntry[]>([])
  const [input, setInput] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [copiedId, setCopiedId] = React.useState<string | null>(null)
  const endRef = React.useRef<HTMLDivElement | null>(null)
  const msgSeqRef = React.useRef(0)

  const activePatient = state.patients.find(
    (p) => p.patient_id === activePatientId
  )
  const activePrescription =
    state.prescriptions.find((p) => p.prescription_id === activePrescriptionId) ??
    state.prescriptions.find((p) => p.status === "PENDING") ??
    state.prescriptions[0] ??
    null
  const patientConsentMissing =
    activeRole === "PATIENT" &&
    Boolean(activePatient) &&
    !activePatient?.consent_triage_ai

  React.useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    endRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "end",
    })
  }, [messages.length, loading])

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim()
    if (!text || loading) return

    msgSeqRef.current += 1
    const userEntry: ChatEntry = {
      id: `u-${msgSeqRef.current}`,
      role: "user",
      content: text,
    }
    const priorHistory = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 500),
    }))

    setMessages((prev) => [...prev, userEntry])
    setInput("")
    setErrorMsg(null)
    setLoading(true)

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: priorHistory,
          contextIds: {
            patientId:
              activeRole === "DOCTOR"
                ? activePatientId || undefined
                : undefined,
            prescriptionId:
              activeRole === "PHARMACIST"
                ? activePrescription?.prescription_id
                : undefined,
          },
        }),
      })

      if (res.status === 401) {
        handleSessionExpired()
        onOpenChange(false)
        return
      }

      const json = (await res.json()) as {
        ok?: boolean
        status?: "OK" | "FILTERED" | "EMERGENCY"
        reply?: string
        highlights?: AssistantHighlight[]
        piiScrubbedCount?: number
        suggestedFollowUps?: string[]
        error?: string
      }

      if (!res.ok || !json.ok || !json.reply) {
        setErrorMsg(
          json.error || "Unable to reach the assistant right now. Try again."
        )
        return
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: json.reply!,
          highlights: json.highlights ?? [],
          status: json.status ?? "OK",
          piiScrubbedCount: json.piiScrubbedCount ?? 0,
          suggestedFollowUps: json.suggestedFollowUps ?? [],
        },
      ])
    } catch {
      setErrorMsg(
        "Connection interrupted. Please try sending your question again."
      )
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void sendMessage(input)
  }

  const handleCopyReply = (entry: ChatEntry) => {
    const plain = entry.content.replace(/\*\*/g, "").replace(/`/g, "")
    void navigator.clipboard?.writeText(plain)
    setCopiedId(entry.id)
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === entry.id ? null : cur))
    }, 1500)
  }

  const emergency = clinicSettings.emergency_contact

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={true}
        className="flex h-dvh w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-[440px]"
      >
        {/* Sleek Single-Focus Header */}
        <SheetHeader className="border-b border-border bg-card px-4 py-3.5 pr-12 text-left sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle className="flex min-w-0 items-center gap-2 text-[15.5px] font-semibold tracking-[-0.015em] text-foreground">
              <LifebuoyIcon
                className="size-4.5 shrink-0 text-primary"
                weight="bold"
              />
              <span className="truncate">{meta.name}</span>
            </SheetTitle>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([])
                  setErrorMsg(null)
                }}
                aria-label="Clear assistant conversation"
                className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 sm:px-2"
              >
                <ArrowCounterClockwiseIcon className="size-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
          <SheetDescription className="flex items-center gap-1.5 pt-0.5 text-xs font-medium text-clinical-emerald">
            <ShieldCheckIcon className="size-3.5 shrink-0" weight="fill" />
            <span>{meta.privacyBadge}</span>
          </SheetDescription>
          {activeRole === "DOCTOR" && activePatient && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-surface-subtle px-2.5 py-1 text-xs text-muted-foreground">
              <span>Active patient:</span>
              <strong className="font-semibold text-foreground">
                {activePatient.full_name}
              </strong>
              <span className="clinical-code">{activePatient.mrn}</span>
              {activePatient.allergies.length > 0 && (
                <span className="rounded bg-clinical-danger-soft px-1.5 py-0.5 font-medium text-clinical-danger">
                  Allergy: {activePatient.allergies[0].allergen.split("/")[0].trim()}
                </span>
              )}
            </div>
          )}
          {activeRole === "PHARMACIST" && activePrescription && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-surface-subtle px-2.5 py-1 text-xs text-muted-foreground">
              <span>Active prescription:</span>
              <strong className="clinical-code font-semibold text-foreground">
                {activePrescription.rx_code}
              </strong>
              <span>· {activePrescription.patient_name}</span>
              {activePrescription.allergy_override_reason && (
                <span className="rounded bg-clinical-danger-soft px-1.5 py-0.5 font-medium text-clinical-danger">
                  Allergy override
                </span>
              )}
            </div>
          )}
        </SheetHeader>

        {/* Conversation Stream */}
        <div
          role="log"
          aria-live="polite"
          aria-label={`${meta.name} conversation`}
          className="flex-1 space-y-3.5 overflow-y-auto bg-background px-4 py-4"
        >
          {patientConsentMissing ? (
            <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
              <div className="flex items-start gap-2.5">
                <ShieldCheckIcon className="mt-0.5 size-4.5 shrink-0 text-primary" />
                <div className="space-y-1">
                  <p className="font-semibold text-foreground">
                    Optional screening consent is off
                  </p>
                  <p className="text-[13px] leading-relaxed text-muted-foreground">
                    Under Malaysia PDPA 2010, Care Guide is opt-in only. Turn on
                    symptom guidance screening in Privacy &amp; consent anytime,
                    or continue booking doctors directly.
                  </p>
                </div>
              </div>
              {onOpenPdpa && (
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-10 sm:min-h-9"
                  onClick={() => {
                    onOpenChange(false)
                    onOpenPdpa()
                  }}
                >
                  Open Privacy &amp; consent
                </Button>
              )}
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-4 py-1">
              <div className="space-y-2 rounded-xl border border-border bg-card p-4">
                <p className="text-[13.5px] font-semibold text-foreground">
                  Ask naturally in Bahasa Melayu or English
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {activeRole === "PATIENT"
                    ? `This is an automated guide using your ${clinicSettings.network_profile.shortName} records with automatic privacy protection — not a live doctor.`
                    : `Answers use your live ${clinicSettings.network_profile.shortName} workspace context with automatic privacy protection.`}
                </p>
                {activeRole === "PATIENT" && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false)
                      setActiveSection("patient-messages")
                    }}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded text-[13px] font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7"
                  >
                    <span>Need a real doctor? Open Messages</span>
                    <ArrowUpRightIcon className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <p className="px-0.5 text-xs font-medium text-muted-foreground">
                  Quick prompts
                </p>
                <div className="space-y-1.5">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={loading}
                      onClick={() => void sendMessage(prompt)}
                      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg border border-border bg-card px-3.5 py-2.5 text-left text-[13px] leading-snug text-foreground transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-10"
                    >
                      <span>{prompt}</span>
                      <ArrowUpRightIcon
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((entry, idx) => {
              const isUser = entry.role === "user"
              const isLast = idx === messages.length - 1
              return (
                <div
                  key={entry.id}
                  className={`flex flex-col gap-2 ${isUser ? "items-end" : "items-start"}`}
                >
                  {isUser ? (
                    <div className="max-w-[88%] break-words rounded-2xl rounded-br-md bg-brand-blue px-3.5 py-2 text-[13.5px] leading-relaxed text-white sm:max-w-[85%]">
                      {entry.content}
                    </div>
                  ) : (
                    <div
                      className={`w-full space-y-2.5 rounded-xl border p-3.5 ${
                        entry.status === "EMERGENCY"
                          ? "border-clinical-danger-border bg-clinical-danger-soft text-foreground"
                          : entry.status === "FILTERED"
                            ? "border-clinical-amber-border bg-clinical-amber-soft text-foreground"
                            : "border-border bg-card text-foreground"
                      }`}
                    >
                      {entry.status === "EMERGENCY" && (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-clinical-danger">
                          <WarningOctagonIcon
                            className="size-4 shrink-0"
                            weight="fill"
                          />
                          <span>
                            Emergency care notice — Call{" "}
                            {clinicSettings.emergency_contact.emergencyNumber}
                          </span>
                        </div>
                      )}
                      {entry.status === "FILTERED" && (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-clinical-amber">
                          <ShieldWarningIcon
                            className="size-4 shrink-0"
                            weight="fill"
                          />
                          <span>Outside workspace scope</span>
                        </div>
                      )}

                      {/* Compact Key Metric Highlights Strip */}
                      {entry.highlights && entry.highlights.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {entry.highlights.map((chip) => (
                            <div
                              key={`${chip.label}-${chip.value}`}
                              className="inline-flex items-baseline gap-1.5 rounded-md border border-border bg-surface-subtle px-2.5 py-1 text-xs"
                            >
                              <span className="text-muted-foreground">
                                {chip.label}
                              </span>
                              <span className="clinical-code font-semibold text-foreground">
                                {chip.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Clean Structured Rich Text Body */}
                      <FormattedAssistantBody content={entry.content} />

                      {entry.status === "EMERGENCY" && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <a
                            href={`tel:${emergency.emergencyNumber}`}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-destructive px-3 text-xs font-semibold text-white transition-colors hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9.5"
                          >
                            <PhoneCallIcon
                              className="size-3.5"
                              weight="fill"
                            />
                            Call {emergency.emergencyNumber} now
                          </a>
                          <a
                            href={`tel:${emergency.phone.replace(/[^0-9+]/g, "")}`}
                            className="inline-flex min-h-11 items-center rounded-lg border border-clinical-danger-border bg-card px-3 text-xs font-medium text-clinical-danger tabular-nums hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9.5"
                          >
                            {emergency.hospitalShort}: {emergency.phone}
                          </a>
                        </div>
                      )}

                      {/* Subtle Utility Row (PII redaction indicator + Copy button) */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-xs text-clinical-emerald">
                          {(entry.piiScrubbedCount ?? 0) > 0
                            ? `${entry.piiScrubbedCount} personal detail${entry.piiScrubbedCount === 1 ? "" : "s"} redacted`
                            : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyReply(entry)}
                          aria-label="Copy response"
                          className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded px-2 text-xs text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-7 sm:px-1.5"
                        >
                          {copiedId === entry.id ? (
                            <>
                              <CheckIcon className="size-3.5 text-clinical-emerald" />
                              <span className="text-clinical-emerald">
                                Copied
                              </span>
                            </>
                          ) : (
                            <>
                              <CopyIcon className="size-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      {isLast &&
                        entry.suggestedFollowUps &&
                        entry.suggestedFollowUps.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 border-t border-divider pt-2.5">
                            {entry.suggestedFollowUps.map((q) => (
                              <button
                                key={q}
                                type="button"
                                disabled={loading}
                                onClick={() => void sendMessage(q)}
                                className="min-h-10 cursor-pointer rounded-full border border-border bg-background px-3 py-1.5 text-left text-xs leading-snug text-foreground transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8 sm:px-2.5 sm:py-1"
                              >
                                {q}
                              </button>
                            ))}
                          </div>
                        )}
                    </div>
                  )}
                </div>
              )
            })
          )}

          {loading && (
            <div
              role="status"
              aria-label="Generating response"
              className="space-y-2 rounded-xl border border-border bg-card p-3.5"
            >
              <div className="flex gap-1.5">
                <Skeleton className="h-6 w-20 rounded-md" />
                <Skeleton className="h-6 w-20 rounded-md" />
              </div>
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-4/5" />
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-clinical-danger-border bg-clinical-danger-soft px-3.5 py-2.5 text-xs text-clinical-danger"
            >
              {errorMsg}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Clean Composer Footer (Safe-Area Aware on Mobile) */}
        <div className="space-y-1.5 border-t border-border bg-card px-3.5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <Input
              id="assistant-prompt-input"
              name="assistantPrompt"
              aria-label={`Ask ${meta.name}`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading || patientConsentMissing}
              placeholder={meta.placeholder}
              maxLength={800}
              className="h-11 flex-1 text-sm sm:h-10"
            />
            <Button
              type="submit"
              variant="clinical"
              className="min-h-11 shrink-0 px-3.5 sm:min-h-10"
              disabled={loading || patientConsentMissing || !input.trim()}
              aria-label="Send message"
            >
              <PaperPlaneRightIcon className="size-4" />
            </Button>
          </form>
          <p className="text-xs leading-snug text-muted-foreground">
            {meta.safetyNotice}
          </p>
        </div>
      </SheetContent>
    </Sheet>
  )
}
