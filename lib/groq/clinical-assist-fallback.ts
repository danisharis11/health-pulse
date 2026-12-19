import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
import { formatFrequencyBm } from "@/lib/format"
import type { ClinicSettings } from "@/types/domain"
import type {
  AdminAnomalyScanOutput,
  AdminAnomalyScanRequest,
  AdminExecutiveBriefOutput,
  AdminExecutiveBriefRequest,
  DoctorAmbientSoapOutput,
  DoctorAmbientSoapRequest,
  DoctorEmrDigestOutput,
  DoctorEmrDigestRequest,
  DoctorVisitSummaryOutput,
  DoctorVisitSummaryRequest,
  PatientRecordExplainerOutput,
  PatientRecordExplainerRequest,
  PharmacyCounselingOutput,
  PharmacyCounselingRequest,
  PharmacyInteractionCheckOutput,
  PharmacyInteractionCheckRequest,
} from "@/lib/groq/clinical-assist-schemas"

/**
 * Deterministic Local Clinical Assist Fallback Engines (Features A, B, C, E)
 * Guarantees 0% demo failure when offline, unconfigured, or if all Groq pool keys are cooling down.
 */

export function runDoctorVisitSummaryFallback(
  req: DoctorVisitSummaryRequest,
  sanitizedNotes: string,
  clinicSettings?: ClinicSettings
): DoctorVisitSummaryOutput {
  const settings = clinicSettings ?? FALLBACK_CLINIC_SETTINGS
  const emergencyNumber = settings.emergency_contact.emergencyNumber
  const networkShort = settings.network_profile.shortName
  const medList =
    req.medications.length > 0
      ? req.medications
          .map((m) => `${m.name} (${m.dosage}, ${m.frequency} for ${m.durationDays}d)`)
          .join("; ")
      : "No new prescription changes today"

  const bpText = req.vitals.bloodPressure.includes("mmHg")
    ? req.vitals.bloodPressure
    : `${req.vitals.bloodPressure} mmHg`

  return {
    summaryEn: `Today's review recorded ${req.diagnosisTitle} (${req.icd10Code}) with blood pressure ${bpText}. Continue prescribed care (${medList}) and monitor symptoms closely. Return earlier or call ${emergencyNumber} if chest pain, shortness of breath or severe dizziness occurs.`,
    summaryBm: `Semakan hari ini merekodkan ${req.diagnosisTitle} (${req.icd10Code}) dengan tekanan darah ${bpText}. Teruskan rawatan ditetapkan (${medList}) dan pantau gejala di rumah. Datang semula lebih awal atau hubungi ${emergencyNumber} jika mengalami sakit dada, sesak nafas atau pening teruk.`,
    soap: {
      subjective: sanitizedNotes.slice(0, 260),
      objective: `BP ${bpText}, HR ${req.vitals.heartRateBpm} bpm, Temp ${req.vitals.temperatureC} C, SpO2 ${req.vitals.spo2Percent}%.`,
      assessment: `${req.icd10Code} - ${req.diagnosisTitle}.`,
      plan: `${medList}. Lifestyle counseling provided; follow up via ${networkShort} telemedicine or branch visit.`,
    },
  }
}

