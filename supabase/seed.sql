-- ============================================================================
-- HealthPulse Synthetic Seed Dataset (Harmoni Care Polyclinic Network — Batu Pahat)
-- 100% synthetic patients/clinicians, zero real NRICs, real scrypt password hashes
-- ============================================================================

-- Reference Catalog: ICD-10
insert into public.icd10_catalog (code, title, plain_label) values
  ('I10', 'Essential (primary) hypertension', 'High blood pressure (Tekanan darah tinggi)'),
  ('E11.9', 'Type 2 diabetes mellitus without complications', 'Type 2 diabetes (Kencing manis jenis 2)'),
  ('J06.9', 'Acute upper respiratory infection, unspecified', 'Common cold / upper airway infection'),
  ('K29.7', 'Gastritis, unspecified', 'Stomach lining irritation (Gastrik)'),
  ('J45.9', 'Asthma, unspecified', 'Asthma (Asma)'),
  ('G43.9', 'Migraine, unspecified', 'Migraine headache'),
  ('L30.9', 'Dermatitis, unspecified', 'Skin inflammation (Dermatitis)'),
  ('R51', 'Headache', 'Headache (Sakit kepala)')
on conflict (code) do update set
  title = excluded.title,
  plain_label = excluded.plain_label;

-- Reference Catalog: Medication Formulary
insert into public.medication_formulary (
  medication_id, name, generic_class, default_dosage, default_frequency, default_duration, default_qty, default_instructions
) values
  ('med-amlodipine', 'Amlodipine 5mg Tablet', 'Calcium Channel Blocker', '5 mg', 'OD (Once daily, morning)', 30, 30, 'Take 1 tablet every morning with or without food.'),
  ('med-metformin', 'Metformin 500mg Tablet', 'Biguanide Antidiabetic', '500 mg', 'BD (Twice daily)', 30, 60, 'Take 1 tablet after breakfast and dinner.'),
  ('med-paracetamol', 'Paracetamol 500mg Tablet', 'Analgesic / Antipyretic', '500 mg', 'TDS PRN (Up to 3x daily)', 5, 15, 'Take 1 to 2 tablets every 6 hours if fever or pain persists.'),
  ('med-amoxicillin', 'Amoxicillin 500mg Capsule', 'Penicillin Antibiotic', '500 mg', 'TDS (Three times daily)', 7, 21, 'Complete the full 7-day course. Do not skip doses.'),
  ('med-azithromycin', 'Azithromycin 250mg Tablet', 'Macrolide Antibiotic (Penicillin-Safe)', '250 mg', 'OD (Once daily)', 5, 6, 'Take 2 tablets on Day 1, then 1 tablet daily Days 2 to 5.'),
  ('med-omeprazole', 'Omeprazole 20mg Capsule', 'Proton Pump Inhibitor', '20 mg', 'OD (Once daily)', 14, 14, 'Take 1 capsule 30 minutes before breakfast.'),
  ('med-cetirizine', 'Cetirizine 10mg Tablet', 'Antihistamine', '10 mg', 'ON (At night)', 10, 10, 'Take 1 tablet at bedtime. May cause mild drowsiness.')
on conflict (medication_id) do update set
  name = excluded.name,
  generic_class = excluded.generic_class,
  default_dosage = excluded.default_dosage,
  default_frequency = excluded.default_frequency,
  default_duration = excluded.default_duration,
  default_qty = excluded.default_qty,
  default_instructions = excluded.default_instructions;

-- 1. Branches (3 Batu Pahat Polyclinic Network Sites)
insert into public.branches (branch_id, code, name, address, phone, operating_hours, is_pilot) values
  ('br-prj', 'BP-HQ', 'Parit Raja Main Polyclinic (HQ)', 'No. 14, Jalan Universiti 1, Taman Universiti, 86400 Parit Raja, Batu Pahat, Johor', '07-453 8100', '8:00 AM - 10:00 PM Daily', true),
  ('br-bpt', 'BP-TC', 'Batu Pahat Town Centre Clinic', 'No. 42, Jalan Rahmat, 83000 Batu Pahat, Johor', '07-432 4210', '8:00 AM - 10:00 PM Daily', false),
  ('br-sgd', 'BP-SG', 'Sri Gading Community Clinic', 'No. 8, Jalan Kluang, 83300 Sri Gading, Batu Pahat, Johor', '07-455 9302', '8:00 AM - 10:00 PM Daily', false)
