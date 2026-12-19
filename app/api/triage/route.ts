import { NextRequest, NextResponse } from "next/server"

import { parseJsonBody } from "@/lib/api/http"
import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { generateClinicalId } from "@/lib/format"
import { DEFAULT_GROQ_MODEL, runGroqClinicalTriage } from "@/lib/groq/client"
import { runDeterministicFallbackTriage } from "@/lib/groq/fallback-engine"
import {
  executeWithGroqKeyPool,
  getGroqPoolHealthSnapshot,
} from "@/lib/groq/key-pool"
import { scrubClinicalPii } from "@/lib/groq/pii-scrubber"
import { evaluateEmergencyRedFlags } from "@/lib/groq/red-flag-guard"
import { fetchClinicSettings, insertAuditLog } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession } from "@/lib/supabase/session"
import { triageRequestSchema } from "@/lib/validators/clinical"
import type { AuditLog, TriageApiResponse, TriageAssessment } from "@/types/domain"

export const dynamic = "force-dynamic"
export const maxDuration = 30

function buildClinicalDisclaimer(networkShort: string): string {
  return `Guidance only, not a diagnosis. A licensed ${networkShort} doctor will confirm your care.`
}

interface PatientConsentRow {
  patient_id: string
  user_id: string
  full_name: string
  primary_branch_id: string
  consent_triage_ai: boolean
}

async function persistTriageRecord(params: {
  patientRow: PatientConsentRow
  input: {
    symptomChips: string[]
    durationLabel: string
    ageBand: string
  }
  response: TriageApiResponse
  emergencyNumber: string
}): Promise<{
  savedAssessment: TriageAssessment
  savedAudit: AuditLog
  persistedToSupabase: true
}> {
  const sb = getSupabaseAdmin()!

  const assessment: TriageAssessment = {
    triage_id: generateClinicalId("tr"),
    patient_id: params.patientRow.patient_id,
    sanitized_symptoms: params.response.sanitizedSymptoms,
    symptom_chips: params.input.symptomChips,
    duration_label: params.input.durationLabel,
    age_band: params.input.ageBand,
    urgency_level: params.response.urgencyLevel,
    red_flag_triggered: params.response.redFlagTriggered,
    red_flag_reasons: params.response.redFlagReasons,
    recommended_specialty: params.response.recommendedSpecialty,
    clinical_summary: params.response.clinicalSummaryForDoctor,
    patient_guidance: params.response.patientGuidance,
    disclaimer: params.response.disclaimer,
    inference_mode: params.response.inferenceMode,
    model_used: params.response.modelUsed,
    latency_ms: params.response.latencyMs,
    pii_fields_scrubbed: params.response.piiFieldsScrubbed,
    scrubbed_categories: params.response.scrubbedCategories,
    redacted_spans: params.response.redactedSpans ?? [],
    clarifying_questions: params.response.clarifyingQuestions ?? [],
    key_slot_used: params.response.keySlotUsed,
    pool_size: params.response.poolSize,
    failover_attempts: params.response.failoverAttempts,
    imported_to_emr: false,
    created_at: new Date().toISOString(),
  }

  const { error: triageErr } = await sb.from("triage_assessments").insert({
    ...assessment,
    redacted_spans: assessment.redacted_spans ?? [],
    clarifying_questions: assessment.clarifying_questions ?? [],
    key_slot_used: assessment.key_slot_used ?? null,
    pool_size: assessment.pool_size ?? null,
    failover_attempts: assessment.failover_attempts ?? null,
  })

  if (triageErr) {
    throw new Error(`Failed to persist triage assessment: ${triageErr.message}`)
  }

  const urgencyAuditLabel: Record<TriageAssessment["urgency_level"], string> = {
    LOW: "Routine",
    MODERATE: "Moderate",
    HIGH: "High priority",
    EMERGENCY: `Emergency ${params.emergencyNumber}`,
  }
  const modeAuditLabel: Record<TriageAssessment["inference_mode"], string> = {
    GROQ_LIVE: "automated screening",
    RED_FLAG_GUARD: "emergency safety guard",
    LOCAL_FALLBACK: "clinical rules backup",
  }
  const redactedText =
    assessment.pii_fields_scrubbed === 1
      ? "1 personal detail"
      : `${assessment.pii_fields_scrubbed} personal details`

  const savedAudit = await insertAuditLog(sb, {
    actor_user_id: params.patientRow.user_id,
    actor_name: params.patientRow.full_name,
    actor_role: "PATIENT",
    branch_id: params.patientRow.primary_branch_id,
    action: "RUN_TRIAGE",
    target_entity: "TRIAGE_ASSESSMENTS",
    target_id: assessment.triage_id,
    details: `Symptom check completed (${urgencyAuditLabel[assessment.urgency_level]} via ${modeAuditLabel[assessment.inference_mode]}). ${redactedText} redacted before screening.`,
    created_at: assessment.created_at,
  })

  return {
    savedAssessment: assessment,
    savedAudit,
    persistedToSupabase: true,
  }
}

