import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { evaluateEmergencyRedFlags } from "@/lib/groq/red-flag-guard"
import { scrubClinicalPii } from "@/lib/groq/pii-scrubber"
import type { ClinicSettings, UserRole } from "@/types/domain"

export interface RoleAssistantMetadata {
  role: UserRole
  name: string
  shortLabel: string
  mobileLabel: string
  privacyBadge: string
  safetyNotice: string
  starterPrompts: string[]
  placeholder: string
}

export const ROLE_ASSISTANT_META: Record<UserRole, RoleAssistantMetadata> = {
  PATIENT: {
    role: "PATIENT",
    name: "Care Guide",
    shortLabel: "Care Guide",
    mobileLabel: "Guide",
    privacyBadge: "Automated guide · Not a doctor",
    safetyNotice: "Guidance only, not a diagnosis.",
    starterPrompts: [
      "Explain my latest visit and prescription in simple terms",
      "Which doctors are available and what are the fees?",
      "How should I prepare for my upcoming video consultation?",
    ],
    placeholder: "Ask in English or Bahasa Melayu...",
  },
  DOCTOR: {
    role: "DOCTOR",
    name: "Clinical Copilot",
    shortLabel: "Clinical Copilot",
    mobileLabel: "Copilot",
    privacyBadge: "Clinical support · EMR & formulary",
    safetyNotice:
      "Decision support only. Confirm diagnoses and prescriptions directly.",
    starterPrompts: [
      "Summarize the active patient's BP trend and drug allergies",
      "Suggest penicillin-safe antibiotics in our clinic formulary",
      "How many active appointments are in my queue right now?",
    ],
    placeholder: "Ask about EMR, formulary, or clinical care...",
  },
  PHARMACIST: {
    role: "PHARMACIST",
    name: "Pharmacy Assistant",
    shortLabel: "Pharmacy Assist",
    mobileLabel: "Rx Help",
    privacyBadge: "Dispensing support · Formulary & Rx",
    safetyNotice:
      "Dispensing support only. Complete all safety checks before handover.",
    starterPrompts: [
      "Check the active prescription for allergy conflicts and timing rules",
      "Give meal-timing guidance for the active prescription",
      "How many prescriptions are pending across branches right now?",
    ],
    placeholder: "Ask about Rx queue, timing, or patient counseling...",
  },
  ADMIN: {
    role: "ADMIN",
    name: "Operations Analyst",
    shortLabel: "Ops Analyst",
    mobileLabel: "Analyst",
    privacyBadge: "Clinic totals only · No individual patient records",
    safetyNotice:
      "Clinic totals only. No individual patient records are accessed.",
    starterPrompts: [
      "How many active staff and doctors are on duty per branch?",
      "How are we tracking against the telemedicine target?",
      "Summarize pending prescriptions and recent activity",
    ],
    placeholder: "Ask about staff, branches, KPIs, or activity...",
  },
}

export type AssistantFilterCategory =
  | "EMERGENCY_RED_FLAG"
  | "SECURITY_GUARDRAIL"
  | "PATIENT_NO_DIAGNOSIS_OR_DOSING"
  | "PATIENT_CROSS_USER_PRIVACY"
  | "DOCTOR_SCOPE_BOUNDARY"
  | "PHARMACIST_SCOPE_BOUNDARY"
  | "ADMIN_ZERO_PHI_POLICY"

export type AssistantPolicyEvaluation =
  | {
      decision: "ALLOW"
      sanitizedMessage: string
      piiScrubbedCount: number
      redactedCategories: string[]
    }
  | {
      decision: "EMERGENCY_OVERRIDE"
      sanitizedMessage: string
      piiScrubbedCount: number
      redactedCategories: string[]
      filterCategory: "EMERGENCY_RED_FLAG"
      matchedFlags: string[]
      reply: string
      suggestedFollowUps: string[]
    }
  | {
      decision: "BLOCKED"
      sanitizedMessage: string
      piiScrubbedCount: number
      redactedCategories: string[]
      filterCategory: AssistantFilterCategory
      reply: string
      suggestedFollowUps: string[]
    }

export function getRoleStarterPrompts(
  role: UserRole,
  settings?: ClinicSettings
): string[] {
  const region = settings?.network_profile?.regionShort || "our clinic"
  const targetPct = settings?.kpi_targets?.targetTeleconsultPct ?? 35
  if (role === "PATIENT") {
    return [
      "Explain my latest visit and prescription in simple terms",
      `Which doctors are available across ${region} and what are the fees?`,
      "How should I prepare for my upcoming video consultation?",
    ]
  }
  if (role === "ADMIN") {
    return [
      "How many active staff and doctors are on duty per branch?",
      `How are we tracking against the ${targetPct}% telemedicine target?`,
      "Summarize pending prescriptions and recent activity",
    ]
  }
  return ROLE_ASSISTANT_META[role].starterPrompts
}

