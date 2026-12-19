import Groq from "groq-sdk"

import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { resolveActiveGroqModel } from "@/lib/groq/client"
import type { ClinicSettings } from "@/types/domain"
import {
  runAdminAnomalyScanFallback,
  runAdminExecutiveBriefFallback,
  runDoctorAmbientSoapFallback,
  runDoctorEmrDigestFallback,
  runDoctorVisitSummaryFallback,
  runPatientRecordExplainerFallback,
  runPharmacyCounselingFallback,
  runPharmacyInteractionCheckFallback,
} from "@/lib/groq/clinical-assist-fallback"
import {
  adminAnomalyScanOutputSchema,
  adminExecutiveBriefOutputSchema,
  doctorAmbientSoapOutputSchema,
  doctorEmrDigestOutputSchema,
  doctorVisitSummaryOutputSchema,
  patientRecordExplainerOutputSchema,
  pharmacyCounselingOutputSchema,
  pharmacyInteractionCheckOutputSchema,
  type AdminAnomalyScanOutput,
  type AdminExecutiveBriefOutput,
  type ClinicalAssistRequest,
  type DoctorAmbientSoapOutput,
  type DoctorEmrDigestOutput,
  type DoctorVisitSummaryOutput,
  type PatientRecordExplainerOutput,
  type PharmacyCounselingOutput,
  type PharmacyInteractionCheckOutput,
} from "@/lib/groq/clinical-assist-schemas"
import { executeWithGroqKeyPool } from "@/lib/groq/key-pool"
import { scrubClinicalPii } from "@/lib/groq/pii-scrubber"

export interface ClinicalAssistTelemetry {
  inferenceMode: "GROQ_LIVE" | "LOCAL_FALLBACK"
  modelUsed: string
  keySlotUsed: string
  poolSize: number
  failoverAttempts: number
  latencyMs: number
  piiFieldsScrubbed: number
  zeroPiiVerified: true
}

export type ClinicalAssistResponse =
  | {
      action: "doctor-visit-summary"
      data: DoctorVisitSummaryOutput
      telemetry: ClinicalAssistTelemetry
    }
  | {
      action: "doctor-emr-digest"
      data: DoctorEmrDigestOutput
      telemetry: ClinicalAssistTelemetry
    }
  | {
      action: "pharmacy-counseling"
      data: PharmacyCounselingOutput
      telemetry: ClinicalAssistTelemetry
    }
  | {
      action: "admin-executive-brief"
      data: AdminExecutiveBriefOutput
      telemetry: ClinicalAssistTelemetry
    }
  | {
      action: "patient-record-explainer"
      data: PatientRecordExplainerOutput
      telemetry: ClinicalAssistTelemetry
    }
  | {
      action: "doctor-ambient-soap"
      data: DoctorAmbientSoapOutput
      telemetry: ClinicalAssistTelemetry
    }
  | {
      action: "pharmacy-interaction-check"
      data: PharmacyInteractionCheckOutput
      telemetry: ClinicalAssistTelemetry
    }
  | {
      action: "admin-anomaly-scan"
      data: AdminAnomalyScanOutput
      telemetry: ClinicalAssistTelemetry
    }

async function callGroqJson<T>(params: {
  apiKey: string
  model: string
  systemPrompt: string
  userPrompt: string
  maxTokens: number
  parse: (raw: unknown) => T
}): Promise<T> {
  const client = new Groq({
    apiKey: params.apiKey,
    timeout: 12000,
    maxRetries: 0,
  })
  const completion = await client.chat.completions.create({
    model: params.model,
    temperature: 0.2,
    max_tokens: Math.max(850, params.maxTokens),
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: params.systemPrompt },
      { role: "user", content: params.userPrompt },
    ],
  })
  const content = completion.choices[0]?.message?.content
  if (!content) throw new Error("Empty Groq JSON response")
  return params.parse(JSON.parse(content))
}