/**
 * Read-only server key pool health status (Clinic Admin only; ZERO secret keys exposed).
 */
export async function GET() {
  const sb = getSupabaseAdmin()
  if (sb) {
    const session = await getServerSession(sb)
    if (!session) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      )
    }
    if (session.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Clinic Admin role required." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      )
    }
  }
  const snapshot = getGroqPoolHealthSnapshot(DEFAULT_GROQ_MODEL)
  return NextResponse.json(snapshot, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  })
}

export async function POST(request: NextRequest) {
  const startedAt = performance.now()
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { error: "Database connection not configured." },
      { status: 503 }
    )
  }

  const session = await getServerSession(sb)
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to run symptom screening." },
      { status: 401 }
    )
  }
  if (session.role !== "PATIENT" || !session.patientId) {
    return NextResponse.json(
      { error: "Only signed-in patients can submit symptom pre-triage." },
      { status: 403 }
    )
  }

  const bodyRes = await parseJsonBody(request)
  if (!bodyRes.ok) return bodyRes.response

  try {
    const parsed = triageRequestSchema.safeParse(bodyRes.data)

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid clinical intake payload.",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      )
    }

    const input = parsed.data

    const [ptRes, settings] = await Promise.all([
      sb
        .from("patients")
        .select(
          "patient_id, user_id, full_name, primary_branch_id, consent_triage_ai"
        )
        .eq("patient_id", session.patientId)
        .maybeSingle(),
      fetchClinicSettings(sb).catch(() => null),
    ])

    if (ptRes.error || !ptRes.data) {
      return NextResponse.json(
        { error: "Authenticated patient profile could not be verified." },
        { status: 404 }
      )
    }

    const patientRow = ptRes.data as PatientConsentRow
    if (!patientRow.consent_triage_ai) {
      return NextResponse.json(
        {
          error:
            "Symptom check consent is turned off for your account. Enable it under Privacy to proceed.",
          code: "PDPA_CONSENT_REQUIRED",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      )
    }

    const resolvedSettings = settings ?? FALLBACK_CLINIC_SETTINGS
    const emergencyHospitalName =
      resolvedSettings.emergency_contact.hospitalName
    const emergencyRegion = resolvedSettings.emergency_contact.region
    const emergencyNumber = resolvedSettings.emergency_contact.emergencyNumber
    const clinicalDisclaimer = buildClinicalDisclaimer(
      resolvedSettings.network_profile.shortName
    )

    // STEP 1: PII De-Identification BEFORE any external processing
    const scrub = scrubClinicalPii(input.symptoms)

    // STEP 2: Deterministic Emergency Red-Flag Guard (bypasses LLM completely)
    const redFlag = evaluateEmergencyRedFlags(
      scrub.sanitizedText,
      input.symptomChips
    )

    if (redFlag.triggered) {
      const snapshot = getGroqPoolHealthSnapshot(DEFAULT_GROQ_MODEL)
      const baseResponse: TriageApiResponse = {
        sanitizedSymptoms: scrub.sanitizedText,
        urgencyLevel: "EMERGENCY",
        redFlagTriggered: true,
        redFlagReasons: redFlag.matchedFlags,
        recommendedSpecialty: `Emergency Department (${emergencyHospitalName})`,
        clinicalSummaryForDoctor: `EMERGENCY RED FLAG TRIGGERED (${redFlag.matchedFlags.join(", ")}). Patient directed to call ${emergencyNumber} or seek immediate emergency department care.`,
        patientGuidance: `Stop online booking immediately. Call ${emergencyNumber} or go to the nearest Emergency Department (${emergencyHospitalName}, ${emergencyRegion}) right away. Do not drive yourself if you feel faint or short of breath.`,
        disclaimer: clinicalDisclaimer,
        inferenceMode: "RED_FLAG_GUARD",
        modelUsed: "deterministic-red-flag-v1",
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        piiFieldsScrubbed: scrub.scrubbedCount,
        scrubbedCategories: scrub.redactedCategories,
        redactedSpans: scrub.redactedSpans,
        clarifyingQuestions: [],
        keySlotUsed: "RED_FLAG_GUARD",
        poolSize: snapshot.poolSize,
        failoverAttempts: 0,
      }

      const persisted = await persistTriageRecord({
        patientRow,
        input,
        response: baseResponse,
        emergencyNumber,
      })

      return NextResponse.json(
        { ...baseResponse, ...persisted },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      )
    }

    // STEP 3: Execute via Session BYOK (optional) or Server Round-Robin Key Pool + Auto-Failover
    const sessionHeaderKey = request.headers.get("x-groq-api-key")?.trim() || ""
    const requestedModel =
      request.headers.get("x-groq-model")?.trim() || DEFAULT_GROQ_MODEL

    const poolOutcome = await executeWithGroqKeyPool({
      sessionApiKey: sessionHeaderKey || undefined,
      runAttempt: (apiKey) =>
        runGroqClinicalTriage({
          apiKey,
          model: requestedModel,
          maxRetries: 0,
          sanitizedSymptoms: scrub.sanitizedText,
          symptomChips: input.symptomChips,
          durationLabel: input.durationLabel,
          ageBand: input.ageBand,
          gender: input.gender,
          clinicSettings: resolvedSettings,
        }),
    })

    if (poolOutcome.succeeded) {
      const groqResult = poolOutcome.result
      const baseResponse: TriageApiResponse = {
        sanitizedSymptoms: scrub.sanitizedText,
        urgencyLevel: groqResult.urgencyLevel,
        redFlagTriggered: false,
        redFlagReasons: [],
        recommendedSpecialty: groqResult.recommendedSpecialty,
        clinicalSummaryForDoctor: groqResult.clinicalSummaryForDoctor,
        patientGuidance: groqResult.patientGuidance,
        disclaimer: clinicalDisclaimer,
        inferenceMode: "GROQ_LIVE",
        modelUsed: groqResult.modelUsed,
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        piiFieldsScrubbed: scrub.scrubbedCount,
        scrubbedCategories: scrub.redactedCategories,
        redactedSpans: scrub.redactedSpans,
        clarifyingQuestions: groqResult.clarifyingQuestions,
        keySlotUsed: poolOutcome.keySlotUsed,
        poolSize: poolOutcome.poolSize,
        failoverAttempts: poolOutcome.failoverAttempts,
      }

      const persisted = await persistTriageRecord({
        patientRow,
        input,
        response: baseResponse,
        emergencyNumber,
      })

      return NextResponse.json(
        { ...baseResponse, ...persisted },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      )
    }

    // STEP 4: Deterministic Clinical Fallback (0% service outage guarantee)
    const fallback = runDeterministicFallbackTriage({
      sanitizedSymptoms: scrub.sanitizedText,
      symptomChips: input.symptomChips,
      durationLabel: input.durationLabel,
      ageBand: input.ageBand,
      clinicSettings: resolvedSettings,
    })

    const baseResponse: TriageApiResponse = {
      sanitizedSymptoms: scrub.sanitizedText,
      urgencyLevel: fallback.urgencyLevel,
      redFlagTriggered: false,
      redFlagReasons: [],
      recommendedSpecialty: fallback.recommendedSpecialty,
      clinicalSummaryForDoctor: fallback.clinicalSummaryForDoctor,
      patientGuidance: fallback.patientGuidance,
      disclaimer: clinicalDisclaimer,
      inferenceMode: "LOCAL_FALLBACK",
      modelUsed: "clinical-fallback-rules-v1",
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      piiFieldsScrubbed: scrub.scrubbedCount,
      scrubbedCategories: scrub.redactedCategories,
      redactedSpans: scrub.redactedSpans,
      clarifyingQuestions: fallback.clarifyingQuestions,
      keySlotUsed: "LOCAL_FALLBACK",
      poolSize: poolOutcome.poolSize,
      failoverAttempts: poolOutcome.failoverAttempts,
    }

    const persisted = await persistTriageRecord({
      patientRow,
      input,
      response: baseResponse,
      emergencyNumber,
    })

    return NextResponse.json(
      { ...baseResponse, ...persisted },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    )
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Unable to process clinical triage request."
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
