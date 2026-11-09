import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { supabase } from "@/lib/supabase";
import { fetchTrademarketItemPrice } from "@/lib/wynnventory";

const AVG80_CACHE_TTL_MS = 10 * 60 * 1000;
const AVG80_CONCURRENCY = 10;

type Avg80CacheEntry = {
  value: number | null;
  unidAvg: number | null;
  unidMedian: number | null;
  emaPrice: number | null;
  timestamp: number;
};

type BatchPriceStat = {
  avg80: number | null;
  unidAvg: number | null;
  unidMedian: number | null;
  emaPrice: number | null;
};

type PriceStatsResult = BatchPriceStat & {
  ok: boolean;
};

const avg80Cache = new Map<string, Avg80CacheEntry>();
const avg80InFlight = new Map<string, Promise<PriceStatsResult>>();

function getEntryKey(name: string, tier: number | null, shiny?: boolean) {
  return shiny ? `${name}::${tier ?? "null"}::shiny` : `${name}::${tier ?? "null"}`;
}

function pruneAvg80Cache() {
  const cutoff = Date.now() - AVG80_CACHE_TTL_MS;
  for (const [key, entry] of avg80Cache.entries()) {
    if (entry.timestamp < cutoff) {
      avg80Cache.delete(key);
    }
  }
}

async function getPriceStats(
  entry: { name: string; tier: number | null; shiny?: boolean },
  options?: { forceRefresh?: boolean }
) {
  const key = getEntryKey(entry.name, entry.tier, entry.shiny);
  const forceRefresh = Boolean(options?.forceRefresh);
  if (!forceRefresh) {
    const cached = avg80Cache.get(key);
    if (cached && Date.now() - cached.timestamp <= AVG80_CACHE_TTL_MS) {
      return {
        avg80: cached.value,
        unidAvg: cached.unidAvg,
        unidMedian: cached.unidMedian,
        emaPrice: cached.emaPrice,
        ok: true,
      };
    }

    if (avg80InFlight.has(key)) {
      return avg80InFlight.get(key)!;
    }
  }

  const request = (async (): Promise<PriceStatsResult> => {
    try {
      const info = await fetchTrademarketItemPrice(entry.name, {
        tier: entry.tier,
        shiny: entry.shiny,
      });
      const avg80 =
        typeof info.average_mid_80_percent_price === "number"
          ? Math.round(info.average_mid_80_percent_price)
          : null;
      const unidAvg =
        typeof info.unidentified_average_mid_80_percent_price === "number" &&
        info.unidentified_average_mid_80_percent_price > 0
          ? Math.round(info.unidentified_average_mid_80_percent_price)
          : null;
      const unidMedian =
        typeof info.unidentified_p50_price === "number" && info.unidentified_p50_price > 0
          ? Math.round(info.unidentified_p50_price)
          : typeof info.unidentified_average_p50_ema_price === "number" &&
              info.unidentified_average_p50_ema_price > 0
            ? Math.round(info.unidentified_average_p50_ema_price)
            : null;
      const emaPrice =
        typeof info.average_p50_ema_price === "number" && info.average_p50_ema_price > 0
          ? Math.round(info.average_p50_ema_price)
          : null;
      avg80Cache.set(key, { value: avg80, unidAvg, unidMedian, emaPrice, timestamp: Date.now() });
      return { avg80, unidAvg, unidMedian, emaPrice, ok: true };
    } catch {
      return { avg80: null, unidAvg: null, unidMedian: null, emaPrice: null, ok: false };
    }
  })();

  if (!forceRefresh) {
    avg80InFlight.set(key, request);
    try {
      return await request;
    } finally {
      avg80InFlight.delete(key);
    }
  }

  return request;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
) {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- This loop is the worker body for bounded concurrency.
      results[current] = await worker(items[current]);
    }
  };

  const runners = Array.from({ length: Math.min(limit, items.length) }, runWorker);
  await Promise.all(runners);
  return results;
}

export async function fetchBatchPriceStats(
  entries: Array<{ name: string; tier: number | null; displayName: string; shiny?: boolean }>,
  options?: { forceRefresh?: boolean }
): Promise<
  Record<string, BatchPriceStat>