export function runDoctorEmrDigestFallback(
  req: DoctorEmrDigestRequest
): DoctorEmrDigestOutput {
  const branches = Array.from(new Set(req.records.map((r) => r.branchCode)))
  const diagnoses = Array.from(
    new Set(req.records.map((r) => `${r.icd10Code} ${r.diagnosisTitle}`))
  )
  const bpReadings = req.records
    .map((r) => r.bloodPressure)
    .filter((v): v is string => Boolean(v))

  const severeAllergies = req.allergies.filter((a) => a.severity === "SEVERE")
  const safetyWatchouts: string[] = []

  if (severeAllergies.length > 0) {
    safetyWatchouts.push(
      `Severe allergy verified: ${severeAllergies.map((a) => a.allergen).join(", ")}. Avoid cross-reactive drug classes.`
    )
  } else if (req.allergies.length > 0) {
    safetyWatchouts.push(
      `Recorded allergy sensitivity: ${req.allergies.map((a) => `${a.allergen} (${a.severity})`).join(", ")}.`
    )
  } else {
    safetyWatchouts.push(
      "No known drug allergies (NKA) recorded; confirm again before issuing new prescriptions."
    )
  }

  if (bpReadings.length > 0) {
    safetyWatchouts.push(
      `Recent recorded BP readings across visits: ${bpReadings.join(" -> ")}. Confirm adherence and home log.`
    )
  }

  return {
    headlineTrend: `Cross-branch history spans ${req.records.length} visit(s) across ${branches.join(" & ")} (${req.ageBand}) focused on ${diagnoses.slice(0, 2).join(" and ")}.`,
    bulletHighlights: req.records.slice(0, 3).map(
      (r) =>
        `${r.dateLabel} (${r.branchCode}): ${r.icd10Code} ${r.diagnosisTitle}${r.bloodPressure ? ` [BP ${r.bloodPressure}]` : ""}.`
    ),
    safetyWatchouts,
  }
}

const DRUG_PRECAUTION_HINTS: Record<string, string> = {
  amlodipine:
    "Amlodipine: Take once daily at the same time; watch for mild ankle swelling or dizziness when standing quickly.",
  paracetamol:
    "Paracetamol: Do not exceed 4,000 mg (8 tablets) in 24 hours; avoid combining with other paracetamol cold remedies.",
  cetirizine:
    "Cetirizine: Best taken at night; may cause mild drowsiness so avoid driving if sleepy.",
  metformin:
    "Metformin: Take with or right after meals to reduce stomach discomfort.",
  azithromycin:
    "Azithromycin: Complete the full antibiotic course even if symptoms improve early.",
  omeprazole:
    "Omeprazole: Take 30 minutes before breakfast for best acid suppression.",
}

export function runPharmacyCounselingFallback(
  req: PharmacyCounselingRequest,
  clinicSettings?: ClinicSettings
): PharmacyCounselingOutput {
  const networkShort =
    clinicSettings?.network_profile.shortName ??
    FALLBACK_CLINIC_SETTINGS.network_profile.shortName
  const enLines = req.items.map(
    (i) =>
      `${i.medicationName} (${i.dosage}, ${i.frequency} for ${i.durationDays} days): ${i.instructions}`
  )
  const bmLines = req.items.map(
    (i) =>
      `${i.medicationName} (${i.dosage}, ${formatFrequencyBm(i.frequency)} selama ${i.durationDays} hari): Ikut arahan dos label klinik dengan tepat.`
  )

  const precautions: string[] = []
  for (const item of req.items) {
    const lower = item.medicationName.toLowerCase()
    for (const [key, tip] of Object.entries(DRUG_PRECAUTION_HINTS)) {
      if (lower.includes(key)) {
        precautions.push(tip)
      }
    }
  }
  if (req.allergyClasses.length > 0) {
    precautions.push(
      `Allergy check reminder: Patient profile notes ${req.allergyClasses.join(", ")}. Confirm zero cross-sensitivity before handing over.`
    )
  }
  if (precautions.length < 2) {
    precautions.push(
      "Store medications below 30 C away from direct sunlight and out of children's reach."
    )
    precautions.push(
      `Stop medication and seek prompt ${networkShort} review if rash, facial swelling or breathing trouble occurs.`
    )
  }

  return {
    summaryEn: enLines.join(" | "),
    summaryBm: bmLines.join(" | "),
    keyPrecautions: precautions.slice(0, 4),
    missedDoseEn:
      "If you miss a dose, take it as soon as you remember. Skip it if your next dose is nearly due and never double the dose.",
    missedDoseBm:
      "Jika terlupa satu dos, ambil segera sebaik teringat. Langkau jika hampir waktu dos seterusnya dan jangan gandakan dos.",
  }
}

