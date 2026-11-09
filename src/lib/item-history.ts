import { unstable_cache } from "next/cache";
import { supabase } from "@/lib/supabase";
import { fetchTrademarketHistory } from "@/lib/wynnventory";

export type PriceHistoryPoint = {
  timestamp: string;
  avg_price?: number;
  average_mid_80_percent_price?: number;
  average_p50_ema_price?: number;
  p50_price?: number;
  unidentified_average_mid_80_percent_price?: number;
  unidentified_p50_price?: number;
  unidentified_average_p50_ema_price?: number;
  min_price?: number;
  max_price?: number;
  listing_count: number;
};

const HISTORY_LISTING_LIMIT = 10_000;

function toIsoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function getRangeDates(range: string) {
  if (range === "ALL") return null;
  const now = new Date();
  const start = new Date(now);
  switch (range) {
    case "1D":
      start.setDate(now.getDate() - 1);
      break;
    case "1W":
      start.setDate(now.getDate() - 7);
      break;
    case "1M":
      start.setDate(now.getDate() - 30);
      break;
    case "3M":
      start.setDate(now.getDate() - 90);
      break;
    default:
      start.setDate(now.getDate() - 7);
      break;
  }
  return { startDate: toIsoDate(start), endDate: toIsoDate(now) };
}

