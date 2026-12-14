-- ============================================================================
-- HealthPulse PostgreSQL 17 Schema Migration (12 Core ERD Tables + 2 Catalogs)
-- Harmoni Care Polyclinic Network (Batu Pahat: BP-HQ, BP-TC, BP-SG)
-- Security: PDPA 2010, Append-Only Audit Trigger, Zero-Anon RLS, Indexed FKs
-- ============================================================================

-- 1. BRANCHES
create table if not exists public.branches (
  branch_id text primary key,
  code text not null unique,
  name text not null,
  address text not null,
  phone text not null,
  operating_hours text not null,
  is_pilot boolean not null default false
);

-- 2. USERS
create table if not exists public.users (
  user_id text primary key,
  branch_id text not null references public.branches(branch_id) on update cascade on delete restrict,
  email text not null unique,
  full_name text not null,
  role text not null check (role in ('PATIENT', 'DOCTOR', 'PHARMACIST', 'ADMIN')),
  phone text not null,
  password_hash text not null,
  mfa_required boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists users_branch_id_idx on public.users (branch_id);
create index if not exists users_role_idx on public.users (role);

-- 3. PATIENTS
create table if not exists public.patients (
  patient_id text primary key,
  user_id text not null unique references public.users(user_id) on update cascade on delete cascade,
  mrn text not null unique,
  full_name text not null,
  ic_masked text not null,
  date_of_birth date not null,
  age integer not null check (age >= 0 and age <= 130),
  gender text not null check (gender in ('Male', 'Female')),
  blood_type text not null,
  primary_branch_id text not null references public.branches(branch_id) on update cascade on delete restrict,
  allergies jsonb not null default '[]'::jsonb,
  pdpa_consent_at timestamptz,
  pdpa_consent_version text not null default 'PDPA-2026.1',
  consent_triage_ai boolean not null default false,
  consent_sms_reminders boolean not null default false
);

create index if not exists patients_primary_branch_id_idx on public.patients (primary_branch_id);

-- 4. DOCTORS
create table if not exists public.doctors (
  doctor_id text primary key,
  user_id text not null unique references public.users(user_id) on update cascade on delete cascade,
  branch_id text not null references public.branches(branch_id) on update cascade on delete restrict,
  full_name text not null,
  mmc_reg_no text not null unique,
  specialty text not null,
  consult_fee_rm numeric(10, 2) not null check (consult_fee_rm >= 0),
  teleconsult_enabled boolean not null default true,
  available_slots text[] not null default '{}'::text[],
  next_available_label text not null
);

create index if not exists doctors_branch_id_idx on public.doctors (branch_id);

-- 5. TRIAGE_ASSESSMENTS (Stores sanitized text only — zero raw PII)
create table if not exists public.triage_assessments (
  triage_id text primary key,
  patient_id text not null references public.patients(patient_id) on update cascade on delete cascade,
  sanitized_symptoms text not null,
  symptom_chips text[] not null default '{}'::text[],
  duration_label text not null,
  age_band text not null,
  urgency_level text not null check (urgency_level in ('LOW', 'MODERATE', 'HIGH', 'EMERGENCY')),
  red_flag_triggered boolean not null default false,
  red_flag_reasons text[] not null default '{}'::text[],
  recommended_specialty text not null,
  clinical_summary text not null,
  patient_guidance text not null,
  disclaimer text not null,
  inference_mode text not null check (inference_mode in ('GROQ_LIVE', 'LOCAL_FALLBACK', 'RED_FLAG_GUARD')),
  model_used text not null,
  latency_ms integer not null default 0 check (latency_ms >= 0),
  pii_fields_scrubbed integer not null default 0 check (pii_fields_scrubbed >= 0),
  scrubbed_categories text[] not null default '{}'::text[],
  redacted_spans jsonb not null default '[]'::jsonb,
  clarifying_questions text[] not null default '{}'::text[],
  key_slot_used text,
  pool_size integer,
  failover_attempts integer,
  imported_to_emr boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists triage_assessments_patient_created_idx
  on public.triage_assessments (patient_id, created_at desc);

-- 6. APPOINTMENTS (Partial unique index prevents double-booking UC-02 8a)
create table if not exists public.appointments (
  appointment_id text primary key,
  patient_id text not null references public.patients(patient_id) on update cascade on delete cascade,
  doctor_id text not null references public.doctors(doctor_id) on update cascade on delete restrict,
  branch_id text not null references public.branches(branch_id) on update cascade on delete restrict,
  triage_id text references public.triage_assessments(triage_id) on update cascade on delete set null,
  mode text not null check (mode in ('TELEMEDICINE', 'IN_CLINIC')),
  scheduled_date date not null,
  scheduled_time text not null,
  fee_rm numeric(10, 2) not null check (fee_rm >= 0),
  status text not null check (status in ('BOOKED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  reason text not null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists appointments_patient_id_idx on public.appointments (patient_id);
create index if not exists appointments_doctor_id_idx on public.appointments (doctor_id);
create index if not exists appointments_branch_id_idx on public.appointments (branch_id);
create index if not exists appointments_triage_id_idx on public.appointments (triage_id);
create unique index if not exists appointments_unique_booked_slot_idx
  on public.appointments (doctor_id, scheduled_date, scheduled_time)
  where status = 'BOOKED';

-- 7. CONSULTATIONS
create table if not exists public.consultations (
  consultation_id text primary key,
  appointment_id text not null references public.appointments(appointment_id) on update cascade on delete cascade,
  doctor_id text not null references public.doctors(doctor_id) on update cascade on delete restrict,
  patient_id text not null references public.patients(patient_id) on update cascade on delete cascade,
  webrtc_room_id text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  vitals jsonb not null,
  icd10_code text not null,
  diagnosis_summary text not null,
  clinical_notes text not null
);

create index if not exists consultations_appointment_id_idx on public.consultations (appointment_id);
create index if not exists consultations_doctor_id_idx on public.consultations (doctor_id);
create index if not exists consultations_patient_id_idx on public.consultations (patient_id);

-- 8. MEDICAL_RECORDS
create table if not exists public.medical_records (
  record_id text primary key,
  patient_id text not null references public.patients(patient_id) on update cascade on delete cascade,
  consultation_id text references public.consultations(consultation_id) on update cascade on delete set null,
  author_doctor_id text not null references public.doctors(doctor_id) on update cascade on delete restrict,
  author_doctor_name text not null,
  branch_id text not null references public.branches(branch_id) on update cascade on delete restrict,
  record_type text not null check (record_type in ('DIAGNOSIS', 'LAB_ATTACHMENT', 'FOLLOW_UP')),
  icd10_code text not null,
  diagnosis_title text not null,
  summary_for_patient text not null,
  clinical_notes text not null,
  vitals jsonb,
  created_at timestamptz not null default now()
);

create index if not exists medical_records_patient_created_idx
  on public.medical_records (patient_id, created_at desc);
create index if not exists medical_records_consultation_id_idx on public.medical_records (consultation_id);
create index if not exists medical_records_author_doctor_id_idx on public.medical_records (author_doctor_id);
create index if not exists medical_records_branch_id_idx on public.medical_records (branch_id);

-- 9. MESSAGES
create table if not exists public.messages (
  message_id text primary key,
  consultation_id text references public.consultations(consultation_id) on update cascade on delete set null,
  patient_id text not null references public.patients(patient_id) on update cascade on delete cascade,
  doctor_id text not null references public.doctors(doctor_id) on update cascade on delete restrict,
  sender_user_id text not null references public.users(user_id) on update cascade on delete restrict,
  sender_name text not null,
  sender_role text not null check (sender_role in ('PATIENT', 'DOCTOR', 'PHARMACIST', 'ADMIN')),
  body text not null,
  is_read boolean not null default false,
  sent_at timestamptz not null default now()
);

create index if not exists messages_thread_idx on public.messages (patient_id, doctor_id, sent_at);
create index if not exists messages_consultation_id_idx on public.messages (consultation_id);
create index if not exists messages_doctor_id_idx on public.messages (doctor_id);
create index if not exists messages_sender_user_id_idx on public.messages (sender_user_id);

-- 10. PRESCRIPTIONS
create table if not exists public.prescriptions (
  prescription_id text primary key,
  consultation_id text references public.consultations(consultation_id) on update cascade on delete set null,
  doctor_id text not null references public.doctors(doctor_id) on update cascade on delete restrict,
  doctor_name text not null,
  patient_id text not null references public.patients(patient_id) on update cascade on delete cascade,
  patient_name text not null,
  patient_mrn text not null,
  pharmacist_id text references public.users(user_id) on update cascade on delete set null,
  branch_id text not null references public.branches(branch_id) on update cascade on delete restrict,
  rx_code text not null unique,
  status text not null check (status in ('PENDING', 'VERIFIED', 'DISPENSED')),
  allergy_checked boolean not null default true,
  allergy_override_reason text,
  issued_at timestamptz not null default now(),
  dispensed_at timestamptz
);

create index if not exists prescriptions_consultation_id_idx on public.prescriptions (consultation_id);
create index if not exists prescriptions_doctor_id_idx on public.prescriptions (doctor_id);
create index if not exists prescriptions_patient_id_idx on public.prescriptions (patient_id);
create index if not exists prescriptions_pharmacist_id_idx on public.prescriptions (pharmacist_id);
create index if not exists prescriptions_branch_id_idx on public.prescriptions (branch_id);

-- 11. PRESCRIPTION_ITEMS
create table if not exists public.prescription_items (
  item_id text primary key,
  prescription_id text not null references public.prescriptions(prescription_id) on update cascade on delete cascade,
  medication_name text not null,
  generic_class text not null,
  dosage text not null,
  frequency text not null,
  duration_days integer not null check (duration_days > 0),
  quantity integer not null check (quantity > 0),
  instructions text not null
);

create index if not exists prescription_items_prescription_id_idx on public.prescription_items (prescription_id);

-- 12. AUDIT_LOGS (Append-Only PDPA 2010 Immutable Ledger)
create table if not exists public.audit_logs (
  audit_id text primary key,
  actor_user_id text not null references public.users(user_id) on update cascade on delete restrict,
  actor_name text not null,
  actor_role text not null check (actor_role in ('PATIENT', 'DOCTOR', 'PHARMACIST', 'ADMIN')),
  branch_id text not null references public.branches(branch_id) on update cascade on delete restrict,
  action text not null check (action in (
    'VIEW_EMR', 'UPDATE_EMR', 'CREATE_RX', 'DISPENSE_RX',
    'BOOK_APPT', 'CANCEL_APPT', 'RUN_TRIAGE',
    'UPDATE_PDPA_CONSENT', 'EXPORT_REPORT', 'TOGGLE_SCHEDULE'
  )),
  target_entity text not null,
  target_id text not null,
  details text not null,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_actor_user_id_idx on public.audit_logs (actor_user_id);
create index if not exists audit_logs_branch_id_idx on public.audit_logs (branch_id);
create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);

-- 13. ICD10_CATALOG (Clinical Reference Table — Zero Hardcoded JS Lists)
create table if not exists public.icd10_catalog (
  code text primary key,
  title text not null,
  plain_label text
);

-- 14. MEDICATION_FORMULARY (Clinical Reference Table — Zero Hardcoded JS Lists)
create table if not exists public.medication_formulary (
  medication_id text primary key,
  name text not null unique,
  generic_class text not null,
  default_dosage text not null,
  default_frequency text not null,
  default_duration integer not null check (default_duration > 0),
  default_qty integer not null check (default_qty > 0),
  default_instructions text not null
);

-- ============================================================================
-- PDPA APPEND-ONLY TRIGGER ON AUDIT_LOGS
-- Strictly blocks all UPDATE / DELETE at the database engine level (PDPA 2010)
-- ============================================================================
create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only under PDPA 2010 clinical governance';
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'audit_logs_append_only_trg'
  ) then
    create trigger audit_logs_append_only_trg
      before update or delete on public.audit_logs
      for each row
      execute function public.prevent_audit_log_mutation();
  end if;
end $$;

revoke all on function public.prevent_audit_log_mutation() from public, anon, authenticated;

-- ============================================================================
-- ROW LEVEL SECURITY & PRINCIPLE OF LEAST PRIVILEGE
-- All 14 public tables have RLS enabled and zero direct anon/authenticated access.
-- Clinical reads/writes are strictly mediated by Next.js server API routes.
-- ============================================================================
alter table public.branches enable row level security;
alter table public.users enable row level security;
alter table public.patients enable row level security;
alter table public.doctors enable row level security;
alter table public.triage_assessments enable row level security;
alter table public.appointments enable row level security;
alter table public.consultations enable row level security;
alter table public.medical_records enable row level security;
alter table public.messages enable row level security;
alter table public.prescriptions enable row level security;
alter table public.prescription_items enable row level security;
alter table public.audit_logs enable row level security;
alter table public.icd10_catalog enable row level security;
alter table public.medication_formulary enable row level security;

revoke all on all tables in schema public from anon, authenticated;
