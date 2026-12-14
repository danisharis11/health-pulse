-- ============================================================================
-- HealthPulse Migration 003: Real Server-Side Sessions (httpOnly Token Hashes)
-- Replaces client-side role switching with database-backed revocable sessions.
-- Zero anon/authenticated access; RLS enabled.
-- ============================================================================

create table if not exists public.user_sessions (
  session_id text primary key,
  user_id text not null references public.users(user_id) on update cascade on delete cascade,
  token_hash text not null unique,
  role text not null check (role in ('PATIENT', 'DOCTOR', 'PHARMACIST', 'ADMIN')),
  user_agent text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists user_sessions_user_id_idx
  on public.user_sessions (user_id);

create index if not exists user_sessions_expires_at_idx
  on public.user_sessions (expires_at);

alter table public.user_sessions enable row level security;

revoke all on table public.user_sessions from anon, authenticated;
