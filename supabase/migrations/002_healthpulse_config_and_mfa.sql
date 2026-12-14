-- ============================================================================
-- HealthPulse Migration 002: Config Tables & Time-Bound Server 2FA Challenges
-- Adds public.symptom_catalog, public.clinic_settings, and public.mfa_challenges
-- Zero anon/authenticated access; RLS enabled on every public table.
-- ============================================================================

-- 15. SYMPTOM_CATALOG (Replaces hardcoded SYMPTOM_GROUPS in triage UI)
create table if not exists public.symptom_catalog (
  symptom_id text primary key,
  group_key text not null check (group_key in ('common', 'chronic', 'urgent')),
  group_title text not null,
  label text not null unique,
  is_urgent boolean not null default false,
  sort_order integer not null default 0 check (sort_order >= 0)
);

create index if not exists symptom_catalog_sort_idx
  on public.symptom_catalog (sort_order, symptom_id);

-- 16. CLINIC_SETTINGS (Single source of truth for network emergency, PDPA & hours)
create table if not exists public.clinic_settings (
  key text primary key,
  value_json jsonb not null,
  updated_at timestamptz not null default now()
);

-- 17. MFA_CHALLENGES (Server-generated 6-digit random 2FA OTPs, 5-minute TTL)
create table if not exists public.mfa_challenges (
  challenge_id text primary key,
  user_id text not null references public.users(user_id) on update cascade on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists mfa_challenges_user_id_idx
  on public.mfa_challenges (user_id);

create index if not exists mfa_challenges_expires_at_idx
  on public.mfa_challenges (expires_at);

-- ============================================================================
-- ROW LEVEL SECURITY & PRINCIPLE OF LEAST PRIVILEGE
-- ============================================================================
alter table public.symptom_catalog enable row level security;
alter table public.clinic_settings enable row level security;
alter table public.mfa_challenges enable row level security;

revoke all on table public.symptom_catalog from anon, authenticated;
revoke all on table public.clinic_settings from anon, authenticated;
revoke all on table public.mfa_challenges from anon, authenticated;
