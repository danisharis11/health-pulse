export function formatRM(amount: number): string {
  return `RM ${amount.toFixed(2)}`
}

export function formatShortTimestamp(isoString: string): string {
  try {
    const date = new Date(isoString)
    return date.toLocaleString("en-MY", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
  } catch {
    return isoString
  }
}

let clinicalIdSeq = 0

export function generateClinicalId(prefix: string): string {
  clinicalIdSeq = (clinicalIdSeq + 1) % 46656
  const num = Math.floor(1000 + Math.random() * 9000)
  const seq = clinicalIdSeq.toString(36).padStart(2, "0")
  return `${prefix}-${num}${seq}`
}

export function checkAllergyConflict(
  medicationName: string,
  genericClass: string,
  allergies: Array<{ allergen: string; severity: string; reaction: string }>
): { allergen: string; severity: string; reaction: string } | null {
  const medLower = `${medicationName} ${genericClass}`.toLowerCase()

  for (const allergy of allergies) {
    const tokens = allergy.allergen
      .toLowerCase()
      .split(/[/,\s]+/)
      .filter((t) => t.length >= 4)

    for (const token of tokens) {
      if (medLower.includes(token)) {
        return allergy
      }
    }
  }
  return null
}

/**
 * Class-matched safe medication substitution for allergy hard-stop conflicts.
 * Never suggests an antibiotic for non-antibiotic allergies (e.g. Aspirin/NSAID).
 */
export function getSafeAllergyAlternative(
  allergen: string,
  genericClass: string
): { medKeyword: string; label: string } | null {
  const combined = `${allergen} ${genericClass}`.toLowerCase()
  if (/(penicillin|amoxicillin|beta-lactam|antibiotic)/.test(combined)) {
    return {
      medKeyword: "azithromycin",
      label: "Azithromycin 250mg Tablet",
    }
  }
  if (/(aspirin|nsaid|ibuprofen|diclofenac|analgesic)/.test(combined)) {
    return {
      medKeyword: "paracetamol",
      label: "Paracetamol 500mg Tablet",
    }
  }
  return null
}

const PATRONYMIC_TOKENS = new Set(["bin", "binti", "bt", "b.", "a/l", "a/p"])

/**
 * Malaysian patronymic-aware short name formatter.
 * "Farid bin Sulaiman" -> "Farid S."
 * "Nor Aishah binti Rahman" -> "Nor Aishah R."
 * "Dr. Nurul Huda binti Azman" -> "Dr. Nurul Huda"
 */
export function formatShortName(fullName: string): string {
  const trimmed = fullName.trim()
  if (!trimmed) return ""

  const [mainPart, suffix] = trimmed.split(",").map((s) => s.trim())
  const tokens = mainPart.split(/\s+/).filter(Boolean)
  if (tokens.length <= 2) return trimmed

  const patronymicIdx = tokens.findIndex((t) =>
    PATRONYMIC_TOKENS.has(t.toLowerCase())
  )

  const hasHonorific = /^(dr\.?|puan|encik|prof\.?)$/i.test(tokens[0])
  if (patronymicIdx > 0) {
    const given = tokens.slice(0, patronymicIdx).join(" ")
    const fatherInitial = tokens[patronymicIdx + 1]?.[0]?.toUpperCase()
    if (hasHonorific) {
      return suffix ? `${given}, ${suffix}` : given
    }
    const base = fatherInitial ? `${given} ${fatherInitial}.` : given
    return suffix ? `${base}, ${suffix}` : base
  }

  const base = hasHonorific
    ? tokens.length <= 4
      ? tokens.join(" ")
      : tokens.slice(0, 3).join(" ")
    : `${tokens[0]} ${tokens[tokens.length - 1][0]?.toUpperCase() ?? ""}.`
  return suffix ? `${base}, ${suffix}` : base
}

/**
 * Derive crisp 2-letter initials skipping honorifics and patronymic connectors.
 */
export function getPersonInitials(fullName: string): string {
  const clean = fullName
    .split(",")[0]
    .replace(/^(dr\.?|puan|encik|prof\.?)\s+/i, "")
    .trim()
  const parts = clean
    .split(/\s+/)
    .filter((p) => p.length > 0 && !PATRONYMIC_TOKENS.has(p.toLowerCase()))
  if (parts.length === 0) return "HC"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

/**
 * Largest-remainder (Hamilton) rounding so percentage breakdowns always sum to exactly 100%.
 */
export function roundPercentagesTo100(counts: number[]): number[] {
  const total = counts.reduce((sum, n) => sum + Math.max(0, n), 0)
  if (total === 0) return counts.map(() => 0)

  const exact = counts.map((c) => (Math.max(0, c) / total) * 100)
  const floors = exact.map((e) => Math.floor(e))
  const remainder = 100 - floors.reduce((sum, f) => sum + f, 0)

  const ranked = exact
    .map((e, idx) => ({ idx, frac: e - floors[idx] }))
    .sort((a, b) => b.frac - a.frac)

  const result = [...floors]
  for (let i = 0; i < remainder && i < ranked.length; i++) {
    result[ranked[i].idx] += 1
  }
  return result
}

/**
 * Plain-English dosage frequency for patient-facing screens (NHS Content Style Guide — zero Latin shorthand).
 */
export function formatFrequencyPatient(frequency: string): string {
  const upper = frequency.trim().toUpperCase()
  if (upper.startsWith("TDS PRN")) return "Up to 3 times a day when needed"
  if (upper.startsWith("OD")) return "Once a day"
  if (upper.startsWith("BD")) return "Twice a day"
  if (upper.startsWith("TDS")) return "3 times a day"
  if (upper.startsWith("QID")) return "4 times a day"
  if (upper.startsWith("ON")) return "Once at night"
  if (upper.startsWith("PRN")) return "When needed"
  return frequency.trim()
}

/**
 * Expand shorthand clinical dosage frequencies into plain language for clinician & pharmacy review.
 */
export function formatFrequencyPlain(frequency: string): string {
  const trimmed = frequency.trim()
  if (trimmed.includes("(")) return trimmed
  const map: Record<string, string> = {
    OD: "OD (Once daily)",
    BD: "BD (Twice daily)",
    TDS: "TDS (3× daily)",
    QID: "QID (4× daily)",
    ON: "ON (At night)",
    "TDS PRN": "TDS PRN (3× daily as needed)",
    PRN: "PRN (As needed)",
  }
  return map[trimmed.toUpperCase()] ?? trimmed
}

/**
 * Natural Bahasa Melayu dosage frequency translation (zero English leakage).
 */
export function formatFrequencyBm(frequency: string): string {
  const upper = frequency.trim().toUpperCase()
  if (upper.startsWith("TDS PRN")) return "3 kali sehari jika perlu"
  if (upper.startsWith("OD")) return "1 kali sehari (waktu pagi)"
  if (upper.startsWith("BD")) return "2 kali sehari"
  if (upper.startsWith("TDS")) return "3 kali sehari"
  if (upper.startsWith("QID")) return "4 kali sehari"
  if (upper.startsWith("ON")) return "1 kali setiap malam sebelum tidur"
  if (upper.startsWith("PRN")) return "jika perlu"
  return "mengikut arahan label dos klinik"
}

/**
 * Natural Bahasa Melayu medication instruction helper for instant pharmacy slips.
 */
export function translateMedicationInstructionBm(
  medicationName: string,
  englishInstructions: string
): string {
  const lower = medicationName.toLowerCase()
  if (lower.includes("amlodipine")) {
    return "Ambil 1 biji setiap pagi sebelum atau selepas makan."
  }
  if (lower.includes("metformin")) {
    return "Ambil 1 biji selepas sarapan dan makan malam."
  }
  if (lower.includes("paracetamol")) {
    return "Ambil 1 hingga 2 biji setiap 6 jam jika demam melebihi 37.8°C atau sakit."
  }
  if (lower.includes("amoxicillin")) {
    return "Habiskan kesemua dos selama 7 hari. Jangan berhenti awal walaupun sudah rasa sihat."
  }
  if (lower.includes("azithromycin")) {
    return "Ambil 2 biji pada Hari 1, kemudian 1 biji sehari pada Hari 2 hingga 5."
  }
  if (lower.includes("omeprazole")) {
    return "Ambil 1 kapsul 30 minit sebelum sarapan pagi."
  }
  if (lower.includes("cetirizine")) {
    return "Ambil 1 biji sebelum tidur bagi melegakan selsema atau gatal. Boleh menyebabkan rasa mengantuk ringan."
  }
  return englishInstructions
    ? "Ikut arahan dos pada label klinik dengan tepat."
    : "Ikut arahan ahli farmasi pada label ubat."
}

/**
 * Current ISO date (YYYY-MM-DD) in Malaysia timezone (Asia/Kuala_Lumpur).
 */
export function getMalaysiaTodayIso(referenceDate: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(referenceDate)
}

/**
 * Generates N upcoming appointment booking dates starting today in Asia/Kuala_Lumpur.
 */
export function buildUpcomingMalaysiaDates(
  count = 4,
  referenceDate: Date = new Date()
): Array<{ iso: string; label: string }> {
  const todayIso = getMalaysiaTodayIso(referenceDate)
  const [y, m, d] = todayIso.split("-").map(Number)
  const baseUtc = new Date(Date.UTC(y, m - 1, d, 4, 0, 0)) // 12:00 MYT

  const dayMonthFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "2-digit",
    month: "short",
  })
  const weekdayFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "short",
  })

  const out: Array<{ iso: string; label: string }> = []
  for (let i = 0; i < count; i++) {
    const dt = new Date(baseUtc.getTime() + i * 86_400_000)
    const iso = getMalaysiaTodayIso(dt)
    const dm = dayMonthFmt.format(dt)
    const prefix =
      i === 0 ? "Today" : i === 1 ? "Tomorrow" : weekdayFmt.format(dt)
    out.push({ iso, label: `${prefix} · ${dm}` })
  }
  return out
}

/**
 * Calculates age in completed years from an ISO YYYY-MM-DD date of birth.
 */
export function computeAgeFromDob(dobIso: string, referenceDate: Date = new Date()): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso.trim())
  if (!match) return 30
  const birthYear = Number(match[1])
  const birthMonth = Number(match[2])
  const birthDay = Number(match[3])

  const todayIso = getMalaysiaTodayIso(referenceDate)
  const [curYear, curMonth, curDay] = todayIso.split("-").map(Number)

  let age = curYear - birthYear
  if (curMonth < birthMonth || (curMonth === birthMonth && curDay < birthDay)) {
    age -= 1
  }
  return Math.max(0, Math.min(120, age))
}

/**
 * Generates a realistic masked synthetic Malaysian MyKad format (YYMMDD-01-****) from DOB.
 */
export function buildMaskedIcFromDob(dobIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso.trim())
  if (!match) return "950101-01-****"
  const yy = match[1].slice(2)
  return `${yy}${match[2]}${match[3]}-01-****`
}
