import type { Listing } from "@/lib/wynnventory";

type ListingsCacheEntry = {
  timestamp: number;
  items: Listing[];
};

const DEFAULT_TTL_MS = 30_000;
let listingsCache: ListingsCacheEntry | null = null;

export function setListingsCache(items: Listing[]) {
  listingsCache = {
    items,
    timestamp: Date.now(),
  };
}

export function getListingsCache(maxAgeMs = DEFAULT_TTL_MS): Listing[] | null {
  if (!listingsCache) return null;
  if (Date.now() - listingsCache.timestamp > maxAgeMs) return null;
  return listingsCache.items;
}

export const LISTINGS_CACHE_TTL_MS = DEFAULT_TTL_MS;
