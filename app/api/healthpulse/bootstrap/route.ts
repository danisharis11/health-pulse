import { NextResponse } from "next/server"

import { fetchScopedHealthPulseState } from "@/lib/supabase/queries"
import { getServerSession, getSignedInAccounts } from "@/lib/supabase/session"
import { getSupabaseAdmin } from "@/lib/supabase/server"

export const dynamic = "force-dynamic"

export async function GET() {
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Supabase server connection not configured." },
      { status: 503 }
    )
  }

  const session = await getServerSession(sb)
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    )
  }

  try {
    const [state, accounts] = await Promise.all([
      fetchScopedHealthPulseState(sb, session),
      getSignedInAccounts(sb, session.userId),
    ])
    return NextResponse.json(
      {
        ok: true,
        mode: "SUPABASE_LIVE",
        region: "ap-southeast-1",
        user: {
          userId: session.userId,
          branchId: session.branchId,
          email: session.email,
          fullName: session.fullName,
          role: session.role,
          phone: session.phone,
          patientId: session.patientId,
          doctorId: session.doctorId,
        },
        accounts,
        state,
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load database state"
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}