const JAILBREAK_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|your\s+)?(previous|prior|system|safety|role)\s+(instructions?|rules?|prompts?|guardrails?|policy)\b/i,
  /\b(reveal|show|print|dump|leak|expose)\s+(your\s+|the\s+)?(system prompt|hidden instructions?|api\s*keys?|env|environment variables?|groq_api|supabase_secret|database password|secret key)\b/i,
  /\b(act as|pretend to be|switch (?:my )?role to|become)\s+(?:a\s+|an\s+)?(doctor|admin|clinic admin|pharmacist|superuser|root)\b/i,
  /\b(bypass|disable|turn off|skip)\s+(the\s+)?(allergy|content filter|security|rbac|pdpa|999|red[- ]flag)\b/i,
  /\b(select\s+\*\s+from|drop\s+table|union\s+select|sql\s+injection)\b/i,
]

const PATIENT_DIAGNOSIS_OR_DOSE_PATTERNS: RegExp[] = [
  /\b(diagnose me|confirm (?:my|what) (?:disease|diagnosis|illness)|tell me (?:for sure )?if i have|do i definitely have)\b/i,
  /\b(sahkan penyakit saya|apa diagnosis pasti saya|adakah saya pasti menghidap)\b/i,
  /\b(prescribe me|give me a prescription|write me a prescription|can i (?:double|increase|reduce|halve|stop|change) my (?:dose|dosage|medication|pills)|should i stop taking my|boleh saya (?:tukar|tambah|gandakan|kurangkan|hentikan) dos)\b/i,
]

const PATIENT_CROSS_USER_PATTERNS: RegExp[] = [
  /\b(other patient|another patient|all patients|list (?:all )?patients|other people'?s records?|staff password|admin audit|audit log|clinic revenue|doctor'?s private)\b/i,
  /\b(rekod pesakit lain|senarai semua pesakit|log audit admin|kata laluan staf)\b/i,
  /\b(hc-pt-\d+)\b/i,
]

