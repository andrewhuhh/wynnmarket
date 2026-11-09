-- Run order: 004_add_stat_weights_sq.sql (run after 001_create_tables.sql)
-- Adds per-stat quadratic-term storage for Tier 1 models so the price prediction
-- can capture the super-exponential price response at high overall_roll.
--
-- Math: log(price) = intercept + Σ (w_s · rollPct_s + w_sq_s · (rollPct_s/100)^2 · 100) + reroll + shiny
-- For old rows without stat_weights_sq, the predict-time code treats it as all-zeros
-- (i.e. falls back to the original linear behavior — backwards compatible).

ALTER TABLE item_price_models
  ADD COLUMN IF NOT EXISTS stat_weights_sq JSONB;

ALTER TABLE item_price_models_archive
  ADD COLUMN IF NOT EXISTS stat_weights_sq JSONB;
