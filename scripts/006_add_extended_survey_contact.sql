-- Optional contact info for extended survey follow-up (email, Discord, etc.).

ALTER TABLE extended_survey_responses
  ADD COLUMN IF NOT EXISTS contact TEXT;