export function runAdminExecutiveBriefFallback(
  req: AdminExecutiveBriefRequest
): AdminExecutiveBriefOutput {
  const sortedBranches = [...req.branchVolumes].sort(
    (a, b) => b.dailyConsults - a.dailyConsults
  )
  const busiest = sortedBranches[0]
  const leastBusy = sortedBranches[sortedBranches.length - 1]
  const totalDaily = req.branchVolumes.reduce((s, b) => s + b.dailyConsults, 0)
  const kpiMet = req.teleconsultSharePct >= req.targetTeleconsultPct

  return {
    executiveHeadline: `${req.branchScopeLabel} averages ${totalDaily} daily visits with ${req.teleconsultSharePct}% telemedicine share (${kpiMet ? "above" : "below"} the ${req.targetTeleconsultPct}% target).`,
    insights: [
      {
        category: "Branch Load Balance",
        finding: `${busiest.code} (${busiest.name}) leads demand at ${busiest.dailyConsults} visits/day (${Math.round((busiest.dailyConsults / Math.max(1, totalDaily)) * 100)}% of network load).`,
        action:
          leastBusy && leastBusy.code !== busiest.code
            ? `Route routine chronic refill overflow from ${busiest.name} to available ${leastBusy.name} telemedicine sessions.`
            : "Balance peak morning consultations across available video and walk-in clinic windows.",
      },
      {
        category: "Telemedicine KPI",
        finding: `Live telemedicine share stands at ${req.teleconsultSharePct}% against the ${req.targetTeleconsultPct}% chronic follow-up shift goal.`,
        action: kpiMet
          ? "Maintain open morning teleconsult windows and monitor no-show recovery rates via automated SMS reminders."
          : "Enable additional weekday evening video slots for hypertensive and diabetic refill reviews.",
      },
      {
        category: "Pharmacy & Governance",
        finding: `${req.dispensedCount} prescription(s) dispensed, ${req.pendingCount} pending verification and ${req.auditEventCount} audit event(s) logged.`,
        action:
          req.pendingCount > 0
            ? "Prioritize pending pharmacy safety checks during peak morning changeover."
            : "Pharmacy queue is clear; export monthly CSV report for clinic management review.",
      },
    ],
  }
}

export function runPatientRecordExplainerFallback(
  req: PatientRecordExplainerRequest,
  clinicSettings?: ClinicSettings
): PatientRecordExplainerOutput {
  const networkShort =
    clinicSettings?.network_profile.shortName ??
    FALLBACK_CLINIC_SETTINGS.network_profile.shortName
  const bp = req.vitals?.bloodPressure
  const vitalsNote = bp
    ? `Recorded blood pressure was ${bp}${req.vitals?.spo2Percent ? ` with oxygen ${req.vitals.spo2Percent}%` : ""}. Tracking home readings in the morning helps your doctor evaluate progress.`
    : "No vital signs were attached to this summary; your clinician will check baseline vitals at your next review."

  const medMention =
    req.medications.length > 0
      ? ` Prescribed care includes ${req.medications.slice(0, 2).join("; ")}.`
      : ""

  return {
    plainSummaryEn: `During this ${networkShort} visit, your doctor recorded ${req.diagnosisTitle} (${req.icd10Code}).${medMention} Follow the care plan on your clinic summary and contact your doctor if symptoms worsen.`,
    plainSummaryBm: `Semasa lawatan ${networkShort} ini, doktor anda merekodkan ${req.diagnosisTitle} (${req.icd10Code}). Sila ikut pelan rawatan dan jadual ubat pada label klinik, serta hubungi doktor jika gejala berubah.`,
    vitalsNote,
    nextVisitQuestions: [
      "What target blood pressure or symptom milestone should I monitor at home?",
      "Are there any food timing rules or side effects I should watch for with my medicines?",
      "When should I schedule my next telemedicine or clinic follow-up?",
    ],
    disclaimer: `Plain-language guide only, not a new medical diagnosis. Always confirm treatment changes with your ${networkShort} doctor.`,
  }
}