on conflict (branch_id) do nothing;

-- 2. Users (Salted scrypt password hashes; demo credentials verified server-side only)
insert into public.users (user_id, branch_id, email, full_name, role, phone, password_hash, mfa_required, is_active, created_at) values
  ('usr-pt-01', 'br-prj', 'encik.farid@example.my', 'Farid bin Sulaiman', 'PATIENT', '012-748 9201', 'scrypt$hp26pt01salt9f2a$4eb870bda8cb0f2b8887ccd0ca477015ca288edfa163b31b5411eea3ed60aef3', false, true, '2026-01-12T08:30:00+08:00'),
  ('usr-pt-02', 'br-bpt', 'noraishah.rahman@example.my', 'Nor Aishah binti Rahman', 'PATIENT', '013-702 1844', 'scrypt$hp26pt01salt9f2a$4eb870bda8cb0f2b8887ccd0ca477015ca288edfa163b31b5411eea3ed60aef3', false, true, '2026-02-04T10:15:00+08:00'),
  ('usr-pt-03', 'br-bpt', 'tan.boonkeat@example.my', 'Tan Boon Keat', 'PATIENT', '016-782 4110', 'scrypt$hp26pt01salt9f2a$4eb870bda8cb0f2b8887ccd0ca477015ca288edfa163b31b5411eea3ed60aef3', false, true, '2026-03-19T09:10:00+08:00'),
  ('usr-pt-04', 'br-sgd', 'siti.hajar@example.my', 'Siti Hajar binti Yusof', 'PATIENT', '011-2604 5190', 'scrypt$hp26pt01salt9f2a$4eb870bda8cb0f2b8887ccd0ca477015ca288edfa163b31b5411eea3ed60aef3', false, true, '2026-04-08T11:40:00+08:00'),
  ('usr-dr-01', 'br-prj', 'dr.nurul@harmonicare.my', 'Dr. Nurul Huda binti Azman', 'DOCTOR', '019-711 4020', 'scrypt$hp26dr01salt4c8e$777635f73348cca37df4b3901d566c881ab61ee14192c7794a22b21eb043bf72', true, true, '2025-11-01T08:00:00+08:00'),
  ('usr-dr-02', 'br-bpt', 'dr.lim@harmonicare.my', 'Dr. Lim Wei Ming', 'DOCTOR', '012-789 3311', 'scrypt$hp26dr01salt4c8e$777635f73348cca37df4b3901d566c881ab61ee14192c7794a22b21eb043bf72', true, true, '2025-11-01T08:00:00+08:00'),
  ('usr-dr-03', 'br-sgd', 'dr.priya@harmonicare.my', 'Dr. Priya a/p Nair', 'DOCTOR', '016-745 8821', 'scrypt$hp26dr01salt4c8e$777635f73348cca37df4b3901d566c881ab61ee14192c7794a22b21eb043bf72', true, true, '2025-11-01T08:00:00+08:00'),
  ('usr-ph-01', 'br-prj', 'ph.aiman@harmonicare.my', 'Aiman Hakim bin Rosli, RPh', 'PHARMACIST', '017-761 2004', 'scrypt$hp26ph01salt7b1d$1465fa328b80355e84027bdca3a30ad6fbcc323840a59edab0665fcf69aa9631', true, true, '2025-11-05T08:00:00+08:00'),
  ('usr-ad-01', 'br-prj', 'admin.zarina@harmonicare.my', 'Puan Zarina binti Ismail', 'ADMIN', '019-700 8100', 'scrypt$hp26ad01salt3e6f$d61ab6888ea4301854a9fb3bbbc0d4555a87d53d8bfb56a7733744ab9233ae49', true, true, '2025-10-15T08:00:00+08:00')
on conflict (user_id) do nothing;

