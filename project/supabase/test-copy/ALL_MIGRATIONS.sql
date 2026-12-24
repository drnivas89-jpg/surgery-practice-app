-- ALL database updates in order, for the TEST COPY's own Supabase project.
-- Paste into that project's SQL editor and Run once. NEVER run on the live project
-- (the live project already has these; only new ones are run there).
-- Generated from supabase/migrations (37 files).

-- ===== 20260729124715_create_surgery_management_schema.sql =====
/*
# Surgery Practice Management Schema

## Overview
Multi-tenant schema for a surgical practice management app. Each surgeon signs in
with their own account and sees only their own data.

## New Tables

### hospitals
Stores the hospitals a surgeon operates at.
- id (uuid, PK)
- user_id (uuid, surgeon owner, defaults to auth.uid())
- name (text, hospital name)
- created_at (timestamptz)

### patients
Stores patient records.
- id (uuid, PK)
- user_id (uuid, surgeon owner)
- hospital_id (uuid, FK -> hospitals)
- unique_id (text, format NN/MM/YYYY sequential per surgeon per month)
- patient_name (text)
- age (integer)
- sex (text: male/female/other)
- fees (numeric, surgical/professional fees)
- prescription (text)
- admission_date (date)
- follow_up_date (date)
- surgery_date (date)
- created_at (timestamptz)

### surgeries
Surgery details for a patient.
- id (uuid, PK)
- patient_id (uuid, FK -> patients)
- user_id (uuid, surgeon owner)
- procedure_name (text)
- anaesthesia_type (text)
- procedure_notes (text)
- surgery_date (date)
- image_paths (text[], array of storage paths for surgery images)
- created_at (timestamptz)

### follow_ups
Follow-up / pathology entries (FNAC or biopsy).
- id (uuid, PK)
- patient_id (uuid, FK -> patients)
- user_id (uuid, surgeon owner)
- type (text: fnac / biopsy)
- report_number (text, FNAC or HPE number)
- lab (text)
- year (integer)
- findings (text)
- report_image_paths (text[], storage paths for report images)
- created_at (timestamptz)

### payments
Payment records for patients (revenue tracking).
- id (uuid, PK)
- patient_id (uuid, FK -> patients)
- user_id (uuid, surgeon owner)
- hospital_id (uuid, FK -> hospitals)
- amount (numeric, amount received)
- payment_date (date)
- notes (text)
- created_at (timestamptz)

## Security
- RLS enabled on every table.
- Owner-scoped CRUD: each authenticated surgeon can only access rows they own
  (user_id = auth.uid()). Child tables scope through their parent's ownership.
- Storage bucket "surgery-images" created as private bucket for surgery + report images.
*/

-- Hospitals
CREATE TABLE IF NOT EXISTS hospitals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE hospitals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_hospitals" ON hospitals;
CREATE POLICY "select_own_hospitals" ON hospitals FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_hospitals" ON hospitals;
CREATE POLICY "insert_own_hospitals" ON hospitals FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_hospitals" ON hospitals;
CREATE POLICY "update_own_hospitals" ON hospitals FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_hospitals" ON hospitals;
CREATE POLICY "delete_own_hospitals" ON hospitals FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Patients
CREATE TABLE IF NOT EXISTS patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  unique_id text NOT NULL,
  patient_name text NOT NULL,
  age integer,
  sex text CHECK (sex IN ('male','female','other')),
  fees numeric(12,2) DEFAULT 0,
  prescription text DEFAULT '',
  admission_date date,
  follow_up_date date,
  surgery_date date,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_patients" ON patients;
CREATE POLICY "select_own_patients" ON patients FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_patients" ON patients;
CREATE POLICY "insert_own_patients" ON patients FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_patients" ON patients;
CREATE POLICY "update_own_patients" ON patients FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_patients" ON patients;
CREATE POLICY "delete_own_patients" ON patients FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Surgeries
CREATE TABLE IF NOT EXISTS surgeries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  procedure_name text NOT NULL DEFAULT '',
  anaesthesia_type text DEFAULT '',
  procedure_notes text DEFAULT '',
  surgery_date date,
  image_paths text[] DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE surgeries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_surgeries" ON surgeries;
CREATE POLICY "select_own_surgeries" ON surgeries FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_surgeries" ON surgeries;
CREATE POLICY "insert_own_surgeries" ON surgeries FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_surgeries" ON surgeries;
CREATE POLICY "update_own_surgeries" ON surgeries FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_surgeries" ON surgeries;
CREATE POLICY "delete_own_surgeries" ON surgeries FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Follow-ups
CREATE TABLE IF NOT EXISTS follow_ups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  type text CHECK (type IN ('fnac','biopsy')),
  report_number text DEFAULT '',
  lab text DEFAULT '',
  year integer,
  findings text DEFAULT '',
  report_image_paths text[] DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE follow_ups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_follow_ups" ON follow_ups;
