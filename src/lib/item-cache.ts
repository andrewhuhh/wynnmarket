import { cache } from "react";
import { supabase, type Item } from "@/lib/supabase";

/**
 * Shared single-item lookup keyed by `(name, tier)`. Used by:
 *   - /items/[name]/page.tsx (page render + metadata)
 *   - /items/[name]/opengraph-image.tsx
 *   - /items/[name]/twitter-image.tsx
 *   - lib/item-stats.ts (computeItemStats)
 *
 * React `cache` deduplicates within a single render pass so the page,
 * metadata, and OG image generators sharing one request still issue one
 * underlying lookup. Avoid cross-request caching here because temporary null
 * results can incorrectly keep item detail pages on the 404 path after a row
 * appears or recovers.
 */
async function fetchItemByNameTier(
  name: string,
  tier: number | null
): Promise<Item | null> {
  let query = supabase.from("items").select("*").eq("name", name);
  query = tier === null ? query.is("tier", null) : query.eq("tier", tier);
  const { data, error } = await query.maybeSingle();
  if (error) {
    console.error("Failed to fetch item:", error);
    return null;
  }
  return data;
}

export const getItemByNameTier = cache(
  async (name: string, tier: number | null): Promise<Item | null> => {
    return fetchItemByNameTier(name, tier);
  }
);
