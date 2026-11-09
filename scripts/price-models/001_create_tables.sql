-- Run order: 001_create_tables.sql (run first)

CREATE TABLE IF NOT EXISTS item_price_models (
  name TEXT NOT NULL,
  tier_key INTEGER NOT NULL DEFAULT -1,
  model_tier SMALLINT NOT NULL,
  intercept DOUBLE PRECISION,
  stat_weights JSONB,
  overall_roll_slope DOUBLE PRECISION,
  overall_roll_intercept DOUBLE PRECISION,
  reroll_coeff DOUBLE PRECISION,
  shiny_premium DOUBLE PRECISION,
  base_price_p25 DOUBLE PRECISION,
  base_price_median DOUBLE PRECISION,
  unid_base_price DOUBLE PRECISION,
  unid_discount_ratio DOUBLE PRECISION,
  r_squared DOUBLE PRECISION,
  sample_size INTEGER,
  residual_std DOUBLE PRECISION,
  category_key TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (name, tier_key)
);

CREATE TABLE IF NOT EXISTS commodity_price_models (
  name TEXT NOT NULL,
  tier_key INTEGER NOT NULL DEFAULT -1,
  p25_price DOUBLE PRECISION,
  median_price DOUBLE PRECISION,
  p75_price DOUBLE PRECISION,
  mean_price DOUBLE PRECISION,
  min_price DOUBLE PRECISION,
  supply_count INTEGER,
  sample_size INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (name, tier_key)
);

ALTER TABLE item_price_models ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read" ON item_price_models;
CREATE POLICY "Allow public read" ON item_price_models FOR SELECT USING (true);

ALTER TABLE commodity_price_models ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read" ON commodity_price_models;
CREATE POLICY "Allow public read" ON commodity_price_models FOR SELECT USING (true);

CREATE INDEX IF NOT EXISTS idx_item_price_models_category ON item_price_models(category_key);
CREATE INDEX IF NOT EXISTS idx_item_price_models_tier ON item_price_models(model_tier);