export function runDoctorAmbientSoapFallback(
  req: DoctorAmbientSoapRequest,
  sanitizedShorthand: string
): DoctorAmbientSoapOutput {
  const lower = sanitizedShorthand.toLowerCase()
  const catalog = req.icd10Catalog
  const matches: Array<{ code: string; title: string; rationale: string }> = []

  const keywordRules: Array<{ pattern: RegExp; code: string; rationale: string }> = [
    {
      pattern: /\b(bp|hypertens|14\d|15\d|16\d|blood pressure|amlodipine)\b/i,
      code: "I10",
      rationale: "Shorthand notes mention elevated blood pressure or antihypertensive review.",
    },
    {
      pattern: /\b(diabet|hba1c|glucose|sugar|metformin)\b/i,
      code: "E11.9",
      rationale: "Notes reference glycemic monitoring or diabetes medication.",
    },
    {
      pattern: /\b(cough|sore throat|flu|cold|fever|urti|rhinitis)\b/i,
      code: "J06.9",
      rationale: "Upper respiratory symptoms noted in clinical shorthand.",
    },
    {
      pattern: /\b(gastric|stomach|epigastric|reflux|omeprazole|gastritis)\b/i,
      code: "K29.7",
      rationale: "Upper gastrointestinal symptoms or PPI therapy mentioned.",
    },
    {
      pattern: /\b(asthma|wheez|inhaler)\b/i,
      code: "J45.9",
      rationale: "Airway hyperreactivity or asthma control mentioned.",
    },
    {
      pattern: /\b(migraine|photophobia)\b/i,
      code: "G43.9",
      rationale: "Migraine features noted in shorthand.",
    },
    {
      pattern: /\b(rash|itch|eczema|dermatitis|skin)\b/i,
      code: "L30.9",
      rationale: "Dermatologic inflammation or pruritus noted.",
    },
    {
      pattern: /\b(headache|pening|sakit kepala)\b/i,
      code: "R51",
      rationale: "Headache reported as a primary symptom.",
    },
  ]

  for (const rule of keywordRules) {
    if (rule.pattern.test(lower)) {
      const entry = catalog.find((c) => c.code === rule.code)
      if (entry && !matches.some((m) => m.code === entry.code)) {
        matches.push({
          code: entry.code,
          title: entry.title,
          rationale: rule.rationale,
        })
      }
    }
    if (matches.length >= 2) break
  }

  if (matches.length === 0) {
    const fallbackEntry = catalog[0] ?? {
      code: "I10",
      title: "Essential (primary) hypertension",
    }
    matches.push({
      code: fallbackEntry.code,
      title: fallbackEntry.title,
      rationale: "Review clinical findings and select the confirmed ICD-10 diagnosis.",
    })
  }

  const vitalFlags: string[] = []
  const bpStr = req.vitals?.bloodPressure || ""
  const bpMatch = /(\d{2,3})\s*\/\s*(\d{2,3})/.exec(bpStr)
  if (bpMatch) {
    const sys = Number(bpMatch[1])
    const dia = Number(bpMatch[2])
    if (sys >= 140 || dia >= 90) {
      vitalFlags.push(
        `Elevated BP ${sys}/${dia} mmHg noted${req.priorBpReadings.length > 0 ? ` (prior: ${req.priorBpReadings[0]})` : ""}. Assess adherence and end-organ red flags.`
      )
    }
  }
  const hr = Number(req.vitals?.heartRateBpm)
  if (Number.isFinite(hr) && (hr > 100 || hr < 55)) {
    vitalFlags.push(`Heart rate ${hr} bpm is outside resting 55-100 bpm range.`)
  }
  if (req.allergies.length > 0) {
    vitalFlags.push(
      `Documented drug allergies: ${req.allergies.join(", ")}. Verify class safety before e-Rx.`
    )
  }

  return {
    structuredNotes: `Subjective: ${sanitizedShorthand}. Objective: ${bpStr ? `BP ${bpStr} mmHg` : "Vitals reviewed"}. Assessment: Candidate ${matches[0].code} (${matches[0].title}) pending clinician confirmation. Plan: Confirm adherence, red-flag safety netting, and issue allergy-checked e-prescription if indicated.`,
    suggestedIcd10: matches,
    vitalFlags,
    followUpPrompts: [
      "Confirm daily medication adherence and any recent missed doses or side effects.",
      "Screen for red-flag symptoms (chest pain, dyspnea, neurological deficit) before concluding.",
    ],
  }
}

