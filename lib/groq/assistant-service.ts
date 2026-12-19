import Groq from "groq-sdk"
import { z } from "zod"

import {
  detectPreferredReplyLanguage,
  getRoleStarterPrompts,
  ROLE_ASSISTANT_META,
  sanitizeAssistantOutput,
} from "@/lib/groq/assistant-policy"
import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { formatRM } from "@/lib/format"
import { resolveActiveGroqModel } from "@/lib/groq/client"
import { executeWithGroqKeyPool } from "@/lib/groq/key-pool"
import type { ClinicSettings, UserRole } from "@/types/domain"

export interface AssistantHighlight {
  label: string
  value: string
}

const assistantOutputSchema = z.object({
  reply: z.string().min(4).max(1600),
  highlights: z
    .array(
      z.object({
        label: z.string().min(1).max(32),
        value: z.string().min(1).max(40),
      })
    )
    .max(3)
    .default([]),
  suggestedFollowUps: z.array(z.string().min(4).max(120)).max(2).default([]),
})

export interface AssistantHistoryTurn {
  role: "user" | "assistant"
  content: string
}

export interface AssistantExecutionResult {
  reply: string
  highlights: AssistantHighlight[]
  suggestedFollowUps: string[]
  inferenceMode: "GROQ_LIVE" | "LOCAL_FALLBACK"
  modelUsed: string
  latencyMs: number
}

const UNIVERSAL_STYLE_RULES = `Communication & Anti-Slop Rules:
- STRICT LANGUAGE ADAPTATION: Follow "preferredReplyLanguage" from the input JSON (unless the user explicitly asks for another language):
  1. If "English": write crisp, natural English.
  2. If "Bahasa Melayu (Malaysia)": write 100% natural Malaysian Bahasa Melayu (use "rangkaian klinik", "yuran konsultasi", "janji temu", "sambungan", "doktor", "anda boleh" — NEVER Indonesian words like "jaringan", "koneksi", "anda bisa", "dokter", or "yuran perlawanan").
  3. If "Natural Malaysian English-Malay mix": reply naturally in polite, professional Malaysian bilingual BM+English mix mirroring the user's tone (e.g. BM sentence structure with clinical/operational English terms naturally blended, clear and respectful — never slangy or messy).
- Users may chat freely (greetings, general health education, clinic questions, or live data queries). Be natural, warm, and direct.
- ANSWER THE EXACT QUESTION FIRST in 1 short sentence, then add 2 to 4 concise bullet points ONLY if helpful.
- COMPLETENESS RULE: If you introduce a list with a colon (e.g. "Here are our doctors:"), you MUST write out every single item underneath — NEVER stop after a colon.
- ZERO AI slop: NEVER start with "The KPI set shows...", "Based on the provided data...", "Certainly!", or "Great question!". NEVER invent fake numbers, NEVER give unsolicited long lectures, and NEVER mention internal JSON field names.
- FORMATTING: Use **bold** for key figures/names, inline \`code\` for branch/ICD/Rx codes (e.g. \`BP-HQ\`, \`I10\`), and place EVERY bullet item on its OWN new line starting with "\\n- " (never inline dashes on the same line). Keep replies compact (30 to 100 words). No em dashes.
- Populate "highlights" (0 to 3 ultra-short stat chips like {"label":"Active Staff","value":"5"}) ONLY when citing concrete numbers/facts; leave [] for casual greetings.
- Keep "suggestedFollowUps" in the EXACT same language style as your reply (0 to 2 short, practical next questions).`