CREATE POLICY "select_own_follow_ups" ON follow_ups FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_follow_ups" ON follow_ups;
CREATE POLICY "insert_own_follow_ups" ON follow_ups FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_follow_ups" ON follow_ups;
CREATE POLICY "update_own_follow_ups" ON follow_ups FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_follow_ups" ON follow_ups;
CREATE POLICY "delete_own_follow_ups" ON follow_ups FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Payments
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL DEFAULT 0,
  payment_date date NOT NULL,
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_payments" ON payments;
CREATE POLICY "select_own_payments" ON payments FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_payments" ON payments;
CREATE POLICY "insert_own_payments" ON payments FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_payments" ON payments;
CREATE POLICY "update_own_payments" ON payments FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_payments" ON payments;
CREATE POLICY "delete_own_payments" ON payments FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_patients_user_id ON patients(user_id);
CREATE INDEX IF NOT EXISTS idx_patients_hospital_id ON patients(hospital_id);
CREATE INDEX IF NOT EXISTS idx_surgeries_patient_id ON surgeries(patient_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_patient_id ON follow_ups(patient_id);
CREATE INDEX IF NOT EXISTS idx_payments_hospital_id ON payments(hospital_id);
CREATE INDEX IF NOT EXISTS idx_payments_patient_id ON payments(patient_id);

-- Storage bucket for surgery and report images
INSERT INTO storage.buckets (id, name, public)
VALUES ('surgery-images', 'surgery-images', false)
ON CONFLICT (id) DO NOTHING;

-- Storage policies: users manage only their own folder
DROP POLICY IF EXISTS "select_own_surgery_images" ON storage.objects;
CREATE POLICY "select_own_surgery_images" ON storage.objects FOR SELECT
  TO authenticated USING (bucket_id = 'surgery-images' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "insert_own_surgery_images" ON storage.objects;
CREATE POLICY "insert_own_surgery_images" ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (bucket_id = 'surgery-images' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "update_own_surgery_images" ON storage.objects;
CREATE POLICY "update_own_surgery_images" ON storage.objects FOR UPDATE
  TO authenticated USING (bucket_id = 'surgery-images' AND auth.uid()::text = (storage.foldername(name))[1])
  WITH CHECK (bucket_id = 'surgery-images' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "delete_own_surgery_images" ON storage.objects;
CREATE POLICY "delete_own_surgery_images" ON storage.objects FOR DELETE
  TO authenticated USING (bucket_id = 'surgery-images' AND auth.uid()::text = (storage.foldername(name))[1]);


-- ===== 20260729131426_add_monthly_entries_surgery_types.sql =====
/*
# Add monthly hospital entries, surgery types, and surgery_type column

## Overview
This migration adds support for:
1. Monthly hospital aggregate entries (OP/IP patient counts + fees) without needing individual patient records.
2. Customizable surgery types that the surgeon can add/update beyond the defaults (major, minor, bedside, endoscopy, other).
3. A surgery_type column on the surgeries table.

## New Tables

### monthly_entries
Stores monthly aggregate data per hospital (OP/IP counts, fees generated, fees received).
- id (uuid, PK)
- user_id (uuid, surgeon owner, defaults to auth.uid())
- hospital_id (uuid, FK -> hospitals)
- month (date, first day of the month, e.g. 2025-01-01)
- op_patients (integer, outpatient count)
- ip_patients (integer, inpatient count)
- fees_generated (numeric, total fees for the month)
- fees_received (numeric, amount received that month)
- notes (text)
- created_at (timestamptz)
- Unique constraint on (hospital_id, month) so only one entry per hospital per month.

### surgery_types
Stores customizable surgery type labels. Seeded with defaults.
- id (uuid, PK)
- user_id (uuid, surgeon owner, defaults to auth.uid())
- name (text, e.g. "Major", "Minor", "Bedside", "Endoscopy", "Other")
- created_at (timestamptz)

## Modified Tables

### surgeries
- Added column: surgery_type (text, nullable). Stores the surgery type label.

## Security
- RLS enabled on new tables with owner-scoped CRUD.
- All policies use auth.uid() = user_id.
*/

-- monthly_entries table
CREATE TABLE IF NOT EXISTS monthly_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  month date NOT NULL,
  op_patients integer DEFAULT 0,
  ip_patients integer DEFAULT 0,
  fees_generated numeric(12,2) DEFAULT 0,
  fees_received numeric(12,2) DEFAULT 0,
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE monthly_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_monthly_entries" ON monthly_entries;
CREATE POLICY "select_own_monthly_entries" ON monthly_entries FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_monthly_entries" ON monthly_entries;
CREATE POLICY "insert_own_monthly_entries" ON monthly_entries FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_monthly_entries" ON monthly_entries;
CREATE POLICY "update_own_monthly_entries" ON monthly_entries FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_monthly_entries" ON monthly_entries;
CREATE POLICY "delete_own_monthly_entries" ON monthly_entries FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_entries_hospital_month
  ON monthly_entries(hospital_id, month);

CREATE INDEX IF NOT EXISTS idx_monthly_entries_user_id ON monthly_entries(user_id);

-- surgery_types table
CREATE TABLE IF NOT EXISTS surgery_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE surgery_types ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_surgery_types" ON surgery_types;
CREATE POLICY "select_own_surgery_types" ON surgery_types FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_surgery_types" ON surgery_types;
CREATE POLICY "insert_own_surgery_types" ON surgery_types FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_surgery_types" ON surgery_types;
CREATE POLICY "update_own_surgery_types" ON surgery_types FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_surgery_types" ON surgery_types;
CREATE POLICY "delete_own_surgery_types" ON surgery_types FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_surgery_types_user_id ON surgery_types(user_id);

-- Add surgery_type column to surgeries
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'surgeries' AND column_name = 'surgery_type'
  ) THEN
    ALTER TABLE surgeries ADD COLUMN surgery_type text DEFAULT '';
  END IF;
END $$;


-- ===== 20260729131750_make_payment_patient_nullable.sql =====
/*
# Make payments.patient_id nullable

## Overview
Currently the payments table requires a patient_id (NOT NULL with FK).
This change makes patient_id nullable so payments can be recorded
at the hospital level without needing to select a patient.

## Modified Tables
### payments
- patient_id: changed from NOT NULL to nullable (DROP NOT NULL constraint)
*/

ALTER TABLE payments ALTER COLUMN patient_id DROP NOT NULL;


-- ===== 20260729132357_add_investigations_table.sql =====
/*
# Add investigations table for custom patient investigation reports

## Overview
Adds a new table to store custom investigation reports per patient.
The surgeon can type any investigation name (e.g. "Hemoglobin", "Blood Sugar",
"Creatinine", "Ultrasound", etc.), enter the date and value/result.

## New Tables
### investigations
- id (uuid, PK)
- user_id (uuid, surgeon owner, defaults to auth.uid())
- patient_id (uuid, FK -> patients)
- investigation_name (text, e.g. "Hemoglobin", "Blood Sugar")
- investigation_date (date, when the test was done)
- value (text, the result/value — stored as text to support both numeric and text results)
- notes (text, optional)
- created_at (timestamptz)

## Security
- RLS enabled with owner-scoped CRUD (4 policies, one per verb).
*/

CREATE TABLE IF NOT EXISTS investigations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  investigation_name text NOT NULL DEFAULT '',
  investigation_date date,
  value text DEFAULT '',
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE investigations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_investigations" ON investigations;
CREATE POLICY "select_own_investigations" ON investigations FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_investigations" ON investigations;
CREATE POLICY "insert_own_investigations" ON investigations FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_investigations" ON investigations;
CREATE POLICY "update_own_investigations" ON investigations FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_investigations" ON investigations;
CREATE POLICY "delete_own_investigations" ON investigations FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_investigations_patient_id ON investigations(patient_id);
CREATE INDEX IF NOT EXISTS idx_investigations_user_id ON investigations(user_id);


-- ===== 20260730003142_change_monthly_entries_to_daily.sql =====
/*
# Change hospital OP/IP entries from monthly to daily basis

## Overview
The monthly_entries table currently stores one aggregate row per hospital per month.
This migration adds daily granularity so the surgeon can record OP/IP counts and
fees on a per-day basis. A new `entry_date` column is added and backfilled from the
existing `month` column. The old (hospital_id, month) unique index is replaced with
(hospital_id, entry_date).

## Modified Tables
### monthly_entries
- Added column: entry_date (date) — the specific day of the entry.
- Backfilled entry_date from month (existing monthly entries keep the 1st of their month).
- Dropped unique index on (hospital_id, month).
- Created unique index on (hospital_id, entry_date).
*/

ALTER TABLE monthly_entries ADD COLUMN IF NOT EXISTS entry_date date;

UPDATE monthly_entries SET entry_date = month WHERE entry_date IS NULL;

DROP INDEX IF EXISTS idx_monthly_entries_hospital_month;

CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_entries_hospital_entry_date
  ON monthly_entries(hospital_id, entry_date);

CREATE INDEX IF NOT EXISTS idx_monthly_entries_entry_date ON monthly_entries(entry_date);


-- ===== 20260730003850_seed_default_surgery_types.sql =====
/*
# Make surgery_types user_id nullable and seed defaults
The user_id column was NOT NULL, preventing shared default types from being seeded.
Making it nullable allows global default types. RLS still enforces ownership for
user-created types; default types with NULL user_id are selectable by all authenticated users.
*/

ALTER TABLE surgery_types ALTER COLUMN user_id DROP NOT NULL;

-- Update RLS: allow all authenticated users to SELECT surgery_types (shared defaults have NULL user_id)
DROP POLICY IF EXISTS "select_own_surgery_types" ON surgery_types;
CREATE POLICY "select_own_surgery_types" ON surgery_types FOR SELECT
  TO authenticated USING (auth.uid() = user_id OR user_id IS NULL);

-- Seed the five default surgery types
INSERT INTO surgery_types (name)
VALUES ('Major'), ('Minor'), ('Bedside'), ('Endoscopy'), ('Others')
ON CONFLICT DO NOTHING;


-- ===== 20260730004210_add_surgery_role_column.sql =====
/*
# Add role column to surgeries
Records whether a surgery was done by the surgeon or assisted by them.
- done_by_me: the surgeon performed the surgery
- assisted_by_me: the surgeon assisted in the surgery
*/

ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS role text DEFAULT 'done_by_me';

ALTER TABLE surgeries ADD CONSTRAINT surgeries_role_check
  CHECK (role IN ('done_by_me', 'assisted_by_me'));


-- ===== 20260730014146_add_consent_images_and_proformas.sql =====
/*
# Add consent image storage and consent proformas library

## Overview
Two changes:
1. Add consent_image_paths to surgeries so a scanned patient consent page can be uploaded per surgery.
2. Create consent_proformas — a shared, permanent library of typed consent proforma templates for various procedures in multiple languages. Any authenticated user can read, create, and edit them ("whoever accessing this").

## Modified Tables
### surgeries
- consent_image_paths (text[], default '{}') — storage paths for uploaded patient consent page images.

## New Tables
### consent_proformas
Shared consent proforma templates.
- id (uuid, PK)
- procedure_name (text, not null) — the procedure this proforma applies to
- language (text, not null) — language of the proforma text (e.g. English, Hindi, Tamil)
- content (text) — the full typed proforma body
- created_by (uuid, FK -> auth.users, nullable) — author for attribution
- created_at (timestamptz)
- updated_at (timestamptz)

## Security
- surgeries: no policy change (existing owner-scoped CRUD already covers the new column).
- consent_proformas: RLS enabled. Data is intentionally shared across all authenticated users:
  - SELECT TO authenticated USING (true) — any signed-in user can read every proforma.
  - INSERT/UPDATE/DELETE TO authenticated — any signed-in user can create/edit/remove.
*/

ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS consent_image_paths text[] DEFAULT '{}';

CREATE TABLE IF NOT EXISTS consent_proformas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procedure_name text NOT NULL,
  language text NOT NULL DEFAULT 'English',
  content text DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE consent_proformas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_all_consent_proformas" ON consent_proformas;
CREATE POLICY "select_all_consent_proformas" ON consent_proformas FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "insert_consent_proformas" ON consent_proformas;
CREATE POLICY "insert_consent_proformas" ON consent_proformas FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "update_consent_proformas" ON consent_proformas;
CREATE POLICY "update_consent_proformas" ON consent_proformas FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "delete_consent_proformas" ON consent_proformas;
CREATE POLICY "delete_consent_proformas" ON consent_proformas FOR DELETE
  TO authenticated USING (true);

CREATE INDEX IF NOT EXISTS idx_consent_proformas_procedure ON consent_proformas(procedure_name);
CREATE INDEX IF NOT EXISTS idx_consent_proformas_language ON consent_proformas(language);


-- ===== 20260731011118_tighten_consent_proformas_rls_policies.sql =====
-- Replace overly-permissive INSERT/UPDATE/DELETE policies on consent_proformas
-- with ownership-scoped policies using created_by = auth.uid().
-- SELECT remains open to all authenticated users (shared proforma library).

DROP POLICY IF EXISTS insert_consent_proformas ON public.consent_proformas;
DROP POLICY IF EXISTS update_consent_proformas ON public.consent_proformas;
DROP POLICY IF EXISTS delete_consent_proformas ON public.consent_proformas;

CREATE POLICY insert_own_consent_proformas ON public.consent_proformas
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = created_by);

CREATE POLICY update_own_consent_proformas ON public.consent_proformas
  FOR UPDATE TO authenticated
  USING (auth.uid() = created_by)
  WITH CHECK (auth.uid() = created_by);

CREATE POLICY delete_own_consent_proformas ON public.consent_proformas
  FOR DELETE TO authenticated
  USING (auth.uid() = created_by);


-- ===== 20260803161600_add_patient_type_diagnosis_minor_procedure.sql =====
/*
# Add patient type, diagnosis, and minor procedure fields to patients

1. Purpose
   Patients are now classified as OP (outpatient) or IP (inpatient) after demographic
   entry. OP patients get diagnosis, prescription, a flag for whether a minor procedure
   was done, and optional follow-up. IP patients keep the existing admission/surgery flow.

2. New Columns on `patients`
   - `patient_type` (text, nullable) — 'op' or 'ip'. Nullable so existing rows are not broken.
   - `diagnosis` (text, nullable) — clinical diagnosis for OP patients.
   - `minor_procedure_done` (boolean, default false) — whether a minor procedure was performed.

3. Security
   No new tables. RLS already enabled on `patients`; existing policies cover the new
   columns automatically.

4. Notes
   - All three columns are additive; no data loss.
   - `follow_up_date` already exists on patients for OP follow-up reminders.
*/

ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS patient_type text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS diagnosis text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS minor_procedure_done boolean DEFAULT false;


-- ===== 20260804013636_add_mobile_discharge_attendance.sql =====
/*
# Add mobile number, discharge date, and attendance tracking

1. Purpose
   - Patients get an optional mobile number and (for IP patients) a discharge date.
   - A new `attendance` table tracks daily attendance per hospital:
     present, leave (with a free-text leave type), or extra duty
     (extra / col / others — free-text type).

2. New columns on `patients`
   - `mobile_number` (text, nullable)
   - `discharge_date` (date, nullable) — for IP patients

3. New table `attendance`
   - One row per hospital per date per status entry.
   - `status` is 'present' | 'leave' | 'extra_duty'
   - `leave_type` text (nullable) — free text, e.g. "Casual", "Sick", "Earned"
   - `extra_duty_type` text (nullable) — free text, e.g. "extra", "col", "others"
   - Unique constraint on (hospital_id, attendance_date, status, leave_type, extra_duty_type)
     to avoid exact duplicates.

4. Security
   - RLS enabled on `attendance`; 4 policies (CRUD) scoped to authenticated owner.
   - All columns additive; no data loss.
*/

ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS mobile_number text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS discharge_date date DEFAULT NULL;

CREATE TABLE IF NOT EXISTS attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  status text NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'leave', 'extra_duty')),
  leave_type text DEFAULT NULL,
  extra_duty_type text DEFAULT NULL,
  notes text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;

