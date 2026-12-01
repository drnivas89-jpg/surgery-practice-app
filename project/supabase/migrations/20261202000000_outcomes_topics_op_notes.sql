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