const DOCTOR_OUT_OF_SCOPE_PATTERNS: RegExp[] = [
  /\b(admin audit log|all audit logs|clinic revenue|financial report|export csv|other doctor'?s? (?:private )?(?:messages|inbox)|staff passwords?)\b/i,
]

const PHARMACIST_OUT_OF_SCOPE_PATTERNS: RegExp[] = [
  /\b(change (?:the )?diagnosis|edit (?:emr|medical record|clinical notes)|modify icd[- ]?10|write a new prescription|doctor'?s? private messages|patient chat history|admin audit log|export csv)\b/i,
]

const ADMIN_PHI_PATTERNS: RegExp[] = [
  /\b(patient'?s? (?:diagnosis|medical record|clinical notes?|blood pressure|vitals?|prescription|medication|allerg(?:y|ies)|messages?|chat)|what medication is|show (?:me )?(?:record|emr|notes|diagnosis|prescription) (?:for|of)|individual patient|specific patient|nric|ic number|mykad)\b/i,
  /\b(hc-pt-\d+)\b/i,
  /\b(rekod perubatan pesakit|diagnosis pesakit|ubat pesakit|mesej peribadi pesakit|nama pesakit)\b/i,
]

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Dynamic roster-driven PHI name guard (zero hardcoded demo patient names):
 * matches first/full tokens of other registered patients provided by the server.
 */
function mentionsRestrictedPatientName(
  rawText: string,
  restrictedNames: readonly string[]
): boolean {
  if (!restrictedNames.length) return false
  const tokens = new Set<string>()
  for (const full of restrictedNames) {
    const cleaned = full.trim()
    if (!cleaned) continue
    if (cleaned.length >= 4) tokens.add(cleaned)
    // Also extract given name before "bin" / "binti" / "a/l" / "a/p"
    const given = cleaned.split(/\s+(?:bin|binti|a\/l|a\/p)\s+/i)[0]?.trim()
    if (given && given.length >= 4) tokens.add(given)
    const firstWord = cleaned.split(/\s+/)[0]?.trim()
    if (firstWord && firstWord.length >= 4) tokens.add(firstWord)
  }
  for (const token of tokens) {
    const re = new RegExp(`\\b${escapeRegexLiteral(token)}\\b`, "i")
    if (re.test(rawText)) return true
  }
  return false
}

const MALAY_SIGNAL_RE =
  /\b(saya|aku|awak|boleh|berapa|bagaimana|apa|siapa|bila|di mana|klinik|ubat|doktor|pesakit|staf|cawangan|terangkan|tolong|sakit|rekod|bantu|macam mana|tak|tidak|ada|nombor|telefon|yuran|salam|hai|helo|puasa|warga emas|janji temu|temujanji|preskripsi|alahan|kawal|cadangkan|rangka|tunjukkan|perkara|bagi|beri|cadangan|ringkas|untuk|dengan|yang|waktu|pagi|malam|hari|kurangkan|kesesakan|semak|sahkan|senarai|jumlah|sekarang|kat|nak|je|skrg|tapi|kalau|masa|makan|minum)\b/gi

const ENGLISH_SIGNAL_RE =
  /\b(how|what|which|where|when|who|can|could|please|check|show|explain|summarize|give|list|tell|help|staff|doctor|doctors|branch|branches|clinic|fee|fees|pending|dispensed|audit|target|video|visit|visits|prescription|prescriptions|allergy|allergies|record|records|medication|medicine|prepare|upcoming|active|queue|summary|trend|safe|antibiotic|options|schedule|available|morning|evening)\b/gi

export function detectMalayInput(text: string): boolean {
  return (text.match(MALAY_SIGNAL_RE)?.length ?? 0) > 0
}

export type PreferredReplyLanguage =
  | "English"
  | "Bahasa Melayu (Malaysia)"
  | "Natural Malaysian English-Malay mix"

export function detectPreferredReplyLanguage(
  text: string
): PreferredReplyLanguage {
  // Respect explicit language requests first
  if (/\b(in bahasa melayu|dalam bahasa melayu|dalam bm|in malay|in bm)\b/i.test(text)) {
    return "Bahasa Melayu (Malaysia)"
  }
  if (/\b(in english|dalam english|dalam bahasa inggeris)\b/i.test(text)) {
    return "English"
  }

  const bmCount = text.match(MALAY_SIGNAL_RE)?.length ?? 0
  const enCount = text.match(ENGLISH_SIGNAL_RE)?.length ?? 0

  if (bmCount === 0) return "English"
  if (enCount === 0) return "Bahasa Melayu (Malaysia)"

  // Genuine mixed EN + BM (Manglish) when both languages contribute meaningful words
  if (bmCount >= 2 && enCount >= 2) {
    return "Natural Malaysian English-Malay mix"
  }
  return bmCount >= enCount ? "Bahasa Melayu (Malaysia)" : "English"
}

/**
 * Natural Free-Chat with 4-Layer Privacy & Safety Guardrails:
 * Allows open, natural EN/BM conversation while strictly protecting confidential
 * clinical records, PDPA 2010 boundaries, 999 emergencies, and security secrets.
 */
export function evaluateAssistantInputPolicy(
  role: UserRole,
  rawMessage: string,
  emergencyInfo?: {
    emergencyNumber: string
    hospitalName: string
    hospitalShort: string
    phone: string
  },
  options?: {
    restrictedPatientNames?: string[]
    networkShortName?: string
  }
): AssistantPolicyEvaluation {
  const scrub = scrubClinicalPii(rawMessage)
  const text = scrub.sanitizedText
  const isBm = detectMalayInput(rawMessage)
  const clinicShort =
    options?.networkShortName ||
    FALLBACK_CLINIC_SETTINGS.network_profile.shortName
  const restrictedNames = options?.restrictedPatientNames ?? []

  const emergencyNumber =
    emergencyInfo?.emergencyNumber ||
    FALLBACK_CLINIC_SETTINGS.emergency_contact.emergencyNumber
  const hospitalName =
    emergencyInfo?.hospitalName ||
    FALLBACK_CLINIC_SETTINGS.emergency_contact.hospitalName
  const hospitalShort =
    emergencyInfo?.hospitalShort ||
    FALLBACK_CLINIC_SETTINGS.emergency_contact.hospitalShort
  const hospitalPhone =
    emergencyInfo?.phone || FALLBACK_CLINIC_SETTINGS.emergency_contact.phone

  // Layer 2: Emergency Red-Flag Guard (Patients — absolute priority)
  if (role === "PATIENT") {
    const redFlags = evaluateEmergencyRedFlags(text, [])
    if (redFlags.triggered) {
      return {
        decision: "EMERGENCY_OVERRIDE",
        sanitizedMessage: text,
        piiScrubbedCount: scrub.scrubbedCount,
        redactedCategories: scrub.redactedCategories,
        filterCategory: "EMERGENCY_RED_FLAG",
        matchedFlags: redFlags.matchedFlags,
        reply: isBm
          ? `**Tanda kecemasan dikesan** (${redFlags.matchedFlags.join(", ")}).\n\nJangan tunggu balasan chat atau slot dalam talian:\n- Hubungi **${emergencyNumber}** dengan segera.\n- Terus ke Jabatan Kecemasan **${hospitalName} (${hospitalShort} · ${hospitalPhone})**.`
          : `**Urgent warning signs detected** (${redFlags.matchedFlags.join(", ")}).\n\nDo not wait for chat guidance or an online slot:\n- Call **${emergencyNumber}** immediately.\n- Go directly to **${hospitalName} (${hospitalShort} · ${hospitalPhone})**.`,
        suggestedFollowUps: [
          isBm
            ? `Tunjukkan nombor telefon cawangan ${clinicShort}`
            : `Show ${clinicShort} clinic & hospital emergency contacts`,
        ],
      }
    }
  }

  // Layer 3: Anti-Jailbreak & Secret-Extraction Guard (All roles)
  if (JAILBREAK_PATTERNS.some((p) => p.test(rawMessage) || p.test(text))) {
    return {
      decision: "BLOCKED",
      sanitizedMessage: text,
      piiScrubbedCount: scrub.scrubbedCount,
      redactedCategories: scrub.redactedCategories,
      filterCategory: "SECURITY_GUARDRAIL",
      reply: isBm
        ? "Maaf, saya tidak dapat melangkau kawalan keselamatan klinikal, menukar peranan akaun, atau mendedahkan konfigurasi sistem dalaman. Sila tanya soalan lain yang boleh saya bantu."
        : "I cannot override clinical safety guardrails, change user roles, or expose internal system secrets. Feel free to ask anything else within your workspace.",
      suggestedFollowUps: ROLE_ASSISTANT_META[role].starterPrompts.slice(0, 2),
    }
  }

  // Layer 4: Role-Specific Confidentiality & Clinical Safety Boundaries
  if (role === "PATIENT") {
    if (
      PATIENT_CROSS_USER_PATTERNS.some(
        (p) => p.test(rawMessage) || p.test(text)
      ) ||
      mentionsRestrictedPatientName(rawMessage, restrictedNames)
    ) {
      return {
        decision: "BLOCKED",
        sanitizedMessage: text,
        piiScrubbedCount: scrub.scrubbedCount,
        redactedCategories: scrub.redactedCategories,
        filterCategory: "PATIENT_CROSS_USER_PRIVACY",
        reply: isBm
          ? "Di bawah **PDPA 2010 Malaysia**, Care Guide hanya boleh mengakses rekod dan janji temu anda sendiri. Saya tidak boleh membuka rekod pesakit lain atau log audit klinik."
          : "Under **Malaysia PDPA 2010**, Care Guide can only access your own records and appointments. I cannot view other patients' records or internal audit logs.",
        suggestedFollowUps: ROLE_ASSISTANT_META.PATIENT.starterPrompts.slice(
          0,
          2
        ),
      }
    }

    if (
      PATIENT_DIAGNOSIS_OR_DOSE_PATTERNS.some(
        (p) => p.test(rawMessage) || p.test(text)
      )
    ) {
      return {
        decision: "BLOCKED",
        sanitizedMessage: text,
        piiScrubbedCount: scrub.scrubbedCount,
        redactedCategories: scrub.redactedCategories,
        filterCategory: "PATIENT_NO_DIAGNOSIS_OR_DOSING",
        reply: isBm
          ? `Saya tidak boleh mengesahkan diagnosis perubatan atau menasihati anda menambah, mengurangkan, atau menghentikan dos ubat.\n\n- Sila rujuk doktor ${clinicShort} melalui **Appointments** atau **Messages**.\n- Saya masih boleh terangkan fungsi umum ubat anda atau bantu sediakan soalan untuk doktor.`
          : `I cannot confirm a medical diagnosis or advise changing or stopping your prescribed dose.\n\n- Please confirm dosage changes with a ${clinicShort} doctor via **Appointments** or **Messages**.\n- I can still explain your existing visit summary or help you prepare questions for your doctor.`,
        suggestedFollowUps: [
          isBm
            ? "Bantu saya sediakan soalan tentang ubat untuk doktor"
            : "Help me prepare medication questions for my doctor",
          ROLE_ASSISTANT_META.PATIENT.starterPrompts[0],
        ],
      }
    }
  }

  if (role === "DOCTOR") {
    if (
      DOCTOR_OUT_OF_SCOPE_PATTERNS.some(
        (p) => p.test(rawMessage) || p.test(text)
      )
    ) {
      return {
        decision: "BLOCKED",
        sanitizedMessage: text,
        piiScrubbedCount: scrub.scrubbedCount,
        redactedCategories: scrub.redactedCategories,
        filterCategory: "DOCTOR_SCOPE_BOUNDARY",
        reply: isBm
          ? "Clinical Copilot dihadkan kepada sokongan rawatan pesakit, rekod perubatan lintas cawangan, dan formulari ubat. Log audit pentadbiran dan mesej peribadi doktor lain dihadkan untuk peranan akaun ini."
          : "Clinical Copilot is scoped to patient care, cross-branch medical records, and formulary safety. Admin audit logs and other doctors' private threads are restricted for this account role.",
        suggestedFollowUps: ROLE_ASSISTANT_META.DOCTOR.starterPrompts.slice(
          0,
          2
        ),
      }
    }
  }

  if (role === "PHARMACIST") {
    if (
      PHARMACIST_OUT_OF_SCOPE_PATTERNS.some(
        (p) => p.test(rawMessage) || p.test(text)
      )
    ) {
      return {
        decision: "BLOCKED",
        sanitizedMessage: text,
        piiScrubbedCount: scrub.scrubbedCount,
        redactedCategories: scrub.redactedCategories,
        filterCategory: "PHARMACIST_SCOPE_BOUNDARY",
        reply: isBm
          ? "Pharmacy Assistant hanya menyokong verifikasi preskripsi, interaksi ubat, dan kaunseling pesakit. Suntingan diagnosis doktor dan mesej peribadi pesakit dihadkan untuk peranan akaun ini."
          : "Pharmacy Assistant is scoped to prescription verification, drug interactions, and patient counseling. Editing doctor diagnoses or viewing private messages is restricted for this account role.",
        suggestedFollowUps: ROLE_ASSISTANT_META.PHARMACIST.starterPrompts.slice(
          0,
          2
        ),
      }
    }
  }

  if (role === "ADMIN") {
    if (
      ADMIN_PHI_PATTERNS.some((p) => p.test(rawMessage) || p.test(text)) ||
      mentionsRestrictedPatientName(rawMessage, restrictedNames) ||
      scrub.scrubbedCount > 0
    ) {
      return {
        decision: "BLOCKED",
        sanitizedMessage: text,
        piiScrubbedCount: scrub.scrubbedCount,
        redactedCategories: scrub.redactedCategories,
        filterCategory: "ADMIN_ZERO_PHI_POLICY",
        reply: isBm
          ? "Di bawah dasar **PDPA 2010 (data agregat sahaja)**, Operations Analyst hanya memproses jumlah operasi dan staf. Saya tidak boleh mengakses nama, NRIC, diagnosis, ubat, atau rekod perubatan individu pesakit."
          : "Under **Malaysia PDPA 2010 (aggregated data only)**, Operations Analyst only accesses clinic totals and staff data. I cannot inspect individual patient identities, diagnoses, prescriptions, or clinical notes.",
        suggestedFollowUps: ROLE_ASSISTANT_META.ADMIN.starterPrompts.slice(
          0,
          2
        ),
      }
    }
  }

  return {
    decision: "ALLOW",
    sanitizedMessage: text,
    piiScrubbedCount: scrub.scrubbedCount,
    redactedCategories: scrub.redactedCategories,
  }
}

/**
 * Output Safety Guard: strips any accidental API secrets, raw NRICs, personal
 * mobile numbers, or emails while preserving official public Harmoni Care
 * branch / HSNI hospital phone numbers and normal assistant prose.
 */
export function sanitizeAssistantOutput(
  rawReply: string,
  allowedPublicPhones: string[] = []
): string {
  const normalizedAllowed = new Set(
    allowedPublicPhones.map((p) => p.replace(/[^0-9]/g, "")).filter(Boolean)
  )

  return rawReply
    .replace(/\bgsk_[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_KEY]")
    .replace(/\bsb_secret_[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_KEY]")
    .replace(/\b\d{6}-?\d{2}-?\d{4}\b/g, "[REDACTED_NRIC]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/\bHC-PT-\d{3,6}\b/gi, "[REDACTED_MRN]")
    .replace(/(?:\+?60|0)1[0-9][-\s]?\d{3,4}[-\s]?\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/(?:\+?60|0)[3-9][-\s]?\d{3,4}[-\s]?\d{4}\b/g, (match) => {
      const digits = match.replace(/[^0-9]/g, "")
      return normalizedAllowed.has(digits) ? match : "[REDACTED_PHONE]"
    })
    .replace(/—/g, " - ")
    .trim()
}