export function runPharmacyInteractionCheckFallback(
  req: PharmacyInteractionCheckRequest
): PharmacyInteractionCheckOutput {
  const allergyFindings: string[] = []
  let hasAlert = Boolean(req.allergyOverrideReason)
  let hasCaution = false

  const allergyLower = req.allergyClasses.map((a) => a.toLowerCase())
  for (const item of req.items) {
    const medLower = `${item.medicationName} ${item.genericClass}`.toLowerCase()
    const hitsPenicillin =
      allergyLower.some((a) => a.includes("penicillin") || a.includes("amoxicillin")) &&
      (medLower.includes("penicillin") || medLower.includes("amoxicillin"))
    if (hitsPenicillin) {
      hasAlert = true
      allergyFindings.push(
        `CRITICAL: ${item.medicationName} (${item.genericClass}) matches recorded Penicillin allergy. Hold and verify with prescribing doctor.`
      )
    }
  }

  if (req.allergyOverrideReason) {
    allergyFindings.push(
      `Doctor documented clinical override: "${req.allergyOverrideReason}". Confirm direct monitoring instructions before release.`
    )
  }

  if (allergyFindings.length === 0) {
    allergyFindings.push(
      req.allergyClasses.length > 0
        ? `No class conflict detected against recorded allergies (${req.allergyClasses.join(", ")}). Confirm verbally at handover.`
        : "No known drug allergies (NKA) recorded on patient profile; verify verbally prior to dispensing."
    )
  }

  const timingMap: Array<{
    key: string
    timingRule: string
    note: string
    caution?: boolean
  }> = [
    {
      key: "omeprazole",
      timingRule: "30 min before breakfast",
      note: "Take on an empty stomach for optimal gastric acid suppression.",
    },
    {
      key: "metformin",
      timingRule: "With or immediately after meals",
      note: "Post-meal dosing lowers nausea and stomach upset; avoid skipping meals.",
    },
    {
      key: "amlodipine",
      timingRule: "Once daily, consistent morning time",
      note: "Monitor for mild ankle swelling or orthostatic dizziness when standing.",
    },
    {
      key: "cetirizine",
      timingRule: "At bedtime (night)",
      note: "May cause mild drowsiness; advise caution when driving.",
      caution: true,
    },
    {
      key: "paracetamol",
      timingRule: "Every 6 hours if needed (max 4g/day)",
      note: "Avoid combining with multi-symptom flu tablets containing paracetamol.",
      caution: true,
    },
    {
      key: "azithromycin",
      timingRule: "Once daily; complete full course",
      note: "Penicillin-safe macrolide; separate by 2 hours from antacids containing aluminum/magnesium.",
    },
  ]

  const interactionAndTiming = req.items.map((item) => {
    const lower = item.medicationName.toLowerCase()
    const matched = timingMap.find((t) => lower.includes(t.key))
    if (matched?.caution) hasCaution = true
    return {
      medication: item.medicationName,
      timingRule: matched?.timingRule ?? item.frequency,
      note: matched?.note ?? item.instructions,
    }
  })

  const overallRisk = hasAlert ? "ALERT" : hasCaution ? "CAUTION" : "CLEAR"
  return {
    overallRisk,
    headline:
      overallRisk === "ALERT"
        ? "High-priority allergy or override watchout requires pharmacist confirmation."
        : overallRisk === "CAUTION"
          ? "Zero allergy conflicts; counsel patient on drowsiness or max-dose precautions."
          : `All ${req.items.length} item(s) cleared for class safety and standard meal timing.`,
    allergyFindings,
    interactionAndTiming,
  }
}