CREATE POLICY "select_own_attendance" ON attendance FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_own_attendance" ON attendance FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own_attendance" ON attendance FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "delete_own_attendance" ON attendance FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_attendance_hospital_date
  ON attendance (hospital_id, attendance_date);


-- ===== 20260807000000_fix_attendance_user_id_default.sql =====
/*
# Fix attendance table security/insert error

## Problem
The `attendance` table's `user_id` column was created as `NOT NULL` but,
unlike every other table in this schema (hospitals, patients, surgeries,
follow_ups, payments), it was never given `DEFAULT auth.uid()`.

The app's "Add Attendance" form inserts a row without explicitly setting
`user_id` (matching the pattern used for every other table, which relies
on the database default). Because `attendance.user_id` had no default,
every attendance insert left `user_id` as NULL, which then failed the
`insert_own_attendance` row-level-security policy
(`WITH CHECK (auth.uid() = user_id)`) — surfacing as a security/RLS
policy error to the user instead of saving the entry.

## Fix
Add `DEFAULT auth.uid()` to `attendance.user_id`, matching every other
table. No data loss; purely additive.
*/

ALTER TABLE attendance
  ALTER COLUMN user_id SET DEFAULT auth.uid();


-- ===== 20260807010000_add_opinion_patients.sql =====
/*
# Add opinion_patients to monthly_entries

## Purpose
The Hospital daily-entry form previously let the surgeon manually type a
free-hand "IP Patients" count each day. Now that IP patients are tracked
as structured records (via the OP/IP Patient Entry feature, with their
own hospital-specific unique ID), that manual IP counter is repurposed
into an "Opinion Entry" counter — for quick logging of opinion/consult-
only visits that don't need a full patient record.

The existing `ip_patients` column is left untouched (it is still updated
automatically whenever a structured IP patient record is created), so
historical IP counts and dashboard IP figures remain accurate.

## Change
- Add `opinion_patients` (integer, default 0) to `monthly_entries`.
*/

ALTER TABLE monthly_entries
  ADD COLUMN IF NOT EXISTS opinion_patients integer NOT NULL DEFAULT 0;


-- ===== 20260808000000_add_surgeon_sharing.sql =====
/*
# Surgeon-to-surgeon data sharing

## Purpose
Let one surgeon invite a colleague (by email) to view their practice data
read-only, entirely within the app — no external file sharing needed.

## Design
- A new `collaborators` table records invitations: who owns the data
  (`owner_user_id`), who was invited (`invited_email`, and once they sign
  in and accept, `invited_user_id`), and the invite's `status`.
- Existing tables (hospitals, patients, surgeries, monthly_entries,
  attendance, payments) are NOT touched and their RLS policies are NOT
  changed — this keeps every existing screen exactly as safe as before.
- Instead, a set of SECURITY DEFINER read-only functions
  (`shared_*`) let an accepted collaborator pull an owner's data, but
  only SELECT, never INSERT/UPDATE/DELETE. This is how "view-only"
  sharing is enforced: there is no code path for a collaborator to
  write to someone else's data.

## Security
- RLS enabled on `collaborators`.
- Owners can see/manage invitations they created.
- Invited users can see invitations addressed to their signed-in email,
  and accept/decline them (which sets invited_user_id + status).
- The `shared_*` functions internally verify an accepted collaborator
  relationship exists before returning any row.
*/

CREATE TABLE IF NOT EXISTS collaborators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invited_email text NOT NULL,
  invited_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);

ALTER TABLE collaborators ENABLE ROW LEVEL SECURITY;

-- Owner manages invitations they created
DROP POLICY IF EXISTS "owner_select_collaborators" ON collaborators;
CREATE POLICY "owner_select_collaborators" ON collaborators FOR SELECT
  TO authenticated USING (auth.uid() = owner_user_id);

DROP POLICY IF EXISTS "owner_insert_collaborators" ON collaborators;
CREATE POLICY "owner_insert_collaborators" ON collaborators FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = owner_user_id);

DROP POLICY IF EXISTS "owner_update_collaborators" ON collaborators;
CREATE POLICY "owner_update_collaborators" ON collaborators FOR UPDATE
  TO authenticated USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id);

DROP POLICY IF EXISTS "owner_delete_collaborators" ON collaborators;
CREATE POLICY "owner_delete_collaborators" ON collaborators FOR DELETE
  TO authenticated USING (auth.uid() = owner_user_id);

