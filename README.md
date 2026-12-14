# HealthPulse — Integrated Telemedicine, Clinical Pre-Triage & EMR Platform

**BIT10103 Software Engineering Final Project (Deliverable 2: Functional Proof of Concept)**  
**Consultancy Team:** VitaSync Consultancy (Group 18) — FSKTM, Universiti Tun Hussein Onn Malaysia (UTHM)  
**Target Organization:** Harmoni Care Polyclinic Network (Poliklinik Harmoni Batu Pahat — 3 Branches)

## Tech Stack & Production Architecture
- **Frontend & Responsive UI System:** Next.js 16 (App Router, Turbopack), React 19, TypeScript (`.tsx`), Tailwind CSS v4, customized `shadcn/ui` (`@base-ui/react`) primitives, `@phosphor-icons/react` — audited for WCAG 2.1 AA, zero horizontal overflow across `360px`–`1440px`, and Lab 1 Zero Dark Patterns.
- **Database & Persistence (Supabase PostgreSQL 17 · `ap-southeast-1` Singapore):**
  - **18 normalized relational tables** (`supabase/migrations/001`–`004` + `supabase/seed.sql`): `branches`, `users`, `patients`, `doctors`, `triage_assessments`, `appointments`, `consultations`, `medical_records`, `messages`, `prescriptions`, `prescription_items`, `audit_logs`, `icd10_catalog`, `medication_formulary`, `symptom_catalog`, `clinic_settings`, `mfa_challenges`, `user_sessions`.
  - Strict Row-Level Security (zero anonymous access), server-side `SUPABASE_SECRET_KEY` queries only, and an append-only immutable PDPA 2010 `audit_logs` ledger.
- **Authentication, Staff 2FA & Strict Role-Based Access Control (RBAC):**
  - Real `scrypt` salted password hashing, `HttpOnly` / `SameSite=Lax` / `Secure` (`VERCEL=1`) session cookies (`hp_session` + multi-account `hp_session_vault` via `POST /api/healthpulse/auth/switch` for 1-click switching among already-verified sessions), and single-use 6-digit staff 2FA OTP (`mfa_challenges`, 5-minute expiry, 5-attempt brute-force lockout, optional Resend email delivery or built-in HealthPulse Authenticator).
  - Strict server- and UI-enforced separation across 4 clinical roles (**Patient**, **Doctor**, **Pharmacist**, **Clinic Admin**).
- **Server-Side Clinical AI Proxies (Groq `openai/gpt-oss-120b` + Deterministic Offline Fallback):**
  - **Round-Robin Multi-Key Pool & Auto-Failover** (`lib/groq/key-pool.ts`), strict Zod schema validation, Malaysia PDPA 2010 PII De-Identification (`lib/groq/pii-scrubber.ts`), and Deterministic 999 Emergency Red-Flag Guard (`lib/groq/red-flag-guard.ts`).
  - **`POST /api/triage` (Patient):** Server-verified PDPA opt-in gate, live PII redaction diff, 999 emergency override, urgency routing, and atomic DB persistence.
  - **`POST /api/clinical-assist` (Zero-PII Clinical Co-Pilots):**
    - **Patient:** Plain-language EN/BM Visit Record Explainer (`patient-record-explainer`).
    - **Doctor:** 5-second Cross-Branch EMR Digest (`doctor-emr-digest`), Ambient Shorthand-to-SOAP & ICD-10 Co-Pilot (`doctor-ambient-soap`), and Human-in-the-Loop EN/BM Visit Summary & SOAP Draft (`doctor-visit-summary`).
    - **Pharmacist:** Drug Interaction & Meal-Timing Safety Check (`pharmacy-interaction-check`) and Bilingual BM/EN Medication Counseling Label (`pharmacy-counseling`).
    - **Clinic Admin:** Zero-PHI 3-Branch Executive Operations Brief (`admin-executive-brief`) and Operations & PDPA Governance Anomaly Scanner (`admin-anomaly-scan`).
  - **`POST /api/assistant` (Role-Aware Clinical Assistant):** Role-scoped Care Guide / Clinical Copilot / Pharmacy Assistant / Operations Analyst with 4-layer PDPA/RBAC content filtering and automatic English / Bahasa Melayu / Malaysian EN-BM mix adaptation.
- **CI/CD & Security Gates:** GitHub Actions workflow ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) enforcing secret leak detection, ESLint, TypeScript typecheck, Next.js production build, and production dependency auditing (`npm audit`).

## Quick Start (Local & Vercel)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` (or configure Environment Variables in Vercel Project Settings):
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   SUPABASE_SECRET_KEY=sb_secret_...
   GROQ_API1=gsk_...
   GROQ_API2=gsk_...
   GROQ_MODEL=openai/gpt-oss-120b
   ```
   - Apply SQL migrations in `supabase/migrations/` (`001` through `004`) and seed synthetic Batu Pahat clinic records via `supabase/seed.sql`.
   - If Groq keys are omitted or rate-limited (`429`/`5xx`), HealthPulse automatically fails over across healthy keys or switches seamlessly to its deterministic clinical fallback engine.
3. Run quality checks and start the server:
   ```bash
   npm run lint
   npm run typecheck
   npm run dev
   ```
4. Open `http://localhost:3000` (or your Vercel deployment URL) and sign in with a Patient, Doctor, Pharmacist, or Clinic Admin account, or register a new Patient account directly.

## Windows Example `.exe` Launcher

See [`packaging/windows-exe/README.md`](./packaging/windows-exe/README.md) to compile the optional standalone Windows desktop launcher. Compiled binaries and `.env.local` are excluded from Git via `.gitignore`.
