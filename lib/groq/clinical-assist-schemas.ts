import { z } from "zod"

/**
 * Strict Zod Schemas for Zero-PII Clinical Assist Endpoints (Features A, B, C, E)
 * Notice: No request schema accepts patient names, NRIC numbers, phone numbers, or MRNs.
 */

export const doctorVisitSummaryRequestSchema = z.object({
  action: z.literal("doctor-visit-summary"),
  icd10Code: z.string().trim().min(2).max(16),
  diagnosisTitle: z.string().trim().min(2).max(160),
  clinicalNotes: z.string().trim().min(5).max(2000),
  vitals: z.object({
    bloodPressure: z.string().trim().max(32),
    heartRateBpm: z.union([z.number(), z.string()]),
    temperatureC: z.union([z.number(), z.string()]),
    spo2Percent: z.union([z.number(), z.string()]),
  }),
  medications: z
    .array(
      z.object({
        name: z.string().trim().max(120),
        dosage: z.string().trim().max(60),
        frequency: z.string().trim().max(80),
        durationDays: z.number().int().min(1).max(365),
      })
    )
    .max(12)
    .default([]),
})

export const doctorEmrDigestRequestSchema = z.object({
  action: z.literal("doctor-emr-digest"),
  ageBand: z.string().trim().min(2).max(32),
  allergies: z
    .array(
      z.object({
        allergen: z.string().trim().max(100),
        severity: z.enum(["MILD", "MODERATE", "SEVERE"]),
      })
    )
    .max(12)
    .default([]),
  records: z
    .array(
      z.object({
        branchCode: z.string().trim().max(24),
        dateLabel: z.string().trim().max(40),
        icd10Code: z.string().trim().max(16),
        diagnosisTitle: z.string().trim().max(160),
        bloodPressure: z.string().trim().max(32).optional(),
        clinicalNotes: z.string().trim().max(800),
      })
    )
    .min(1)
    .max(15),
})

export const pharmacyCounselingRequestSchema = z.object({
  action: z.literal("pharmacy-counseling"),
  items: z
    .array(
      z.object({
        medicationName: z.string().trim().min(2).max(120),
        genericClass: z.string().trim().max(100),
        dosage: z.string().trim().max(60),
        frequency: z.string().trim().max(80),
        durationDays: z.number().int().min(1).max(365),
        instructions: z.string().trim().max(240),
      })
    )
    .min(1)
    .max(12),
  allergyClasses: z.array(z.string().trim().max(80)).max(12).default([]),
})

export const adminExecutiveBriefRequestSchema = z.object({
  action: z.literal("admin-executive-brief"),
  branchScopeLabel: z.string().trim().min(2).max(100),
  branchVolumes: z
    .array(
      z.object({
        code: z.string().trim().max(16),
        name: z.string().trim().max(100),
        dailyConsults: z.number().int().min(0).max(5000),
      })
    )
    .min(1)
    .max(10),
  teleconsultSharePct: z.number().min(0).max(100),
  targetTeleconsultPct: z.number().min(0).max(100).default(35),
  dispensedCount: z.number().int().min(0),
  pendingCount: z.number().int().min(0),
  triageDistribution: z
    .array(
      z.object({
        label: z.string().trim().max(60),
        pct: z.number().min(0).max(100),
      })
    )
    .max(8)
    .default([]),
  auditEventCount: z.number().int().min(0),
})

export const patientRecordExplainerRequestSchema = z.object({
  action: z.literal("patient-record-explainer"),
  icd10Code: z.string().trim().min(2).max(16),
  diagnosisTitle: z.string().trim().min(2).max(160),
  summaryForPatient: z.string().trim().max(800),
  vitals: z
    .object({
      bloodPressure: z.string().trim().max(32).optional(),
      heartRateBpm: z.union([z.number(), z.string()]).optional(),
      temperatureC: z.union([z.number(), z.string()]).optional(),
      spo2Percent: z.union([z.number(), z.string()]).optional(),
    })
    .optional(),
  medications: z.array(z.string().trim().max(180)).max(10).default([]),
})

export const doctorAmbientSoapRequestSchema = z.object({
  action: z.literal("doctor-ambient-soap"),
  rawShorthand: z.string().trim().min(5).max(1600),
  vitals: z
    .object({
      bloodPressure: z.string().trim().max(32).optional(),
      heartRateBpm: z.union([z.number(), z.string()]).optional(),
      temperatureC: z.union([z.number(), z.string()]).optional(),
      spo2Percent: z.union([z.number(), z.string()]).optional(),
    })
    .optional(),
  priorBpReadings: z.array(z.string().trim().max(32)).max(6).default([]),
  allergies: z.array(z.string().trim().max(120)).max(10).default([]),
  icd10Catalog: z
    .array(
      z.object({
        code: z.string().trim().max(16),
        title: z.string().trim().max(160),
      })
    )
    .max(30)
    .default([]),
})

