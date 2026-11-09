import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import type { Listing, StatRoll } from "@/lib/wynnventory";
import type { Item } from "@/lib/supabase";
import type { PriceModel } from "@/lib/price-prediction";

// Constants for R calculation
const ROLL_PREMIUM_MIN_SAMPLE = 6;
const ROLL_PREMIUM_TRIM_RATIO = 0.1;
const SCATTER_PER_BUCKET_CAP = 100; // Cap per roll bucket to keep payload + chart legible
const DISPLAY_LIMIT = 50; // Number of recent listings to return for display
const R_CALC_LIMIT = 2000; // Max listings to use for R calculation
const SORT_COLUMN_MAP: Record<string, string> = {
  stats: "overall_roll",
  roll: "overall_roll",
  price: "listing_price",
  qty: "amount",
  time: "timestamp",
};

// Type for the row with nested items relation
// Note: Supabase returns foreign key relations as arrays, even for one-to-one relationships
type ListingRow = {
  amount: number | null;
  hash_code: number;
  listing_price: number | null;
  timestamp: string;
  mod_version: string | null;
  name: string | null;
  overall_roll: number | null;
  reroll_count: number | null;
  shiny_stat: string | null;
  stat_rolls: unknown;
  tier: number | null;
  unidentified: boolean | null;
  item_id: number | null;
  items: Pick<Item, "name" | "tier" | "rarity" | "type" | "item_type" | "icon_format" | "icon_value">[] | null;
};

// Lightweight row type for R calculation (fewer fields)
type RollCalcRow = {
  hash_code: number;
  listing_price: number | null;
  overall_roll: number | null;
  shiny_stat: string | null;
  stat_rolls: unknown;
  unidentified: boolean | null;
};

export type RollScatterPoint = {
  key: string;
  roll: number;
  price: number;
  isOutlier: boolean;
};

export type RollGradient = {
  r: number;
  rSquared: number;
  intercept: number;
  slope: number;
  sampleSize: number;
  trimmedSampleSize: number;
  scatter: RollScatterPoint[];
} | null;

// Helper functions for R calculation
const getValidStatRollPercentages = (statRolls: unknown): number[] => {
  if (!Array.isArray(statRolls)) return [];
  return statRolls
    .map((stat) => {
      if (!stat || typeof stat !== "object") return null;
      const rollPercentage = (stat as { rollPercentage?: unknown }).rollPercentage;
      return typeof rollPercentage === "number" && Number.isFinite(rollPercentage) ? rollPercentage : null;
    })
    .filter((value): value is number => value !== null);
};

const getListingRollPercent = (overallRoll: number | null, statRolls: unknown): number | null => {
  if (typeof overallRoll === "number" && Number.isFinite(overallRoll) && overallRoll > 0) {
    return overallRoll;
  }
  const statRollPercentages = getValidStatRollPercentages(statRolls);
  if (statRollPercentages.length > 0) {
    return statRollPercentages.reduce((sum, value) => sum + value, 0) / statRollPercentages.length;
  }
  return null;
};

const parseStatRolls = (value: unknown): StatRoll[] | null => {
  if (Array.isArray(value)) return value as StatRoll[];
  return null;
};

const average = (values: number[]) =>
  values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

const linearRegression = (pairs: Array<[number, number]>) => {
  if (pairs.length < 2) {
    const fallback = pairs.length === 1 ? pairs[0][1] : 0;
    return { intercept: fallback, slope: 0 };
  }
  const xs = pairs.map(([x]) => x);
  const ys = pairs.map(([, y]) => y);
  const meanX = average(xs);
  const meanY = average(ys);
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    const dx = xs[i] - meanX;
    numerator += dx * (ys[i] - meanY);
    denominator += dx * dx;
  }
  if (denominator === 0) {
    return { intercept: meanY, slope: 0 };
  }
  const slope = numerator / denominator;
  const intercept = meanY - slope * meanX;
  return { intercept, slope };
};

