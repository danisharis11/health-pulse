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
  // Strip explicit safe/exclusion qualifiers (e.g. "Penicillin-Safe", "Non-NSAID", "Sulfa-Free")
  // so safe substitutes are never false-flagged as allergen matches.
  const sanitizedClass = genericClass
    .toLowerCase()
    .replace(/\bnon[- ]?[a-z0-9-]+\b/g, " ")
    .replace(/\b[a-z0-9-]+[- ]?(safe|free)\b/g, " ")
  const medLower = `${medicationName.toLowerCase()} ${sanitizedClass}`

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
 * Dynamically locate a class-matched conflict-free substitute from the live clinic formulary.
 * Never hardcodes drug names — inspects genericClass + checks against all patient allergies.
 */
export function findSafeAllergyAlternative<
  T extends { name: string; genericClass: string },
>(
  allergen: string,
  genericClass: string,
  formulary: readonly T[],
  allergies: Array<{ allergen: string; severity: string; reaction: string }>
): T | null {
  const combined = `${allergen} ${genericClass}`.toLowerCase()
  const isAntibiotic = /(penicillin|amoxicillin|beta-lactam|antibiotic|sulfa)/.test(
    combined
  )
  const isAnalgesic = /(aspirin|nsaid|ibuprofen|diclofenac|analgesic|pain)/.test(
    combined
  )

  const candidates = formulary.filter((med) => {
    if (checkAllergyConflict(med.name, med.genericClass, allergies)) {
      return false
    }
    const cls = med.genericClass.toLowerCase()
    if (isAntibiotic) return cls.includes("antibiotic")
    if (isAnalgesic) return /(analgesic|antipyretic|pain)/.test(cls)
    return false
  })

  return candidates[0] ?? null
}

/**
 * Class-matched safe medication substitution helper (fallback when formulary list is unavailable).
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

/**
 * Shorten official clinic branch names cleanly without hardcoding specific sites.
 */