export const pharmacyInteractionCheckRequestSchema = z.object({
  action: z.literal("pharmacy-interaction-check"),
  items: pharmacyCounselingRequestSchema.shape.items,
  allergyClasses: z.array(z.string().trim().max(100)).max(12).default([]),
  allergyOverrideReason: z.string().trim().max(300).optional(),
})

export const adminAnomalyScanRequestSchema = z.object({
  action: z.literal("admin-anomaly-scan"),
  branchScopeLabel: z.string().trim().min(2).max(100),
  targetTeleconsultPct: z.number().min(0).max(100).default(35),
  hospitalShort: z.string().trim().min(2).max(24).optional(),
  emergencyNumber: z.string().trim().min(2).max(12).optional(),
  branches: z
    .array(
      z.object({
        code: z.string().trim().max(16),
        name: z.string().trim().max(100),
        activeVisits: z.number().int().min(0),
        teleconsultVisits: z.number().int().min(0),
        pendingRx: z.number().int().min(0),
        openVideoDoctors: z.number().int().min(0),
        totalDoctors: z.number().int().min(0),
      })
    )
    .min(1)
    .max(10),
  emergencyTriageCount: z.number().int().min(0),
  allergyOverrideCount: z.number().int().min(0),
  cancelledVisitCount: z.number().int().min(0),
  auditActionCounts: z.record(z.string(), z.number().int().min(0)).default({}),
})

export const clinicalAssistRequestSchema = z.discriminatedUnion("action", [
  doctorVisitSummaryRequestSchema,
  doctorEmrDigestRequestSchema,
  pharmacyCounselingRequestSchema,
  adminExecutiveBriefRequestSchema,
  patientRecordExplainerRequestSchema,
  doctorAmbientSoapRequestSchema,
  pharmacyInteractionCheckRequestSchema,
  adminAnomalyScanRequestSchema,
])

/**
 * API route input schema supporting EITHER Supabase entity IDs (patientId / prescriptionId / branchId)
 * for direct server-side DB resolution OR legacy manual payloads for offline/fallback compatibility.
 */
export const doctorEmrDigestApiInputSchema = z.object({
  action: z.literal("doctor-emr-digest"),
  patientId: z.string().trim().min(1).max(64).optional(),
  actorDoctorId: z.string().trim().min(1).max(64).optional(),
  ageBand: z.string().trim().min(2).max(32).optional(),
  allergies: doctorEmrDigestRequestSchema.shape.allergies.optional(),
  records: doctorEmrDigestRequestSchema.shape.records.optional(),
})

export const pharmacyCounselingApiInputSchema = z.object({
  action: z.literal("pharmacy-counseling"),
  prescriptionId: z.string().trim().min(1).max(64).optional(),
  items: pharmacyCounselingRequestSchema.shape.items.optional(),
  allergyClasses: pharmacyCounselingRequestSchema.shape.allergyClasses.optional(),
})

export const adminExecutiveBriefApiInputSchema = z.object({
  action: z.literal("admin-executive-brief"),
  branchId: z.string().trim().min(1).max(64).optional(),
  branchScopeLabel: z.string().trim().min(2).max(100).optional(),
  branchVolumes: adminExecutiveBriefRequestSchema.shape.branchVolumes.optional(),
  teleconsultSharePct: z.number().min(0).max(100).optional(),
  targetTeleconsultPct: z.number().min(0).max(100).default(35),
  dispensedCount: z.number().int().min(0).optional(),
  pendingCount: z.number().int().min(0).optional(),
  triageDistribution:
    adminExecutiveBriefRequestSchema.shape.triageDistribution.optional(),
  auditEventCount: z.number().int().min(0).optional(),
})

export const patientRecordExplainerApiInputSchema = z.object({
  action: z.literal("patient-record-explainer"),
  recordId: z.string().trim().min(1).max(64),
})

export const doctorAmbientSoapApiInputSchema = z.object({
  action: z.literal("doctor-ambient-soap"),
  rawShorthand: z.string().trim().min(5).max(1600),
  patientId: z.string().trim().max(64).optional(),
  vitals: doctorAmbientSoapRequestSchema.shape.vitals,
})

export const pharmacyInteractionCheckApiInputSchema = z.object({
  action: z.literal("pharmacy-interaction-check"),
  prescriptionId: z.string().trim().min(1).max(64),
})

export const adminAnomalyScanApiInputSchema = z.object({
  action: z.literal("admin-anomaly-scan"),
  branchId: z.string().trim().max(64).optional(),
})

export const clinicalAssistApiInputSchema = z.discriminatedUnion("action", [
  doctorVisitSummaryRequestSchema,
  doctorEmrDigestApiInputSchema,
  pharmacyCounselingApiInputSchema,
  adminExecutiveBriefApiInputSchema,
  patientRecordExplainerApiInputSchema,
  doctorAmbientSoapApiInputSchema,
  pharmacyInteractionCheckApiInputSchema,
  adminAnomalyScanApiInputSchema,
])

