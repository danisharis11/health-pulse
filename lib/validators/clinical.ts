import { z } from "zod"

export const triageRequestSchema = z.object({
  symptoms: z
    .string()
    .trim()
    .min(3, "Please describe your symptoms in at least 3 characters.")
    .max(1500, "Symptom description cannot exceed 1,500 characters."),
  symptomChips: z.array(z.string().max(60)).max(12).default([]),
  durationLabel: z.string().trim().min(1).max(60),
  ageBand: z.string().trim().min(1).max(30),
  gender: z.enum(["Male", "Female", "Prefer not to say"]).default("Male"),
  patientId: z.string().trim().min(1).max(64).optional(),
})

export const bookAppointmentSchema = z.object({
  patientId: z.string().min(1),
  doctorId: z.string().min(1),
  branchId: z.string().min(1),
  triageId: z.string().nullable().default(null),
  mode: z.enum(["TELEMEDICINE", "IN_CLINIC"]),
  scheduledDate: z.string().min(1),
  scheduledTime: z.string().min(1),
  reason: z.string().trim().min(3).max(400),
})

export const prescriptionItemInputSchema = z.object({
  medicationName: z.string().trim().min(2),
  genericClass: z.string().trim().min(2),
  dosage: z.string().trim().min(1),
  frequency: z.string().trim().min(1),
  durationDays: z.number().int().min(1).max(180),
  quantity: z.number().int().min(1).max(360),
  instructions: z.string().trim().min(2).max(200),
})

export const consultationSubmitSchema = z.object({
  appointmentId: z.string().min(1),
  doctorId: z.string().min(1),
  patientId: z.string().min(1),
  icd10Code: z.string().trim().min(2).max(12),
  diagnosisTitle: z.string().trim().min(3).max(150),
  summaryForPatient: z.string().trim().min(5).max(600),
  clinicalNotes: z.string().trim().min(5).max(2000),
  items: z.array(prescriptionItemInputSchema).min(0),
  allergyOverrideReason: z.string().nullable().default(null),
})

export const groqStructuredOutputSchema = z.object({
  urgencyLevel: z.enum(["LOW", "MODERATE", "HIGH"]),
  recommendedSpecialty: z.string().min(2).max(100),
  clinicalSummaryForDoctor: z.string().min(10).max(600),
  patientGuidance: z.string().min(10).max(500),
  clarifyingQuestions: z.array(z.string().min(4).max(90)).max(3).optional(),
})
