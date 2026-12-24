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