-- 3. Patients
insert into public.patients (
  patient_id, user_id, mrn, full_name, ic_masked, date_of_birth, age, gender, blood_type,
  primary_branch_id, allergies, pdpa_consent_at, pdpa_consent_version, consent_triage_ai, consent_sms_reminders
) values
  (
    'pt-01', 'usr-pt-01', 'HC-PT-0104', 'Farid bin Sulaiman', '780514-01-****', '1978-05-14', 48, 'Male', 'O+',
    'br-prj',
    '[{"allergen":"Penicillin / Amoxicillin","reaction":"Anaphylaxis & Facial Swelling","severity":"SEVERE","verifiedDate":"2025-09-14","source":"CLINICIAN_CONFIRMED"},{"allergen":"Aspirin","reaction":"Mild Gastric Irritation","severity":"MILD","verifiedDate":"2025-11-03","source":"PATIENT_REPORTED"}]'::jsonb,
    '2026-11-10T09:12:00+08:00', 'PDPA-2026.1', true, true
  ),
  (
    'pt-02', 'usr-pt-02', 'HC-PT-0219', 'Nor Aishah binti Rahman', '910822-01-****', '1991-08-22', 35, 'Female', 'A+',
    'br-bpt', '[]'::jsonb,
    '2026-11-28T14:20:00+08:00', 'PDPA-2026.1', true, true
  ),
  (
    'pt-03', 'usr-pt-03', 'HC-PT-0311', 'Tan Boon Keat', '690312-01-****', '1969-03-12', 57, 'Male', 'B+',
    'br-bpt',
    '[{"allergen":"Sulfonamides (Sulfa)","reaction":"Urticarial Skin Rash","severity":"MODERATE","verifiedDate":"2025-07-19","source":"CLINICIAN_CONFIRMED"}]'::jsonb,
    '2026-10-05T11:05:00+08:00', 'PDPA-2026.1', true, false
  ),
  (
    'pt-04', 'usr-pt-04', 'HC-PT-0408', 'Siti Hajar binti Yusof', '841103-01-****', '1984-11-03', 42, 'Female', 'AB+',
    'br-sgd', '[]'::jsonb,
    '2026-11-18T16:30:00+08:00', 'PDPA-2026.1', true, true
  )
on conflict (patient_id) do nothing;

-- 4. Doctors
insert into public.doctors (
  doctor_id, user_id, branch_id, full_name, mmc_reg_no, specialty, consult_fee_rm,
  teleconsult_enabled, available_slots, next_available_label
) values
  ('dr-01', 'usr-dr-01', 'br-prj', 'Dr. Nurul Huda binti Azman', 'MMC-61842', 'Internal Medicine & Chronic Care', 45.00, true, array['10:15 AM', '11:00 AM', '02:30 PM', '04:00 PM'], 'Today, 10:15 AM'),
  ('dr-02', 'usr-dr-02', 'br-bpt', 'Dr. Lim Wei Ming', 'MMC-58319', 'Family Medicine', 40.00, true, array['11:30 AM', '02:00 PM', '03:30 PM', '05:00 PM'], 'Today, 11:30 AM'),
  ('dr-03', 'usr-dr-03', 'br-sgd', 'Dr. Priya a/p Nair', 'MMC-64207', 'Pediatrics & Maternal Care', 50.00, true, array['09:00 AM', '10:45 AM', '01:30 PM', '03:00 PM'], 'Today, 09:00 AM')
on conflict (doctor_id) do nothing;