const computeRollGradient = (rows: RollCalcRow[]): RollGradient => {
  const baseRows = rows
    .map((row, index) => {
      if (row.unidentified === true) return null;
      if (row.shiny_stat) return null;
      const roll = getListingRollPercent(row.overall_roll, row.stat_rolls);
      const price = row.listing_price;
      if (typeof roll !== "number" || !Number.isFinite(roll)) return null;
      if (!Number.isFinite(price) || !price || price <= 0) return null;
      const clampedRoll = Math.min(100, Math.max(0, roll));
      const key =
        typeof row.hash_code === "number" && Number.isFinite(row.hash_code)
          ? `${row.hash_code}`
          : `${index}-${clampedRoll}-${price}`;
      return { key, roll: clampedRoll, price };
    })
    .filter((row): row is { key: string; roll: number; price: number } => row !== null);

  if (baseRows.length < 2) return null;

  const rollBuckets: Array<[number, number]> = [
    [0, 49],
    [50, 75],
    [76, 94],
    [95, 100],
  ];
  const outlierKeys = new Set<string>();
  const trimmedRows = rollBuckets.flatMap(([min, max]) => {
    const bucket = baseRows.filter((row) => row.roll >= min && row.roll <= max);
    if (bucket.length < ROLL_PREMIUM_MIN_SAMPLE) return bucket;
    const trimCount = Math.floor(bucket.length * ROLL_PREMIUM_TRIM_RATIO);
    if (trimCount < 1) return bucket;
    const sorted = bucket.toSorted((a, b) => a.price - b.price);
    const trimmed = sorted.slice(0, sorted.length - trimCount);
    const outliers = sorted.slice(sorted.length - trimCount);
    outliers.forEach((row) => outlierKeys.add(row.key));
    return trimmed;
  });

  const scatter: RollScatterPoint[] = rollBuckets.flatMap(([min, max]) => {
    const bucket = baseRows.filter((row) => row.roll >= min && row.roll <= max);
    if (bucket.length === 0) return [];
    const sortedByKey = bucket.toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const stride =
      sortedByKey.length > SCATTER_PER_BUCKET_CAP ? Math.ceil(sortedByKey.length / SCATTER_PER_BUCKET_CAP) : 1;
    const sampled = stride === 1 ? sortedByKey : sortedByKey.filter((_, i) => i % stride === 0);
    return sampled.map((row) => ({
      key: row.key,
      roll: row.roll,
      price: row.price,
      isOutlier: outlierKeys.has(row.key),
    }));
  });

  if (trimmedRows.length < 2) return null;

  const pairs: Array<[number, number]> = [];
  for (const row of trimmedRows) {
    const logPrice = Math.log(row.price);
    if (Number.isFinite(logPrice)) {
      pairs.push([row.roll, logPrice]);
    }
  }

  if (pairs.length < 2) return null;

  const xs = pairs.map(([x]) => x);
  const ys = pairs.map(([, y]) => y);
  const meanY = average(ys);

  let totalVariation = 0;
  let residualVariation = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    const dy = ys[i] - meanY;
    totalVariation += dy * dy;
  }
  if (totalVariation === 0) return null;

  const { intercept, slope } = linearRegression(pairs);
  for (let i = 0; i < pairs.length; i += 1) {
    const predicted = intercept + slope * xs[i];
    const residual = ys[i] - predicted;
    residualVariation += residual * residual;
  }

  const rSquared = 1 - residualVariation / totalVariation;
  if (!Number.isFinite(rSquared)) return null;
  const r = Math.sign(slope) * Math.sqrt(Math.max(0, Math.min(1, rSquared)));

  return {
    r,
    rSquared,
    intercept,
    slope,
    sampleSize: baseRows.length,
    trimmedSampleSize: trimmedRows.length,
    scatter,
  };
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get("page") || "1");
  const pageSize = parseInt(searchParams.get("page_size") || String(DISPLAY_LIMIT));
  const name = searchParams.get("name");
  const tierParam = searchParams.get("tier");
  const sortParam = searchParams.get("sort");
  const sortDirParam = searchParams.get("sort_dir");
  const unidParam = searchParams.get("unid");
  const unidFilter = unidParam === "only" || unidParam === "exclude" ? unidParam : null;

  const sortColumn = (sortParam && SORT_COLUMN_MAP[sortParam]) || "timestamp";
  const sortAscending = sortDirParam === "asc";
  const offset = Math.max(0, (page - 1) * pageSize);

  try {
    // Build tier filter for reuse
    const applyTierFilter = <T extends { eq: (col: string, val: number) => T; is: (col: string, val: null) => T }>(
      q: T
    ): T => {
      if (tierParam === "null" || tierParam === null || tierParam === undefined) {
        return q.is("tier", null);
      }
      const parsedTier = Number.parseInt(tierParam, 10);
      if (!Number.isNaN(parsedTier)) {
        return q.eq("tier", parsedTier);
      }
      return q.is("tier", null);
    };
    const applyUnidentifiedFilter = <T extends {
      eq: (col: string, val: boolean) => T;
      not: (col: string, operator: string, val: boolean) => T;
    }>(q: T): T => {
      if (unidFilter === "only") {
        return q.eq("unidentified", true);
      }
      if (unidFilter === "exclude") {
        return q.not("unidentified", "is", true);
      }
      return q;
    };

    let rollGradient: RollGradient = null;
    let priceModel: PriceModel | null = null;
    if (page === 1) {
      // Fetch the pre-computed model first; it supersedes runtime roll-gradient estimates.
      if (name) {
        const tierKey =
          tierParam === "null" || tierParam === null || tierParam === undefined
            ? -1
            : Number.parseInt(tierParam, 10);
        const resolvedTierKey = Number.isNaN(tierKey) ? -1 : tierKey;

        const { data: modelRow } = await supabase
          .from("item_price_models")
          .select("*")
          .eq("name", name)
          .eq("tier_key", resolvedTierKey)
          .maybeSingle();

        if (modelRow) {
          priceModel = modelRow as PriceModel;
        }
      }

      // Runtime roll-gradient is a fallback for items without a pre-computed model.
      if (name && !priceModel) {
        const rollCalcSelect = "hash_code:id,listing_price,overall_roll,shiny_stat,stat_rolls,unidentified" as const;
        let rollQuery = supabase
          .from("listings")
          .select(rollCalcSelect)
          .eq("name", name);
        rollQuery = applyTierFilter(rollQuery);

        const { data: rollRows, error: rollError } = await rollQuery
          .order("timestamp", { ascending: false })
          .limit(R_CALC_LIMIT);

        if (!rollError && rollRows && rollRows.length >= 2) {
          rollGradient = computeRollGradient(rollRows as RollCalcRow[]);
        }
      }
    }

    const parsedRecencyHours = parseInt(searchParams.get("recency") || "48");
    const recencyHours = Math.min(
      Math.max(1, Number.isNaN(parsedRecencyHours) ? 48 : parsedRecencyHours),
      2160
    );
    const recencyCutoff = new Date(Date.now() - recencyHours * 60 * 60 * 1000).toISOString();

    // Query 3: Full query for display (recent listings with all fields)
    const listingSelect =
      "amount,hash_code:id,listing_price,timestamp,mod_version,name,overall_roll,reroll_count,shiny_stat,stat_rolls,tier,unidentified,item_id,items:items (name,tier,rarity,type,item_type,icon_format,icon_value)" as const;

    let query = supabase
      .from("listings")
      .select(listingSelect, { count: "exact" })
      .gte("timestamp", recencyCutoff);

    if (name) {
      query = query.eq("name", name);
      query = applyTierFilter(query);
    }
    query = applyUnidentifiedFilter(query);

    let sortedQuery = query.order(sortColumn, { ascending: sortAscending, nullsFirst: false });
    if (sortColumn !== "timestamp") {
      sortedQuery = sortedQuery.order("timestamp", { ascending: false });
    }

    const { data: rows, error, count: totalListings } = await sortedQuery
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw error;
    }

    const items: Listing[] = ((rows || []) as unknown as ListingRow[]).map((row) => {
      // Supabase returns foreign key relations as arrays, take the first item or null
      const item = Array.isArray(row.items) && row.items.length > 0 ? row.items[0] : null;
      const icon =
        item?.icon_format && item?.icon_value
          ? { format: item.icon_format, value: item.icon_value }
          : null;
      return {
        amount: row.amount ?? 0,
        hash_code: row.hash_code,
        icon,
        item_type: item?.item_type ?? "Unknown",
        listing_price: row.listing_price ?? 0,
        mod_version: row.mod_version ?? "",
        name: row.name ?? item?.name ?? "",
        overall_roll: row.overall_roll ?? null,
        rarity: item?.rarity ?? null,
        reroll_count: row.reroll_count ?? null,
        shiny_stat: row.shiny_stat ?? null,
        stat_rolls: parseStatRolls(row.stat_rolls),
        tier: row.tier ?? item?.tier ?? null,
        timestamp: row.timestamp,
        type: item?.type ?? "",
        unidentified: row.unidentified ?? null,
      };
    });

    let totalQuantity = 0;
    if (name) {
      let amountQuery = supabase
        .from("listings")
        .select("amount")
        .gte("timestamp", recencyCutoff)
        .eq("name", name);
      amountQuery = applyTierFilter(amountQuery);
      amountQuery = applyUnidentifiedFilter(amountQuery);
      type AmountRow = { amount: number | null };
      const { data: amountRows } = await amountQuery;
      totalQuantity = ((amountRows || []) as AmountRow[]).reduce((sum, row) => sum + (row.amount ?? 0), 0);
    } else {
      totalQuantity = items.reduce((sum, listing) => sum + listing.amount, 0);
    }

    let minPrice: number | null = null;
    if (name) {
      let minPriceQuery = supabase
        .from("listings")
        .select("listing_price")
        .gte("timestamp", recencyCutoff)
        .eq("name", name)
        .gt("listing_price", 0)
        .order("listing_price", { ascending: true })
        .limit(1);
      minPriceQuery = applyTierFilter(minPriceQuery);
      minPriceQuery = applyUnidentifiedFilter(minPriceQuery);
      const { data: minPriceRows } = await minPriceQuery;
      if (minPriceRows && minPriceRows.length > 0) {
        minPrice = (minPriceRows[0] as { listing_price: number | null }).listing_price;
      }
    }

    let totalListings30d: number | null = null;
    if (name) {
      const thirtyDayCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      let listings30dQuery = supabase
        .from("listings")
        .select("id", { count: "exact", head: true })
        .gte("timestamp", thirtyDayCutoff)
        .eq("name", name);
      listings30dQuery = applyTierFilter(listings30dQuery);
      listings30dQuery = applyUnidentifiedFilter(listings30dQuery);
      const { count } = await listings30dQuery;
      totalListings30d = count ?? 0;
    }

    const response = {
      count: items.length,
      items,
      page,
      page_size: pageSize,
      total_listings: totalListings ?? 0,
      total_listings_30d: totalListings30d,
      total_quantity: totalQuantity,
      min_price: minPrice,
      has_more: offset + items.length < (totalListings ?? 0),
      sort: sortParam || null,
      sort_dir: sortDirParam || null,
      unid: unidFilter,
      rollGradient,
      priceModel,
    };

    return NextResponse.json(response, {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    console.error("Error fetching listings:", error);
    return NextResponse.json(
      { error: "Failed to fetch listings" },
      { status: 500 }
    );
  }
}
