import { NextResponse } from "next/server"

import { fetchScopedHealthPulseState } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import {
  attachVaultCookies,
  clearSessionCookie,
  revokeVaultSessions,
  toAccountSummaries,
} from "@/lib/supabase/session"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const sb = getSupabaseAdmin()

  let scope: "current" | "all" = "current"
  try {
    const text = await req.text()
    if (text.trim().length > 0) {
      const parsed = JSON.parse(text) as { scope?: string }
      if (parsed?.scope === "all") scope = "all"
    }
  } catch {
    // Empty or non-JSON body defaults cleanly to signing out current account
  }

  try {
    if (!sb) {
      const res = NextResponse.json(
        { ok: true, accounts: [] },
        { headers: { "Cache-Control": "no-store" } }
      )
      clearSessionCookie(res, req)
      return res
    }

    const { nextActive, remainingEntries } = await revokeVaultSessions(
      sb,
      scope
    )

    if (scope === "current" && nextActive) {
      let nextState = null
      try {
        nextState = await fetchScopedHealthPulseState(sb, nextActive.session)
      } catch (err) {
        console.error("[auth/logout] Fallback state hydration error:", err)
      }

      const accounts = toAccountSummaries(
        remainingEntries,
        nextActive.session.userId
      )
      const res = NextResponse.json(
        {
          ok: true,
          switchedTo: {
            userId: nextActive.session.userId,
            branchId: nextActive.session.branchId,
            email: nextActive.session.email,
            fullName: nextActive.session.fullName,
            role: nextActive.session.role,
            phone: nextActive.session.phone,
            patientId: nextActive.session.patientId,
            doctorId: nextActive.session.doctorId,
          },
          state: nextState,
          accounts,
        },
        { headers: { "Cache-Control": "no-store" } }
      )
      attachVaultCookies(
        res,
        nextActive.rawToken,
        remainingEntries.map((e) => e.rawToken),
        req
      )
      return res
    }

    const res = NextResponse.json(
      { ok: true, switchedTo: null, accounts: [] },
      { headers: { "Cache-Control": "no-store" } }
    )
    clearSessionCookie(res, req)
    return res
  } catch (err) {
    const res = NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Logout failed",
      },
      { status: 500 }
    )
    clearSessionCookie(res, req)
    return res
  }
}