function pickNumber(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

function normalizeHistoryEntry(entry: Record<string, unknown>): PriceHistoryPoint | null {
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

  const avg =
    pickNumber(
      entry.avg_price,
      entry.average_price,
      entry.average_mid_80_percent_price,
      entry.price
    ) ?? 0;
  const avgMid80 = pickNumber(entry.average_mid_80_percent_price);
  const avgEma = pickNumber(entry.average_p50_ema_price);
  const p50 = pickNumber(entry.p50_price, entry.median_price);
  const unidAvgMid80 = pickNumber(entry.unidentified_average_mid_80_percent_price);
  const unidP50 = pickNumber(entry.unidentified_p50_price);
  const unidAvgEma = pickNumber(entry.unidentified_average_p50_ema_price);
  const min =
    pickNumber(entry.min_price, entry.lowest_price, entry.min) ?? avg;
  const max =
    pickNumber(entry.max_price, entry.highest_price, entry.max) ?? avg;
  const listingCount =
    pickNumber(
      entry.listing_count,
      entry.avg_listing_count,
      entry.total_count,
      entry.count
    ) ?? 0;

  return {
    timestamp,
    avg_price: avg,
    average_mid_80_percent_price: avgMid80,
    average_p50_ema_price: avgEma,
    p50_price: p50,
    unidentified_average_mid_80_percent_price: unidAvgMid80,
    unidentified_p50_price: unidP50,
    unidentified_average_p50_ema_price: unidAvgEma,
    min_price: min,
    max_price: max,
    listing_count: listingCount,
  };
}

function getBucketTimestamp(timestamp: string, bucketSizeMs: number): string {
  const date = new Date(timestamp);
  const bucketTime = Math.floor(date.getTime() / bucketSizeMs) * bucketSizeMs;
  return new Date(bucketTime).toISOString();
}

function getFixedBucketTimestamps(days: number, bucketSizeMs: number): string[] {
  const bucketCount = Math.round((days * 24 * 60 * 60 * 1000) / bucketSizeMs);
  const endBucket = Math.floor(Date.now() / bucketSizeMs) * bucketSizeMs;
  return Array.from({ length: bucketCount }, (_, index) =>
    new Date(endBucket - (bucketCount - 1 - index) * bucketSizeMs).toISOString()
  );
}

function calculateMid80PercentPrice(prices: number[]): number | undefined {
  if (prices.length === 0) return undefined;
  const sorted = prices.toSorted((a, b) => a - b);
  const removeCount = Math.floor(sorted.length * 0.1);
  const trimmed = sorted.slice(removeCount, sorted.length - removeCount);
  if (trimmed.length === 0) return undefined;
  const sum = trimmed.reduce((a, b) => a + b, 0);
  return sum / trimmed.length;
}

function calculateMedianPrice(prices: number[]): number | undefined {
  if (prices.length === 0) return undefined;
  const sorted = prices.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

type HistoryListingRow = {
  listing_price: number | null;
  timestamp: string | null;
  amount: number | null;
  unidentified: boolean | null;
};

async function fetchRangeListings(
  itemName: string,
  itemTier: number | null,
  days: number
): Promise<HistoryListingRow[]> {
  const now = new Date();
  const startDate = new Date(now);
  startDate.setDate(now.getDate() - days);

  let query = supabase
    .from("listings")
    .select("listing_price, timestamp, amount, unidentified")
    .eq("name", itemName)
    .gte("timestamp", startDate.toISOString())
    .lte("timestamp", now.toISOString());

  if (itemTier !== null) {
    query = query.eq("tier", itemTier);
  } else {
    query = query.is("tier", null);
  }

  const { data, error } = await query
    .order("timestamp", { ascending: true })
    .limit(HISTORY_LISTING_LIMIT);

  if (error) {
    throw error;
  }

  return (data ?? []) as HistoryListingRow[];
}

// Intraday history reads from raw listings, so a short cross-request cache
// dramatically cuts redundant reads for popular items without noticeable
// freshness loss.
const fetchRangeListingsCached = unstable_cache(
  fetchRangeListings,
  ["range-listings"],
  { revalidate: 60, tags: ["item-history-intraday"] }
);

function applyMedianEma(points: PriceHistoryPoint[], bucketCount: number): PriceHistoryPoint[] {
  if (points.length === 0) return points;
  const alpha = 2 / (bucketCount + 1);
  let ema: number | undefined;
  let unidEma: number | undefined;

  return points
    .toSorted((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .map((point) => {
      const next = { ...point };
      if (typeof point.p50_price === "number" && Number.isFinite(point.p50_price)) {
        ema = ema === undefined ? point.p50_price : alpha * point.p50_price + (1 - alpha) * ema;
        next.average_p50_ema_price = ema;
      }
      if (
        typeof point.unidentified_p50_price === "number" &&
        Number.isFinite(point.unidentified_p50_price)
      ) {
        unidEma =
          unidEma === undefined
            ? point.unidentified_p50_price
            : alpha * point.unidentified_p50_price + (1 - alpha) * unidEma;
        next.unidentified_average_p50_ema_price = unidEma;
      }
      return next;
    })
    .sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
}

async function computeListingBucketHistory(
  itemName: string,
  itemTier: number | null,
  days: number,
  bucketSizeMs: number,
  medianEmaBucketCount?: number,
  includeEmptyBuckets = false
): Promise<PriceHistoryPoint[]> {
  const listings = await fetchRangeListingsCached(itemName, itemTier, days);

  const buckets = new Map<
    string,
    { prices: number[]; unidPrices: number[]; timestamps: string[]; quantity: number }
  >();

  for (const listing of listings) {
    const price = listing.listing_price;
    if (
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      price <= 0
    ) {
      continue;
    }

    const timestamp = listing.timestamp;
    if (!timestamp) continue;

    const amount =
      typeof listing.amount === "number" &&
      Number.isFinite(listing.amount) &&
      listing.amount > 0
        ? listing.amount
        : 1;

    const bucketKey = getBucketTimestamp(timestamp, bucketSizeMs);
    const bucket = buckets.get(bucketKey) || {
      prices: [],
      unidPrices: [],
      timestamps: [],
      quantity: 0,
    };
    bucket.prices.push(price);
    if (listing.unidentified === true) {
      bucket.unidPrices.push(price);
    }
    bucket.timestamps.push(timestamp);
    bucket.quantity += amount;
    buckets.set(bucketKey, bucket);
  }

  const bucketEntries = includeEmptyBuckets
    ? getFixedBucketTimestamps(days, bucketSizeMs).map(
        (bucketTimestamp) =>
          [
            bucketTimestamp,
            buckets.get(bucketTimestamp) ?? {
              prices: [],
              unidPrices: [],
              timestamps: [],
              quantity: 0,
            },
          ] as const
      )
    : Array.from(buckets.entries());

  const points = bucketEntries
    .map(([bucketTimestamp, bucket]) => {
      const prices = bucket.prices;
      if (prices.length === 0) {
        return {
          timestamp: bucketTimestamp,
          listing_count: 0,
        } satisfies PriceHistoryPoint;
      }

      const min_price = Math.min(...prices);
      const max_price = Math.max(...prices);
      const avg_price = prices.reduce((sum, p) => sum + p, 0) / prices.length;
      const average_mid_80_percent_price = calculateMid80PercentPrice(prices);
      const p50_price = calculateMedianPrice(prices);
      const unidMid80 =
        bucket.unidPrices.length > 0
          ? calculateMid80PercentPrice(bucket.unidPrices)
          : undefined;
      const unidP50 =
        bucket.unidPrices.length > 0
          ? calculateMedianPrice(bucket.unidPrices)
          : undefined;

      const point: PriceHistoryPoint = {
        timestamp: bucketTimestamp,
        avg_price,
        min_price,
        max_price,
        listing_count: bucket.quantity,
      };
      if (average_mid_80_percent_price !== undefined) {
        point.average_mid_80_percent_price = average_mid_80_percent_price;
      }
      if (p50_price !== undefined) {
        point.p50_price = p50_price;
      }
      if (unidMid80 !== undefined) {
        point.unidentified_average_mid_80_percent_price = unidMid80;
      }
      if (unidP50 !== undefined) {
        point.unidentified_p50_price = unidP50;
      }
      return point;
    })
    .filter((point): point is PriceHistoryPoint => point !== null)
    .sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

  return medianEmaBucketCount
    ? applyMedianEma(points, medianEmaBucketCount)
    : points;
}

export async function computeItemHistory(
  itemName: string,
  itemTier: number | null,
  range: string
): Promise<PriceHistoryPoint[]> {
  if (range === "1D") {
    return computeListingBucketHistory(
      itemName,
      itemTier,
      1,
      60 * 60 * 1000,
      undefined,
      true
    );
  }

  if (range === "1W") {
    const sixHourBucketMs = 6 * 60 * 60 * 1000;
    const sevenDayBucketCount = 7 * 4;
    return computeListingBucketHistory(
      itemName,
      itemTier,
      7,
      sixHourBucketMs,
      sevenDayBucketCount
    );
  }

  const dates = getRangeDates(range);
  const history = await fetchTrademarketHistory(itemName, {
    start_date: dates?.startDate,
    end_date: dates?.endDate,
    tier: itemTier,
  });

  return (Array.isArray(history) ? history : [])
    .filter(
      (row): row is Record<string, unknown> => !!row && typeof row === "object"
    )
    .map((row) => normalizeHistoryEntry(row))
    .filter((row): row is PriceHistoryPoint => row !== null)
    .sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
}
