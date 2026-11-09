import { formatItemDisplayName } from "@/lib/utils";
import { getItemByNameTier } from "@/lib/item-cache";
import { getItemCategory, isRollBearingCategory } from "@/lib/item-categories";
import { fetchTrademarketHistory, fetchTrademarketItemPrice } from "@/lib/wynnventory";

type PriceHistoryPoint = {
  timestamp: string;
  avg_price: number;
  min_price: number;
  max_price: number;
};

export type ItemStatsResult = {
  item_id: string | number;
  name: string;
  rarity: string | null;
  type: string | null;
  avg_30d: number | null;
  avg_price: number;
  average_mid_80_percent_price?: number;
  p50_price?: number;
  average_p50_ema_price?: number;
  unidentified_average_price?: number;
  unidentified_average_mid_80_percent_price?: number;
  unidentified_p50_price?: number;
  unidentified_average_p50_ema_price?: number;
  unidentified_count?: number;
  volatility: number;
  volatility_percent: number;
  trend: "rising" | "falling" | "stable" | "insufficient_data";
  min_ever: number;
  max_ever: number;
  first_seen: string | null;
};

function toIsoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function pickNumber(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

function normalizeHistoryEntry(
  entry: Record<string, unknown>,
  isGearItem: boolean
): PriceHistoryPoint | null {
  const timestampRaw =
    entry.timestamp ??
    entry.date ??
    entry.day ??
    entry.bucket_start ??
    entry.bucket_start_date;
  const timestamp =
    typeof timestampRaw === "string"
      ? timestampRaw
      : typeof timestampRaw === "number"
        ? new Date(timestampRaw).toISOString()
        : null;

  if (!timestamp) return null;

  const priceValue = isGearItem
    ? pickNumber(entry.average_mid_80_percent_price) ?? 0
    : pickNumber(entry.min_price, entry.lowest_price, entry.min) ?? 0;

  const avg = priceValue;
  const min =
    pickNumber(entry.min_price, entry.lowest_price, entry.min) ?? avg;
  const max =
    pickNumber(entry.max_price, entry.highest_price, entry.max) ?? avg;

  return {
    timestamp,
    avg_price: avg,
    min_price: min,
    max_price: max,
  };
}

export async function computeItemStats(
  itemName: string,
  itemTier: number | null
): Promise<ItemStatsResult | null> {
  const item = await getItemByNameTier(itemName, itemTier);

  if (!item) {
    return null;
  }

  const isGearItem = isRollBearingCategory(getItemCategory(item));

  const now = new Date();
  const cutoff = new Date(now);
  cutoff.setDate(now.getDate() - 30);

  const [priceInfo, history] = await Promise.all([
    fetchTrademarketItemPrice(itemName, { tier: itemTier }),
    fetchTrademarketHistory(itemName, {
      tier: itemTier,
      start_date: toIsoDate(cutoff),
      end_date: toIsoDate(now),
    }),
  ]);

  const normalizedHistory = (Array.isArray(history) ? history : [])
    .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
    .map((row) => normalizeHistoryEntry(row, isGearItem))
    .filter((row): row is PriceHistoryPoint => !!row)
    .sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

  const historyPrices = normalizedHistory
    .map((row) => row.avg_price)
    .filter((value): value is number => typeof value === "number");
  const lowPrices = normalizedHistory
    .map((row) => row.min_price)
    .filter((value): value is number => typeof value === "number");

  const overallAvg = isGearItem
    ? pickNumber(priceInfo?.average_mid_80_percent_price) ??
      (historyPrices.length > 0
        ? historyPrices.reduce((a, b) => a + b, 0) / historyPrices.length
        : 0)
    : pickNumber(priceInfo?.lowest_price) ??
      (historyPrices.length > 0
        ? historyPrices.reduce((a, b) => a + b, 0) / historyPrices.length
        : 0);

  const volatilityBaseAvg =
    lowPrices.length > 0
      ? lowPrices.reduce((a, b) => a + b, 0) / lowPrices.length
      : 0;
  const variance =
    lowPrices.length > 1
      ? lowPrices.reduce(
          (sum, p) => sum + Math.pow(p - volatilityBaseAvg, 2),
          0
        ) / lowPrices.length
      : 0;
  const volatility = Math.sqrt(variance);
  const volatilityPercent =
    volatilityBaseAvg > 0 ? (volatility / volatilityBaseAvg) * 100 : 0;

  let trend: ItemStatsResult["trend"] = "insufficient_data";
  if (historyPrices.length >= 5) {
    const recent = historyPrices.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
    const olderChunk = historyPrices.slice(3, Math.min(10, historyPrices.length));
    const older =
      olderChunk.reduce((a, b) => a + b, 0) / Math.max(1, olderChunk.length);
    const diffPct = older > 0 ? ((recent - older) / older) * 100 : 0;
    if (diffPct > 10) trend = "rising";
    else if (diffPct < -10) trend = "falling";
    else trend = "stable";
  }

  const historyMins = normalizedHistory.map((row) => row.min_price);
  const historyMaxes = normalizedHistory.map((row) => row.max_price);

  const minEver =
    pickNumber(priceInfo?.lowest_price) ??
    (historyMins.length > 0 ? Math.min(...historyMins) : 0);
  const maxEver =
    pickNumber(priceInfo?.highest_price) ??
    (historyMaxes.length > 0 ? Math.max(...historyMaxes) : 0);

  return {
    item_id: item.id,
    name: formatItemDisplayName(itemName, itemTier),
    rarity: item.rarity,
    type: item.type,
    avg_30d: item.avg_30d ?? null,
    avg_price: Math.round(overallAvg),
    average_mid_80_percent_price: pickNumber(
      priceInfo?.average_mid_80_percent_price
    ),
    p50_price: pickNumber(priceInfo?.p50_price),
    average_p50_ema_price: pickNumber(priceInfo?.average_p50_ema_price),
    unidentified_average_price: pickNumber(priceInfo?.unidentified_average_price),
    unidentified_average_mid_80_percent_price: pickNumber(
      priceInfo?.unidentified_average_mid_80_percent_price
    ),
    unidentified_p50_price: pickNumber(priceInfo?.unidentified_p50_price),
    unidentified_average_p50_ema_price: pickNumber(
      priceInfo?.unidentified_average_p50_ema_price
    ),
    unidentified_count: pickNumber(priceInfo?.unidentified_count),
    volatility: Math.round(volatility),
    volatility_percent: Math.round(volatilityPercent * 10) / 10,
    trend,
    min_ever: minEver,
    max_ever: maxEver,
    first_seen: item.first_seen,
  };
}
