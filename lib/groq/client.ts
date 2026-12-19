import Groq from "groq-sdk"

import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { groqStructuredOutputSchema } from "@/lib/validators/clinical"
import type { ClinicSettings, TriageUrgency } from "@/types/domain"

/**
 * Verified active Groq Cloud API production model ID (Dec 2026):
 * openai/gpt-oss-120b (strong EN + Bahasa Melayu fluency, structured JSON mode)
 * Supported alternatives: openai/gpt-oss-20b | qwen/qwen3.8-27b
 */
const DEPRECATED_GROQ_MODELS = new Set([
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "llama3-70b-8192",
])

export function resolveActiveGroqModel(requested?: string): string {
  const candidate = requested?.trim() || process.env.GROQ_MODEL?.trim() || ""
  if (!candidate || DEPRECATED_GROQ_MODELS.has(candidate)) {
    return "openai/gpt-oss-120b"
  }
  return candidate
}

export const DEFAULT_GROQ_MODEL = resolveActiveGroqModel()

export interface GroqTriageResult {
  urgencyLevel: Exclude<TriageUrgency, "EMERGENCY">
  recommendedSpecialty: string
  clinicalSummaryForDoctor: string
  patientGuidance: string
  clarifyingQuestions: string[]
  modelUsed: string
}

function buildTriageSystemPrompt(settings?: ClinicSettings): string {
  const network =
    settings?.network_profile ?? FALLBACK_CLINIC_SETTINGS.network_profile
  return `You are a clinical pre-triage structuring assistant for ${network.name} in ${network.regionShort}, Malaysia.
You DO NOT diagnose patients or prescribe medications. You strictly triage urgency and route patients to one of these exact ${network.shortName} specialties:
- "Family Medicine"
- "Internal Medicine & Chronic Care"
- "Pediatrics & Maternal Care"

Return ONLY valid JSON matching this exact schema:
{
  "urgencyLevel": "LOW" | "MODERATE" | "HIGH",
  "recommendedSpecialty": "Family Medicine" | "Internal Medicine & Chronic Care" | "Pediatrics & Maternal Care",
  "clinicalSummaryForDoctor": "Concise 2-sentence objective pre-consultation note for the doctor (plain text, no em dashes).",
  "patientGuidance": "Clear 2-sentence plain-language next step for the patient (plain text, no em dashes, empathetic and honest).",
  "clarifyingQuestions": ["Up to 3 short non-diagnostic clarifying prompt chips (under 10 words each) to help the patient add useful context"]
}

Rules:
- Never claim to give a final medical diagnosis.
- Keep sentences short, direct, and clinically safe.`
}

export async function runGroqClinicalTriage(params: {
  apiKey: string
  model?: string
  maxRetries?: number
  sanitizedSymptoms: string
  symptomChips: string[]
  durationLabel: string
  ageBand: string
  gender: string
  clinicSettings?: ClinicSettings
}): Promise<GroqTriageResult> {
  const modelId = resolveActiveGroqModel(params.model)

  const client = new Groq({
    apiKey: params.apiKey,
    timeout: 12000,
    maxRetries: params.maxRetries ?? 0,
  })

  const userPayload = [
    `Age band: ${params.ageBand}`,
    `Gender: ${params.gender}`,
    `Duration: ${params.durationLabel}`,
    `Selected symptom tags: ${params.symptomChips.length > 0 ? params.symptomChips.join(", ") : "None"}`,
    `Anonymized symptom description: ${params.sanitizedSymptoms}`,
  ].join("\n")

  const completion = await client.chat.completions.create({
    model: modelId,
    temperature: 0.2,
    max_tokens: 720,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: buildTriageSystemPrompt(params.clinicSettings) },
      { role: "user", content: userPayload },
    ],
  })

  const rawContent = completion.choices[0]?.message?.content
  if (!rawContent) {
    throw new Error("Empty response from Groq API")
  }

  const parsedJson: unknown = JSON.parse(rawContent)
  const validated = groqStructuredOutputSchema.parse(parsedJson)

  return {
    urgencyLevel: validated.urgencyLevel,
    recommendedSpecialty: validated.recommendedSpecialty,
    clinicalSummaryForDoctor: validated.clinicalSummaryForDoctor,
    patientGuidance: validated.patientGuidance,
    clarifyingQuestions: validated.clarifyingQuestions ?? [],
    modelUsed: modelId,
  }
}