-- 5. Triage Assessments (All 4 urgency tiers represented across 3 Batu Pahat branches)
insert into public.triage_assessments (
  triage_id, patient_id, sanitized_symptoms, symptom_chips, duration_label, age_band,
  urgency_level, red_flag_triggered, red_flag_reasons, recommended_specialty,
  clinical_summary, patient_guidance, disclaimer, inference_mode, model_used,
  latency_ms, pii_fields_scrubbed, scrubbed_categories, imported_to_emr, created_at
) values
  (
    'tr-001', 'pt-01',
    'Home blood pressure readings averaging 144/90 mmHg over 4 days with mild morning headache. Requesting routine hypertension follow-up and Amlodipine refill.',
    array['High BP reading', 'Prescription refill', 'Headache / migraine'], '3-5 days', '45-59',
    'MODERATE', false, array[]::text[], 'Internal Medicine & Chronic Care',
    'Patient (45-59) reports elevated home BP averaging 144/90 mmHg over 4 days with mild morning headache. Suitable for telemedicine review and antihypertensive dose verification.',
    'Book a same-day telemedicine consultation with Internal Medicine & Chronic Care. Keep a written log of your last 3 blood pressure readings before joining the call.',
    'Decision-support screening only. This pre-triage summary is not a medical diagnosis. A licensed Harmoni Care doctor will review your record and confirm clinical care.',
    'LOCAL_FALLBACK', 'clinical-fallback-rules-v1', 14, 1, array['Phone Number'], false, '2026-12-12T08:40:00+08:00'
  ),
  (
    'tr-002', 'pt-02',
    'Mild dry cough and sore throat for 3 days with low-grade fever 37.6 C. Drinking fluids normally, no shortness of breath.',
    array['Persistent cough', 'Sore throat', 'Fever (3 days)'], '3-5 days', '25-44',
    'LOW', false, array[]::text[], 'Family Medicine',
    'Patient (25-44) presents with 3-day mild URTI symptoms without respiratory distress. Appropriate for routine Family Medicine review.',
    'Book a routine Family Medicine visit or video consult. Hydrate well and monitor temperature.',
    'Decision-support screening only. This pre-triage summary is not a medical diagnosis. A licensed Harmoni Care doctor will review your record and confirm clinical care.',
    'LOCAL_FALLBACK', 'clinical-fallback-rules-v1', 11, 0, array[]::text[], true, '2026-12-11T15:10:00+08:00'
  ),
  (
    'tr-003', 'pt-03',
    'Fasting blood glucose fluctuating between 9.4 and 10.8 mmol/L for 5 days with mild fatigue. Requesting Metformin review.',
    array['Blood sugar follow-up', 'Prescription refill'], '3-5 days', '45-59',
    'MODERATE', false, array[]::text[], 'Internal Medicine & Chronic Care',
    'Patient (45-59) reports persistently elevated fasting blood glucose (9.4-10.8 mmol/L). Recommend priority Internal Medicine teleconsultation.',
    'Schedule a telemedicine or clinic review with Internal Medicine and bring your 7-day glucose diary.',
    'Decision-support screening only. This pre-triage summary is not a medical diagnosis. A licensed Harmoni Care doctor will review your record and confirm clinical care.',
    'LOCAL_FALLBACK', 'clinical-fallback-rules-v1', 12, 1, array['MyKad / NRIC'], true, '2026-12-10T10:22:00+08:00'
  ),
  (
    'tr-004', 'pt-04',
    'Upper abdominal burning pain after meals for 4 days with mild nausea, no vomiting or dark stools.',
    array['Gastric discomfort'], '3-5 days', '25-44',
    'LOW', false, array[]::text[], 'Family Medicine',
    'Patient (25-44) reports postprandial epigastric discomfort consistent with uncomplicated gastritis. Suitable for clinic or video consult.',
    'Book a routine clinic or video visit. Avoid spicy meals and NSAIDs until reviewed.',
    'Decision-support screening only. This pre-triage summary is not a medical diagnosis. A licensed Harmoni Care doctor will review your record and confirm clinical care.',
    'LOCAL_FALLBACK', 'clinical-fallback-rules-v1', 9, 0, array[]::text[], true, '2026-12-09T11:30:00+08:00'
  ),
  (
    'tr-005', 'pt-03',
    'High persistent fever 39.2 C for 3 days with severe throbbing headache and body aches.',
    array['Fever (3 days)', 'Headache / migraine'], '3-5 days', '45-59',
    'HIGH', false, array[]::text[], 'Internal Medicine & Chronic Care',
    'Patient (45-59) reports high fever (39.2 C) with severe headache for 3 days. Recommend urgent same-day in-clinic assessment and dengue NS1 screening.',
    'Visit the nearest Harmoni Care branch today for same-day physical assessment and blood panel screening.',
    'Decision-support screening only. This pre-triage summary is not a medical diagnosis. A licensed Harmoni Care doctor will review your record and confirm clinical care.',
    'LOCAL_FALLBACK', 'clinical-fallback-rules-v1', 13, 0, array[]::text[], true, '2026-11-24T09:15:00+08:00'
  ),
  (
    'tr-006', 'pt-04',
    'Routine prenatal checkup and vitamin refill inquiry at Sri Gading clinic.',
    array['Prescription refill'], 'More than 1 week', '25-44',
    'LOW', false, array[]::text[], 'Pediatrics & Maternal Care',
    'Patient (25-44) requests routine maternal follow-up and supplement refill at Sri Gading Community Clinic.',
    'Book a routine slot with Pediatrics & Maternal Care at Sri Gading branch.',
    'Decision-support screening only. This pre-triage summary is not a medical diagnosis. A licensed Harmoni Care doctor will review your record and confirm clinical care.',
    'LOCAL_FALLBACK', 'clinical-fallback-rules-v1', 8, 0, array[]::text[], true, '2026-11-18T16:40:00+08:00'
  )
