# HealthPulse - Integrated Telemedicine, Clinical Pre-Triage and Cross-Branch EMR Platform

**BIT10103 Software Engineering Final Project (Deliverable 2: Functional Proof of Concept)**  
**Consultancy Team:** VitaSync Consultancy (Group 22) - FSKTM, Universiti Tun Hussein Onn Malaysia (UTHM)  
**Target Organization:** Harmoni Care Polyclinic Network (Poliklinik Harmoni Batu Pahat - 3 Branches: BP-HQ Parit Raja, BP-TC Town Centre, BP-SG Sri Gading)  
**Live Deployment (Vercel):** https://health-pulse-ochre.vercel.app/  
**Source Repository (GitHub):** https://github.com/danisharis11/health-pulse

## Tech Stack and Production Architecture
- **Frontend and Responsive UI:** Next.js 16.4.6 (App Router, Turbopack), React 19.3.1, TypeScript 5, Tailwind CSS v4, `@base-ui/react` 1.9.0 primitives and `@phosphor-icons/react` - audited for WCAG 2.1 Level AA, 44px touch targets, zero horizontal overflow across `375px` to `1440px` and Lab 1 Zero Dark Patterns.
- **Database and Persistence (Supabase PostgreSQL 17, `ap-southeast-1` Singapore):**
  - **18 normalized relational tables** (`supabase/migrations/001` to `005` + `supabase/seed.sql`): `branches`, `users`, `patients`, `doctors`, `triage_assessments`, `appointments`, `consultations`, `medical_records`, `messages`, `prescriptions` (including Migration 005 persistent clinical holds: `hold_reason`, `held_by`, `held_at`), `prescription_items`, `audit_logs`, `icd10_catalog`, `medication_formulary`, `symptom_catalog`, `clinic_settings`, `mfa_challenges` and `user_sessions`.
  - Strict Row-Level Security (zero anonymous access), server-only `SUPABASE_SECRET_KEY` queries, partial unique slot locking (`HTTP 409`) and an append-only immutable PDPA 2010 `audit_logs` trigger.
- **Authentication, Fail-Closed Staff 2FA and Strict RBAC:**
  - Salted `scrypt` password hashing, `HttpOnly` / `SameSite=Lax` / `Secure` (`VERCEL=1`) session cookies (`hp_session` + multi-account `hp_session_vault` via `POST /api/healthpulse/auth/switch`) and single-use 6-digit staff 2FA OTP (`mfa_challenges`, 5-minute expiry, 5-attempt lockout with `HTTP 429`).
  - Staff 2FA sends codes via Resend email when `RESEND_API_KEY` is configured. When unset in local development, the server stays fail-closed (the OTP is printed only to the local server terminal log and is never displayed in the browser UI or HTTP JSON unless `HEALTHPULSE_ALLOW_SANDBOX_OTP_RESPONSE=true` is explicitly enabled for automated tests).
  - Server-enforced workspace separation across 4 live roles: **Patient**, **Doctor**, **Pharmacist** and **Clinic Admin** (Reception Clerk and Triage Nurse workspaces are planned for Phase 2).
- **Server-Side Clinical AI Proxies (Groq SDK 1.6.0 `openai/gpt-oss-120b` + Local Fallback):**
  - Round-robin multi-key failover (`lib/groq/key-pool.ts`), Zod 4.6.7 validation (`lib/validators/clinical.ts`), Malaysia PDPA 2010/2024 PII scrubbing (`lib/groq/pii-scrubber.ts`), deterministic 999 emergency red-flag guard (`lib/groq/red-flag-guard.ts`) and deterministic local fallback (`lib/groq/fallback-engine.ts`).
  - **18 REST API endpoints** under `app/api/`, including `POST /api/triage`, `POST /api/clinical-assist`, `POST /api/assistant`, consultation sign-off, allergy hard-stop enforcement (`lib/format.ts`), Migration 005 clinical hold (`POST /api/healthpulse/prescriptions/hold`) and atomic dispensing (`HTTP 409` duplicate and active-hold guard).
- **CI/CD, Security Gates and Database Keep-Alive:**
  - GitHub Actions CI ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) enforcing secret-leak checks, ESLint, TypeScript `tsc --noEmit`, 13 automated clinical safety unit tests (`node --experimental-strip-types --test tests/*.test.ts`), Next.js production build and `npm audit --omit=dev --audit-level=high`.
  - Automated Supabase Free Tier keep-alive via daily Vercel Cron ([`vercel.json`](./vercel.json), `0 2 * * *` on dynamic SSR `/`) plus a redundant 3-day GitHub Actions heartbeat ([`.github/workflows/supabase-keepalive.yml`](./.github/workflows/supabase-keepalive.yml)) executing read-only `SELECT` queries on `branches` and `clinic_settings` with zero database writes and zero GitHub secrets required.

## Quick Start (Local and Vercel)

1. Install dependencies (Node.js 22+ recommended):
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` (or set Environment Variables in Vercel Project Settings):
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   SUPABASE_SECRET_KEY=sb_secret_...
   GROQ_API1=gsk_...
   GROQ_API2=gsk_...
   GROQ_MODEL=openai/gpt-oss-120b
   ```
   - Apply SQL migrations `001` through `005` in `supabase/migrations/` and seed synthetic Batu Pahat data via `supabase/seed.sql`.
   - If Groq keys are omitted or rate-limited, HealthPulse automatically falls back to its local deterministic clinical triage rules.
   - If `RESEND_API_KEY` is omitted during local testing, read the 6-digit Staff 2FA OTP from your `npm run dev` server terminal log.
3. Run verification checks and start the development server:
   ```bash
   npm run lint
   npm run typecheck
   npm test
   npm run dev
   ```
4. Open `http://localhost:3000` (or the live deployment at `https://health-pulse-ochre.vercel.app/`) and sign in with any synthetic account below, or register a new Patient account.

## Synthetic Evaluation Accounts (100% Synthetic Data)

| Role | Persona and Branch | Synthetic Login Email | Demo Password and Auth Flow |
| --- | --- | --- | --- |
| Patient | Farid bin Sulaiman (BP-HQ, Penicillin and Aspirin allergies) | `encik.farid@example.my` | `DemoPatient#2026` (Email + scrypt password) |
| Doctor | Dr. Nurul Huda binti Azman (BP-HQ, MMC-61842) | `dr.nurul@harmonicare.my` | `DemoDoctor#2026` (+ 6-digit Staff 2FA) |
| Pharmacist | Aiman Hakim bin Rosli, RPh (BP-HQ Pharmacy) | `ph.aiman@harmonicare.my` | `DemoPharm#2026` (+ 6-digit Staff 2FA) |
| Clinic Admin | Puan Zarina binti Ismail (3-Branch Network) | `admin.zarina@harmonicare.my` | `DemoAdmin#2026` (+ 6-digit Staff 2FA) |

## Prototype Scope Boundaries
- Browser video rooms use local WebRTC media APIs (`useLocalMedia`) with stored room IDs ready for production LiveKit TURN/SFU signaling.
- All patient, clinician and pharmacy profiles are 100% synthetic with zero live Ministry of Health integrations.

## Windows Example `.exe` Launcher

See [`packaging/windows-exe/README.md`](./packaging/windows-exe/README.md) to compile the optional local Windows launcher. Compiled binaries and `.env.local` are excluded from Git via `.gitignore`.
