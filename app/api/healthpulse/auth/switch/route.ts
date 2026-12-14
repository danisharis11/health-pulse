import { NextResponse } from "next/server"
import { z } from "zod"

import { parseJsonBody } from "@/lib/api/http"
import { fetchScopedHealthPulseState } from "@/lib/supabase/queries"
import { getSupabaseAdmin } from "@/lib/supabase/server"
import {
  attachVaultCookies,
  resolveVaultSessions,
  toAccountSummaries,
} from "@/lib/supabase/session"

export const dynamic = "force-dynamic"

const SwitchAccountSchema = z.object({
  userId: z.string().trim().min(2).max(80),
})

export async function POST(req: Request) {
  const sb = getSupabaseAdmin()
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Database connection not configured." },
      { status: 503 }
    )
  }

  const bodyRes = await parseJsonBody(req)
  if (!bodyRes.ok) return bodyRes.response

  const parsed = SwitchAccountSchema.safeParse(bodyRes.data)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Select a valid signed-in account to switch to." },
      { status: 400 }
    )
  }

  try {
    const { entries } = await resolveVaultSessions(sb)
    const target = entries.find((e) => e.session.userId === parsed.data.userId)
    if (!target) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "That account is not signed in on this browser. Please sign in first.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      )
    }

    const scopedState = await fetchScopedHealthPulseState(sb, target.session)
    const accounts = toAccountSummaries(entries, target.session.userId)

    const res = NextResponse.json(
      {
        ok: true,
        user: {
          userId: target.session.userId,
          branchId: target.session.branchId,
          email: target.session.email,
          fullName: target.session.fullName,
          role: target.session.role,
          phone: target.session.phone,
          patientId: target.session.patientId,
          doctorId: target.session.doctorId,
        },
        state: scopedState,
        accounts,
      },
      { headers: { "Cache-Control": "no-store" } }
    )

    attachVaultCookies(
      res,
      target.rawToken,
      entries.map((e) => e.rawToken),
      req
    )
    return res
  } catch (err) {
    console.error("[auth/switch]", err)
    return NextResponse.json(
      { ok: false, error: "Unable to switch account right now." },
      { status: 500 }
    )
  }
}
