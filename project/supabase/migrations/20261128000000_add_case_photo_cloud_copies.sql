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