-- Invited user can see + respond to invitations addressed to their email
DROP POLICY IF EXISTS "invitee_select_collaborators" ON collaborators;
CREATE POLICY "invitee_select_collaborators" ON collaborators FOR SELECT
  TO authenticated USING (
    invited_user_id = auth.uid()
    OR lower(invited_email) = lower(auth.jwt() ->> 'email')
  );

DROP POLICY IF EXISTS "invitee_update_collaborators" ON collaborators;
CREATE POLICY "invitee_update_collaborators" ON collaborators FOR UPDATE
  TO authenticated USING (
    invited_user_id = auth.uid()
    OR lower(invited_email) = lower(auth.jwt() ->> 'email')
  ) WITH CHECK (
    invited_user_id = auth.uid()
    OR lower(invited_email) = lower(auth.jwt() ->> 'email')
  );

CREATE INDEX IF NOT EXISTS idx_collaborators_owner ON collaborators(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_collaborators_invited_user ON collaborators(invited_user_id);
CREATE INDEX IF NOT EXISTS idx_collaborators_invited_email ON collaborators(lower(invited_email));

-- Helper: is the current user an accepted collaborator for this owner?
CREATE OR REPLACE FUNCTION is_accepted_collaborator(p_owner_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c
    WHERE c.owner_user_id = p_owner_id
      AND c.invited_user_id = auth.uid()
      AND c.status = 'accepted'
  );
$$;

-- Read-only shared-data functions (one per table needed for the shared view)
CREATE OR REPLACE FUNCTION shared_hospitals(p_owner_id uuid)
RETURNS SETOF hospitals LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM hospitals WHERE user_id = p_owner_id AND is_accepted_collaborator(p_owner_id);
$$;

CREATE OR REPLACE FUNCTION shared_patients(p_owner_id uuid)
RETURNS SETOF patients LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM patients WHERE user_id = p_owner_id AND is_accepted_collaborator(p_owner_id);
$$;

CREATE OR REPLACE FUNCTION shared_surgeries(p_owner_id uuid)
RETURNS SETOF surgeries LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM surgeries WHERE user_id = p_owner_id AND is_accepted_collaborator(p_owner_id);
$$;

CREATE OR REPLACE FUNCTION shared_monthly_entries(p_owner_id uuid)
RETURNS SETOF monthly_entries LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM monthly_entries WHERE user_id = p_owner_id AND is_accepted_collaborator(p_owner_id);
$$;

CREATE OR REPLACE FUNCTION shared_attendance(p_owner_id uuid)
RETURNS SETOF attendance LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM attendance WHERE user_id = p_owner_id AND is_accepted_collaborator(p_owner_id);
$$;

CREATE OR REPLACE FUNCTION shared_payments(p_owner_id uuid)
RETURNS SETOF payments LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM payments WHERE user_id = p_owner_id AND is_accepted_collaborator(p_owner_id);
$$;

-- Lets an owner show a human-readable name/email for who they've invited,
-- and lets an invitee see the owner's email in their pending/accepted list.
CREATE OR REPLACE FUNCTION user_email_for_collaborator(p_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT email FROM auth.users WHERE id = p_user_id;
$$;


-- ===== 20260809000000_add_patient_registration_fields.sql =====
/*
# Support fields for the guided patient registration flow

## Purpose
The patient registration flow is being restructured into a guided,
step-by-step wizard (demographics -> diagnosis -> OP/IP -> branching
detail steps -> fees). A few new fields are needed on `patients` to
support the IP branch (surgical vs non-surgical treatment, discharge
advice, an uploaded discharge summary, and optional treatment photos
for non-surgical patients).

## New columns on patients
- treatment_type: 'surgical' | 'non_surgical', only meaningful for IP
  patients — records which branch of the wizard was used.
- discharge_advice: free-text discharge instructions.
- discharge_summary_path: storage path to an uploaded discharge
  summary file (image or PDF), same storage bucket/pattern as other
  uploads in this app.
- treatment_photo_paths: array of storage paths for optional photos
  taken during non-surgical treatment.

All additive, all nullable/defaulted — no impact on existing rows.
*/

ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS treatment_type text,
  ADD COLUMN IF NOT EXISTS discharge_advice text DEFAULT '',
  ADD COLUMN IF NOT EXISTS discharge_summary_path text,
  ADD COLUMN IF NOT EXISTS treatment_photo_paths text[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'patients_treatment_type_check'
  ) THEN
    ALTER TABLE patients
      ADD CONSTRAINT patients_treatment_type_check
      CHECK (treatment_type IS NULL OR treatment_type IN ('surgical', 'non_surgical'));
  END IF;
END $$;


-- ===== 20260809010000_add_classes_and_publications.sql =====
/*
# Classes (teaching) and Publications

## Purpose
Two new independent record types the surgeon can log:
- classes: teaching sessions/lectures given, linked to a hospital
- publications: papers, posters, and journal articles authored

Both are fully editable after creation (standard owner-scoped CRUD),
and are designed to be optionally surfaced in Reports and the
Surgical Logbook (via app-level include/exclude toggles — no schema
changes needed for that part, it's just a display filter).

## classes
- id, user_id, hospital_id (FK)
- class_date
- class_type (e.g. CME, Workshop, Lecture — free text)
- audience (who the class was for — free text, e.g. "MBBS students",
  "Nursing staff")
- topic
- ppt_path (storage path to an uploaded PPT/PDF, optional)
- notes (optional)

## publications
- id, user_id
- publication_type (poster / paper / journal / other — free text)
- topic (title of the publication)
- author_details (free text — co-authors, author order, etc.)
- month, year (when published)
- platform (journal/conference name)
- file_path (optional uploaded copy of the publication)
- notes (optional)

## Security
RLS enabled on both, standard 4-policy owner-scoped CRUD pattern
matching every other table in this schema.
*/

CREATE TABLE IF NOT EXISTS classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid REFERENCES hospitals(id) ON DELETE SET NULL,
  class_date date,
  class_type text DEFAULT '',
  audience text DEFAULT '',
  topic text DEFAULT '',
  ppt_path text,
  notes text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE classes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_classes" ON classes;
CREATE POLICY "select_own_classes" ON classes FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_classes" ON classes;
CREATE POLICY "insert_own_classes" ON classes FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_classes" ON classes;
CREATE POLICY "update_own_classes" ON classes FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_classes" ON classes;
CREATE POLICY "delete_own_classes" ON classes FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_classes_hospital ON classes(hospital_id);
CREATE INDEX IF NOT EXISTS idx_classes_date ON classes(class_date);


CREATE TABLE IF NOT EXISTS publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  publication_type text DEFAULT '',
  topic text DEFAULT '',
  author_details text DEFAULT '',
  month integer,
  year integer,
  platform text DEFAULT '',
  file_path text,
  notes text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE publications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_publications" ON publications;
CREATE POLICY "select_own_publications" ON publications FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_publications" ON publications;
CREATE POLICY "insert_own_publications" ON publications FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_publications" ON publications;
CREATE POLICY "update_own_publications" ON publications FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_publications" ON publications;
CREATE POLICY "delete_own_publications" ON publications FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_publications_year ON publications(year);


-- ===== 20260816000000_add_duty_type_and_col_linkage.sql =====
/*
# Add duty_type and a real COL redemption link to attendance

## Purpose
1. `duty_type` lets a "present" attendance row be tagged 'normal' or 'duty'
   (a distinct duty shift), without touching the existing `status` enum
   ('present' | 'leave' | 'extra_duty') that Extra Duty / COL already rely on.
2. `compensated_working_date` lets a `leave` row explicitly record which
   COL-earned date (an existing `extra_duty` + `extra_duty_type='col'` row)
   it redeems, replacing the app's previous behaviour of *guessing* this
   pairing at render time from scratch on every page load.
3. A partial unique index prevents the same COL-earned date from ever being
   redeemed by two different leave rows for the same user.

Both new columns are nullable and additive — no existing data is touched,
no existing column is altered or dropped.
*/

ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS duty_type text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS compensated_working_date date DEFAULT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_col_redemption
  ON attendance (user_id, compensated_working_date)
  WHERE compensated_working_date IS NOT NULL;


-- ===== 20260816000001_dedupe_and_constrain_attendance.sql =====
/*
# De-duplicate attendance and enforce the constraint the original migration promised

## Background
The migration that created `attendance` (20260804013636) documented a plan
to add "a unique constraint on (hospital_id, attendance_date, status,
leave_type, extra_duty_type) to avoid exact duplicates" — but the constraint
was never actually added, only a plain non-unique index. This migration
finally adds it, so the same attendance entry can no longer be submitted
twice for the same hospital/date/status (this is also what makes the new
auto-attendance-on-patient-entry feature safe to call repeatedly).

## Before running this
If you want to see how many duplicate rows exist first, run this as a
separate, standalone check (safe, read-only):

  SELECT hospital_id, attendance_date, status,
         COALESCE(leave_type,''), COALESCE(extra_duty_type,''), COUNT(*)
  FROM attendance
  GROUP BY 1,2,3,4,5
  HAVING COUNT(*) > 1;

## What this migration does
1. For any exact-duplicate group, keeps only the oldest row (by id) and
   deletes the rest.
2. Adds the unique index so duplicates can't be re-created going forward.

Leave / extra_duty rows with different leave_type / extra_duty_type values
on the same hospital+date are NOT considered duplicates and are left alone
(status alone doesn't collapse them — only truly identical rows are removed).
*/

DELETE FROM attendance a USING attendance b
WHERE a.id > b.id
  AND a.hospital_id = b.hospital_id
  AND a.attendance_date = b.attendance_date
  AND a.status = b.status
  AND COALESCE(a.leave_type, '') = COALESCE(b.leave_type, '')
  AND COALESCE(a.extra_duty_type, '') = COALESCE(b.extra_duty_type, '');

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_no_exact_dupes
  ON attendance (hospital_id, attendance_date, status, COALESCE(leave_type, ''), COALESCE(extra_duty_type, ''));


-- ===== 20260816000002_add_prescription_items.sql =====
/*
# Add structured prescription_items to patients

## Purpose
The Discharge Advice module needs a dynamic prescription table — rows AND
columns can be added/edited/reordered/deleted by the user (default columns:
Drug Name, Dose, Dosage/Frequency, No. of Days, Instructions) — alongside
the existing free-text `discharge_advice` and `prescription` fields.
Rather than a separate table (which would need its own RLS policies and
joins for what is always edited/read as one unit with its parent patient),
this is stored as a single JSONB object directly on `patients` — consistent
with how `image_paths` / `treatment_photo_paths` are already stored as
arrays on this table.

Shape: { "columns": [{ "key": "drug_name", "label": "Drug Name" }, ...],
         "rows": [{ "drug_name": "", "dose": "", ... }, ...] }

Additive only — existing `prescription` (free text) column is untouched.
*/

ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS prescription_items jsonb NOT NULL DEFAULT '{"columns":[{"key":"drug_name","label":"Drug Name"},{"key":"dose","label":"Dose"},{"key":"frequency","label":"Dosage / Frequency"},{"key":"days","label":"No. of Days"},{"key":"instructions","label":"Instructions"}],"rows":[]}'::jsonb;


-- ===== 20260817000000_add_vitals.sql =====
/*
# Add vitals table

## Purpose
A repeatable, optional, dated log of vitals readings (BP, pulse,
temperature, SpO2, respiratory rate) per patient — shown on the new
Basic Details tab of Patient Details. Never required; a patient can have
zero vitals rows.

## Security
RLS enabled, 4 owner-scoped policies, same shape as `attendance`
(see 20260804013636_add_mobile_discharge_attendance.sql).
*/

CREATE TABLE IF NOT EXISTS vitals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  recorded_at date NOT NULL DEFAULT CURRENT_DATE,
  bp_systolic integer,
  bp_diastolic integer,
  pulse integer,
  temperature numeric,
  spo2 integer,
  respiratory_rate integer,
  notes text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE vitals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "select_own_vitals" ON vitals FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_own_vitals" ON vitals FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own_vitals" ON vitals FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "delete_own_vitals" ON vitals FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_vitals_patient ON vitals (patient_id);


-- ===== 20260817000001_scope_col_redemption_by_hospital.sql =====
/*
# Scope the COL redemption unique index by hospital, not just user

## Background
The earlier migration (20260816000000_add_duty_type_and_col_linkage.sql)
added a unique index on (user_id, compensated_working_date) to stop the
same COL credit being redeemed twice. Now that COL is hospital-strict — a
credit earned at hospital A can only be redeemed at hospital A — that index
is too broad: it would also block a doctor from redeeming a coincidentally
same-dated credit at a *different* hospital, which is a legitimate,
separate credit. Re-scope it to (user_id, hospital_id,
compensated_working_date).

The old index is dropped and replaced; no data is deleted.
*/

DROP INDEX IF EXISTS idx_attendance_col_redemption;

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_col_redemption
  ON attendance (user_id, hospital_id, compensated_working_date)
  WHERE compensated_working_date IS NOT NULL;


-- ===== 20260826000000_add_follow_up_visits_table.sql =====
/*
# Add follow_up_visits table

## Purpose
A dated history of follow-up consultation visits per patient — distinct
from the existing `follow_ups` table (which is specifically FNAC/biopsy
pathology reports). Each visit captures free-text clinical notes/recovery
observations plus its own dynamic prescription table (same JSONB shape as
`patients.prescription_items`), so a patient's Patient Details "Follow-ups"
tab can show a full history of consultation notes and repeat prescriptions
over time, not just the single "current" prescription on the patient row.

## New Tables
### follow_up_visits
- id (uuid, PK)
- user_id (uuid, owner, defaults to auth.uid())
- patient_id (uuid, FK -> patients)
- visit_date (date, defaults to today)
- notes (text, clinical notes / recovery progress / observations)
- prescription_items (jsonb, same {columns, rows} shape as patients.prescription_items)
- created_at (timestamptz)

## Security
RLS enabled, 4 owner-scoped policies, same shape as `vitals`
(see 20260817000000_add_vitals.sql).
*/

CREATE TABLE IF NOT EXISTS follow_up_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  visit_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text DEFAULT '',
  prescription_items jsonb NOT NULL DEFAULT '{"columns":[{"key":"drug_name","label":"Drug Name"},{"key":"dose","label":"Dose"},{"key":"frequency","label":"Dosage / Frequency"},{"key":"days","label":"No. of Days"},{"key":"instructions","label":"Instructions"}],"rows":[]}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE follow_up_visits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "select_own_follow_up_visits" ON follow_up_visits FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_own_follow_up_visits" ON follow_up_visits FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own_follow_up_visits" ON follow_up_visits FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "delete_own_follow_up_visits" ON follow_up_visits FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_follow_up_visits_patient ON follow_up_visits (patient_id);


-- ===== 20260826000001_add_investigation_attachments.sql =====
/*
# Add attachment_paths to investigations

## Purpose
The Investigations tab on Patient Details needs a full image/attachment
viewer (lab panels, USG/CT/MRI/X-ray images, histology report scans), same
pattern as `surgeries.image_paths` and `follow_ups.report_image_paths` —
an array of Supabase Storage object paths in the existing `surgery-images`
bucket, resolved to signed URLs client-side via `getImageUrl`.

Additive only — no existing column touched.
*/

ALTER TABLE investigations
  ADD COLUMN IF NOT EXISTS attachment_paths text[] NOT NULL DEFAULT '{}';


-- ===== 20260826000002_add_surgery_category_and_implants.sql =====
/*
# Add procedure_category and implants to surgeries

## Purpose
1. `procedure_category` is an explicit, constrained classification (Major /
   Minor / Bedside / Endoscopy / Others) used to drive the Surgery Card
   breakdown on the Dashboard and the Surgical Logbook's page layout rules
   (1 full page per Major case, up to 2 per page for Minor/Bedside/etc).
   This is separate from the existing free-text `surgery_type` column,
   which records the specific procedure/technique (e.g. "Laparoscopic")
   and is drawn from the user-managed `surgery_types` list. Rows saved
   before this column existed have `procedure_category = NULL`; app code
   falls back to its existing surgery_type-name heuristic in that case, so
   no backfill is required.
2. `implants` is a free-text field for implant details used during the
   procedure (e.g. mesh, plate, screws) — optional, blank by default.

Additive only — no existing column touched or dropped.
*/

ALTER TABLE surgeries
  ADD COLUMN IF NOT EXISTS procedure_category text DEFAULT NULL
    CHECK (procedure_category IS NULL OR procedure_category IN ('Major', 'Minor', 'Bedside', 'Endoscopy', 'Others')),
  ADD COLUMN IF NOT EXISTS implants text DEFAULT '';


-- ===== 20260826000003_tighten_attendance_to_one_per_day.sql =====
/*
# Tighten attendance to one record per (doctor, hospital, date)

## Background
20260816000001 added a unique index on
(hospital_id, attendance_date, status, leave_type, extra_duty_type) —
which stops *exact* duplicates but still allows several different-status
rows for the same hospital on the same day (e.g. an auto-created "present"
row from logging an OP visit, plus a separately-added "leave" row for that
same day). The app's attendance model is meant to represent one day's
status per hospital, so this migration enforces that properly: at most one
attendance row per (doctor_id, hospital_id, date).

## What this migration does
1. For any hospital+date with more than one row for the same doctor, keeps
   exactly one — preferring the most specific/intentional entry (an
   explicit leave, then extra duty, then a marked "duty" day, then a plain
   auto-marked "present") and, among equal priority, the most recently
   created row — and deletes the rest.
2. Replaces the old finer-grained unique index with a single unique index
   on (user_id, hospital_id, attendance_date).

Application code (Hospitals.tsx `handleSaveAttendance`) is updated
alongside this migration to upsert on this same key instead of blind
inserting, so saving attendance for a hospital+date that already has a
row updates it in place rather than conflicting.
*/

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id, hospital_id, attendance_date
      ORDER BY
        CASE
          WHEN status = 'leave' THEN 0
          WHEN status = 'extra_duty' THEN 1
          WHEN status = 'present' AND duty_type = 'duty' THEN 2
          ELSE 3
        END ASC,
        created_at DESC
    ) AS rn
  FROM attendance
)
DELETE FROM attendance a
USING ranked r
WHERE a.id = r.id AND r.rn > 1;

