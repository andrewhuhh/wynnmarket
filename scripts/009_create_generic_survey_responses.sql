-- Flexible survey response storage for campaign-based surveys.
-- RLS enabled with no public policies: inserts and reads via service role only.

CREATE TABLE IF NOT EXISTS survey_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id TEXT NOT NULL,
  survey_type TEXT NOT NULL,
  response JSONB NOT NULL,
  context JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE survey_responses ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_survey_responses_created_at
  ON survey_responses(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_survey_responses_campaign_id_created_at
  ON survey_responses(campaign_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_survey_responses_survey_type_created_at
  ON survey_responses(survey_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_survey_responses_response_gin
  ON survey_responses USING GIN (response);