on conflict (triage_id) do nothing;

-- 6. Appointments (2 active BOOKED + 4 historical COMPLETED across all 3 branches)
insert into public.appointments (
  appointment_id, patient_id, doctor_id, branch_id, triage_id, mode,
  scheduled_date, scheduled_time, fee_rm, status, reason, cancelled_at, created_at
) values
  ('apt-101', 'pt-01', 'dr-01', 'br-prj', 'tr-001', 'TELEMEDICINE', (now() at time zone 'Asia/Kuala_Lumpur')::date, '09:30 AM', 45.00, 'BOOKED', 'Hypertension follow-up & Amlodipine refill review', null, '2026-12-12T08:44:00+08:00'),
  ('apt-102', 'pt-02', 'dr-02', 'br-bpt', 'tr-002', 'IN_CLINIC', (now() at time zone 'Asia/Kuala_Lumpur')::date, '10:00 AM', 40.00, 'BOOKED', 'Persistent cough and low-grade fever (3 days)', null, '2026-12-12T08:52:00+08:00'),
  ('apt-090', 'pt-01', 'dr-02', 'br-bpt', null, 'IN_CLINIC', '2026-10-18', '10:00 AM', 40.00, 'COMPLETED', 'Routine hypertension BP review at Batu Pahat Town Centre', null, '2026-10-18T09:15:00+08:00'),
  ('apt-091', 'pt-03', 'dr-01', 'br-prj', 'tr-003', 'TELEMEDICINE', '2026-12-10', '11:00 AM', 45.00, 'COMPLETED', 'Type 2 diabetes fasting glucose & Metformin dose check', null, '2026-12-10T10:30:00+08:00'),
  ('apt-092', 'pt-04', 'dr-03', 'br-sgd', 'tr-004', 'TELEMEDICINE', '2026-12-09', '01:30 PM', 50.00, 'COMPLETED', 'Epigastric discomfort and Omeprazole therapy review', null, '2026-12-09T11:45:00+08:00'),
  ('apt-093', 'pt-04', 'dr-03', 'br-sgd', 'tr-006', 'IN_CLINIC', '2026-11-18', '03:00 PM', 50.00, 'COMPLETED', 'Routine maternal & wellness follow-up at Sri Gading', null, '2026-11-18T16:50:00+08:00')
on conflict (appointment_id) do update
  set scheduled_date = excluded.scheduled_date
  where public.appointments.status = 'BOOKED'
    and public.appointments.scheduled_date < (now() at time zone 'Asia/Kuala_Lumpur')::date;

-- 7. Consultations (Every consultation references a valid appointment_id!)
insert into public.consultations (
  consultation_id, appointment_id, doctor_id, patient_id, webrtc_room_id,
  started_at, ended_at, vitals, icd10_code, diagnosis_summary, clinical_notes
) values
  (
    'con-090', 'apt-090', 'dr-02', 'pt-01', 'hp-room-090',
    '2026-10-18T10:05:00+08:00', '2026-10-18T10:18:00+08:00',
    '{"bloodPressure":"138/86 mmHg","heartRateBpm":76,"temperatureC":36.7,"spo2Percent":99,"recordedAt":"2026-10-18T10:02:00+08:00"}'::jsonb,
    'I10', 'Essential (primary) hypertension - stable',
    'Visited Batu Pahat Town Centre branch for routine BP check. Tolerating Amlodipine 5mg OD well. Advised low-sodium diet and 2-month telemedicine follow-up.'
  ),
  (
    'con-091', 'apt-091', 'dr-01', 'pt-03', 'hp-room-091',
    '2026-12-10T11:02:00+08:00', '2026-12-10T11:16:00+08:00',
    '{"bloodPressure":"128/80 mmHg","heartRateBpm":74,"temperatureC":36.6,"spo2Percent":99,"recordedAt":"2026-12-10T11:00:00+08:00"}'::jsonb,
    'E11.9', 'Type 2 diabetes mellitus without complications',
    'Reviewed 7-day glucometer log via telemedicine. Continued Metformin 500mg BD with meal timing adjustment and repeat HbA1c in 3 months.'
  ),
  (
    'con-092', 'apt-092', 'dr-03', 'pt-04', 'hp-room-092',
    '2026-12-09T13:32:00+08:00', '2026-12-09T13:45:00+08:00',
    '{"bloodPressure":"116/72 mmHg","heartRateBpm":78,"temperatureC":36.7,"spo2Percent":99,"recordedAt":"2026-12-09T13:30:00+08:00"}'::jsonb,
    'K29.7', 'Gastritis, unspecified',
    'Uncomplicated postprandial epigastric discomfort. Started 14-day Omeprazole 20mg OD before breakfast with dietary guidance.'
  )
