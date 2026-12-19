/**
 * Deterministic Clinical Emergency Red-Flag Guard
 * Runs BEFORE any LLM inference to guarantee zero hallucination risk
 * for life-threatening symptoms (aligned with ACM/IEEE Principle 1.03).
 */

export interface RedFlagEvaluation {
  triggered: boolean
  matchedFlags: string[]
}

const RED_FLAG_RULES: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "Acute Chest Pain or Pressure",
    pattern:
      /\b(chest pain|chest tightness|crushing chest|sakit dada|sesak dada|pain radiating to (?:left )?arm|jaw pain with chest)\b/i,
  },
  {
    label: "Severe Breathing Difficulty",
    pattern:
      /\b(cannot breathe|can't breathe|unable to breathe|severe breathing difficulty|severe shortness of breath|gasping for air|sesak nafas|susah bernafas|turning blue|cyanosis)\b/i,
  },
  {
    label: "Suspected Stroke Symptoms",
    pattern:
      /\b(facial droop|face drooping|slurred speech|sudden weakness(?:\s+on one side)?|arm numbness one side|cannot move one side|stroke)\b/i,
  },
  {
    label: "Uncontrolled Bleeding or Trauma",
    pattern:
      /\b(severe bleeding|uncontrolled bleeding|coughing up blood|vomiting blood|pendarahan teruk|muntah darah)\b/i,
  },
  {
    label: "Loss of Consciousness or Seizure",
    pattern:
      /\b(unconscious|passed out|seizure|fits|sawan|pengsan|unresponsive)\b/i,
  },
  {
    label: "Suspected Anaphylaxis",
    pattern:
      /\b(throat swelling|swollen tongue|anaphylaxis|cannot swallow air|severe allergic (?:reaction|swelling)|facial swelling)\b/i,
  },
]

const NEGATION_PREFIX_PATTERN =
  /\b(?:no|not|without|denies|denied|deny|never|absent|negative for|free of|neither|nor|tiada|tidak ada|tak ada|tiada sebarang|bukan)\s+(?:any\s+|history of\s+|signs? of\s+|symptoms? of\s+|severe\s+|acute\s+|sudden\s+|crushing\s+)?$/i

function hasUnnegatedMatch(text: string, pattern: RegExp): boolean {
  const globalRegex = new RegExp(
    pattern.source,
    pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`
  )

  for (const match of text.matchAll(globalRegex)) {
    const startIdx = match.index ?? 0
    const windowStart = Math.max(0, startIdx - 48)
    const preceding = text.slice(windowStart, startIdx)
    // Only inspect within the same clause (stop at sentence boundaries or "but/however")
    const clauseParts = preceding.split(/[.;!\n]|\b(?:but|however|except|tetapi|namun)\b/i)
    const currentClause = clauseParts[clauseParts.length - 1] ?? ""

    if (!NEGATION_PREFIX_PATTERN.test(currentClause)) {
      return true
    }
  }

  return false
}

export function evaluateEmergencyRedFlags(
  symptomText: string,
  symptomChips: string[]
): RedFlagEvaluation {
  const chipText = symptomChips.join(" ")
  const matchedFlags: string[] = []

  for (const rule of RED_FLAG_RULES) {
    // Explicit Red-Flag chip selection always triggers; free text respects clinical negation ("no chest pain")
    if (
      rule.pattern.test(chipText) ||
      hasUnnegatedMatch(symptomText, rule.pattern)
    ) {
      matchedFlags.push(rule.label)
    }
  }

  return {
    triggered: matchedFlags.length > 0,
    matchedFlags,
  }
}