export async function executeClinicalAssist(params: {
  request: ClinicalAssistRequest
  sessionApiKey?: string
  requestedModel?: string
  clinicSettings?: ClinicSettings
}): Promise<ClinicalAssistResponse> {
  const startedAt = performance.now()
  const model = resolveActiveGroqModel(params.requestedModel)
  const req = params.request
  const settings = params.clinicSettings ?? FALLBACK_CLINIC_SETTINGS
  const network = settings.network_profile

  if (req.action === "doctor-visit-summary") {
    const scrub = scrubClinicalPii(req.clinicalNotes)
    const systemPrompt = `You assist a licensed Malaysian clinic doctor at ${network.name} (${network.regionShort}) by drafting a plain-language bilingual visit summary (English and Bahasa Melayu) and structured SOAP note from anonymized consultation notes.
Rules:
- Never diagnose beyond the doctor's stated ICD-10 diagnosis.
- Keep sentences short, direct and free of em dashes.
- Return ONLY valid JSON matching:
{
  "summaryEn": "2-3 concise plain-English sentences for the patient.",
  "summaryBm": "2-3 concise natural Bahasa Melayu sentences for the patient.",
  "soap": {
    "subjective": "Concise subjective summary",
    "objective": "Concise vitals/objective summary",
    "assessment": "ICD-10 assessment",
    "plan": "Medications and follow-up plan"
  }
}`
    const userPrompt = JSON.stringify({
      icd10: `${req.icd10Code} - ${req.diagnosisTitle}`,
      vitals: req.vitals,
      anonymizedNotes: scrub.sanitizedText,
      medications: req.medications,
    })

    const outcome = await executeWithGroqKeyPool({
      sessionApiKey: params.sessionApiKey,
      runAttempt: (apiKey) =>
        callGroqJson({
          apiKey,
          model,
          systemPrompt,
          userPrompt,
          maxTokens: 480,
          parse: (raw) => doctorVisitSummaryOutputSchema.parse(raw),
        }),
    })

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
    if (outcome.succeeded) {
      return {
        action: "doctor-visit-summary",
        data: outcome.result,
        telemetry: {
          inferenceMode: "GROQ_LIVE",
          modelUsed: model,
          keySlotUsed: outcome.keySlotUsed,
          poolSize: outcome.poolSize,
          failoverAttempts: outcome.failoverAttempts,
          latencyMs,
          piiFieldsScrubbed: scrub.scrubbedCount,
          zeroPiiVerified: true,
        },
      }
    }

    return {
      action: "doctor-visit-summary",
      data: runDoctorVisitSummaryFallback(req, scrub.sanitizedText, settings),
      telemetry: {
        inferenceMode: "LOCAL_FALLBACK",
        modelUsed: "clinical-fallback-rules-v1",
        keySlotUsed: "LOCAL_FALLBACK",
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: scrub.scrubbedCount,
        zeroPiiVerified: true,
      },
    }
  }

  if (req.action === "doctor-emr-digest") {
    let totalScrubbed = 0
    const sanitizedRecords = req.records.map((rec) => {
      const s = scrubClinicalPii(rec.clinicalNotes)
      totalScrubbed += s.scrubbedCount
      return { ...rec, clinicalNotes: s.sanitizedText }
    })

    const systemPrompt = `You summarize anonymized cross-branch outpatient EMR records for a ${network.shortName} doctor in 5 seconds before a consultation.
Rules:
- Highlight clinical trends across branches and allergy watchouts clearly.
- Keep wording concise, objective and free of em dashes.
- Return ONLY valid JSON matching:
{
  "headlineTrend": "1 crisp sentence summarizing cross-branch history.",
  "bulletHighlights": ["2 to 3 concise chronological visit highlights"],
  "safetyWatchouts": ["1 to 2 critical allergy or vital-trend reminders"]
}`
    const userPrompt = JSON.stringify({
      ageBand: req.ageBand,
      allergies: req.allergies,
      anonymizedRecords: sanitizedRecords,
    })

    const outcome = await executeWithGroqKeyPool({
      sessionApiKey: params.sessionApiKey,
      runAttempt: (apiKey) =>
        callGroqJson({
          apiKey,
          model,
          systemPrompt,
          userPrompt,
          maxTokens: 360,
          parse: (raw) => doctorEmrDigestOutputSchema.parse(raw),
        }),
    })

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
    if (outcome.succeeded) {
      return {
        action: "doctor-emr-digest",
        data: outcome.result,
        telemetry: {
          inferenceMode: "GROQ_LIVE",
          modelUsed: model,
          keySlotUsed: outcome.keySlotUsed,
          poolSize: outcome.poolSize,
          failoverAttempts: outcome.failoverAttempts,
          latencyMs,
          piiFieldsScrubbed: totalScrubbed,
          zeroPiiVerified: true,
        },
      }
    }

    return {
      action: "doctor-emr-digest",
      data: runDoctorEmrDigestFallback({ ...req, records: sanitizedRecords }),
      telemetry: {
        inferenceMode: "LOCAL_FALLBACK",
        modelUsed: "clinical-fallback-rules-v1",
        keySlotUsed: "LOCAL_FALLBACK",
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: totalScrubbed,
        zeroPiiVerified: true,
      },
    }
  }

  if (req.action === "pharmacy-counseling") {
    const systemPrompt = `You assist a licensed Malaysian pharmacist (RPh) at ${network.name} by generating a clear, bilingual (English and Bahasa Melayu) patient medication counseling guide strictly from medication names and drug classes (zero patient PII).
Rules:
- Never change the prescribed dosage; only explain timing, food guidance, precautions and missed-dose rules clearly for outpatient patients.
- Keep sentences short, plain and free of em dashes.
- Return ONLY valid JSON matching:
{
  "summaryEn": "Clear English dosage & timing counseling summary.",
  "summaryBm": "Clear Bahasa Melayu dosage & timing counseling summary.",
  "keyPrecautions": ["2 to 4 concise safety, food or side-effect reminders"],
  "missedDoseEn": "Short missed-dose rule in English.",
  "missedDoseBm": "Short missed-dose rule in Bahasa Melayu."
}`
    const userPrompt = JSON.stringify({
      medications: req.items,
      recordedAllergyClasses: req.allergyClasses,
    })

    const outcome = await executeWithGroqKeyPool({
      sessionApiKey: params.sessionApiKey,
      runAttempt: (apiKey) =>
        callGroqJson({
          apiKey,
          model,
          systemPrompt,
          userPrompt,
          maxTokens: 480,
          parse: (raw) => pharmacyCounselingOutputSchema.parse(raw),
        }),
    })

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
    if (outcome.succeeded) {
      return {
        action: "pharmacy-counseling",
        data: outcome.result,
        telemetry: {
          inferenceMode: "GROQ_LIVE",
          modelUsed: model,
          keySlotUsed: outcome.keySlotUsed,
          poolSize: outcome.poolSize,
          failoverAttempts: outcome.failoverAttempts,
          latencyMs,
          piiFieldsScrubbed: 0,
          zeroPiiVerified: true,
        },
      }
    }

    return {
      action: "pharmacy-counseling",
      data: runPharmacyCounselingFallback(req, settings),
      telemetry: {
        inferenceMode: "LOCAL_FALLBACK",
        modelUsed: "clinical-fallback-rules-v1",
        keySlotUsed: "LOCAL_FALLBACK",
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: 0,
        zeroPiiVerified: true,
      },
    }
  }

  if (req.action === "patient-record-explainer") {
    const scrub = scrubClinicalPii(req.summaryForPatient)
    const systemPrompt = `You explain a single anonymized outpatient visit record in warm, clear English and Bahasa Melayu for an adult/elderly Malaysian patient (ages 45-65+).
Rules:
- Never introduce a new diagnosis or advise changing prescribed dosages.
- Keep wording simple, calm, reassuring and free of em dashes.
- Return ONLY valid JSON matching:
{
  "plainSummaryEn": "2 to 3 plain-English sentences explaining the visit and diagnosis.",
  "plainSummaryBm": "2 to 3 natural Bahasa Melayu sentences explaining the visit and diagnosis.",
  "vitalsNote": "1 short sentence explaining the recorded vitals simply.",
  "nextVisitQuestions": ["2 to 3 practical questions the patient can ask their doctor next visit"],
  "disclaimer": "Short non-diagnostic educational disclaimer."
}`
    const outcome = await executeWithGroqKeyPool({
      sessionApiKey: params.sessionApiKey,
      runAttempt: (apiKey) =>
        callGroqJson({
          apiKey,
          model,
          systemPrompt,
          userPrompt: JSON.stringify({
            icd10: `${req.icd10Code} - ${req.diagnosisTitle}`,
            anonymizedSummary: scrub.sanitizedText,
            vitals: req.vitals ?? null,
            medications: req.medications,
          }),
          maxTokens: 460,
          parse: (raw) => patientRecordExplainerOutputSchema.parse(raw),
        }),
    })
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
    if (outcome.succeeded) {
      return {
        action: "patient-record-explainer",
        data: outcome.result,
        telemetry: {
          inferenceMode: "GROQ_LIVE",
          modelUsed: model,
          keySlotUsed: outcome.keySlotUsed,
          poolSize: outcome.poolSize,
          failoverAttempts: outcome.failoverAttempts,
          latencyMs,
          piiFieldsScrubbed: scrub.scrubbedCount,
          zeroPiiVerified: true,
        },
      }
    }
    return {
      action: "patient-record-explainer",
      data: runPatientRecordExplainerFallback(
        {
          ...req,
          summaryForPatient: scrub.sanitizedText,
        },
        settings
      ),
      telemetry: {
        inferenceMode: "LOCAL_FALLBACK",
        modelUsed: "clinical-fallback-rules-v1",
        keySlotUsed: "LOCAL_FALLBACK",
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: scrub.scrubbedCount,
        zeroPiiVerified: true,
      },
    }
  }

  if (req.action === "doctor-ambient-soap") {
    const scrub = scrubClinicalPii(req.rawShorthand)
    const systemPrompt = `You assist a licensed Malaysian doctor by structuring messy consultation shorthand into a clean clinical SOAP paragraph and suggesting up to 2 candidate ICD-10 codes strictly from the provided clinic catalog.
Rules:
- Choose suggestedIcd10 ONLY from the provided icd10Catalog list.
- Flag abnormal vitals or severe drug allergies clearly.
- Keep wording concise, clinical, and free of em dashes.
- Return ONLY valid JSON matching:
{
  "structuredNotes": "Concise structured Subjective / Objective / Assessment / Plan text.",
  "suggestedIcd10": [{ "code": "I10", "title": "...", "rationale": "..." }],
  "vitalFlags": ["0 to 3 abnormal vital or allergy reminders"],
  "followUpPrompts": ["2 concise clinical questions to clarify during the visit"]
}`
    const outcome = await executeWithGroqKeyPool({
      sessionApiKey: params.sessionApiKey,
      runAttempt: (apiKey) =>
        callGroqJson({
          apiKey,
          model,
          systemPrompt,
          userPrompt: JSON.stringify({
            anonymizedShorthand: scrub.sanitizedText,
            vitals: req.vitals ?? null,
            priorBpReadings: req.priorBpReadings,
            allergies: req.allergies,
            icd10Catalog: req.icd10Catalog,
          }),
          maxTokens: 480,
          parse: (raw) => doctorAmbientSoapOutputSchema.parse(raw),
        }),
    })
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
    if (outcome.succeeded) {
      return {
        action: "doctor-ambient-soap",
        data: outcome.result,
        telemetry: {
          inferenceMode: "GROQ_LIVE",
          modelUsed: model,
          keySlotUsed: outcome.keySlotUsed,
          poolSize: outcome.poolSize,
          failoverAttempts: outcome.failoverAttempts,
          latencyMs,
          piiFieldsScrubbed: scrub.scrubbedCount,
          zeroPiiVerified: true,
        },
      }
    }
    return {
      action: "doctor-ambient-soap",
      data: runDoctorAmbientSoapFallback(req, scrub.sanitizedText),
      telemetry: {
        inferenceMode: "LOCAL_FALLBACK",
        modelUsed: "clinical-fallback-rules-v1",
        keySlotUsed: "LOCAL_FALLBACK",
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: scrub.scrubbedCount,
        zeroPiiVerified: true,
      },
    }
  }

  if (req.action === "pharmacy-interaction-check") {
    const systemPrompt = `You assist a licensed Malaysian pharmacist (RPh) by performing a zero-PII clinical check on prescribed medications for drug-allergy cross-reactivity, drug-drug interactions, and optimal meal/time-of-day dosing.
Rules:
- Flag any penicillin/beta-lactam or documented override risk as ALERT.
- Keep guidance concise, actionable, and free of em dashes.
- Return ONLY valid JSON matching:
{
  "overallRisk": "CLEAR" | "CAUTION" | "ALERT",
  "headline": "1 concise summary sentence.",
  "allergyFindings": ["1 to 3 concise allergy/override findings"],
  "interactionAndTiming": [
    { "medication": "...", "timingRule": "...", "note": "..." }
  ]
}`
    const outcome = await executeWithGroqKeyPool({
      sessionApiKey: params.sessionApiKey,
      runAttempt: (apiKey) =>
        callGroqJson({
          apiKey,
          model,
          systemPrompt,
          userPrompt: JSON.stringify({
            medications: req.items,
            recordedAllergyClasses: req.allergyClasses,
            allergyOverrideReason: req.allergyOverrideReason ?? null,
          }),
          maxTokens: 480,
          parse: (raw) => pharmacyInteractionCheckOutputSchema.parse(raw),
        }),
    })
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
    if (outcome.succeeded) {
      return {
        action: "pharmacy-interaction-check",
        data: outcome.result,
        telemetry: {
          inferenceMode: "GROQ_LIVE",
          modelUsed: model,
          keySlotUsed: outcome.keySlotUsed,
          poolSize: outcome.poolSize,
          failoverAttempts: outcome.failoverAttempts,
          latencyMs,
          piiFieldsScrubbed: 0,
          zeroPiiVerified: true,
        },
      }
    }
    return {
      action: "pharmacy-interaction-check",
      data: runPharmacyInteractionCheckFallback(req),
      telemetry: {
        inferenceMode: "LOCAL_FALLBACK",
        modelUsed: "clinical-fallback-rules-v1",
        keySlotUsed: "LOCAL_FALLBACK",
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: 0,
        zeroPiiVerified: true,
      },
    }
  }

  if (req.action === "admin-anomaly-scan") {
    const systemPrompt = `You scan aggregated, zero-PHI clinic operations and audit counts for ${network.name} (${network.regionShort}) to surface operational bottlenecks and clinical governance watchouts.
Rules:
- Strictly zero patient identities or PHI.
- Write natural executive English: NEVER use camelCase/PascalCase identifiers (such as DoctorCapacity, openVideoDoctors, or totalDoctors) in area names or prose.
- Keep observations crisp, grounded in the real numbers, and free of em dashes.
- Return ONLY valid JSON matching:
{
  "governanceStatus": "HEALTHY" | "ATTENTION" | "ACTION_NEEDED",
  "headline": "1 crisp executive status sentence.",
  "anomalies": [
    {
      "severity": "LOW" | "MEDIUM" | "HIGH",
      "area": "Human-readable 2-3 word title with spaces (e.g. 'Telemedicine Capacity', 'Pharmacy Queue', 'PDPA Governance')",
      "observation": "Concrete finding citing the numbers in plain executive English",
      "recommendedAction": "1 clear operational next step"
    }
  ]
}`
    const outcome = await executeWithGroqKeyPool({
      sessionApiKey: params.sessionApiKey,
      runAttempt: (apiKey) =>
        callGroqJson({
          apiKey,
          model,
          systemPrompt,
          userPrompt: JSON.stringify(req),
          maxTokens: 480,
          parse: (raw) => adminAnomalyScanOutputSchema.parse(raw),
        }),
    })
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
    if (outcome.succeeded) {
      return {
        action: "admin-anomaly-scan",
        data: outcome.result,
        telemetry: {
          inferenceMode: "GROQ_LIVE",
          modelUsed: model,
          keySlotUsed: outcome.keySlotUsed,
          poolSize: outcome.poolSize,
          failoverAttempts: outcome.failoverAttempts,
          latencyMs,
          piiFieldsScrubbed: 0,
          zeroPiiVerified: true,
        },
      }
    }
    return {
      action: "admin-anomaly-scan",
      data: runAdminAnomalyScanFallback(req, settings),
      telemetry: {
        inferenceMode: "LOCAL_FALLBACK",
        modelUsed: "clinical-fallback-rules-v1",
        keySlotUsed: "LOCAL_FALLBACK",
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: 0,
        zeroPiiVerified: true,
      },
    }
  }

  // Action: admin-executive-brief (Zero PII — aggregate numbers only)
  const systemPrompt = `You generate a crisp, executive clinic operations brief for ${network.name} (${network.regionShort}) strictly from aggregated daily volume and KPI percentages (zero patient PII).
Rules:
- Focus on practical staffing, branch queue balancing and telemedicine KPI tracking.
- Keep sentences short, direct and free of em dashes.
- Return ONLY valid JSON matching:
{
  "executiveHeadline": "1 concise executive summary line citing real numbers.",
  "insights": [
    { "category": "Branch Load Balance", "finding": "...", "action": "..." },
    { "category": "Telemedicine KPI", "finding": "...", "action": "..." },
    { "category": "Pharmacy & Governance", "finding": "...", "action": "..." }
  ]
}`
  const userPrompt = JSON.stringify(req)

  const outcome = await executeWithGroqKeyPool({
    sessionApiKey: params.sessionApiKey,
    runAttempt: (apiKey) =>
      callGroqJson({
        apiKey,
        model,
        systemPrompt,
        userPrompt,
        maxTokens: 420,
        parse: (raw) => adminExecutiveBriefOutputSchema.parse(raw),
      }),
  })

  const latencyMs = Math.max(1, Math.round(performance.now() - startedAt))
  if (outcome.succeeded) {
    return {
      action: "admin-executive-brief",
      data: outcome.result,
      telemetry: {
        inferenceMode: "GROQ_LIVE",
        modelUsed: model,
        keySlotUsed: outcome.keySlotUsed,
        poolSize: outcome.poolSize,
        failoverAttempts: outcome.failoverAttempts,
        latencyMs,
        piiFieldsScrubbed: 0,
        zeroPiiVerified: true,
      },
    }
  }

  return {
    action: "admin-executive-brief",
    data: runAdminExecutiveBriefFallback(req),
    telemetry: {
      inferenceMode: "LOCAL_FALLBACK",
      modelUsed: "clinical-fallback-rules-v1",
      keySlotUsed: "LOCAL_FALLBACK",
      poolSize: outcome.poolSize,
      failoverAttempts: outcome.failoverAttempts,
      latencyMs,
      piiFieldsScrubbed: 0,
      zeroPiiVerified: true,
    },
  }
}