> {
  const shouldForceRefresh = Boolean(options?.forceRefresh);

  const priceStatsByDisplay = new Map<string, BatchPriceStat>();
  const staleAvg80ByKey = new Map<string, number | null>();

  const missingEntries: Array<{
    name: string;
    tier: number | null;
    displayName: string;
    shiny?: boolean;
  }> = [];

  entries.forEach((entry) => missingEntries.push(entry));

  pruneAvg80Cache();
  const avg80Results = await runWithConcurrency(
    missingEntries,
    AVG80_CONCURRENCY,
    async (entry) => {
      const result = await getPriceStats(entry, { forceRefresh: shouldForceRefresh });
      return {
        displayName: entry.displayName,
        avg80: result.avg80,
        unidAvg: result.unidAvg,
        unidMedian: result.unidMedian,
        emaPrice: result.emaPrice,
        ok: result.ok,
        name: entry.name,
        tier: entry.tier,
        shiny: entry.shiny,
      };
    }
  );

  const fallbackEntries = shouldForceRefresh
    ? []
    : avg80Results.filter((result) => result.avg80 === null || !result.ok);
  const fallbackNames = Array.from(new Set(fallbackEntries.map((entry) => entry.name)));
  if (fallbackNames.length > 0) {
    // item_avg80_cache has no freshness column in repo migrations; use it only as a stale fallback after live API misses.
    const { data: avg80CacheRows, error: avg80CacheError } = await supabase
      .from("item_avg80_cache")
      .select("name,tier,avg80")
      .in("name", fallbackNames);

    if (avg80CacheError) {
      console.warn("Failed to read avg80 cache:", avg80CacheError);
    } else if (avg80CacheRows) {
      avg80CacheRows.forEach((row) => {
        if (!row || !row.name) return;
        staleAvg80ByKey.set(getEntryKey(row.name, row.tier ?? null), row.avg80 ?? null);
      });
    }
  }

  avg80Results.forEach((result) => {
    const fallback = staleAvg80ByKey.get(
      getEntryKey(result.name, result.tier, result.shiny)
    );
    if ((result.avg80 === null || !result.ok) && fallback !== undefined) {
      priceStatsByDisplay.set(result.displayName, {
        avg80: fallback,
        unidAvg: result.unidAvg,
        unidMedian: result.unidMedian,
        emaPrice: result.emaPrice,
      });
      return;
    }
    priceStatsByDisplay.set(result.displayName, {
      avg80: result.avg80,
      unidAvg: result.unidAvg,
      unidMedian: result.unidMedian,
      emaPrice: result.emaPrice,
    });
  });

  const avg80UpdatesByKey = new Map<
    string,
    { name: string; tier: number | null; avg80: number }
  >();

  avg80Results.forEach((result) => {
    if (result.ok && result.avg80 !== null) {
      avg80UpdatesByKey.set(getEntryKey(result.name, result.tier), {
        name: result.name,
        tier: result.tier,
        avg80: result.avg80,
      });
    }
  });

  const avg80Updates = Array.from(avg80UpdatesByKey.values()).map((result) => ({
      name: result.name,
      tier: result.tier,
      avg80: result.avg80,
    }));

  if (avg80Updates.length > 0) {
    // Best-effort cache refresh: never let a missing admin key or upsert
    // failure break callers (e.g. /lootpools and /raidpools prerenders).
    try {
      const supabaseAdmin = createSupabaseAdminClient();
      const { error: avg80UpsertError } = await supabaseAdmin.rpc("upsert_item_avg80_cache", {
        entries: avg80Updates,
      });
      if (avg80UpsertError) {
        console.warn("Failed to update avg80 cache:", avg80UpsertError);
      }
    } catch (error) {
      console.warn("Skipping avg80 cache update:", error);
    }
  }

  const recentStats: Record<string, BatchPriceStat> = {};
  entries.forEach((entry) => {
    const priceStats = priceStatsByDisplay.get(entry.displayName);
    recentStats[entry.displayName] = {
      unidAvg: priceStats?.unidAvg ?? null,
      unidMedian: priceStats?.unidMedian ?? null,
      avg80: priceStats?.avg80 ?? null,
      emaPrice: priceStats?.emaPrice ?? null,
    };
  });

  return recentStats;
}
