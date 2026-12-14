-- ============================================================================
-- HealthPulse Migration 004:
-- 1. Brute-force attempt tracking on public.mfa_challenges (max 5 wrong OTPs)
-- 2. Non-destructive emergency alert dismissal on public.triage_assessments
--    (preserves immutable clinical history & audit_logs target references)
-- ============================================================================

alter table public.mfa_challenges
  add column if not exists attempts integer not null default 0 check (attempts >= 0);

alter table public.triage_assessments
  add column if not exists emergency_dismissed_at timestamptz;
