# Mythic Weapon Price Model Research Report

## Problem Statement

The current price model works best when it can answer a stable attribution question: which individual stat rolls explain price differences for this item? The target Mythic weapon cohort does not support that question well enough for Tier 1 per-stat weights. The data often supports a simpler question instead: does overall roll quality move price enough to beat an item baseline?

The practical problem is that several valuable Mythic weapons are being treated as baseline-only models even though their overall-roll signal is useful out of time. At the same time, forcing Tier 1 per-stat weights would make the UI and predictions look more precise than the data justifies.

## Scope

This research covers Mythic weapon gear that did not keep a Tier 1 model after the archive-backed targeted update:

- Bloodbath
- Guardian
- Labyrinth
- Masterwork Aftershock
- Masterwork Apocalypse
- Masterwork Archangel
- Masterwork Az
- Masterwork Cataclysm
- Masterwork Epoch
- Masterwork Fatal
- Masterwork Guardian
- Masterwork Idol
- Masterwork Immolation
- Masterwork Lament
- Masterwork Nirvana
- Masterwork Olympic
- Masterwork Pure
- Toxoplasmosis

## Data

Generated artifacts:

- `scripts/price-models/data/mythic-weapon-research/target_cohort.parquet`
- `scripts/price-models/data/mythic-weapon-research/audit.json`
- `scripts/price-models/data/mythic-weapon-research/audit.md`
- `scripts/price-models/data/mythic-weapon-research/baseline_eval.json`
- `scripts/price-models/data/mythic-weapon-research/baseline_eval.md`
- `scripts/price-models/data/mythic-weapon-research/candidate_eval.json`
- `scripts/price-models/data/mythic-weapon-research/candidate_eval.md`

The frozen cohort has 41,875 priced rows from 2026-02-19 to 2026-06-30. The audit confirms two separate data regimes:

- High-volume old Mythics have enough listings, but large listing-price spreads.
- Masterwork weapons are sparse, and many held-out item windows are too small for confident item-specific conclusions.

High-roll coverage is the clearest gap. Almost every target item has zero examples in the 95-100 overall-roll bucket. Guardian has one. This means god-roll behavior cannot be learned directly from the current archive coverage.

## Evaluation Setup

Every model was evaluated on the same chronological holdouts:

- Train before the last 7 days, test on the last 7 days.
- Train before the last 14 days, test on the last 14 days.
- Train before the last 30 days, test on the last 30 days.

Primary metric:

- MdAPE, because listing prices are noisy and MAPE is heavily distorted by extreme listings.

Supporting metrics:

- MAPE
- Median prediction/actual bias
- Within 20%
- Within 50%
- Price-band slices
- Item-level MdAPE

## Models Tested

Baselines:

- Item median after log-IQR filtering.
- Item p25 after log-IQR filtering.
- Overall-roll linear log-price model.
- Roll-bucket median model.

Candidates:

- Roll-bucket median: median by overall-roll bucket with item median fallback.
- Robust overall Huber: robust linear log-price curve from overall roll.
- Quadratic overall Ridge: smooth curved log-price response from overall roll.
- Key-stat summary Ridge: aggregate roll summary features, not individual stat weights.
- Interaction HistGradientBoosting: small tree model on aggregate roll summary features.
- Price range: p25/p50/p75 by roll bucket or item fallback.

## Results

Overall-roll linear was the best point predictor on all three holdouts:

| Holdout | Item Median MdAPE | Overall Linear MdAPE | Relative Improvement |
| --- | ---: | ---: | ---: |
| 7 days | 47.4% | 40.7% | 14.1% |
| 14 days | 50.6% | 43.3% | 14.4% |
| 30 days | 55.7% | 47.3% | 15.1% |

Quadratic overall-roll Ridge was close and improved prediction bias, but it did not beat linear MdAPE:

| Holdout | Overall Linear MdAPE | Quadratic MdAPE | Linear Bias | Quadratic Bias |
| --- | ---: | ---: | ---: | ---: |
| 7 days | 40.7% | 42.3% | 0.900x | 0.965x |
| 14 days | 43.3% | 43.7% | 0.849x | 0.935x |
| 30 days | 47.3% | 47.7% | 0.807x | 0.889x |

The expensive slice is more mixed. For `>10 stx` listings, quadratic and interaction models can beat linear MdAPE, but they lose enough aggregate accuracy or lower-price accuracy that they should not replace the main model wholesale:

| Holdout | Linear `>10 stx` MdAPE | Quadratic `>10 stx` MdAPE | Interaction `>10 stx` MdAPE |
| --- | ---: | ---: | ---: |
| 7 days | 60.4% | 56.6% | 54.3% |
| 14 days | 60.7% | 58.8% | 54.0% |
| 30 days | 61.8% | 59.1% | 53.4% |

The price-range model is not ready as a primary UX primitive. Its p25-p75 band only contains 28.6% to 34.7% of held-out listings, with 42.5% to 46.5% above the band. That means the market has more high-side tail risk than a simple historical IQR band captures.

## Interpretation

The old R2 collapse rule is probably too strict for this cohort. Some items have weak-looking in-sample R2 but still get materially better out-of-time point predictions from overall roll than from an item median. Guardian is the clearest example: the current baseline-only behavior hides useful roll signal.

The per-stat Tier 1 model is still the wrong abstraction here. The failure mode is not just lack of tuning; the archive does not contain enough independent evidence to price individual stat contributions reliably. Stat rolls are correlated, high-roll examples are scarce, and seller prices are noisy. Aggregate roll quality is learnable; exact stat attribution is not.

The sparse Masterwork cohort should be handled conservatively. Some small held-out windows show dramatic wins for a model, but those wins are not stable enough to justify richer model semantics.

## Recommendation

Do not promote these items to Tier 1 per-stat models.

Add or revise a production model type for roll-based gear pricing:

- UI label: `Roll model`
- Confidence noun: `confidence`
- Explanation: price is estimated from the item's historical relationship between overall roll and listing price.
- Do not show per-stat contribution breakdowns.

Use overall-roll linear as the first production candidate for this cohort. It is simple, interpretable, and wins aggregate MdAPE across all tested holdouts.

Relax the Tier 2/Tier 3 decision for Mythic weapons so a roll model can survive when out-of-time validation beats item median, even if simple fit R2 is low. R2 is measuring fit cleanliness; the product needs held-out prediction value.

Use a narrow shadow test for quadratic or interaction models only on high-value listings. They may help the `>10 stx` slice, but they are not yet acceptable as the default model because they trade away broader accuracy.

## Proposed Rollout Path

1. Add a versioned `Roll model` representation that stores overall-roll slope/intercept and validation metadata.
2. Generate candidate rows for the target cohort without changing served predictions.
3. Compare current production, linear roll model, and quadratic roll model on the latest 7-day listings.
4. Enable the linear roll model for an allowlist first:
   - Guardian
   - Bloodbath
   - Labyrinth
   - Toxoplasmosis
5. Expand to Masterwork items only when they meet a minimum held-out sample rule.

Suggested sparse-item rule:

- At least 50 held-out rows across the evaluation window, or repeated chronological fold wins.
- Never promote based only on in-sample R2.
- Fall back to `Price baseline` when recent test coverage is too thin.

## Open Follow-Ups

- Decide whether the runtime model table should store validation metrics directly or in a companion artifact.
- Decide whether high-value listings should use a calibrated high-side adjustment or only a confidence warning.
- Re-run the experiment after more 95-100 roll examples accumulate.
- Consider evaluating actual sale prices if that data becomes available; listing price noise is still the dominant error source.