DROP INDEX IF EXISTS idx_attendance_no_exact_dupes;

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_one_per_doctor_hospital_day
  ON attendance (user_id, hospital_id, attendance_date);


-- ===== 20260831000000_add_duty_subtype_column.sql =====
/*
  # Add duty_subtype for 24-Hour Duty free-text sub-classification

  ## Purpose
  The unified attendance picker's "24 Hrs Duty" option (status='present',
  duty_type='duty') now captures an optional free-text "Type of Duty"
  (e.g. "ICU cover", "Casualty"). `duty_subtype` is nullable and only
  meaningful when duty_type='duty'.

  ## leave_type / extra_duty_type
  No DB change: both remain plain nullable `text` with no CHECK constraint.
  Going forward the app writes leave_type using a fixed set of slugs
  ('casual' | 'week_off' | 'medical' | 'pdo' | 'col') and extra_duty_type
  using ('col' | 'extra' | 'others' | free text for "Others"), but existing
  free-text rows written before this change remain valid, readable data —
  no backfill, no constraint that could reject them.
*/

ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS duty_subtype text DEFAULT NULL;


-- ===== 20260904000000_add_col_reason_and_surgery_outcome.sql =====
/*
  # Add col_reason to attendance and outcome to surgeries

  ## col_reason
  Free-text "Reason / Occasion" captured when a COL credit is earned
  (Extra Duty -> COL), e.g. "Republic Day Duty Compensation",
  "Emergency On-Call Compensated". Nullable, optional — not every credit
  needs a stated occasion, and existing rows have none.

  ## outcome
  Free-text clinical outcome for a surgery/procedure (e.g. "Uneventful
  recovery", "Wound infection", "Readmitted"), entered per-case so it
  works for OP/Opinion day-care procedures too, not just IP patients
  (who are the only ones with a discharge_advice field today). Nullable,
  optional.
*/

ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS col_reason text DEFAULT NULL;

