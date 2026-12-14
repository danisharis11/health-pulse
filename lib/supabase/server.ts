import "server-only"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

let cachedAdminClient: SupabaseClient | null = null
let cachedSignature = ""

export function getSupabaseServerConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || ""
  const secretKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    ""
  return { url, secretKey }
}

export function isSupabaseServerConfigured(): boolean {
  const { url, secretKey } = getSupabaseServerConfig()
  return Boolean(url && secretKey && !secretKey.includes("your_server_only"))
}

/**
 * Server-only Supabase admin client used exclusively inside Next.js API Route Handlers.
 * Never imported by client components; enforces server-mediated access over zero-anon RLS.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const { url, secretKey } = getSupabaseServerConfig()
  if (!url || !secretKey || secretKey.includes("your_server_only")) {
    return null
  }

  const signature = `${url}:${secretKey.slice(0, 12)}`
  if (cachedAdminClient && cachedSignature === signature) {
    return cachedAdminClient
  }

  cachedAdminClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
  cachedSignature = signature
  return cachedAdminClient
}
