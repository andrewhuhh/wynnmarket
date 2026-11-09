import type { OfficialItemData } from "@/app/items/[name]/types";
import {
  getAscendedBaseItemName,
  isAscendedItemName,
  pickOfficialItemMatch,
} from "@/lib/ascended-items";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

const WYNNCRAFT_ITEM_SEARCH_BASE = "https://api.wynncraft.com/v3/item/search";
const OFFICIAL_ITEM_DATA_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function searchWynncraftItems(query: string): Promise<OfficialItemData[]> {
  try {
    const apiKey = process.env.WYNNCRAFT_API_KEY;
    const response = await fetch(
      `${WYNNCRAFT_ITEM_SEARCH_BASE}/${encodeURIComponent(query)}`,
      {
        headers: {
          "User-Agent": "WynnventoryUI/2.0",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        next: { revalidate: 1800 },
      }
    );
    if (!response.ok) return [];

    const payload = (await response.json()) as unknown;
    if (Array.isArray(payload)) return payload as OfficialItemData[];
    if (payload && typeof payload === "object" && !("error" in payload)) {
      return [payload as OfficialItemData];
    }
    return [];
  } catch (error) {
    console.warn(`Failed to search Wynncraft items for "${query}":`, error);
    return [];
  }
}

/**
 * Fetches official Wynncraft v3 data for an item by its (internal) name.
 *
 * Ascended items are stored as "Masterwork <Name>" internally but keep the
 * base item's displayName, so searching the ascended name directly 404s.
 * For those we search the base name and match on internalName instead.
 */
export async function fetchOfficialItemData(
  itemName: string
): Promise<OfficialItemData | null> {
  const trimmed = itemName.trim();
  if (!trimmed) return null;

  const queries = isAscendedItemName(trimmed)
    ? [getAscendedBaseItemName(trimmed), trimmed]
    : [trimmed];

  for (const query of queries) {
    if (!query) continue;
    const match = pickOfficialItemMatch(await searchWynncraftItems(query), trimmed);
    if (match) return match;
  }
  return null;
}

/** Best-effort persist of official data back onto the items row. */
export async function persistOfficialItemData(
  itemId: number,
  data: OfficialItemData
): Promise<void> {
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("items")
      .update({
        official_data: data,
        official_data_updated_at: new Date().toISOString(),
      })
      .eq("id", itemId);
    if (error) throw error;
  } catch (error) {
    console.warn(`Failed to persist official item data for item ${itemId}:`, error);
  }
}

type HydratableItemRow = {
  id: number;
  name: string;
  tier: number | null;
  official_data: OfficialItemData | null;
  official_data_updated_at?: string | null;
};

export function isOfficialItemDataFresh(
  updatedAt: string | null | undefined,
  now = Date.now()
): boolean {
  if (!updatedAt) return false;
  const updatedAtMs = new Date(updatedAt).getTime();
  return Number.isFinite(updatedAtMs) && now - updatedAtMs < OFFICIAL_ITEM_DATA_MAX_AGE_MS;
}

/**
 * Ensures an items row has official_data, fetching from the Wynncraft API and
 * persisting it when missing. Only tier-less rows (gear) are looked up; tiered
 * rows (crafting materials, augments) have no official gear data to resolve.
 */
export async function hydrateOfficialItemData<T extends HydratableItemRow>(
  row: T
): Promise<T> {
  if (row.tier !== null) return row;
  if (row.official_data && isOfficialItemDataFresh(row.official_data_updated_at)) return row;

  const fetched = await fetchOfficialItemData(row.name);
  if (!fetched) return row;

  await persistOfficialItemData(row.id, fetched);
  return {
    ...row,
    official_data: fetched,
    official_data_updated_at: new Date().toISOString(),
  };
}

export async function hydrateOfficialItemDataBatch<T extends HydratableItemRow>(
  rows: T[]
): Promise<T[]> {
  const hydratedById = new Map<number, Promise<T>>();

  for (const row of rows) {
    if (!hydratedById.has(row.id)) {
      hydratedById.set(row.id, hydrateOfficialItemData(row));
    }
  }

  const hydrated = await Promise.all(hydratedById.values());
  const resolvedById = new Map(hydrated.map((row) => [row.id, row]));
  return rows.map((row) => resolvedById.get(row.id) ?? row);
}