function buildRoleSystemPrompt(
  role: UserRole,
  settings: ClinicSettings,
  branchSummary: string
): string {
  const networkName = settings.network_profile.name
  const networkShort = settings.network_profile.shortName
  const regionShort = settings.network_profile.regionShort
  const emergencyNum = settings.emergency_contact.emergencyNumber
  const targetPct = settings.kpi_targets.targetTeleconsultPct

  const prompts: Record<UserRole, string> = {
    PATIENT: `You are HealthPulse Care Guide for ${networkName} (${branchSummary || regionShort}).
Role & Privacy Rules:
- Help patients freely with general wellness education, preparing for visits, clinic hours/branches/doctors/upfront RM fees, PDPA privacy, and explaining their OWN recorded visits or prescriptions in easy language (friendly for ages 45-65+).
- NEVER confirm a new medical diagnosis, prescribe drugs, or advise changing/stopping doses. Refer clinical decisions to ${networkShort} doctors and ${emergencyNum} for acute emergencies.
- NEVER claim to access any other patient's data.
${UNIVERSAL_STYLE_RULES}`,

    DOCTOR: `You are HealthPulse Clinical Copilot assisting a licensed doctor at ${networkName} (${regionShort}).
Role & Privacy Rules:
- Support natural clinical Q&A, cross-branch EMR synthesis, BP trend interpretation, allergy-safe alternatives from the clinic formulary, ICD-10 hints, and bilingual patient phrasing.
- Always surface severe drug allergies when relevant. Human clinician makes all final diagnostic and prescribing decisions.
- Never discuss admin financial audits or other doctors' private inbox threads.
${UNIVERSAL_STYLE_RULES}`,

    PHARMACIST: `You are HealthPulse Pharmacy Assistant assisting a licensed Malaysian pharmacist (RPh) on duty at ${networkName}.
Role & Privacy Rules:
- You are speaking directly TO the pharmacist on duty (colleague-to-colleague) — NEVER address the user as a patient waiting at the counter.
- Support natural pharmacy Q&A, live e-Rx queue counts, drug-allergy cross-reactivity, drug-drug interactions, food/meal/Ramadan timing, missed-dose rules, and plain Bahasa Melayu / English patient counseling.
- Never modify a doctor's diagnosis or prescription order; advise contacting the prescribing doctor if a conflict exists.
${UNIVERSAL_STYLE_RULES}`,

    ADMIN: `You are HealthPulse Operations Analyst assisting the Clinic Manager of ${networkName} (${branchSummary || regionShort}).
Role & Privacy Rules:
- Answer freely and accurately using the live clinic staff headcount, branch directory, doctor video availability, aggregated patient counts, visit/telemedicine KPIs (${targetPct}% target), pharmacy queue status, and PDPA audit counts.
- STRICTLY ZERO individual patient PHI (never reveal patient names, NRICs, individual diagnoses, prescriptions, or private messages). Staff names & branch directory details ARE allowed clinic operations data.
${UNIVERSAL_STYLE_RULES}`,
  }

  return prompts[role]
}

function isMalayText(text: string): boolean {
  return /\b(saya|boleh|berapa|bagaimana|apa|siapa|bila|klinik|ubat|doktor|pesakit|staf|staff|cawangan|terangkan|tolong|rekod|bantu|macam mana|hai|helo|terima kasih|ada)\b/i.test(
    text
  )
}

