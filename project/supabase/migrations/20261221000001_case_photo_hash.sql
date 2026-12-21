/*
  # Case photo fingerprint (21 Dec 2026)

  case_photos.content_hash: SHA-256 of the original file, so the same picture
  is never uploaded twice (re-import from the gallery folder, shared again…).
*/

ALTER TABLE case_photos ADD COLUMN IF NOT EXISTS content_hash text;
CREATE INDEX IF NOT EXISTS idx_case_photos_user_hash ON case_photos(user_id, content_hash);
