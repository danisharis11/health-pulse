import assert from "node:assert/strict"
import test from "node:test"

import { ageToBand, FALLBACK_CLINIC_SETTINGS } from "../lib/clinic-defaults.ts"
import {
  checkAllergyConflict,
  findSafeAllergyAlternative,
  formatFrequencyBm,
  formatFrequencyPatient,
  formatRM,
  getSafeAllergyAlternative,
  roundPercentagesTo100,
  translateMedicationInstructionBm,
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

  // Regression: "(Penicillin-Safe)" qualifier in genericClass must NEVER false-flag as Penicillin conflict
  const safeMacrolide = checkAllergyConflict(
    "Azithromycin 250mg Tablet",
    "Macrolide Antibiotic (Penicillin-Safe)",
    allergies
  )
  assert.equal(safeMacrolide, null)
})

test("formatRM and roundPercentagesTo100 maintain exact clinical telemetry invariants", () => {
  assert.equal(formatRM(45), "RM 45.00")
  const pct = roundPercentagesTo100([1, 1, 1])
  assert.equal(
    pct.reduce((a, b) => a + b, 0),
    100
  )
})

test("evaluateEmergencyRedFlags matches all 4 urgent symptom catalog chips deterministically", () => {
  const chips = [
    "Chest pain / tightness",
    "Severe breathing difficulty",
    "Sudden weakness / slurred speech",
    "Severe allergic swelling",
  ]
  for (const chip of chips) {
    const res = evaluateEmergencyRedFlags("", [chip])
    assert.equal(res.triggered, true, `Expected urgent chip "${chip}" to trigger 999 guard`)
  }
})

test("translateMedicationInstructionBm derives BM dynamically without fabricating unprescribed numbers", () => {
  const noTempBm = translateMedicationInstructionBm(
    "Paracetamol 500mg Tablet",
    "Take 1-2 tablets every 6 hours if fever or ache.",
    5
  )
  assert.equal(noTempBm.includes("37.8"), false)
  assert.equal(noTempBm.includes("setiap 6 jam"), true)

  const withTempBm = translateMedicationInstructionBm(
    "Paracetamol 500mg Tablet",
    "Take 1 to 2 tablets every 6 hours if fever exceeds 38.2 C.",
    5
  )
  assert.equal(withTempBm.includes("38.2°C"), true)

  const customDaysBm = translateMedicationInstructionBm(
    "Amoxicillin 500mg Capsule",
    "Complete the full course. Do not skip doses.",
    5
  )
  assert.equal(customDaysBm.includes("5 hari"), true)
  assert.equal(customDaysBm.includes("7 hari"), false)

  assert.equal(formatFrequencyPatient("TDS PRN").includes("TDS"), false)
  assert.equal(formatFrequencyBm("OD").includes("pagi"), false)
})

test("findSafeAllergyAlternative dynamically selects conflict-free substitute from formulary", () => {
  const formulary = [
    { name: "Amoxicillin 500mg Capsule", genericClass: "Penicillin Antibiotic" },
    { name: "Azithromycin 250mg Tablet", genericClass: "Macrolide Antibiotic" },
    { name: "Paracetamol 500mg Tablet", genericClass: "Analgesic / Antipyretic" },
  ]
  const allergies = [
    { allergen: "Penicillin / Amoxicillin", severity: "SEVERE", reaction: "Anaphylaxis" },
  ]
  const alt = findSafeAllergyAlternative(
    "Penicillin / Amoxicillin",
    "Penicillin Antibiotic",
    formulary,
    allergies
  )
  assert.equal(alt?.name, "Azithromycin 250mg Tablet")
})

test("ageToBand and FALLBACK_CLINIC_SETTINGS maintain dynamic operational defaults", () => {
  assert.equal(ageToBand(8), "Under 12")
  assert.equal(ageToBand(21), "12-24")
  assert.equal(ageToBand(35), "25-44")
  assert.equal(ageToBand(52), "45-59")
  assert.equal(ageToBand(68), "60 and above")
  assert.equal(FALLBACK_CLINIC_SETTINGS.kpi_targets.targetTeleconsultPct, 35)
  assert.equal(FALLBACK_CLINIC_SETTINGS.billing_policy.platformFeeRm, 0)
  assert.equal(FALLBACK_CLINIC_SETTINGS.billing_policy.cancelFeeRm, 0)
  assert.equal(FALLBACK_CLINIC_SETTINGS.billing_policy.rescheduleFeeRm, 0)
})
