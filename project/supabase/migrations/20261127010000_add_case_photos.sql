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