on conflict (consultation_id) do nothing;

-- 8. Medical Records (Cross-Branch EMR Timeline)
insert into public.medical_records (
  record_id, patient_id, consultation_id, author_doctor_id, author_doctor_name, branch_id,
  record_type, icd10_code, diagnosis_title, summary_for_patient, clinical_notes, vitals, created_at
) values
  (
    'rec-090', 'pt-01', 'con-090', 'dr-02', 'Dr. Lim Wei Ming', 'br-bpt', 'DIAGNOSIS',
    'I10', 'Essential (primary) hypertension',
    'Blood pressure stable at 138/86 mmHg. Continue Amlodipine 5mg once daily every morning and monitor home BP twice weekly.',
    'Cross-branch record from Batu Pahat Town Centre. Confirmed severe Penicillin allergy on file. Renal function panel normal (eGFR > 85). Next review via video consult in 8 weeks.',
    '{"bloodPressure":"138/86 mmHg","heartRateBpm":76,"temperatureC":36.7,"spo2Percent":99,"recordedAt":"2026-10-18T10:02:00+08:00"}'::jsonb,
    '2026-10-18T10:18:00+08:00'
  ),
  (
    'rec-081', 'pt-01', null, 'dr-01', 'Dr. Nurul Huda binti Azman', 'br-prj', 'FOLLOW_UP',
    'E11.9', 'Type 2 diabetes mellitus (borderline control)',
    'HbA1c at 6.6%. Maintain Metformin 500mg twice daily after meals and continue brisk walking 30 minutes daily.',
    'Parit Raja HQ outpatient review. Fasting glucose 6.4 mmol/L. Foot screen unremarkable. No hypoglycemic episodes reported.',
    '{"bloodPressure":"134/82 mmHg","heartRateBpm":74,"temperatureC":36.6,"spo2Percent":99,"recordedAt":"2026-08-09T09:20:00+08:00"}'::jsonb,
    '2026-08-09T09:42:00+08:00'
  ),
  (
    'rec-091', 'pt-03', 'con-091', 'dr-01', 'Dr. Nurul Huda binti Azman', 'br-prj', 'DIAGNOSIS',
    'E11.9', 'Type 2 diabetes mellitus without complications',
    'Continue Metformin 500mg twice daily after breakfast and dinner. Check morning fasting sugar 3 times a week.',
    'Parit Raja HQ telemedicine review for Batu Pahat Town Centre patient. Confirmed Sulfa allergy. No neuropathic symptoms.',
    '{"bloodPressure":"128/80 mmHg","heartRateBpm":74,"temperatureC":36.6,"spo2Percent":99,"recordedAt":"2026-12-10T11:00:00+08:00"}'::jsonb,
    '2026-12-10T11:16:00+08:00'
  ),
  (
    'rec-092', 'pt-04', 'con-092', 'dr-03', 'Dr. Priya a/p Nair', 'br-sgd', 'DIAGNOSIS',
    'K29.7', 'Gastritis, unspecified',
    'Take Omeprazole 20mg 30 minutes before breakfast for 14 days. Avoid skipping meals and limit spicy foods.',
    'Sri Gading video consult. Mild epigastric burning without alarm features. Prescribed PPI course with 2-week safety net.',
    '{"bloodPressure":"116/72 mmHg","heartRateBpm":78,"temperatureC":36.7,"spo2Percent":99,"recordedAt":"2026-12-09T13:30:00+08:00"}'::jsonb,
    '2026-12-09T13:45:00+08:00'
  )
on conflict (record_id) do nothing;

-- 9. Messages (Patient <-> Doctor Encrypted Care Thread)
insert into public.messages (
  message_id, consultation_id, patient_id, doctor_id, sender_user_id, sender_name, sender_role, body, is_read, sent_at
) values
  (
    'msg-01', 'con-090', 'pt-01', 'dr-01', 'usr-pt-01', 'Farid bin Sulaiman', 'PATIENT',
    'Good morning Dr. Nurul. I uploaded my home blood pressure readings from this week before our 9:30 AM video call.',
    true, '2026-12-12T08:48:00+08:00'
  ),
  (
    'msg-02', 'con-090', 'pt-01', 'dr-01', 'usr-dr-01', 'Dr. Nurul Huda binti Azman', 'DOCTOR',
    'Thank you Encik Farid. I have reviewed your pre-triage summary and previous Batu Pahat Town Centre record. See you in the video room at 9:30 AM.',
    false, '2026-12-12T08:55:00+08:00'
  )