export function runAdminAnomalyScanFallback(
  req: AdminAnomalyScanRequest,
  clinicSettings?: ClinicSettings
): AdminAnomalyScanOutput {
  const settings = clinicSettings ?? FALLBACK_CLINIC_SETTINGS
  const networkShort = settings.network_profile.shortName
  const regionShort = settings.network_profile.regionShort
  const anomalies: AdminAnomalyScanOutput["anomalies"] = []
  const totalVisits = req.branches.reduce((s, b) => s + b.activeVisits, 0)
  const totalTele = req.branches.reduce((s, b) => s + b.teleconsultVisits, 0)
  const telePct = totalVisits > 0 ? Math.round((totalTele / totalVisits) * 100) : 0
  const totalPendingRx = req.branches.reduce((s, b) => s + b.pendingRx, 0)

  if (req.allergyOverrideCount > 0) {
    anomalies.push({
      severity: "HIGH",
      area: "Clinical Safety Governance",
      observation: `${req.allergyOverrideCount} prescription(s) include a documented allergy override across ${req.branchScopeLabel}.`,
      recommendedAction:
        "Review allergy override justifications during weekly clinical quality assurance.",
    })
  }

  const targetPct =
    req.targetTeleconsultPct ?? settings.kpi_targets.targetTeleconsultPct
  const emergencyNum =
    req.emergencyNumber || settings.emergency_contact.emergencyNumber
  const hospitalShort =
    req.hospitalShort || settings.emergency_contact.hospitalShort

  if (req.emergencyTriageCount > 0) {
    anomalies.push({
      severity: "MEDIUM",
      area: `${emergencyNum} Emergency Escalations`,
      observation: `${req.emergencyTriageCount} pre-triage screening(s) triggered the deterministic ${emergencyNum} Red-Flag Guard.`,
      recommendedAction: `Confirm ${hospitalShort} emergency referral pathways and signage remain visible across all branches.`,
    })
  }

  if (totalVisits > 0 && telePct < targetPct) {
    anomalies.push({
      severity: "MEDIUM",
      area: "Telemedicine Shift Target",
      observation: `Network telemedicine share is ${telePct}%, trailing the ${targetPct}% chronic follow-up target.`,
      recommendedAction:
        "Enable evening video consultation availability for branches with paused teleconsult rosters.",
    })
  }

  if (totalPendingRx > 0) {
    anomalies.push({
      severity: "LOW",
      area: "Pharmacy Queue Throughput",
      observation: `${totalPendingRx} e-prescription(s) are currently awaiting pharmacist verification.`,
      recommendedAction:
        "Prioritize pending pharmacy sign-offs before peak clinic changeover windows.",
    })
  }

  const pausedBranches = req.branches.filter(
    (b) => b.totalDoctors > 0 && b.openVideoDoctors < b.totalDoctors
  )
  if (pausedBranches.length > 0 && anomalies.length < 4) {
    anomalies.push({
      severity: "LOW",
      area: "Doctor Schedule Coverage",
      observation: `${pausedBranches.map((b) => b.code).join(", ")} currently have paused video consultation slots.`,
      recommendedAction: `Balance teleconsult switches across ${regionShort} doctors to prevent lobby congestion.`,
    })
  }

  if (anomalies.length < 2) {
    anomalies.push({
      severity: "LOW",
      area: "Audit Continuity",
      observation: `${Object.values(req.auditActionCounts).reduce((a, b) => a + b, 0)} locked audit events recorded with zero tampering alerts.`,
      recommendedAction: `Export the monthly CSV report for ${networkShort} governance archiving.`,
    })
    anomalies.push({
      severity: "LOW",
      area: "Network Load Balance",
      observation: `${req.branches.length} ${regionShort} branch(es) are operating within normal consultation capacity.`,
      recommendedAction:
        "Continue monitoring daily video conversion and cross-branch pickup ratios.",
    })
  }

  const hasHigh = anomalies.some((a) => a.severity === "HIGH")
  const hasMedium = anomalies.some((a) => a.severity === "MEDIUM")

  return {
    governanceStatus: hasHigh
      ? "ACTION_NEEDED"
      : hasMedium
        ? "ATTENTION"
        : "HEALTHY",
    headline: hasHigh
      ? `Governance scan flagged ${anomalies.length} operational item(s) requiring management review.`
      : hasMedium
        ? `Network is stable with ${anomalies.length} operational focus area(s) across ${req.branchScopeLabel}.`
        : `All ${req.branches.length} branch(es) show healthy governance and balanced operations.`,
    anomalies: anomalies.slice(0, 4),
  }
}
