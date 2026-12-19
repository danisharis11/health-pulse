import type { ClinicSettings } from "@/types/domain"

export const AGE_BANDS = [
  "Under 12",
  "12-24",
  "25-44",
  "45-59",
  "60 and above",
] as const

export type AgeBand = (typeof AGE_BANDS)[number]

export function ageToBand(age: number): AgeBand {
  if (age < 12) return "Under 12"
  if (age < 25) return "12-24"
  if (age < 45) return "25-44"
  if (age < 60) return "45-59"
  return "60 and above"
}

/**
 * Single source of truth for offline/crash-boundary fallback clinic settings.
 * Live runtime values are hydrated from PostgreSQL `public.clinic_settings`.
 */
export const FALLBACK_CLINIC_SETTINGS: ClinicSettings = {
  emergency_contact: {
    hospitalName: "Hospital Sultanah Nora Ismail",
    hospitalShort: "HSNI",
    phone: "07-436 3000",
    emergencyNumber: "999",
    region: "Batu Pahat, Johor",
  },
  pdpa_policy: {
    version: "PDPA-2026.1",
    retentionYears: 7,
    consentNotice:
      "Explicit opt-in required under Malaysia Personal Data Protection Act 2010",
  },
  operating_hours: {
    defaultHours: "8:00 AM - 10:00 PM Daily",
    timezone: "Asia/Kuala_Lumpur",
  },
  kpi_targets: {
    targetTeleconsultPct: 35,
  },
  network_profile: {
    name: "Harmoni Care Polyclinic Network",
    shortName: "Harmoni Care",
    regionShort: "Batu Pahat",
    pharmacyName: "Harmoni Care Pharmacy",
  },
  billing_policy: {
    platformFeeRm: 0,
    cancelFeeRm: 0,
    rescheduleFeeRm: 0,
  },
}