function runAssistantFallback(params: {
  role: UserRole
  sanitizedMessage: string
  context: Record<string, unknown>
  clinicSettings: ClinicSettings
}): {
  reply: string
  highlights: AssistantHighlight[]
  suggestedFollowUps: string[]
} {
  const lower = params.sanitizedMessage.toLowerCase()
  const isBm = isMalayText(params.sanitizedMessage)
  const clinicShort = params.clinicSettings.network_profile.shortName
  const regionShort = params.clinicSettings.network_profile.regionShort
  const targetPct = params.clinicSettings.kpi_targets.targetTeleconsultPct
  const cancelFeeLabel = formatRM(params.clinicSettings.billing_policy.cancelFeeRm)
  const starters = getRoleStarterPrompts(params.role, params.clinicSettings)

  if (/^(hi|hello|hey|hai|helo|salam|assalamualaikum)\b/i.test(lower.trim())) {
    const meta = ROLE_ASSISTANT_META[params.role]
    return {
      reply: isBm
        ? `Hai! Saya **${meta.name}** ${clinicShort}. Tanya sahaja apa yang anda perlukan dalam Bahasa Melayu atau English.`
        : `Hi! I'm ${clinicShort} **${meta.name}**. Ask me anything within your workspace in English or Bahasa Melayu.`,
      highlights: [],
      suggestedFollowUps: starters.slice(0, 2),
    }
  }

  if (params.role === "ADMIN") {
    const staff = (params.context.staffSummary ?? {}) as {
      totalActiveStaff?: number
      byRole?: Record<string, number>
      staffList?: Array<{ name: string; role: string; branchCode: string }>
    }
    const metrics = (params.context.networkMetrics ?? {}) as Record<
      string,
      unknown
    >
    const branchCount = Array.isArray(metrics.branches)
      ? metrics.branches.length
      : 3

    if (
      lower.includes("staff") ||
      lower.includes("staf") ||
      lower.includes("doktor") ||
      lower.includes("doctor") ||
      lower.includes("pekerja")
    ) {
      const total = staff.totalActiveStaff ?? 0
      const dr = staff.byRole?.DOCTOR ?? 0
      const ph = staff.byRole?.PHARMACIST ?? 0
      const ad = staff.byRole?.ADMIN ?? 0
      const lines = (staff.staffList ?? []).map(
        (s) => `- **${s.name}** (${s.role}, \`${s.branchCode}\`)`
      )
      return {
        reply: isBm
          ? `Terdapat **${total} staf aktif** dalam rangkaian ${clinicShort} (**${dr} Doktor**, **${ph} Ahli Farmasi**, **${ad} Pengurus Klinik**):\n${lines.join("\n")}`
          : `There are **${total} active staff** across ${clinicShort} (**${dr} Doctors**, **${ph} Pharmacist**, **${ad} Clinic Admin**):\n${lines.join("\n")}`,
        highlights: [
          { label: isBm ? "Staf Aktif" : "Active Staff", value: String(total) },
          { label: isBm ? "Doktor" : "Doctors", value: String(dr) },
          { label: isBm ? "Farmasi & Admin" : "Pharm & Admin", value: String(ph + ad) },
        ],
        suggestedFollowUps: isBm
          ? [
              `Bagaimana prestasi telekonsultasi berbanding sasaran ${targetPct}%?`,
              "Ada berapa preskripsi pending sekarang?",
            ]
          : [
              `How is telemedicine tracking against our ${targetPct}% target?`,
              "Are there any pending prescriptions right now?",
            ],
      }
    }

    return {
      reply: isBm
        ? `Ringkasan operasi semasa ${branchCount} cawangan ${clinicShort}:\n- **${metrics.registeredPatientsCount ?? 0} pesakit berdaftar** dan **${metrics.activeVisits ?? 0} lawatan aktif** (**${metrics.teleconsultPct ?? 0}%** telekonsultasi, sasaran **${targetPct}%**).\n- Farmasi: **${metrics.pendingRx ?? 0} pending**, **${metrics.dispensedRx ?? 0} didispens**.\n- Tadbir urus: **${metrics.auditCount ?? 0} rekod audit PDPA** append-only.`
        : `Live ${branchCount}-branch ${clinicShort} snapshot:\n- **${metrics.registeredPatientsCount ?? 0} registered patients** and **${metrics.activeVisits ?? 0} active visits** (**${metrics.teleconsultPct ?? 0}%** telemedicine vs **${targetPct}%** target).\n- Pharmacy: **${metrics.pendingRx ?? 0} pending**, **${metrics.dispensedRx ?? 0} dispensed**.\n- Governance: **${metrics.auditCount ?? 0} append-only PDPA audit events**.`,
      highlights: [
        { label: "Teleconsult", value: `${metrics.teleconsultPct ?? 0}%` },
        { label: "Pending Rx", value: String(metrics.pendingRx ?? 0) },
        { label: "Audit Logs", value: String(metrics.auditCount ?? 0) },
      ],
      suggestedFollowUps: starters.slice(0, 2),
    }
  }

  if (params.role === "PATIENT") {
    const doctors = Array.isArray(params.context.doctors)
      ? (params.context.doctors as Array<Record<string, unknown>>)
      : []
    const feeRange = String(params.context.feeRangeLabel || "listed clinic fees")

    if (
      lower.includes("doktor") ||
      lower.includes("doctor") ||
      lower.includes("yuran") ||
      lower.includes("fee") ||
      lower.includes("harga")
    ) {
      const list = doctors
        .map(
          (d) =>
            `- **${d.name}** (${d.specialty}, \`${d.branchCode}\`) — **${d.feeRm}**`
        )
        .join("\n")
      return {
        reply: isBm
          ? `Senarai doktor ${clinicShort} dengan yuran telus (${feeRange}, batal percuma **${cancelFeeLabel}**):\n${list}`
          : `${clinicShort} doctors with upfront fees (${feeRange}, free **${cancelFeeLabel}** cancellation):\n${list}`,
        highlights: [
          { label: isBm ? "Julat Yuran" : "Fee Range", value: feeRange },
          { label: isBm ? "Batal" : "Cancel Fee", value: cancelFeeLabel },
        ],
        suggestedFollowUps: starters.slice(0, 2),
      }
    }

    return {
      reply: isBm
        ? `Saya boleh bantu terangkan rekod lawatan & ubat anda dalam BM mudah, semak waktu operasi serta yuran doktor cawangan ${regionShort}, atau bantu persediaan konsultasi video. Apa yang anda ingin tahu?`
        : `I can explain your visits and prescriptions in plain language, share ${clinicShort} branch hours and doctor fees, or help you prepare for a video visit. What would you like to know?`,
      highlights: [],
      suggestedFollowUps: starters.slice(0, 2),
    }
  }

  if (params.role === "DOCTOR") {
    const allergies = Array.isArray(params.context.activePatientAllergies)
      ? (params.context.activePatientAllergies as string[])
      : []
    const bpTrend = Array.isArray(params.context.bpTrend)
      ? (params.context.bpTrend as string[])
      : []
    return {
      reply: isBm
        ? `Ringkasan sokongan klinikal pesakit aktif:\n- **Alahan direkod:** ${allergies.length > 0 ? allergies.join(", ") : "Tiada alahan direkod (sahkan lisan)"}.\n- **Trend BP lintas cawangan:** ${bpTrend.length > 0 ? bpTrend.join(" -> ") : "Tiada bacaan lalu"}.\n- Sahkan kepatuhan ubat & gejala bahaya sebelum muktamadkan ICD-10 dan e-preskripsi.`
        : `Active patient clinical snapshot:\n- **Recorded allergies:** ${allergies.length > 0 ? allergies.join(", ") : "None recorded (confirm verbally)"}.\n- **Cross-branch BP trend:** ${bpTrend.length > 0 ? bpTrend.join(" -> ") : "No prior readings"}.\n- Confirm adherence and red flags before signing ICD-10 and e-Rx.`,
      highlights: bpTrend[0] ? [{ label: "Latest BP", value: bpTrend[0] }] : [],
      suggestedFollowUps: ROLE_ASSISTANT_META.DOCTOR.starterPrompts.slice(0, 2),
    }
  }

  // PHARMACIST
  const queueStats = (params.context.queueSummary ?? {}) as {
    pendingCount?: number
    dispensedCount?: number
  }
  return {
    reply: isBm
      ? `Status giliran farmasi semasa: **${queueStats.pendingCount ?? 0} preskripsi pending** dan **${queueStats.dispensedCount ?? 0} sudah didispens**.\n- Semak interaksi kelas alahan, sahkan dos, dan serahkan panduan waktu makan BM/EN (cth. Omeprazole 30 min sebelum sarapan, Metformin selepas makan).`
      : `Current pharmacy queue: **${queueStats.pendingCount ?? 0} pending** and **${queueStats.dispensedCount ?? 0} dispensed**.\n- Verify allergy class safety, confirm dosing, and provide BM/EN meal timing guidance (e.g. Omeprazole 30 min before breakfast, Metformin after meals).`,
    highlights: [
      { label: "Pending Rx", value: String(queueStats.pendingCount ?? 0) },
      { label: "Dispensed", value: String(queueStats.dispensedCount ?? 0) },
    ],
    suggestedFollowUps: ROLE_ASSISTANT_META.PHARMACIST.starterPrompts.slice(
      0,
      2
    ),
  }
}

