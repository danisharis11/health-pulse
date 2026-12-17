import assert from "node:assert/strict"
import test from "node:test"

import {
  checkAllergyConflict,
  formatRM,
  getSafeAllergyAlternative,
  roundPercentagesTo100,
} from "../lib/format.ts"
import { runDeterministicFallbackTriage } from "../lib/groq/fallback-engine.ts"
import { scrubClinicalPii } from "../lib/groq/pii-scrubber.ts"
import { evaluateEmergencyRedFlags } from "../lib/groq/red-flag-guard.ts"

test("scrubClinicalPii strips Malaysian NRIC, phone, email, MRN, and explicit names", () => {
  const input =
    "My name is Farid bin Sulaiman, NRIC 800514-01-5521, MRN HC-PT-0104, call 012-7489201 or farid@harmoni.my about BP 146/92."
  const res = scrubClinicalPii(input)

  assert.equal(res.sanitizedText.includes("800514-01-5521"), false)
  assert.equal(res.sanitizedText.includes("012-7489201"), false)
  assert.equal(res.sanitizedText.includes("farid@harmoni.my"), false)
  assert.equal(res.sanitizedText.includes("HC-PT-0104"), false)
  assert.equal(res.sanitizedText.includes("Farid bin Sulaiman"), false)
  assert.equal(res.sanitizedText.includes("146/92"), true)
  assert.ok(res.scrubbedCount >= 5)
  assert.ok(res.redactedCategories.includes("Malaysian NRIC"))
  assert.ok(res.redactedCategories.includes("Phone Number"))
})

test("scrubClinicalPii does not over-redact Malay symptom clauses", () => {
  const input = "Saya tiada sakit dada tetapi batuk sejak 3 hari lepas."
  const res = scrubClinicalPii(input)

  assert.equal(res.scrubbedCount, 0)
  assert.equal(res.sanitizedText, input)
})

test("evaluateEmergencyRedFlags triggers 999 guard on acute cardiac/respiratory symptoms", () => {
  const res = evaluateEmergencyRedFlags(
    "Sudden crushing chest pain radiating to left arm for 20 minutes",
    []
  )
  assert.equal(res.triggered, true)
  assert.ok(res.matchedFlags.includes("Acute Chest Pain or Pressure"))
})

test("evaluateEmergencyRedFlags respects negated phrases in free text (EN & BM)", () => {
  const enRes = evaluateEmergencyRedFlags(
    "Mild headache and high BP 144/90, no chest pain or shortness of breath.",
    []
  )
  assert.equal(enRes.triggered, false)

  const bmRes = evaluateEmergencyRedFlags(
    "Demam ringan sejak semalam, tiada sakit dada dan tiada sesak nafas.",
    []
  )
  assert.equal(bmRes.triggered, false)
})

test("evaluateEmergencyRedFlags triggers when explicit red-flag chip is selected", () => {
  const res = evaluateEmergencyRedFlags("Feeling unwell today", [
    "Chest pain (Red-Flag test)",
  ])
  assert.equal(res.triggered, true)
})

test("runDeterministicFallbackTriage classifies chronic BP follow-up safely", () => {
  const res = runDeterministicFallbackTriage({
    sanitizedSymptoms:
      "Home blood pressure around 146/92 mmHg, need routine hypertension follow-up.",
    symptomChips: ["High BP reading"],
    durationLabel: "3-5 days",
    ageBand: "45-59",
  })

  assert.equal(res.urgencyLevel, "LOW")
  assert.equal(res.recommendedSpecialty, "Internal Medicine & Chronic Care")
  assert.ok(res.patientGuidance.length > 20)
})

test("runDeterministicFallbackTriage escalates high acute fever/BP to HIGH urgency", () => {
  const res = runDeterministicFallbackTriage({
    sanitizedSymptoms: "High fever 39.5 C with persistent vomiting since morning.",
    symptomChips: ["Fever (3 days)"],
    durationLabel: "1-2 days",
    ageBand: "30-44",
  })

  assert.equal(res.urgencyLevel, "HIGH")
  assert.equal(res.recommendedSpecialty, "Family Medicine")
})

test("checkAllergyConflict blocks Amoxicillin for Penicillin-allergic patients and recommends safe substitute", () => {
  const allergies = [
    {
      allergen: "Penicillin / Amoxicillin",
      severity: "Severe",
      reaction: "Anaphylaxis & Facial Swelling",
    },
  ]

  const conflict = checkAllergyConflict(
    "Amoxicillin 500mg Capsule",
    "Beta-Lactam Antibiotic",
    allergies
  )
  assert.notEqual(conflict, null)
  assert.equal(conflict?.severity, "Severe")

  const safeAlt = getSafeAllergyAlternative(
    conflict!.allergen,
    "Beta-Lactam Antibiotic"
  )
  assert.equal(safeAlt?.medKeyword, "azithromycin")

  const safeDrug = checkAllergyConflict(
    "Amlodipine 5mg Tablet",
    "Calcium Channel Blocker",
    allergies
  )
  assert.equal(safeDrug, null)
})

test("formatRM and roundPercentagesTo100 maintain exact clinical telemetry invariants", () => {
  assert.equal(formatRM(45), "RM 45.00")
  const pct = roundPercentagesTo100([1, 1, 1])
  assert.equal(
    pct.reduce((a, b) => a + b, 0),
    100
  )
})
