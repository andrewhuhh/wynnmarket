import type { Listing } from "@/lib/wynnventory";

export interface PriceModel {
  name: string;
  tier_key: number;
  model_tier: 1 | 2 | 3;
  intercept: number | null;
  stat_weights: Record<string, number> | null;
  /**
   * Optional per-stat quadratic weight, applied to (rollPct/100)^2 * 100.
   * Captures the super-exponential price response at high rolls.
   * Falls back to 0 (linear-only behavior) when absent — backwards compatible.
   */
  stat_weights_sq?: Record<string, number> | null;
  overall_roll_slope: number | null;
  overall_roll_intercept: number | null;
  reroll_coeff: number | null;
  shiny_premium: number | null;
  base_price_p25: number | null;
  base_price_median: number | null;
  unid_base_price: number | null;
  unid_discount_ratio: number | null;
  r_squared: number | null;
  sample_size: number | null;
  residual_std: number | null;
  category_key: string | null;
  updated_at: string;
}

export interface CommodityPriceModel {
  name: string;
  tier_key: number;
  p25_price: number | null;
  median_price: number | null;
  p75_price: number | null;
  mean_price: number | null;
  min_price: number | null;
  supply_count: number | null;
  sample_size: number | null;
  updated_at: string;
}

/**
 * Baseline roll percentage used for human-readable `impact` reporting.
 *
 * The raw `priceMultiplier` on a contribution is computed relative to a 0%
 * roll, so it can never be < 1 for positively-weighted stats. The `impact`
 * block recenters that against a 50% (median) roll so that below-baseline
 * rolls show as negative contributions and above-baseline rolls as positive.
 *
 * `impact.amountEmeralds` is a log-proportional attribution: each stat is
 * credited with a share of the stat-only price delta proportional to its
 * log-space deviation from the baseline. The decomposition is designed so
 * that, when reroll/shiny adjustments are rendered as separate rows next to
 * the per-stat amounts, the totals reconcile:
 *   `baselinePrice + Σ impact.amountEmeralds + rerollAdjustment + shinyAdjustment ≈ predictedPrice`.
 * To make that work, `baselinePrice` itself is computed WITHOUT applying the
 * reroll/shiny terms — those are accounted for separately via their dedicated
 * adjustment fields.
 */
export const STAT_IMPACT_BASELINE_PCT = 50;

export type StatImpactDirection = "positive" | "negative" | "neutral";

export interface StatImpact {
  /** Baseline roll percentage the impact is reported against (currently 50%). */
  baselineRollPct: number;
  /**
   * Multiplicative factor vs the baseline roll: `exp(weight * (rollPct - baseline))`.
   * `> 1` = stat roll lifts price above baseline, `< 1` = drags it below, `= 1` = neutral.
   */
  factor: number;
  /**
   * Signed emerald amount this stat contributes vs the same item at the baseline roll.
   * Positive = adds value, negative = reduces value. Computed by attributing
   * `(predictedPrice - baselinePrice)` proportionally to each stat's log-space
   * deviation from the baseline; per-stat amounts sum (modulo rounding) to that delta.
   */
  amountEmeralds: number;
  direction: StatImpactDirection;
}

export interface StatContribution {
  apiName: string;
  displayName: string;
  rollPercentage: number;
  weight: number;
  /**
   * Optional quadratic weight. When non-zero, the model captured a super-exponential
   * response: priceMultiplier = exp(weight * roll + weightSq * (roll/100)^2 * 100).
   * Older models without quadratic fits have this as 0.
   */
  weightSq?: number;
  logContribution: number;
  /** Multiplier vs a 0% roll baseline. Always `>= 1` for non-negative weights. */
  priceMultiplier: number;
  /** Human-readable interpretation centered on a median (50%) roll. */
  impact: StatImpact;
}

export interface PricePrediction {
  predictedPrice: number;
  /**
   * Stat-only baseline: the price the model would predict if every contributing
   * stat rolled at the `STAT_IMPACT_BASELINE_PCT` (50%) baseline, WITHOUT the
   * reroll/shiny adjustments applied. The reroll/shiny effects are accounted
   * for separately via `rerollAdjustment` and `shinyAdjustment`, so the full
   * decomposition reconciles to `predictedPrice`.
   */
  baselinePrice: number | null;
  confidence: number | null;
  modelTier: 1 | 2 | 3;
  contributions: StatContribution[];
  rerollAdjustment: number | null;
  shinyAdjustment: number | null;
  residualStd: number | null;
}

const STAT_IMPACT_FACTOR_EPSILON = 0.005;

const resolveImpactDirection = (factor: number, amountEmeralds: number): StatImpactDirection => {
  if (Math.abs(factor - 1) < STAT_IMPACT_FACTOR_EPSILON || amountEmeralds === 0) {
    return "neutral";
  }
  return amountEmeralds > 0 ? "positive" : "negative";
};

