import { HealthPulseShell } from "@/components/layout/healthpulse-shell"
import { HealthPulseProvider } from "@/hooks/use-healthpulse"
import { FALLBACK_CLINIC_SETTINGS } from "@/lib/clinic-defaults"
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

export default async function HomePage() {
  const sb = getSupabaseAdmin()

  let initialUser: AuthenticatedUser | null = null
  let initialAccounts: SignedInAccountSummary[] = []
  let initialState: HealthPulseDatabaseState | null = null
  let publicBranches: Branch[] = []
  let publicClinicSettings: ClinicSettings = FALLBACK_CLINIC_SETTINGS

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
