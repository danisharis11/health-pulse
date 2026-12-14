import { NextResponse } from "next/server"

import { getServerSession, getSignedInAccounts } from "@/lib/supabase/session"
import { getSupabaseAdmin } from "@/lib/supabase/server"

export const dynamic = "force-dynamic"

export async function GET() {
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Database connection not configured." },
      { status: 503 }
    )
  }

  const session = await getServerSession(sb)
  if (!session) {
    return NextResponse.json(
      { ok: false, authenticated: false },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    )
  }

  const accounts = await getSignedInAccounts(sb, session.userId)

  return NextResponse.json(
    {
      ok: true,
      authenticated: true,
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
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}