on conflict (message_id) do nothing;

-- 10. Prescriptions (1 PENDING + 2 DISPENSED across 3 branches; accurate consultation_id links!)
insert into public.prescriptions (
  prescription_id, consultation_id, doctor_id, doctor_name, patient_id, patient_name, patient_mrn,
  pharmacist_id, branch_id, rx_code, status, allergy_checked, allergy_override_reason, issued_at, dispensed_at
) values
  (
    'rx-401', null, 'dr-02', 'Dr. Lim Wei Ming', 'pt-02', 'Nor Aishah binti Rahman', 'HC-PT-0219',
    null, 'br-bpt', 'RX-2026-0401', 'PENDING', true, null, '2026-12-12T09:05:00+08:00', null
  ),
  (
    'rx-398', 'con-090', 'dr-02', 'Dr. Lim Wei Ming', 'pt-01', 'Farid bin Sulaiman', 'HC-PT-0104',
    'usr-ph-01', 'br-prj', 'RX-2026-0398', 'DISPENSED', true, null, '2026-10-18T10:19:00+08:00', '2026-10-18T10:27:00+08:00'
  ),
  (
    'rx-395', 'con-092', 'dr-03', 'Dr. Priya a/p Nair', 'pt-04', 'Siti Hajar binti Yusof', 'HC-PT-0408',
    'usr-ph-01', 'br-sgd', 'RX-2026-0395', 'DISPENSED', true, null, '2026-12-09T13:46:00+08:00', '2026-12-09T14:02:00+08:00'
  )
on conflict (prescription_id) do nothing;

-- 11. Prescription Items
insert into public.prescription_items (
  item_id, prescription_id, medication_name, generic_class, dosage, frequency, duration_days, quantity, instructions
) values
  ('rxi-401-1', 'rx-401', 'Paracetamol 500mg Tablet', 'Analgesic / Antipyretic', '500 mg', 'TDS PRN', 5, 15, 'Take 1 to 2 tablets every 6 hours if fever exceeds 37.8°C.'),
  ('rxi-401-2', 'rx-401', 'Cetirizine 10mg Tablet', 'Antihistamine', '10 mg', 'ON (At night)', 7, 7, 'Take 1 tablet at bedtime for nasal congestion.'),
  ('rxi-398-1', 'rx-398', 'Amlodipine 5mg Tablet', 'Calcium Channel Blocker', '5 mg', 'OD (Once daily)', 30, 30, 'Take 1 tablet every morning.'),
  ('rxi-395-1', 'rx-395', 'Omeprazole 20mg Capsule', 'Proton Pump Inhibitor', '20 mg', 'OD (Once daily)', 14, 14, 'Take 1 capsule 30 minutes before breakfast.')
on conflict (item_id) do nothing;

