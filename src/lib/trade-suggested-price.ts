import type { TradeListing, TradeStatRoll } from "@/lib/trade-board";
import {
  predictPriceFromRolls,
  type PriceModel,
  type PricePrediction,
} from "@/lib/price-prediction";

export type TradeSuggestedPriceSource = "calculator" | "market";

export function getSuggestedTradePrice(avg30d: number | null | undefined): number | null {
  return typeof avg30d === "number" && Number.isFinite(avg30d) && avg30d > 0
    ? Math.round(avg30d)
    : null;
}

function getUnidentifiedPrediction(model: PriceModel): PricePrediction | null {
  if (model.unid_base_price == null || !Number.isFinite(model.unid_base_price)) return null;
  const predictedPrice = Math.round(model.unid_base_price);
  if (!Number.isFinite(predictedPrice) || predictedPrice <= 0) return null;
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

function getRollRecord(statRolls: TradeStatRoll[] | null): Record<string, number> {
  const rolls: Record<string, number> = {};
  for (const roll of statRolls ?? []) {
    if (typeof roll.rollPercent === "number" && Number.isFinite(roll.rollPercent)) {
      rolls[roll.apiName] = roll.rollPercent;
    }
  }
  return rolls;
}

export function predictTradeListingPrice(
  model: PriceModel | null | undefined,
  listing: Pick<TradeListing, "unidentified" | "stat_rolls" | "reroll_count" | "shiny_stat">
): PricePrediction | null {
  if (!model) return null;
  if (listing.unidentified) return getUnidentifiedPrediction(model);

  const rolls = getRollRecord(listing.stat_rolls);
  if (Object.keys(rolls).length === 0) return null;

  return predictPriceFromRolls(model, rolls, {
    rerollCount: listing.reroll_count ?? 0,
    isShiny: Boolean(listing.shiny_stat),
  });
}

export function getTradeSuggestedPrice(
  listing: Pick<
    TradeListing,
    | "avg_30d"
    | "suggested_price"
    | "suggested_price_source"
    | "unidentified"
    | "stat_rolls"
    | "reroll_count"
    | "shiny_stat"
  >,
  model?: PriceModel | null
): { price: number; source: TradeSuggestedPriceSource } | null {
  if (
    typeof listing.suggested_price === "number" &&
    Number.isFinite(listing.suggested_price) &&
    listing.suggested_price > 0
  ) {
    return {
      price: Math.round(listing.suggested_price),
      source: listing.suggested_price_source ?? "market",
    };
  }

  const prediction = predictTradeListingPrice(model, listing);
  if (prediction?.predictedPrice && prediction.predictedPrice > 0) {
    return { price: prediction.predictedPrice, source: "calculator" };
  }

  const marketPrice = getSuggestedTradePrice(listing.avg_30d);
  return marketPrice !== null ? { price: marketPrice, source: "market" } : null;
}