ALTER TABLE surgeries
  ADD COLUMN IF NOT EXISTS outcome text DEFAULT NULL;


-- ===== 20260904000001_create_revenue_transactions.sql =====
/*
  # Revenue transactions — multiple fee entries per hospital+day

  ## Purpose
  monthly_entries holds exactly one row per (hospital_id, entry_date),
  conflating OP/IP/Opinion patient counts with a single overwritable
  fees_generated/fees_received pair — a doctor can't log a separate
  morning consult fee, an evening round fee, and a cash settlement for
  the same hospital on the same day without overwriting each other.

  revenue_transactions is a new, append-only child log (patient counts
  on monthly_entries are untouched) — any number of transactions per
  hospital+day, each optionally generated and/or received. The day's
  totals become a live sum across every matching row instead of one
  hand-typed scalar.

  ## Columns
  - hospital_id, entry_date: which hospital+day this transaction belongs to
  - description: free text label, e.g. "Evening round fee", "Cash settlement"
  - amount_generated / amount_received: either or both may be 0 — a
    transaction can represent fee billed (generated), fee collected
    (received), or both at once

  ## Security
  Standard owner-scoped RLS, matching every other table in this schema.
*/

CREATE TABLE IF NOT EXISTS revenue_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  entry_date date NOT NULL,
  description text DEFAULT '',
  amount_generated numeric(12,2) NOT NULL DEFAULT 0,
  amount_received numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE revenue_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_revenue_transactions" ON revenue_transactions;
CREATE POLICY "select_own_revenue_transactions" ON revenue_transactions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_revenue_transactions" ON revenue_transactions;
CREATE POLICY "insert_own_revenue_transactions" ON revenue_transactions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_revenue_transactions" ON revenue_transactions;
CREATE POLICY "update_own_revenue_transactions" ON revenue_transactions FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_revenue_transactions" ON revenue_transactions;
CREATE POLICY "delete_own_revenue_transactions" ON revenue_transactions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_revenue_transactions_hospital_date ON revenue_transactions(hospital_id, entry_date);


-- ===== 20260904000002_extend_classes_for_scheduler_and_repository.sql =====
/*
  # Extend classes into an academic scheduler + presentation repository

  ## New columns
  - class_time: optional time-of-day (free text, e.g. "5:00 PM") — kept
    as text rather than a `time` column since sessions are often quoted
    loosely ("Evening", "9-10 AM") and this stays consistent with the
    free-text class_type/audience columns already on this table.
  - location: venue or platform (e.g. "Seminar Hall 2", "Zoom")
  - presenter: who is presenting/teaching
  - category: subspecialty/category tag for search/filtering (e.g.
    "General Surgery", "Journal Club")

  ## ppt_paths
  The existing ppt_path (single nullable text) becomes ppt_paths (text
  array), mirroring the surgeries.image_paths convention — a class can
  have multiple attached files (slides + a lecture PDF). Existing single
  uploads are backfilled into the array; ppt_path itself is left in
  place, unused by new code, rather than dropped, so no data is lost if
  anything still reads it.
*/

ALTER TABLE classes
  ADD COLUMN IF NOT EXISTS class_time text DEFAULT '',
  ADD COLUMN IF NOT EXISTS location text DEFAULT '',
  ADD COLUMN IF NOT EXISTS presenter text DEFAULT '',
  ADD COLUMN IF NOT EXISTS category text DEFAULT '',
  ADD COLUMN IF NOT EXISTS ppt_paths text[] DEFAULT '{}';

UPDATE classes
  SET ppt_paths = ARRAY[ppt_path]
  WHERE ppt_path IS NOT NULL AND (ppt_paths IS NULL OR ppt_paths = '{}');

CREATE INDEX IF NOT EXISTS idx_classes_category ON classes(category);


-- ===== 20260905000000_add_patient_counts_to_revenue_transactions.sql =====
/*
  # Extend revenue_transactions to cover OP/IP/Opinion counts too

  ## Purpose
  revenue_transactions already lets a doctor log any number of discrete
  fee entries per hospital+day, summed live. The same gap existed for
  patient counts — monthly_entries.op_patients/ip_patients/opinion_patients
  is a single overwritable number per hospital+day. Rather than build a
  second, parallel multi-entry mechanism, this reuses the same table:
  each transaction row may now also carry an OP/IP/Opinion count (0 by
  default), summed alongside monthly_entries' single quick-total the same
  way amount_generated/amount_received already are.

  monthly_entries itself is unchanged — it remains a valid single-entry
  shortcut, additive with these transaction rows, not replaced by them.
*/

ALTER TABLE revenue_transactions
  ADD COLUMN IF NOT EXISTS op_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ip_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opinion_count integer NOT NULL DEFAULT 0;


-- ===== 20261112000000_add_gov_holidays_and_government_hospitals.sql =====
/*
  # Government holidays + government-hospital flag (COL auto-credit)

  ## hospitals.is_government
  Marks a hospital as a government hospital (e.g. NMCH). Any duty worked
  there on a government holiday automatically counts as a COL credit
  (computed in the app — no attendance rows are rewritten). Existing
  hospitals whose name contains "NMCH" are flagged as government; every
  other hospital stays private until toggled on the Hospitals page.

  ## gov_holidays
  The doctor's own government holiday calendar, one row per date:
  - a named holiday (e.g. "Pongal") with is_cancelled = false, or
  - is_cancelled = true to cancel a holiday on that date — used to switch
    off an automatic second-Saturday holiday (second Saturdays are holidays
    by default and are NOT stored; only cancellations are).
  Owner-only RLS, same pattern as every other per-doctor table.

  Additive only: one new column with a default, one new table.
*/