-- 12. Audit Logs (Chronological PDPA 2010 Append-Only Events)
insert into public.audit_logs (
  audit_id, actor_user_id, actor_name, actor_role, branch_id, action, target_entity, target_id, details, created_at
) values
  ('aud-001', 'usr-pt-01', 'Farid bin Sulaiman', 'PATIENT', 'br-prj', 'RUN_TRIAGE', 'TRIAGE_ASSESSMENTS', 'tr-001', 'Pre-triage completed (MODERATE). 1 PII identifier redacted prior to screening.', '2026-12-12T08:40:00+08:00'),
  ('aud-002', 'usr-pt-01', 'Farid bin Sulaiman', 'PATIENT', 'br-prj', 'BOOK_APPT', 'APPOINTMENTS', 'apt-101', 'Booked TELEMEDICINE slot (09:30 AM, RM 45.00) with Dr. Nurul Huda.', '2026-12-12T08:44:00+08:00'),
  ('aud-003', 'usr-dr-02', 'Dr. Lim Wei Ming', 'DOCTOR', 'br-bpt', 'CREATE_RX', 'PRESCRIPTIONS', 'rx-401', 'Issued RX-2026-0401 (2 items) routed to Batu Pahat Town Centre pharmacy queue.', '2026-12-12T09:05:00+08:00'),
  ('aud-004', 'usr-dr-01', 'Dr. Nurul Huda binti Azman', 'DOCTOR', 'br-prj', 'UPDATE_EMR', 'MEDICAL_RECORDS', 'rec-091', 'Logged ICD-10 E11.9 (Type 2 diabetes mellitus) for HC-PT-0311 via telemedicine.', '2026-12-10T11:16:00+08:00'),
  ('aud-005', 'usr-dr-03', 'Dr. Priya a/p Nair', 'DOCTOR', 'br-sgd', 'CREATE_RX', 'PRESCRIPTIONS', 'rx-395', 'Issued RX-2026-0395 (Omeprazole 20mg, 14 days) for Sri Gading clinic pickup.', '2026-12-09T13:46:00+08:00'),
  ('aud-006', 'usr-ph-01', 'Aiman Hakim bin Rosli, RPh', 'PHARMACIST', 'br-sgd', 'DISPENSE_RX', 'PRESCRIPTIONS', 'rx-395', 'Verified 3-point safety checklist and dispensed RX-2026-0395 for HC-PT-0408.', '2026-12-09T14:02:00+08:00')
on conflict (audit_id) do nothing;

-- 15. Symptom Catalog (Dynamic Triage Chips)
insert into public.symptom_catalog (
  symptom_id, group_key, group_title, label, is_urgent, sort_order
) values
  ('sym-01', 'common', 'Common symptoms', 'Fever (3 days)', false, 1),
  ('sym-02', 'common', 'Common symptoms', 'Persistent cough', false, 2),
  ('sym-03', 'common', 'Common symptoms', 'Sore throat', false, 3),
  ('sym-04', 'common', 'Common symptoms', 'Headache / migraine', false, 4),
  ('sym-05', 'chronic', 'Chronic & follow-up', 'High BP reading', false, 5),
  ('sym-06', 'chronic', 'Chronic & follow-up', 'Blood sugar follow-up', false, 6),
  ('sym-07', 'chronic', 'Chronic & follow-up', 'Prescription refill', false, 7),
  ('sym-08', 'chronic', 'Chronic & follow-up', 'Gastric discomfort', false, 8),
  ('sym-09', 'urgent', 'Urgent warning signs (999)', 'Chest pain / tightness', true, 9),
  ('sym-10', 'urgent', 'Urgent warning signs (999)', 'Severe breathing difficulty', true, 10),
  ('sym-11', 'urgent', 'Urgent warning signs (999)', 'Sudden weakness / slurred speech', true, 11),
  ('sym-12', 'urgent', 'Urgent warning signs (999)', 'Severe allergic swelling', true, 12)
on conflict (symptom_id) do update set
  group_key = excluded.group_key,
  group_title = excluded.group_title,
  label = excluded.label,
  is_urgent = excluded.is_urgent,
  sort_order = excluded.sort_order;

-- 16. Clinic Settings (Single Source of Truth)
insert into public.clinic_settings (key, value_json, updated_at) values
  (
    'emergency_contact',
    '{"hospitalName":"Hospital Sultanah Nora Ismail","hospitalShort":"HSNI","phone":"07-436 3000","emergencyNumber":"999","region":"Batu Pahat, Johor"}'::jsonb,
    now()
  ),
  (
    'pdpa_policy',
    '{"version":"PDPA-2026.1","retentionYears":7,"consentNotice":"Explicit opt-in required under Malaysia Personal Data Protection Act 2010"}'::jsonb,
    now()
  ),
  (
    'operating_hours',
    '{"defaultHours":"8:00 AM - 10:00 PM Daily","timezone":"Asia/Kuala_Lumpur"}'::jsonb,
    now()
  ),
  (
    'kpi_targets',
    '{"targetTeleconsultPct":35}'::jsonb,
    now()
  ),
  (
    'network_profile',
    '{"name":"Harmoni Care Polyclinic Network","shortName":"Harmoni Care","regionShort":"Batu Pahat","pharmacyName":"Harmoni Care Pharmacy"}'::jsonb,
    now()
  ),
  (
    'billing_policy',
    '{"platformFeeRm":0,"cancelFeeRm":0,"rescheduleFeeRm":0}'::jsonb,
    now()
  )
on conflict (key) do update set
  value_json = excluded.value_json,
  updated_at = now();
