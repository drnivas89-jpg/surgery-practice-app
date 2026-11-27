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