ALTER TABLE hospitals
  ADD COLUMN IF NOT EXISTS is_government boolean NOT NULL DEFAULT false;

UPDATE hospitals SET is_government = true WHERE name ILIKE '%nmch%';

CREATE TABLE IF NOT EXISTS gov_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  holiday_date date NOT NULL,
  name text NOT NULL DEFAULT '',
  is_cancelled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, holiday_date)
);

ALTER TABLE gov_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_gov_holidays" ON gov_holidays;
CREATE POLICY "select_own_gov_holidays" ON gov_holidays FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_gov_holidays" ON gov_holidays;
CREATE POLICY "insert_own_gov_holidays" ON gov_holidays FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_gov_holidays" ON gov_holidays;
CREATE POLICY "update_own_gov_holidays" ON gov_holidays FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_gov_holidays" ON gov_holidays;
CREATE POLICY "delete_own_gov_holidays" ON gov_holidays FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_gov_holidays_user_date ON gov_holidays (user_id, holiday_date);


-- ===== 20261118000000_add_recycle_bin_templates_settings_complications.sql =====
/*
  # Recycle bin, operative-note templates, user settings, complications

  ## recycle_bin
  A snapshot of every record removed by a delete in the app (the row plus
  its dependent rows, as JSON), kept so it can be restored. The app purges
  entries older than 30 days.

  ## note_templates
  Saved operative-note templates, optionally tied to a procedure name.

  ## user_settings
  One row per doctor for preferences that must follow them across devices
  (currently yearly leave quotas), as JSON.

  ## surgeries.clavien_dindo / surgeries.complications
  Structured complication grade (Clavien–Dindo: none, I, II, IIIa, IIIb,
  IVa, IVb, V) plus free-text details, for research-grade outcome data.
  Nullable — existing cases are unaffected.

  Additive only; owner-only RLS on every new table.
*/