const toRoundedPrice = (logPrice: number): number | null => {
  if (!Number.isFinite(logPrice)) return null;
  const price = Math.exp(logPrice);
  if (!Number.isFinite(price) || price < 0) return null;
  const rounded = Math.round(price);
  if (!Number.isFinite(rounded) || rounded < 0) return null;
  return rounded;
};

const buildTier1Prediction = (
  model: PriceModel,
  statEntries: Array<{ apiName: string; displayName: string; rollPercentage: number }>,
  options?: { rerollCount?: number; isShiny?: boolean }
): PricePrediction | null => {
  if (!model.stat_weights || model.intercept == null) return null;

  let logAfterStats = model.intercept;
  let logAfterStatsAtBaseline = model.intercept;
  const baselineSqFeature =
    (STAT_IMPACT_BASELINE_PCT / 100) * (STAT_IMPACT_BASELINE_PCT / 100) * 100;
  const partialContributions: Array<{
    apiName: string;
    displayName: string;
    rollPercentage: number;
    weight: number;
    weightSq: number;
    logContribution: number;
    priceMultiplier: number;
  }> = [];

  for (const stat of statEntries) {
    if (
      typeof stat.rollPercentage !== "number" ||
      !Number.isFinite(stat.rollPercentage)
    ) {
      continue;
    }

    const weight = model.stat_weights[stat.apiName] ?? 0;
    const weightSq = model.stat_weights_sq?.[stat.apiName] ?? 0;
    // Quadratic feature is (rollPct/100)^2 * 100, matching the modeler's encoding
    // so the stored weight has the right magnitude.
    const sqFeature = (stat.rollPercentage / 100) * (stat.rollPercentage / 100) * 100;
    const logContribution = weight * stat.rollPercentage + weightSq * sqFeature;
    if (!Number.isFinite(logContribution)) {
      return null;
    }

    logAfterStats += logContribution;
    logAfterStatsAtBaseline += weight * STAT_IMPACT_BASELINE_PCT + weightSq * baselineSqFeature;
    partialContributions.push({
      apiName: stat.apiName,
      displayName: stat.displayName,
      rollPercentage: stat.rollPercentage,
      weight,
      weightSq,
      logContribution,
      priceMultiplier: Math.exp(logContribution),
    });
  }

  const rerollCount = options?.rerollCount ?? 0;
  const rerollCoeff = Math.min(model.reroll_coeff ?? 0, 0);
  // Reroll feature: log(1+r). Matches modeler's --reroll-transform=log default.
  // For models trained with the old linear transform, the magnitude difference
  // is small (r is 0..6 in practice) so this stays approximately accurate; new
  // model snapshots will have the correctly-scaled coefficient.
  const rerollTerm = rerollCoeff * Math.log1p(rerollCount);
  const logAfterReroll = logAfterStats + rerollTerm;

  const shinyTerm = options?.isShiny && model.shiny_premium ? model.shiny_premium : 0;
  const logFinal = logAfterReroll + shinyTerm;

  const predictedPrice = toRoundedPrice(logFinal);
  if (predictedPrice == null) return null;

  const baseAfterStats = toRoundedPrice(logAfterStats);
  const baseAfterReroll = toRoundedPrice(logAfterReroll);
  const baseFinal = toRoundedPrice(logFinal);

  const rerollAdjustment =
    baseAfterStats != null && baseAfterReroll != null ? baseAfterReroll - baseAfterStats : null;
  const shinyAdjustment =
    baseAfterReroll != null && baseFinal != null ? baseFinal - baseAfterReroll : null;

  // Stat-only baseline: same intercept + stat coefficients at the baseline
  // roll, with NO reroll/shiny terms applied. Reroll/shiny effects flow
  // through `rerollAdjustment` and `shinyAdjustment` instead, so the UI
  // decomposition `baselinePrice + Σ impacts + reroll + shiny` reconciles to
  // `predictedPrice` without double-counting the reroll/shiny adjustments.
  const baselinePrice = toRoundedPrice(logAfterStatsAtBaseline);

  // The impact decomposition operates on the stat-only delta:
  // `baseAfterStats - baselinePrice`. Reroll/shiny are excluded from both
  // sides so they can be summed in separately and the totals add up.
  const totalLogDelta = logAfterStats - logAfterStatsAtBaseline;
  const statDelta =
    baselinePrice != null && baseAfterStats != null
      ? baseAfterStats - baselinePrice
      : 0;
  const canAttributeAmounts =
    baselinePrice != null &&
    baseAfterStats != null &&
    Math.abs(totalLogDelta) > 1e-9 &&
    Number.isFinite(statDelta);

  const contributions: StatContribution[] = (() => {
    type AmountEntry = {
      partial: (typeof partialContributions)[number];
      factor: number;
      logFactor: number;
      amount: number;
      magnitude: number;
    };

    const entries: AmountEntry[] = partialContributions.map((c) => {
      const sqFeature = (c.rollPercentage / 100) * (c.rollPercentage / 100) * 100;
      const logFactor =
        c.weight * (c.rollPercentage - STAT_IMPACT_BASELINE_PCT) +
        c.weightSq * (sqFeature - baselineSqFeature);
      const factor = Number.isFinite(logFactor) ? Math.exp(logFactor) : 1;
      const rawAmount = canAttributeAmounts
        ? (statDelta * logFactor) / totalLogDelta
        : 0;
      const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount) : 0;
      return {
        partial: c,
        factor: Number.isFinite(factor) ? factor : 1,
        logFactor: Number.isFinite(logFactor) ? logFactor : 0,
        amount,
        magnitude: Math.abs(rawAmount),
      };
    });

    // Distribute the rounding residual onto the largest-magnitude contribution
    // so `Σ impact.amountEmeralds === statDelta` exactly (which the reconciliation
    // identity documented on `baselinePrice` depends on).
    if (canAttributeAmounts && entries.length > 0) {
      const summed = entries.reduce((s, e) => s + e.amount, 0);
      const residual = statDelta - summed;
      if (residual !== 0) {
        let targetIdx = 0;
        let bestMag = -1;
        for (let i = 0; i < entries.length; i += 1) {
          if (entries[i].magnitude > bestMag) {
            bestMag = entries[i].magnitude;
            targetIdx = i;
          }
        }
        entries[targetIdx].amount += residual;
      }
    }

    return entries.map((e) => ({
      ...e.partial,
      impact: {
        baselineRollPct: STAT_IMPACT_BASELINE_PCT,
        factor: e.factor,
        amountEmeralds: e.amount,
        direction: resolveImpactDirection(e.factor, e.amount),
      },
    }));
  })();

  return {
    predictedPrice,
    baselinePrice,
    confidence: model.r_squared,
    modelTier: model.model_tier,
    contributions,
    rerollAdjustment,
    shinyAdjustment,
    residualStd: model.residual_std,
  };
};

