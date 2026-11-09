import {
  fetchJsonWithCache,
  writeCachedJson,
} from "@/lib/client-cache";

export const ITEM_STATS_TTL_MS = 5 * 60 * 1000;
export const ITEM_HISTORY_TTL_MS = 5 * 60 * 1000;
const PREFETCH_COOLDOWN_MS = 60000;
const PREFETCH_HOVER_DELAY_MS = 1000; // Only prefetch after hovering for 1000ms
const PREFETCH_HISTORY_PRUNE_THRESHOLD = 200;

const lastPrefetchAt = new Map<string, number>();
const hoverTimeouts = new Map<string, number>();
const bundleInFlight = new Map<string, Promise<unknown>>();

function pruneLastPrefetchAt(now: number) {
  if (lastPrefetchAt.size <= PREFETCH_HISTORY_PRUNE_THRESHOLD) return;

  for (const [itemDisplayName, timestamp] of lastPrefetchAt) {
    if (now - timestamp >= PREFETCH_COOLDOWN_MS) {
      lastPrefetchAt.delete(itemDisplayName);
    }
  }
}

function getItemCacheKey(kind: "stats" | "history" | "activity", itemDisplayName: string) {
  const encoded = encodeURIComponent(itemDisplayName);
  return `item:${kind}:${encoded}`;
}

function doPrefetch(itemDisplayName: string) {
  const now = Date.now();
  const lastPrefetch = lastPrefetchAt.get(itemDisplayName) ?? 0;
  if (now - lastPrefetch < PREFETCH_COOLDOWN_MS) return;
  lastPrefetchAt.set(itemDisplayName, now);
  pruneLastPrefetchAt(now);

  const encodedName = encodeURIComponent(itemDisplayName);
  const bundleKey = getBundleKey(encodedName, "1W", 50);
  if (bundleInFlight.has(bundleKey)) return;
  const request = fetchJsonWithCache<ItemBundleResponse<unknown, unknown, unknown>>(
    `/api/items/${encodedName}/bundle?range=1W&activityLimit=50`,
    { cacheKey: bundleKey, maxAgeMs: 0 }
  ).then((data) => {
    writeBundleCache(itemDisplayName, data, "1W");
    return data;
  });
  bundleInFlight.set(bundleKey, request);
  void request.finally(() => {
    bundleInFlight.delete(bundleKey);
  });
}

export function prefetchItemData(itemDisplayName: string) {
  // Clear any existing timeout for this item
  const existingTimeout = hoverTimeouts.get(itemDisplayName);
  if (existingTimeout) {
    window.clearTimeout(existingTimeout);
  }

  // Set a new timeout - only prefetch if user hovers for at least PREFETCH_HOVER_DELAY_MS
  const timeoutId = window.setTimeout(() => {
    doPrefetch(itemDisplayName);
    hoverTimeouts.delete(itemDisplayName);
  }, PREFETCH_HOVER_DELAY_MS);

  hoverTimeouts.set(itemDisplayName, timeoutId);
}

export type ItemBundleResponse<Stats, History, Activity> = {
  stats: Stats | null;
  history: History;
  activity: Activity | null;
};

function getBundleKey(encodedName: string, range: string, activityLimit: number) {
  return `item:bundle:${encodedName}:${range}:${activityLimit}`;
}

function writeBundleCache<Stats, History, Activity>(
  itemDisplayName: string,
  data: ItemBundleResponse<Stats, History, Activity>,
  range: string
) {
  if (data.stats !== null && data.stats !== undefined) {
    writeCachedJson(getItemCacheKey("stats", itemDisplayName), data.stats);
  }
  if (data.history !== undefined) {
    writeCachedJson(
      getItemCacheKeyFor("history", itemDisplayName, range),
      data.history
    );
  }
  if (data.activity !== null && data.activity !== undefined) {
    writeCachedJson(getItemCacheKey("activity", itemDisplayName), data.activity);
  }
}

export function cancelPrefetch(itemDisplayName: string) {
  const timeoutId = hoverTimeouts.get(itemDisplayName);
  if (timeoutId) {
    window.clearTimeout(timeoutId);
  }
  hoverTimeouts.delete(itemDisplayName);
}

export function getItemCacheKeyFor(
  kind: "stats" | "history" | "activity",
  itemDisplayName: string,
  range?: string
) {
  if (kind === "history") {
    return getItemCacheKey(kind, `${itemDisplayName}:v3:${range ?? "1W"}`);
  }
  return getItemCacheKey(kind, itemDisplayName);
}
