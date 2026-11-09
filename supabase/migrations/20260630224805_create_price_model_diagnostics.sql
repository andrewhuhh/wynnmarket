CREATE TABLE IF NOT EXISTS public.price_model_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status TEXT NOT NULL DEFAULT 'running',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  duration_ms INTEGER,
  pipeline_version TEXT NOT NULL,
  source_kind TEXT NOT NULL DEFAULT 'local_parquet_archive',
  archive_range_start TIMESTAMPTZ,
  archive_range_end TIMESTAMPTZ,
  input_manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
  model_policy JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  recommendation TEXT,
  notes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT price_model_runs_status_check
    CHECK (status IN ('running', 'success', 'partial', 'failed', 'skipped'))
);

CREATE TABLE IF NOT EXISTS public.price_model_item_diagnostics (
  run_id UUID NOT NULL REFERENCES public.price_model_runs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tier_key INTEGER NOT NULL DEFAULT -1,
  model_tier SMALLINT,
  recommended_model_type TEXT NOT NULL,
  recommended_action TEXT NOT NULL,
  sample_size INTEGER NOT NULL DEFAULT 0,
  stat_roll_rows INTEGER NOT NULL DEFAULT 0,
  overall_roll_rows INTEGER NOT NULL DEFAULT 0,
  recent_rows INTEGER NOT NULL DEFAULT 0,
  roll_bucket_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  price_spread JSONB NOT NULL DEFAULT '{}'::jsonb,
  freshness_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  baseline_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  candidate_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  failure_modes TEXT[] NOT NULL DEFAULT '{}',
  confidence_label TEXT NOT NULL DEFAULT 'limited',
  human_summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, name, tier_key),
  CONSTRAINT price_model_item_diagnostics_model_type_check
    CHECK (recommended_model_type IN ('stat_model', 'roll_model', 'price_baseline', 'commodity_model')),
  CONSTRAINT price_model_item_diagnostics_action_check
    CHECK (recommended_action IN ('keep', 'promote_candidate', 'demote_to_baseline', 'needs_more_data', 'investigate')),
  CONSTRAINT price_model_item_diagnostics_confidence_check
    CHECK (confidence_label IN ('high', 'medium', 'low', 'limited'))
);

ALTER TABLE public.price_model_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_model_item_diagnostics ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.price_model_runs FROM anon;
REVOKE ALL ON TABLE public.price_model_runs FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.price_model_runs TO service_role;

REVOKE ALL ON TABLE public.price_model_item_diagnostics FROM anon;
REVOKE ALL ON TABLE public.price_model_item_diagnostics FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.price_model_item_diagnostics TO service_role;

CREATE INDEX IF NOT EXISTS price_model_runs_started_at_idx
ON public.price_model_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS price_model_item_diagnostics_name_idx
ON public.price_model_item_diagnostics (name, tier_key);

CREATE INDEX IF NOT EXISTS price_model_item_diagnostics_failure_modes_idx
ON public.price_model_item_diagnostics USING GIN (failure_modes);