export function formatBranchShort(name?: string): string {
  if (!name) return ""
  return name
    .replace(/\s+Main Polyclinic\s*\(HQ\)/i, " (HQ)")
    .replace(/\s+Town Centre Clinic/i, " Town Centre")
    .replace(/\s+Community Clinic/i, "")
    .replace(/\s+Clinic$/i, "")
    .trim()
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
 * Natural Bahasa Melayu dosage frequency translation (zero English leakage, zero assumed meal/time).
 */
export function formatFrequencyBm(frequency: string): string {
  const upper = frequency.trim().toUpperCase()
  if (upper.startsWith("TDS PRN")) return "sehingga 3 kali sehari jika perlu"
  if (upper.startsWith("OD")) return "1 kali sehari"
  if (upper.startsWith("BD")) return "2 kali sehari"
  if (upper.startsWith("TDS")) return "3 kali sehari"
  if (upper.startsWith("QID")) return "4 kali sehari"
  if (upper.startsWith("ON")) return "1 kali setiap malam sebelum tidur"
  if (upper.startsWith("PRN")) return "jika perlu"
  return "mengikut arahan label dos klinik"
}

function translateClauseToBm(sentence: string, durationDays?: number): string {
  const raw = sentence.trim().replace(/\.$/, "")
  if (!raw) return ""
  const lower = raw.toLowerCase()

  // Pattern 1: Day 1 loading dose + Days 2 to N maintenance
  const loadingMatch =
    /take\s+(\d+)\s+(tablets?|capsules?)\s+on\s+day\s+1,?\s+then\s+(\d+)\s+(tablets?|capsules?)\s+daily\s+(?:on\s+)?days?\s+(\d+)\s*(?:to|-)\s*(\d+)/i.exec(
      raw
    )
  if (loadingMatch) {
    const unit1 = loadingMatch[2].toLowerCase().startsWith("cap")
      ? "kapsul"
      : "biji"
    const unit2 = loadingMatch[4].toLowerCase().startsWith("cap")
      ? "kapsul"
      : "biji"
    return `Ambil ${loadingMatch[1]} ${unit1} pada Hari 1, kemudian ${loadingMatch[3]} ${unit2} sehari pada Hari ${loadingMatch[5]} hingga ${loadingMatch[6]}.`
  }

  // Pattern 2: Complete the full N-day course
  const courseMatch =
    /complete\s+(?:the\s+)?full\s+(?:(\d+)[- ]day\s+)?course/i.exec(raw)
  if (courseMatch) {
    const days = courseMatch[1] ? Number(courseMatch[1]) : durationDays
    return days
      ? `Habiskan kesemua dos selama ${days} hari.`
      : "Habiskan kesemua dos mengikut tempoh ditetapkan."
  }

  // Pattern 3: Do not skip / stop early
  if (/(do not skip|don't skip|do not stop early)/i.test(lower)) {
    return "Jangan langkau dos atau berhenti awal walaupun sudah rasa sihat."
  }

  // Pattern 4: Drowsiness precaution
  if (/may cause.*drowsiness/i.test(lower)) {
    return "Boleh menyebabkan rasa mengantuk ringan."
  }

  // Pattern 5: General "Take <dose> <timing> <condition>" translator
  const takeMatch =
    /^take\s+(\d+(?:\s*(?:to|-)\s*\d+)?)\s+(tablets?|capsules?|puffs?|ml|drops?)\s*(.*)$/i.exec(
      raw
    )
  if (takeMatch) {
    const qty = takeMatch[1].replace(/\s*(?:to|-)\s*/i, " hingga ")
    const unitRaw = takeMatch[2].toLowerCase()
    const unit = unitRaw.startsWith("cap")
      ? "kapsul"
      : unitRaw.startsWith("puff")
        ? "sedutan"
        : unitRaw.startsWith("drop")
          ? "titis"
          : unitRaw === "ml"
            ? "ml"
            : "biji"

    let rest = takeMatch[3].trim()
    const translatedParts: string[] = []

    const everyHours = /every\s+(\d+)\s+hours?/i.exec(rest)
    if (everyHours) {
      translatedParts.push(`setiap ${everyHours[1]} jam`)
      rest = rest.replace(everyHours[0], "").trim()
    }

    const minsBeforeBreakfast = /(\d+)\s+minutes?\s+before\s+breakfast/i.exec(
      rest
    )
    if (minsBeforeBreakfast) {
      translatedParts.push(
        `${minsBeforeBreakfast[1]} minit sebelum sarapan pagi`
      )
      rest = rest.replace(minsBeforeBreakfast[0], "").trim()
    } else if (/before\s+breakfast/i.test(rest)) {
      translatedParts.push("sebelum sarapan pagi")
      rest = rest.replace(/before\s+breakfast/i, "").trim()
    }

    if (/after\s+breakfast\s+and\s+dinner/i.test(rest)) {
      translatedParts.push("selepas sarapan dan makan malam")
      rest = rest.replace(/after\s+breakfast\s+and\s+dinner/i, "").trim()
    } else if (/after\s+meals?|with\s+food/i.test(rest)) {
      translatedParts.push("selepas makan")
      rest = rest.replace(/after\s+meals?|with\s+food/i, "").trim()
    } else if (/before\s+meals?/i.test(rest)) {
      translatedParts.push("sebelum makan")
      rest = rest.replace(/before\s+meals?/i, "").trim()
    }

    if (/with\s+or\s+without\s+food/i.test(rest)) {
      translatedParts.push("sebelum atau selepas makan")
      rest = rest.replace(/with\s+or\s+without\s+food/i, "").trim()
    }

    if (/every\s+morning/i.test(rest)) {
      translatedParts.push("setiap pagi")
      rest = rest.replace(/every\s+morning/i, "").trim()
    } else if (/at\s+bedtime|every\s+night/i.test(rest)) {
      translatedParts.push("sebelum tidur")
      rest = rest.replace(/at\s+bedtime|every\s+night/i, "").trim()
    }

    // Condition clauses — preserve exact clinical thresholds (never invent numbers!)
    const feverTemp =
      /if\s+fever\s+exceeds\s+(\d+(?:\.\d+)?)\s*°?\s*c(?:\s+or\s+(pain|ache))?/i.exec(
        rest
      )
    if (feverTemp) {
      const extra = feverTemp[2] ? " atau sakit" : ""
      translatedParts.push(`jika demam melebihi ${feverTemp[1]}°C${extra}`)
    } else if (/if\s+fever\s+or\s+(?:pain|ache)\s+persists/i.test(rest)) {
      translatedParts.push("jika demam atau sakit berlarutan")
    } else if (/if\s+fever\s+or\s+(?:pain|ache)/i.test(rest)) {
      translatedParts.push("jika demam atau sakit")
    } else if (/for\s+nasal\s+congestion/i.test(rest)) {
      translatedParts.push("untuk melegakan hidung tersumbat")
    } else if (/for\s+(?:allergy|itch(?:ing)?|rash)/i.test(rest)) {
      translatedParts.push("untuk melegakan alahan atau gatal")
    } else if (/for\s+pain/i.test(rest)) {
      translatedParts.push("jika sakit")
    } else if (/if\s+needed|when\s+needed/i.test(rest)) {
      translatedParts.push("jika perlu")
    }

    const tail = translatedParts.length > 0 ? ` ${translatedParts.join(" ")}` : ""
    return `Ambil ${qty} ${unit}${tail}.`
  }

  return "Ikut arahan dos pada label ubat klinik dengan tepat."
}

/**
 * Dynamic Bahasa Melayu medication instruction translator for pharmacy slips.
 * Derives faithfully from the actual prescribed English instructions and duration —
 * never hardcodes drug names or fabricates temperatures/days not ordered by the doctor.
 */
export function translateMedicationInstructionBm(
  _medicationName: string,
  englishInstructions: string,
  durationDays?: number
): string {
  const cleaned = englishInstructions.trim()
  if (!cleaned) {
    return "Ikut arahan ahli farmasi pada label ubat."
  }

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)

  const translated = sentences
    .map((s) => translateClauseToBm(s, durationDays))
    .filter(Boolean)

  // Deduplicate identical fallback phrases
  const unique = translated.filter((line, idx) => translated.indexOf(line) === idx)
  return unique.join(" ") || "Ikut arahan dos pada label ubat klinik dengan tepat."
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
