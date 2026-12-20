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
