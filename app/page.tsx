import { HealthPulseShell } from "@/components/layout/healthpulse-shell"
import { HealthPulseProvider } from "@/hooks/use-healthpulse"
import {
  fetchPublicClinicMetadata,
  fetchScopedHealthPulseState,
} from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import { getServerSession, getSignedInAccounts } from "@/lib/supabase/session"
import type {
  AuthenticatedUser,
  Branch,
  ClinicSettings,
  HealthPulseDatabaseState,
  SignedInAccountSummary,
} from "@/types/domain"

export const dynamic = "force-dynamic"

const EMPTY_CLINIC_SETTINGS: ClinicSettings = {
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
}

export default async function HomePage() {
  const sb = getSupabaseAdmin()

  let initialUser: AuthenticatedUser | null = null
  let initialAccounts: SignedInAccountSummary[] = []
  let initialState: HealthPulseDatabaseState | null = null
  let publicBranches: Branch[] = []
  let publicClinicSettings: ClinicSettings = EMPTY_CLINIC_SETTINGS

  if (sb) {
    try {
      const session = await getServerSession(sb)
      if (session) {
        initialUser = {
          userId: session.userId,
          branchId: session.branchId,
          email: session.email,
          fullName: session.fullName,
          role: session.role,
          phone: session.phone,
          patientId: session.patientId,
          doctorId: session.doctorId,
        }
        const [scopedState, accounts] = await Promise.all([
          fetchScopedHealthPulseState(sb, session),
          getSignedInAccounts(sb, session.userId),
        ])
        initialState = scopedState
        initialAccounts = accounts
        publicBranches = initialState.branches
        if (initialState.clinicSettings) {
          publicClinicSettings = initialState.clinicSettings
        }
      } else {
        const meta = await fetchPublicClinicMetadata(sb)
        publicBranches = meta.branches
        publicClinicSettings = meta.clinicSettings
      }
    } catch (err) {
      console.error("[HealthPulse SSR] Failed to hydrate from Supabase:", err)
    }
  }

  return (
    <HealthPulseProvider
      initialUser={initialUser}
      initialAccounts={initialAccounts}
      initialState={initialState}
      publicBranches={publicBranches}
      publicClinicSettings={publicClinicSettings}
    >
      <HealthPulseShell />
    </HealthPulseProvider>
  )
}
