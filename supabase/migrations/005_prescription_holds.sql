-- ============================================================================
-- HealthPulse Migration 005: Persistent Pharmacist Clinical Hold Metadata
-- Tracks pharmacist clinical holds on prescriptions across terminals & audits.
-- Zero anon/authenticated access; RLS already enabled on public.prescriptions.
-- ============================================================================

alter table public.prescriptions
  add column if not exists hold_reason text,
  add column if not exists held_by text,
  add column if not exists held_at timestamptz;
