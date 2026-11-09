-- Optional reason capture for low and middling usefulness survey ratings.

ALTER TABLE usefulness_survey_responses
  ADD COLUMN IF NOT EXISTS reason TEXT,
  ADD COLUMN IF NOT EXISTS reason_detail TEXT;

CREATE INDEX IF NOT EXISTS idx_usefulness_survey_responses_reason
  ON usefulness_survey_responses(reason);
