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
