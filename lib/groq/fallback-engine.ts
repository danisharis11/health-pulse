import { FALLBACK_CLINIC_SETTINGS } from "../clinic-defaults.ts"
import type { ClinicSettings, TriageUrgency } from "@/types/domain"

export interface DeterministicTriageResult {
  urgencyLevel: Exclude<TriageUrgency, "EMERGENCY">
  recommendedSpecialty: string
  clinicalSummaryForDoctor: string
  patientGuidance: string
  clarifyingQuestions: string[]
}

/**
 * Deterministic Local Clinical Fallback Engine
 * Guarantees 100% uninterrupted triage operation when offline, unconfigured,
 * or if Groq Cloud API experiences network latency/rate limits.
 */
export function runDeterministicFallbackTriage(params: {
  sanitizedSymptoms: string
  symptomChips: string[]
  durationLabel: string
  ageBand: string
  clinicSettings?: ClinicSettings
}): DeterministicTriageResult {
  const settings = params.clinicSettings ?? FALLBACK_CLINIC_SETTINGS
  const networkShort = settings.network_profile.shortName
  const regionShort = settings.network_profile.regionShort
  const emergencyNumber = settings.emergency_contact.emergencyNumber
  const cleanSymptoms = params.sanitizedSymptoms.trim().replace(/\.+$/, "")
  const combined =
    `${cleanSymptoms} ${params.symptomChips.join(" ")}`.toLowerCase()

  // High urgency non-999 acute clinical cases
  if (
    /(high fever|39|40|persistent vomiting|dehydration|severe migraine|blurred vision|blood pressure 1[6-9]\d|blood pressure 2\d\d|bp 1[6-9]\d|bp 2\d\d|wheezing|asthma flare|dengue)/i.test(
      combined
    )
  ) {
    const isChronic = /(blood pressure|\bbp\b|high bp|diabetes|sugar|glucose|blurred)/i.test(
      combined
    )
    return {
      urgencyLevel: "HIGH",
      recommendedSpecialty: isChronic
        ? "Internal Medicine & Chronic Care"
        : "Family Medicine",
      clinicalSummaryForDoctor: `Patient (${params.ageBand}) reports acute symptoms lasting ${params.durationLabel}: ${cleanSymptoms}. Priority clinician evaluation recommended to assess vitals and rule out acute complications.`,
      patientGuidance: `Book a same-day priority consultation or visit the nearest ${networkShort} branch today. Monitor your temperature and hydration closely. Call ${emergencyNumber} immediately if breathing difficulty or chest pain develops.`,
      clarifyingQuestions: [
        "Highest recorded temperature or BP today?",
        "Able to keep fluids down normally?",
        "Any medication taken in the last 6 hours?",
      ],
    }
  }

  // Pediatric / child-related screening
  if (
    /(child|infant|toddler|baby|pediatric|paediatric|ear pain|rash on child)/i.test(
      combined
    ) ||
    params.ageBand === "Under 12"
  ) {
    return {
      urgencyLevel: "MODERATE",
      recommendedSpecialty: "Pediatrics & Maternal Care",
      clinicalSummaryForDoctor: `Pediatric intake (${params.ageBand}) presenting with symptoms for ${params.durationLabel}: ${cleanSymptoms}. Structured pediatric assessment advised.`,
      patientGuidance:
        "Schedule a video or in-clinic review with our Pediatrics & Maternal Care doctor within 24 hours. Keep a log of fever readings and fluid intake before your consultation.",
      clarifyingQuestions: [
        "Child's approximate weight and temperature?",
        "Eating and drinking fluids normally?",
        "Any recent vaccinations or school exposure?",
      ],
    }
  }

  // Chronic disease follow-up / prescription refill
  if (
    /(hypertension|blood pressure|\bbp\b|high bp|1[4-5]\d\/\d{2}|diabetes|blood sugar|metformin|amlodipine|cholesterol|refill|follow-up|follow up|chronic|prescription renewal)/i.test(
      combined
    )
  ) {
    return {
      urgencyLevel: "LOW",
      recommendedSpecialty: "Internal Medicine & Chronic Care",
      clinicalSummaryForDoctor: `Routine chronic care follow-up (${params.ageBand}, duration: ${params.durationLabel}): ${cleanSymptoms}. Suitable for telemedicine video consultation and digital e-prescription review.`,
      patientGuidance:
        "Your symptoms are well suited for a 10-minute telemedicine video follow-up with Internal Medicine & Chronic Care. Please have your recent home blood pressure or glucose log ready.",
      clarifyingQuestions: [
        "Have you missed any daily doses this week?",
        "Any ankle swelling or visual blurriness?",
        "Days of medication remaining at home?",
      ],
    }
  }

  // Moderate acute outpatient complaints
  if (
    /(fever|cough|sore throat|flu|stomach|gastric|diarrhea|diarrhoea|back pain|infection|rash|dizziness|headache)/i.test(
      combined
    )
  ) {
    return {
      urgencyLevel: "MODERATE",
      recommendedSpecialty: "Family Medicine",
      clinicalSummaryForDoctor: `Outpatient presentation (${params.ageBand}) with symptoms for ${params.durationLabel}: ${cleanSymptoms}. Suitable for Family Medicine telemedicine screening or same-week clinic evaluation.`,
      patientGuidance:
        "Book a Family Medicine video or in-clinic slot within 24 to 48 hours. Rest, stay hydrated and list any current medications before your session.",
      clarifyingQuestions: [
        "Any measured fever above 38.0 C?",
        "Are symptoms worsening at night?",
        "Any known drug allergies to note?",
      ],
    }
  }

  // Default routine primary care
  return {
    urgencyLevel: "LOW",
    recommendedSpecialty: "Family Medicine",
    clinicalSummaryForDoctor: `General outpatient inquiry (${params.ageBand}, duration: ${params.durationLabel}): ${cleanSymptoms}. Routine Family Medicine consultation appropriate.`,
    patientGuidance: `You may schedule a standard Family Medicine telemedicine or in-clinic consultation at your preferred ${networkShort} branch.`,
    clarifyingQuestions: [
      "When did symptoms first begin?",
      "Any current chronic medications?",
      `Preferred ${networkShort} ${regionShort} branch?`,
    ],
  }
}