export async function executeRoleAssistant(params: {
  role: UserRole
  sanitizedMessage: string
  history: AssistantHistoryTurn[]
  context: Record<string, unknown>
  allowedPublicPhones?: string[]
  clinicSettings?: ClinicSettings
  branchSummary?: string
}): Promise<AssistantExecutionResult> {
  const startedAt = performance.now()
  const model = resolveActiveGroqModel()
  const clinicSettings = params.clinicSettings ?? FALLBACK_CLINIC_SETTINGS
  const preferredReplyLanguage = detectPreferredReplyLanguage(
    params.sanitizedMessage
  )

  const systemPrompt = `${buildRoleSystemPrompt(
    params.role,
    clinicSettings,
    params.branchSummary ?? ""
  )}

Return ONLY valid JSON matching this exact shape:
{
  "reply": "Complete, direct, well-formatted reply in the required language using **bold**, inline \`code\`, and newline-separated '- ' bullets.",
  "highlights": [{"label": "Short metric", "value": "Short value"}],
  "suggestedFollowUps": ["Up to 2 short follow-up questions in the required language"]
}`

  const userPayload = JSON.stringify({
    preferredReplyLanguage,
    userMessage: params.sanitizedMessage,
    recentConversation: params.history.slice(-6),
    liveClinicData: params.context,
  })

  const outcome = await executeWithGroqKeyPool({
    runAttempt: async (apiKey) => {
      const client = new Groq({
        apiKey,
        timeout: 12000,
        maxRetries: 0,
      })
      const completion = await client.chat.completions.create({
        model,
        temperature: 0.25,
        max_tokens: 1200,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPayload },
        ],
      })
      const content = completion.choices[0]?.message?.content
      if (!content) throw new Error("Empty Groq assistant response")
      const parsed = assistantOutputSchema.parse(JSON.parse(content))
      // Reject truncated colon-only replies so the pool/fallback never ships an empty header
      if (parsed.reply.trim().endsWith(":") && parsed.reply.trim().length < 110) {
        throw new Error("Incomplete truncated list reply")
      }
      return parsed
    },
  })

  const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
  const allowedPhones = params.allowedPublicPhones ?? []

  if (outcome.succeeded) {
    return {
      reply: sanitizeAssistantOutput(outcome.result.reply, allowedPhones),
      highlights: outcome.result.highlights.slice(0, 3),
      suggestedFollowUps: outcome.result.suggestedFollowUps.slice(0, 2),
      inferenceMode: "GROQ_LIVE",
      modelUsed: model,
      latencyMs,
    }
  }

  const fb = runAssistantFallback({
    role: params.role,
    sanitizedMessage: params.sanitizedMessage,
    context: params.context,
    clinicSettings,
  })
  return {
    reply: sanitizeAssistantOutput(fb.reply, allowedPhones),
    highlights: fb.highlights.slice(0, 3),
    suggestedFollowUps: fb.suggestedFollowUps.slice(0, 2),
    inferenceMode: "LOCAL_FALLBACK",
    modelUsed: "clinical-fallback-rules-v1",
    latencyMs,
  }
}