export function predictPrice(model: PriceModel, listing: Listing): PricePrediction | null {
  if (listing.unidentified === true) {
    if (model.unid_base_price == null || !Number.isFinite(model.unid_base_price)) {
      return null;
    }
    const predictedPrice = Math.round(model.unid_base_price);
    if (!Number.isFinite(predictedPrice) || predictedPrice < 0) return null;
    return {
      predictedPrice,
      baselinePrice: predictedPrice,
      confidence: model.r_squared,
      modelTier: model.model_tier,
      contributions: [],
      rerollAdjustment: null,
      shinyAdjustment: null,
      residualStd: model.residual_std,
    };
  }

  if (
    model.model_tier === 1 &&
    model.stat_weights &&
    model.intercept != null &&
    listing.stat_rolls
  ) {
    return buildTier1Prediction(
      model,
      listing.stat_rolls.map((stat) => ({
        apiName: stat.apiName,
        displayName: stat.displayName,
        rollPercentage:
          typeof stat.rollPercentage === "number" ? stat.rollPercentage : Number.NaN,
      })),
      { rerollCount: listing.reroll_count ?? 0, isShiny: Boolean(listing.shiny_stat) }
    );
  }

  if (
    model.overall_roll_slope != null &&
    model.overall_roll_intercept != null &&
    listing.overall_roll != null
  ) {
    const logPrice =
      model.overall_roll_intercept + model.overall_roll_slope * listing.overall_roll;
    const predictedPrice = toRoundedPrice(logPrice);
    if (predictedPrice == null) return null;
    // Tier 2/3 has no per-stat decomposition; baseline is the prediction at the
    // median overall roll (50). Same reroll/shiny adjustments would apply.
    const baselinePrice = toRoundedPrice(
      model.overall_roll_intercept + model.overall_roll_slope * STAT_IMPACT_BASELINE_PCT
    );
    return {
      predictedPrice,
      baselinePrice,
      confidence: model.r_squared,
      modelTier: model.model_tier,
      contributions: [],
      rerollAdjustment: null,
      shinyAdjustment: null,
      residualStd: model.residual_std,
    };
  }

  return null;
}

export function predictPriceFromRolls(
  model: PriceModel,
  rolls: Record<string, number>,
  options?: { rerollCount?: number; isShiny?: boolean }
): PricePrediction | null {
  if (model.model_tier !== 1 || !model.stat_weights || model.intercept == null) {
    return null;
  }

  const statEntries = Object.entries(rolls).map(([apiName, rollPercentage]) => ({
    apiName,
    displayName: apiName,
    rollPercentage,
  }));

  return buildTier1Prediction(model, statEntries, options);
}

