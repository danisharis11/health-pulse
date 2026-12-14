/**
 * Malaysia PDPA 2010 Privacy-by-Design PII De-Identification Layer
 * Strips personal identifiers (NRIC, phone numbers, emails, explicit names,
 * MRN codes) before any clinical text leaves the server to Groq Cloud API.
 */

export interface RedactedSpan {
  category: string
  replacement: string
  maskedPreview: string
}

export interface PiiScrubResult {
  sanitizedText: string
  scrubbedCount: number
  redactedCategories: string[]
  redactedSpans: RedactedSpan[]
}

function maskTokenPreview(raw: string, category: string): string {
  const cleaned = raw.trim()
  if (category === "Email Address") {
    const [local, domain] = cleaned.split("@")
    return `${(local || "*").slice(0, 2)}***@${domain || "***"}`
  }
  if (category === "Self-Identified Name") {
    return "[Name Masked]"
  }
  if (cleaned.length <= 4) return "****"
  return `${cleaned.slice(0, 3)}***${cleaned.slice(-2)}`
}

const PII_PATTERNS: Array<{
  category: string
  regex: RegExp
  replacement: string
}> = [
  {
    category: "Malaysian NRIC",
    regex: /\b\d{6}-?\d{2}-?\d{4}\b/g,
    replacement: "[REDACTED_NRIC]",
  },
  {
    category: "Phone Number",
    regex: /(?:\+?60|0)1[0-9][-\s]?\d{3,4}[-\s]?\d{4}\b/g,
    replacement: "[REDACTED_PHONE]",
  },
  {
    category: "Landline Number",
    regex: /(?:\+?60|0)[3-9][-\s]?\d{3,4}[-\s]?\d{4}\b/g,
    replacement: "[REDACTED_PHONE]",
  },
  {
    category: "Email Address",
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    replacement: "[REDACTED_EMAIL]",
  },
  {
    category: "Patient MRN",
    regex: /\bHC-PT-\d{3,6}\b/gi,
    replacement: "[REDACTED_MRN]",
  },
  {
    category: "Self-Identified Name",
    // Only match explicit name introductions followed by strictly Capitalized proper names
    // (never bare Malay pronoun "saya" + lowercase verbs/clauses like "saya tiada sakit dada").
    regex:
      /\b(?:[Mm]y\s+[Nn]ame\s+[Ii]s|[Nn]ama\s+[Ss]aya|[Ss]aya\s+[Bb]ernama|[Ii]\s+[Aa]m|[Ii]'m)\s+(?!Patient\b|Doctor\b|Here\b|Care\b|Having\b|Feeling\b|Taking\b|Asking\b|Looking\b|Not\b|Very\b|Still\b|Just\b)([A-Z][a-z]{2,}(?:\s+(?:bin|binti|a\/l|a\/p|[A-Z][a-z]{2,})){0,3})/g,
    replacement: "Patient [REDACTED_NAME]",
  },
]

export function scrubClinicalPii(rawInput: string): PiiScrubResult {
  let sanitized = rawInput
  let totalScrubbed = 0
  const categories = new Set<string>()
  const redactedSpans: RedactedSpan[] = []

  for (const rule of PII_PATTERNS) {
    const matches = sanitized.match(rule.regex)
    if (matches && matches.length > 0) {
      totalScrubbed += matches.length
      categories.add(rule.category)
      for (const token of matches) {
        redactedSpans.push({
          category: rule.category,
          replacement: rule.replacement,
          maskedPreview: maskTokenPreview(token, rule.category),
        })
      }
      sanitized = sanitized.replace(rule.regex, rule.replacement)
    }
  }

  return {
    sanitizedText: sanitized.trim(),
    scrubbedCount: totalScrubbed,
    redactedCategories: Array.from(categories),
    redactedSpans,
  }
}