export type ClinicalAssistRequest = z.infer<typeof clinicalAssistRequestSchema>
export type ClinicalAssistApiInput = z.infer<typeof clinicalAssistApiInputSchema>
export type DoctorVisitSummaryRequest = z.infer<typeof doctorVisitSummaryRequestSchema>
export type DoctorEmrDigestRequest = z.infer<typeof doctorEmrDigestRequestSchema>
export type PharmacyCounselingRequest = z.infer<typeof pharmacyCounselingRequestSchema>
export type AdminExecutiveBriefRequest = z.infer<typeof adminExecutiveBriefRequestSchema>
export type PatientRecordExplainerRequest = z.infer<
  typeof patientRecordExplainerRequestSchema
>
export type DoctorAmbientSoapRequest = z.infer<
  typeof doctorAmbientSoapRequestSchema
>
export type PharmacyInteractionCheckRequest = z.infer<
  typeof pharmacyInteractionCheckRequestSchema
>
export type AdminAnomalyScanRequest = z.infer<
  typeof adminAnomalyScanRequestSchema
>

// Structured JSON outputs validated strictly from Groq responses
export const doctorVisitSummaryOutputSchema = z.object({
  summaryEn: z.string().min(10).max(600),
  summaryBm: z.string().min(10).max(600),
  soap: z.object({
    subjective: z.string().min(4).max(300),
    objective: z.string().min(4).max(300),
    assessment: z.string().min(4).max(300),
    plan: z.string().min(4).max(350),
  }),
})

export const doctorEmrDigestOutputSchema = z.object({
  headlineTrend: z.string().min(10).max(240),
  bulletHighlights: z.array(z.string().min(5).max(220)).min(1).max(4),
  safetyWatchouts: z.array(z.string().min(5).max(220)).min(1).max(3),
})

export const pharmacyCounselingOutputSchema = z.object({
  summaryEn: z.string().min(10).max(500),
  summaryBm: z.string().min(10).max(500),
  keyPrecautions: z.array(z.string().min(5).max(220)).min(2).max(4),
  missedDoseEn: z.string().min(8).max(260),
  missedDoseBm: z.string().min(8).max(260),
})

export const adminExecutiveBriefOutputSchema = z.object({
  executiveHeadline: z.string().min(10).max(240),
  insights: z
    .array(
      z.object({
        category: z.string().min(2).max(48),
        finding: z.string().min(8).max(260),
        action: z.string().min(8).max(260),
      })
    )
    .min(2)
    .max(4),
})

export const patientRecordExplainerOutputSchema = z.object({
  plainSummaryEn: z.string().min(10).max(520),
  plainSummaryBm: z.string().min(10).max(520),
  vitalsNote: z.string().min(6).max(260),
  nextVisitQuestions: z.array(z.string().min(5).max(160)).min(2).max(3),
  disclaimer: z.string().min(10).max(260),
})

export const doctorAmbientSoapOutputSchema = z.object({
  structuredNotes: z.string().min(12).max(900),
  suggestedIcd10: z
    .array(
      z.object({
        code: z.string().min(2).max(16),
        title: z.string().min(2).max(160),
        rationale: z.string().min(5).max(180),
      })
    )
    .min(1)
    .max(2),
  vitalFlags: z.array(z.string().min(4).max(180)).max(3),
  followUpPrompts: z.array(z.string().min(5).max(180)).min(1).max(3),
})

export const pharmacyInteractionCheckOutputSchema = z.object({
  overallRisk: z.enum(["CLEAR", "CAUTION", "ALERT"]),
  headline: z.string().min(8).max(240),
  allergyFindings: z.array(z.string().min(5).max(220)).min(1).max(3),
  interactionAndTiming: z
    .array(
      z.object({
        medication: z.string().min(2).max(120),
        timingRule: z.string().min(3).max(120),
        note: z.string().min(5).max(220),
      })
    )
    .min(1)
    .max(6),
})

export const adminAnomalyScanOutputSchema = z.object({
  governanceStatus: z.enum(["HEALTHY", "ATTENTION", "ACTION_NEEDED"]),
  headline: z.string().min(8).max(240),
  anomalies: z
    .array(
      z.object({
        severity: z.enum(["LOW", "MEDIUM", "HIGH"]),
        area: z.string().min(2).max(60),
        observation: z.string().min(8).max(240),
        recommendedAction: z.string().min(8).max(240),
      })
    )
    .min(2)
    .max(4),
})

export type DoctorVisitSummaryOutput = z.infer<typeof doctorVisitSummaryOutputSchema>
export type DoctorEmrDigestOutput = z.infer<typeof doctorEmrDigestOutputSchema>
export type PharmacyCounselingOutput = z.infer<typeof pharmacyCounselingOutputSchema>
export type AdminExecutiveBriefOutput = z.infer<typeof adminExecutiveBriefOutputSchema>
export type PatientRecordExplainerOutput = z.infer<
  typeof patientRecordExplainerOutputSchema
>
export type DoctorAmbientSoapOutput = z.infer<
  typeof doctorAmbientSoapOutputSchema
>
export type PharmacyInteractionCheckOutput = z.infer<
  typeof pharmacyInteractionCheckOutputSchema
>
export type AdminAnomalyScanOutput = z.infer<
  typeof adminAnomalyScanOutputSchema
>