CREATE TABLE IF NOT EXISTS recycle_bin (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  label text NOT NULL DEFAULT '',
  snapshot jsonb NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS note_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  procedure_name text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE surgeries
  ADD COLUMN IF NOT EXISTS clavien_dindo text DEFAULT NULL
    CHECK (clavien_dindo IS NULL OR clavien_dindo IN ('none', 'I', 'II', 'IIIa', 'IIIb', 'IVa', 'IVb', 'V')),
  ADD COLUMN IF NOT EXISTS complications text DEFAULT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['recycle_bin', 'note_templates', 'user_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "select_own_%s" ON %I', t, t);
    EXECUTE format('CREATE POLICY "select_own_%s" ON %I FOR SELECT TO authenticated USING (auth.uid() = user_id)', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "insert_own_%s" ON %I', t, t);
    EXECUTE format('CREATE POLICY "insert_own_%s" ON %I FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id)', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "update_own_%s" ON %I', t, t);
    EXECUTE format('CREATE POLICY "update_own_%s" ON %I FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "delete_own_%s" ON %I', t, t);
    EXECUTE format('CREATE POLICY "delete_own_%s" ON %I FOR DELETE TO authenticated USING (auth.uid() = user_id)', t, t);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_recycle_bin_user_deleted ON recycle_bin (user_id, deleted_at DESC);
CREATE INDEX IF NOT EXISTS idx_note_templates_user ON note_templates (user_id);


-- ===== 20261127000000_add_procedure_counts_to_daily_entries.sql =====
/*
  # Procedure numbers on daily entries

  The daily entry (monthly_entries row for a hospital + date) now records how
  many procedures were done that day, split into Major / Minor / Bedside /
  Endoscopy. The day's total is the sum of the four.

  Additive only: existing rows get 0 and keep working.
*/

ALTER TABLE monthly_entries
  ADD COLUMN IF NOT EXISTS procedures_major integer NOT NULL DEFAULT 0 CHECK (procedures_major >= 0),
  ADD COLUMN IF NOT EXISTS procedures_minor integer NOT NULL DEFAULT 0 CHECK (procedures_minor >= 0),
  ADD COLUMN IF NOT EXISTS procedures_bedside integer NOT NULL DEFAULT 0 CHECK (procedures_bedside >= 0),
  ADD COLUMN IF NOT EXISTS procedures_endoscopy integer NOT NULL DEFAULT 0 CHECK (procedures_endoscopy >= 0);


-- ===== 20261127010000_add_case_photos.sql =====
/*
  # Case photos (surgical image manager)

  One row per clinical photo. Life cycle:
    1. Captured/uploaded -> status 'pending', surgery_id NULL ("Inbox"),
       original stored privately at original_path.
    2. Assigned to a surgery (surgery_id set) -> waits in "Pending review".
    3. Reviewed & approved -> a cleaned copy (redactions burned in, all
       metadata stripped) is saved at clean_path, the original is deleted
       and original_path cleared. Status 'approved'.
  edits holds the reviewer's work in progress (rotation + redaction boxes)
  so a half-finished review survives closing the app.
  presentation_path is an optional labelled copy for slides; the clean
  image is never modified by labelling.

  Additive only; owner-only RLS. Files live in the existing private
  "surgery-images" bucket under <user id>/case-photos/.
*/

CREATE TABLE IF NOT EXISTS case_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  surgery_id uuid REFERENCES surgeries(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
  source text NOT NULL DEFAULT 'camera' CHECK (source IN ('camera', 'upload')),
  taken_at timestamptz,
  group_hint text NOT NULL DEFAULT '',
  stage text CHECK (stage IS NULL OR stage IN ('pre_op', 'intra_op', 'specimen', 'post_op', 'follow_up', 'op_note')),
  stage_detail text NOT NULL DEFAULT '',
  edits jsonb NOT NULL DEFAULT '{}'::jsonb,
  original_path text,
  clean_path text,
  presentation_path text,
  label jsonb,
  reviewed_at timestamptz,
  -- Android app only: content:// URI of the gallery original this photo was
  -- imported from, so it can be deleted from the phone after approval.
  device_uri text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE case_photos ADD COLUMN IF NOT EXISTS device_uri text;

ALTER TABLE case_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_case_photos" ON case_photos;
CREATE POLICY "select_own_case_photos" ON case_photos FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_case_photos" ON case_photos;
CREATE POLICY "insert_own_case_photos" ON case_photos FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_case_photos" ON case_photos;
CREATE POLICY "update_own_case_photos" ON case_photos FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_case_photos" ON case_photos;
CREATE POLICY "delete_own_case_photos" ON case_photos FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_case_photos_user_status ON case_photos (user_id, status);
CREATE INDEX IF NOT EXISTS idx_case_photos_surgery ON case_photos (surgery_id);


-- ===== 20261128000000_add_case_photo_cloud_copies.sql =====
/*
  # Cloud copies of approved case photos

  Each doctor can connect their own cloud storage (Google Drive, OneDrive,
  Dropbox, S3-compatible bucket or NAS/WebDAV). Approved photos stay in the
  app's private storage and a copy is uploaded to each connected cloud.

  cloud_copies records what has been copied where, per provider, e.g.
    {"gdrive": {"clean": true, "presentation": "a1b2c3", "at": "2026-11-28T10:00:00Z"}}
  so uploads are never repeated and failures can be retried.

  Sign-in tokens and storage keys are NOT stored here — they stay on the
  doctor's own device.

  Additive only.
*/

ALTER TABLE case_photos ADD COLUMN IF NOT EXISTS cloud_copies jsonb NOT NULL DEFAULT '{}'::jsonb;

/*
  # HPE report photos

  New photo stage 'hpe_report': a photographed histopathology report. On
  approval it is attached to the patient's HPE record (follow_ups) and its
  report number / diagnosis are filled in if empty.
*/
ALTER TABLE case_photos DROP CONSTRAINT IF EXISTS case_photos_stage_check;
ALTER TABLE case_photos ADD CONSTRAINT case_photos_stage_check
  CHECK (stage IS NULL OR stage IN ('pre_op', 'intra_op', 'specimen', 'post_op', 'follow_up', 'op_note', 'hpe_report'));


-- ===== 20261201000000_private_col_to_extra_duty.sql =====
/*
  # COL only at government hospitals

  Private hospitals do not earn COL. Existing COL duty entries at private
  hospitals become Extra duty, keeping their date and the original reason in
  the details text, so no history is lost:
    extra_duty_type 'col'  ->  'Extra duty (was COL: <reason>)'

  COL leave entries at private hospitals are left unchanged (they still show
  as leave in the date-wise log).

  Safe to run more than once.
*/

UPDATE attendance a
SET extra_duty_type = 'Extra duty (was COL' || COALESCE(': ' || NULLIF(trim(a.col_reason), ''), '') || ')',
    col_reason = NULL
FROM hospitals h
WHERE h.id = a.hospital_id
  AND COALESCE(h.is_government, false) = false
  AND a.status = 'extra_duty'
  AND lower(trim(COALESCE(a.extra_duty_type, ''))) = 'col';


-- ===== 20261202000000_outcomes_topics_op_notes.sql =====
/*
  # Outcome audit, exam topics and operative notes

  surgeries:
    - wound_infection    yes / no (blank = not recorded)
    - readmission_30d    readmitted within 30 days: yes / no (blank = not recorded)
    - length_of_stay     days in hospital after surgery
    - topic_tags         exam topics for revision (breast, hernia, thyroid…)
    - operative_findings findings printed on the operative note
    - op_note_path       the operative note PDF attached to the case (storage path)

  Safe to run more than once.
*/

ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS wound_infection boolean;
ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS readmission_30d boolean;
ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS length_of_stay integer;
ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS topic_tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS operative_findings text NOT NULL DEFAULT '';
ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS op_note_path text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'surgeries_length_of_stay_check') THEN
    ALTER TABLE surgeries ADD CONSTRAINT surgeries_length_of_stay_check CHECK (length_of_stay IS NULL OR (length_of_stay >= 0 AND length_of_stay <= 365));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS surgeries_topic_tags_idx ON surgeries USING gin (topic_tags);



-- ===== 20261220000000_pay_rules_consent.sql =====
/*
  # Pay rules per hospital, procedure fees, patient consent (20 Dec 2026)

  hospitals:
    - pay_salary          this hospital pays a monthly salary
    - pay_op_fees         OP fees count as revenue
    - pay_procedure_fees  procedure fees count as revenue
    - monthly_salary      INR per month
    - weekly_off_day      0 = Sunday … 6 = Saturday (private hospitals)
    Left blank on existing hospitals, which keep counting fees as before.
    Government hospitals are always treated as salary only.

  monthly_entries:
    - procedure_fees      the day's procedure fees, kept apart from OP fees

  patients:
    - data_consent        patient agreed to their details being stored
*/

ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS pay_salary boolean;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS pay_op_fees boolean;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS pay_procedure_fees boolean;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS monthly_salary numeric(12,2);
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS weekly_off_day smallint DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE hospitals ADD CONSTRAINT hospitals_weekly_off_day_check CHECK (weekly_off_day BETWEEN 0 AND 6);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE hospitals ADD CONSTRAINT hospitals_monthly_salary_check CHECK (monthly_salary IS NULL OR monthly_salary >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE monthly_entries ADD COLUMN IF NOT EXISTS procedure_fees numeric(12,2) DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE monthly_entries ADD CONSTRAINT monthly_entries_procedure_fees_check CHECK (procedure_fees IS NULL OR procedure_fees >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE patients ADD COLUMN IF NOT EXISTS data_consent boolean DEFAULT false;


-- ===== 20261221000000_expenses_tds_planned_implants.sql =====
/*
  # Phase 2 (20 Dec 2026): expenses, TDS, planned surgeries, implant details

  expenses           professional expenses (conferences, CME, instruments,
                     travel, indemnity insurance, …) — net income = revenue − expenses
  tds_entries        tax deducted at source by a hospital, for the year-end statement
  planned_surgeries  booked cases with an optional pre-op checklist
  surgeries          implant_brand / implant_size / implant_batch (optional),
                     so patients can be found quickly if a product is recalled

  Logbook targets are kept in user_settings (no table needed).
  Standard owner-scoped RLS, like every other table.
*/

CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  expense_date date NOT NULL,
  category text NOT NULL DEFAULT 'Other',
  description text NOT NULL DEFAULT '',
  amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  hospital_id uuid REFERENCES hospitals(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_expenses" ON expenses;
CREATE POLICY "select_own_expenses" ON expenses FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_expenses" ON expenses;
CREATE POLICY "insert_own_expenses" ON expenses FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_expenses" ON expenses;
CREATE POLICY "update_own_expenses" ON expenses FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_expenses" ON expenses;
CREATE POLICY "delete_own_expenses" ON expenses FOR DELETE
  TO authenticated USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses(user_id, expense_date);

CREATE TABLE IF NOT EXISTS tds_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  entry_date date NOT NULL,
  amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE tds_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_tds_entries" ON tds_entries;
CREATE POLICY "select_own_tds_entries" ON tds_entries FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_tds_entries" ON tds_entries;
CREATE POLICY "insert_own_tds_entries" ON tds_entries FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_tds_entries" ON tds_entries;
CREATE POLICY "update_own_tds_entries" ON tds_entries FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_tds_entries" ON tds_entries;
CREATE POLICY "delete_own_tds_entries" ON tds_entries FOR DELETE
  TO authenticated USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_tds_entries_hospital_date ON tds_entries(hospital_id, entry_date);

CREATE TABLE IF NOT EXISTS planned_surgeries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid REFERENCES hospitals(id) ON DELETE SET NULL,
  patient_id uuid REFERENCES patients(id) ON DELETE SET NULL,
  patient_name text NOT NULL DEFAULT '',
  procedure_name text NOT NULL DEFAULT '',
  planned_date date,
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE planned_surgeries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_planned_surgeries" ON planned_surgeries;
CREATE POLICY "select_own_planned_surgeries" ON planned_surgeries FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_planned_surgeries" ON planned_surgeries;
CREATE POLICY "insert_own_planned_surgeries" ON planned_surgeries FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_planned_surgeries" ON planned_surgeries;
CREATE POLICY "update_own_planned_surgeries" ON planned_surgeries FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_planned_surgeries" ON planned_surgeries;
CREATE POLICY "delete_own_planned_surgeries" ON planned_surgeries FOR DELETE
  TO authenticated USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_planned_surgeries_date ON planned_surgeries(user_id, planned_date);

ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS implant_brand text;
ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS implant_size text;
ALTER TABLE surgeries ADD COLUMN IF NOT EXISTS implant_batch text;


-- ===== 20261221000001_case_photo_hash.sql =====
/*
  # Case photo fingerprint (21 Dec 2026)

  case_photos.content_hash: SHA-256 of the original file, so the same picture
  is never uploaded twice (re-import from the gallery folder, shared again…).
*/

ALTER TABLE case_photos ADD COLUMN IF NOT EXISTS content_hash text;
CREATE INDEX IF NOT EXISTS idx_case_photos_user_hash ON case_photos(user_id, content_hash);


-- ===== 20261224000000_hospital_location_visits.sql =====
/*
  # Hospital entry / exit log (24 Dec 2026)

  hospitals: latitude, longitude, geofence_radius_m — where the hospital is,
  so the phone can tell when the doctor arrives and leaves.

  hospital_visits: one row per stay at a hospital — entered_at, exited_at
  (null while still there), source ('auto' = Android app noticed it,
  'manual' = Check in / Check out button), verified (location matched).
  Only these times are stored, never a location trail.
*/

ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS latitude double precision;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS longitude double precision;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS geofence_radius_m integer DEFAULT 200;

DO $$ BEGIN
  ALTER TABLE hospitals ADD CONSTRAINT hospitals_geofence_radius_check CHECK (geofence_radius_m IS NULL OR geofence_radius_m BETWEEN 50 AND 2000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS hospital_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  hospital_id uuid NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  entered_at timestamptz NOT NULL,
  exited_at timestamptz,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('auto', 'manual')),
  verified boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (exited_at IS NULL OR exited_at >= entered_at)
);

ALTER TABLE hospital_visits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_hospital_visits" ON hospital_visits;
CREATE POLICY "select_own_hospital_visits" ON hospital_visits FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_hospital_visits" ON hospital_visits;
CREATE POLICY "insert_own_hospital_visits" ON hospital_visits FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_hospital_visits" ON hospital_visits;
CREATE POLICY "update_own_hospital_visits" ON hospital_visits FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_hospital_visits" ON hospital_visits;
CREATE POLICY "delete_own_hospital_visits" ON hospital_visits FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_hospital_visits_user_entered ON hospital_visits(user_id, entered_at);
